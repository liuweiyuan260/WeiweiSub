// WeiweiSub v1.1 storage paths: settings.json, migration, folder picker, space checks.
// Contract: docs/API.md §7.
#include "app.hpp"
#include "proc.hpp"

#include <aclapi.h>
#include <accctrl.h>
#include <objbase.h>
#include <shlobj.h>
#include <shobjidl.h>

#include <algorithm>
#include <atomic>
#include <map>

namespace ww {

// ------------------------------------------------- storage permission helpers
// Why: if a storage folder (e.g. D:\WeiweiSub) was created by an elevated
// process, it may inherit ACLs like "Users: RX,W" (write but no DELETE). Normal
// (non-admin) runs can then write new files but fail to delete models / replace
// exports, while "Run as administrator" works. Registry cannot change NTFS
// rights; the fix is to grant the current user Modify (M) on these folders.
static bool canWriteDeleteDir(const std::string &dir) {
  if (!dirExists(dir)) return false;
  const std::string test =
      pathJoin(dir, ".weiweisu_perm_" + std::to_string(GetCurrentProcessId()) +
                        "_" + std::to_string((unsigned long long)GetTickCount64()) +
                        ".tmp");
  // GENERIC_WRITE + DELETE with DELETE_ON_CLOSE: creation fails if either the
  // write or the delete right is missing; a successful close removes the file.
  HANDLE h = CreateFileW(w(test).c_str(), GENERIC_WRITE | DELETE, 0, nullptr,
                         CREATE_ALWAYS,
                         FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE,
                         nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  DWORD wrote = 0;
  BOOL ok = WriteFile(h, "ok", 2, &wrote, nullptr);
  CloseHandle(h);
  if (!ok || wrote != 2) {
    DeleteFileW(w(test).c_str());
    return false;
  }
  // CloseHandle should have deleted it; if not, try explicitly and verify.
  if (fileExists(test)) {
    if (!DeleteFileW(w(test).c_str())) return false;
  }
  return !fileExists(test);
}

static bool icaclsGrant(const std::string &dir, const std::string &spec,
                        const std::string &label) {
  std::string sys = getEnv("SystemRoot");
  if (sys.empty()) sys = "C:\\Windows";
  std::string icacls = pathJoin(sys, "System32\\icacls.exe");
  if (!fileExists(icacls)) icacls = "icacls.exe";
  ProcOptions po;
  po.exe = icacls;
  po.args = {dir, "/grant", spec, "/T", "/C", "/Q"};
  po.timeoutMs = 180000;
  ProcResult pr = runProcess(po);
  logf("acl grant[%s]: dir=%s spec=%s exit=%d out=%s", label.c_str(), dir.c_str(),
       spec.c_str(), pr.exitCode, pr.out.substr(0, 240).c_str());
  return pr.started && pr.exitCode == 0;
}

// Grant Modify (includes DELETE) to the target account and to BUILTIN\Users
// (via its well-known SID; matches the installer's users-modify default dirs).
// Users is the safety net: if UAC elevated under a different admin account, the
// normal local user can still write/delete after this runs.
static bool grantUserModify(const std::string &dir, const std::string &target) {
  std::string user = target.empty() ? getEnv("USERNAME") : target;
  std::string domain = getEnv("USERDOMAIN");
  bool ok = false;
  if (!user.empty()) {
    std::vector<std::string> specs;
    specs.push_back(user + ":(OI)(CI)M");
    if (!domain.empty() && user.find('\\') == std::string::npos)
      specs.push_back(domain + "\\" + user + ":(OI)(CI)M");
    for (const auto &s : specs) {
      if (icaclsGrant(dir, s, "user")) {
        ok = true;
        break;
      }
    }
  }
  bool okUsers = icaclsGrant(dir, "*S-1-5-32-545:(OI)(CI)M", "users");
  return ok || okUsers;
}

// Verify the ACL from the perspective of the TARGET account, not the current
// process. The elevated helper runs with Administrators Full, so its own
// create/delete self-test always passes even while the normal user still has
// only Users:(RX,W) (no DELETE) — that was the v1.1.1 UAC no-op bug.
static bool lookupUserSid(const std::string &target, std::vector<BYTE> *sidOut) {
  if (target.empty()) return false;
  std::string user = target;
  std::vector<std::string> names = {user};
  std::string domain = getEnv("USERDOMAIN");
  if (!domain.empty() && user.find('\\') == std::string::npos)
    names.push_back(domain + "\\" + user);
  for (const auto &n : names) {
    DWORD sidSize = 0, domSize = 0;
    SID_NAME_USE use{};
    LookupAccountNameW(nullptr, w(n).c_str(), nullptr, &sidSize, nullptr,
                       &domSize, &use);
    if (sidSize == 0) continue;
    std::vector<BYTE> sid(sidSize);
    std::vector<wchar_t> dom(domSize + 1);
    if (LookupAccountNameW(nullptr, w(n).c_str(), reinterpret_cast<PSID>(sid.data()),
                           &sidSize, dom.data(), &domSize, &use)) {
      *sidOut = sid;
      return true;
    }
  }
  return false;
}

static bool sidIsOneOf(PSID sid, WELL_KNOWN_SID_TYPE type) {
  BYTE buf[SECURITY_MAX_SID_SIZE];
  DWORD sz = sizeof(buf);
  if (!CreateWellKnownSid(type, nullptr, buf, &sz)) return false;
  return EqualSid(sid, reinterpret_cast<PSID>(buf)) != FALSE;
}

// Mirrors the normal (non-elevated) token of an interactive user: the target
// account, BUILTIN\Users, Authenticated Users and Everyone. Administrators and
// SYSTEM are deliberately ignored: in an elevated helper they grant Full, and
// even in a normal UAC-filtered token the Administrators SID is deny-only —
// counting it would produce exactly the false "OK" that made v1.1.1's UAC
// repair a no-op. GetEffectiveRightsFromAclW is also unsuitable (it resolves
// the user's Administrators membership).
static bool sidRelevantForNormalUser(PSID sid, PSID targetSid) {
  if (!sid || !IsValidSid(sid)) return false;
  if (targetSid && EqualSid(sid, targetSid)) return true;
  return sidIsOneOf(sid, WinBuiltinUsersSid) ||
         sidIsOneOf(sid, WinAuthenticatedUserSid) ||
         sidIsOneOf(sid, WinWorldSid);
}

static bool aclAllowsDelete(const std::string &path, PSID targetSid,
                            bool isDir) {
  PACL dacl = nullptr;
  PSECURITY_DESCRIPTOR sd = nullptr;
  DWORD rc = GetNamedSecurityInfoW(w(path).c_str(), SE_FILE_OBJECT,
                                   DACL_SECURITY_INFORMATION, nullptr, nullptr,
                                   &dacl, nullptr, &sd);
  if (rc != ERROR_SUCCESS) return false;
  ACCESS_MASK allow = 0, deny = 0;
  if (dacl) {
    ACL_SIZE_INFORMATION ai{};
    if (GetAclInformation(dacl, &ai, sizeof(ai), AclSizeInformation)) {
      for (DWORD i = 0; i < ai.AceCount; i++) {
        LPVOID pAce = nullptr;
        if (!GetAce(dacl, i, &pAce) || !pAce) continue;
        auto *hdr = static_cast<ACE_HEADER *>(pAce);
        if (hdr->AceType != ACCESS_ALLOWED_ACE_TYPE &&
            hdr->AceType != ACCESS_DENIED_ACE_TYPE)
          continue;
        auto *a = reinterpret_cast<ACCESS_ALLOWED_ACE *>(pAce);
        PSID sid = reinterpret_cast<PSID>(&a->SidStart);
        if (!sidRelevantForNormalUser(sid, targetSid)) continue;
        if (hdr->AceType == ACCESS_ALLOWED_ACE_TYPE)
          allow |= a->Mask;
        else
          deny |= a->Mask;
      }
    }
  }
  if (sd) LocalFree(sd);
  // Windows "Modify" (M) includes DELETE (0x10000) but not FILE_DELETE_CHILD
  // (0x40). With (OI)(CI)M every child inherits DELETE, which is sufficient to
  // delete files/subfolders. Requiring FILE_DELETE_CHILD would reject a correct
  // M grant, so only DELETE is required on the folder and on every file.
  (void)isDir;
  ACCESS_MASK need = DELETE;
  return ((allow & need) == need) && ((deny & need) == 0);
}

// Recursively check that target can delete files/subfolders. Modify (M) grants
// DELETE + FILE_DELETE_CHILD on folders and DELETE on files; Users:(RX,W) grants
// neither, so this catches the exact D:\WeiweiSub state.
static bool verifyUserCanModify(const std::string &dir,
                                const std::string &target, std::string *why,
                                int *checked) {
  std::vector<BYTE> sid;
  if (!lookupUserSid(target, &sid)) {
    if (why) *why = "无法解析目标用户 " + target;
    return false;
  }
  PSID targetSid = reinterpret_cast<PSID>(sid.data());
  if (!aclAllowsDelete(dir, targetSid, true)) {
    if (why) *why = "目录 ACE 对普通用户缺少删除/删除子项权限";
    return false;
  }
  if (checked) (*checked)++;
  int limit = 20000;
  auto entries = listDir(dir);
  for (const auto &name : entries) {
    if (limit-- <= 0) break;
    std::string p = pathJoin(dir, name);
    if (dirExists(p)) {
      std::string childWhy;
      int childChecked = 0;
      if (!verifyUserCanModify(p, target, &childWhy, &childChecked)) {
        if (why) *why = p + ": " + childWhy;
        return false;
      }
      if (checked) *checked += childChecked;
    } else if (fileExists(p)) {
      if (!aclAllowsDelete(p, targetSid, false)) {
        if (why) *why = "文件 ACE 对普通用户缺少删除权限: " + p;
        return false;
      }
      if (checked) (*checked)++;
    }
  }
  return true;
}

static std::vector<std::string> storageDirsOf(const App &app) {
  auto st = app.storageState();
  return {st.modelsDir, st.mediaDir, st.exportsDir, st.videosDir};
}

bool storageNeedsRepair(const App &app) {
  for (const auto &d : storageDirsOf(app)) {
    if (dirExists(d)) {
      if (!canWriteDeleteDir(d)) return true;
    } else {
      // Missing dir: check that its nearest existing ancestor is writable, so
      // the app can create it on first use.
      std::string parent = pathDir(d);
      for (int guard = 0; guard < 8 && !parent.empty() && !dirExists(parent);
           guard++)
        parent = pathDir(parent);
      if (!parent.empty() && dirExists(parent) && !canWriteDeleteDir(parent))
        return true;
    }
  }
  return false;
}

bool repairStoragePermissions(App &app, std::string *detail, bool forceGrant) {
  bool all = true;
  std::string fails;
  std::string target = app.targetUser.empty() ? getEnv("USERNAME") : app.targetUser;
  for (const auto &d : storageDirsOf(app)) {
    if (d.empty()) continue;
    if (!ensureDir(d)) {
      all = false;
      fails += d + " (无法创建); ";
      logf("acl repair: cannot create %s", d.c_str());
      continue;
    }
    if (forceGrant) {
      // Elevated helper: our own token can always write/delete (Administrators
      // Full), so a self-test would wrongly say "OK" and leave the normal user
      // with write-only access. Always grant explicitly.
      logf("acl repair: force-grant target=%s dir=%s", target.c_str(), d.c_str());
      bool granted = grantUserModify(d, target);
      std::string why;
      int checked = 0;
      bool verified = verifyUserCanModify(d, target, &why, &checked);
      if (!granted || !verified) {
        all = false;
        fails += d + " (" + (why.empty() ? "授权失败" : why) + "); ";
        logf("acl repair: FORCE-GRANT FAILED %s granted=%d verified=%d checked=%d why=%s",
             d.c_str(), granted ? 1 : 0, verified ? 1 : 0, checked, why.c_str());
      } else {
        logf("acl repair: FIXED (force-grant) %s checked=%d", d.c_str(), checked);
      }
      continue;
    }
    if (canWriteDeleteDir(d)) {
      logf("acl repair: OK %s", d.c_str());
      continue;
    }
    logf("acl repair: not writable/deletable, granting Modify to %s: %s",
         target.c_str(), d.c_str());
    bool granted = grantUserModify(d, target);
    std::string why;
    int checked = 0;
    bool verified = verifyUserCanModify(d, target, &why, &checked);
    bool ok = granted && verified && canWriteDeleteDir(d);
    if (!ok) {
      all = false;
      fails += d + " (" + (why.empty() ? "权限不足" : why) + "); ";
      logf("acl repair: FAILED %s (granted=%d verified=%d why=%s)", d.c_str(),
           granted ? 1 : 0, verified ? 1 : 0, why.c_str());
    } else {
      logf("acl repair: FIXED %s checked=%d", d.c_str(), checked);
    }
  }
  if (detail) *detail = fails;
  return all;
}

bool verifyStoragePermissions(App &app, std::string *report) {
  bool all = true;
  std::string out;
  std::string target = app.targetUser.empty() ? getEnv("USERNAME") : app.targetUser;
  out += "target=" + target + "; ";
  for (const auto &d : storageDirsOf(app)) {
    if (d.empty()) continue;
    if (!dirExists(d)) {
      all = false;
      out += d + "=MISSING; ";
      continue;
    }
    std::string why;
    int checked = 0;
    bool ok = verifyUserCanModify(d, target, &why, &checked);
    if (!ok) {
      all = false;
      out += d + "=FAIL(" + why + "); ";
    } else {
      out += d + "=OK(" + std::to_string(checked) + " entries); ";
    }
  }
  if (report) *report = out;
  return all;
}

// ---------------------------------------------------------------- small helpers
long long lowSpaceThresholdBytes() {
  std::string env = getEnv("WEIWEISUB_LOW_SPACE_THRESHOLD_BYTES");
  if (!env.empty()) {
    long long v = std::atoll(env.c_str());
    if (v > 0) return v;
  }
  return kLowSpaceThresholdBytes;
}

static bool isAsciiAlpha(char c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}

// Reject drive root ("D:\") or UNC share root; keep normal subdirectories.
static bool isRootPath(const std::string &p) {
  if (p.size() == 3 && isAsciiAlpha(p[0]) && p[1] == ':' &&
      (p[2] == '\\' || p[2] == '/'))
    return true;
  if (p.size() == 1 && (p[0] == '\\' || p[0] == '/')) return true;
  if (p.size() >= 2 && p[0] == '\\' && p[1] == '\\') {
    // UNC root has exactly two components: \\server\share
    size_t a = p.find('\\', 2);
    if (a != std::string::npos && p.find('\\', a + 1) == std::string::npos)
      return true;
  }
  return false;
}

static std::string normalizeDirPath(const std::string &in, bool *ok,
                                    std::string *err) {
  *ok = false;
  std::string s = trim(in);
  if (s.empty()) {
    if (err) *err = "路径为空";
    return "";
  }
  bool abs = false;
  if (s.size() >= 3 && isAsciiAlpha(s[0]) && s[1] == ':' &&
      (s[2] == '\\' || s[2] == '/'))
    abs = true;
  if (s.size() >= 2 && s[0] == '\\' && s[1] == '\\') abs = true;
  if (!abs) {
    if (err) *err = "路径必须是绝对路径（例如 D:\\WeiweiSub\\models）";
    return "";
  }
  wchar_t buf[4096];
  DWORD n = GetFullPathNameW(w(s).c_str(), 4096, buf, nullptr);
  if (n == 0 || n >= 4096) {
    if (err) *err = "路径无效或过长：" + s;
    return "";
  }
  std::string out = u8(std::wstring(buf, n));
  while (out.size() > 3 && (out.back() == '\\' || out.back() == '/'))
    out.pop_back();
  if (out.size() == 2 && out[1] == ':') out += "\\";
  if (isRootPath(out)) {
    if (err)
      *err = "不能直接使用磁盘根目录，请选择子目录（例如 D:\\WeiweiSub\\models）";
    return "";
  }
  *ok = true;
  return out;
}

static bool sameOrInside(const std::string &child, const std::string &parent) {
  std::string c = lowerAscii(child), p = lowerAscii(parent);
  if (c.empty() || p.empty()) return false;
  if (c == p) return true;
  if (p.back() != '\\') p += '\\';
  return c.size() > p.size() && c.compare(0, p.size(), p) == 0;
}

static bool pathsOverlap(const std::string &a, const std::string &b) {
  if (a.empty() || b.empty()) return false;
  return sameOrInside(a, b) || sameOrInside(b, a);
}

static std::string driveKey(const std::string &p) {
  if (p.size() >= 2 && isAsciiAlpha(p[0]) && p[1] == ':')
    return upperAscii(p.substr(0, 2));
  if (p.size() >= 2 && p[0] == '\\' && p[1] == '\\') {
    size_t a = p.find('\\', 2);
    if (a == std::string::npos) return p;
    size_t b = p.find('\\', a + 1);
    if (b == std::string::npos) return lowerAscii(p);
    return lowerAscii(p.substr(0, b));
  }
  return "";
}

static std::string driveLabel(const std::string &p) {
  std::string k = driveKey(p);
  if (k.size() == 2 && k[1] == ':') return k;
  return "该磁盘";
}

static std::string fmtGB(long long bytes) {
  if (bytes < 0) bytes = 0;
  char b[48];
  std::snprintf(b, sizeof(b), "%.1f GB", bytes / 1073741824.0);
  return b;
}

static std::string existingAncestor(const std::string &path) {
  std::string p = path;
  for (int i = 0; i < 64; i++) {
    if (p.size() == 2 && isAsciiAlpha(p[0]) && p[1] == ':') p += "\\";
    if (dirExists(p)) return p;
    std::string parent = pathDir(p);
    if (parent.empty() || parent == p) break;
    p = parent;
  }
  return "";
}

// Test-only hook: WEIWEISUB_TEST_FREE_BYTES caps the reported free space (never
// inflates it) so low-space warnings / download & migration & output preflights
// can be exercised deterministically on a roomy test drive. Real users never set it.
static long long testFreeBytesOverride() {
  std::string v = getEnv("WEIWEISUB_TEST_FREE_BYTES");
  if (v.empty()) return -1;
  long long n = std::atoll(v.c_str());
  return n >= 0 ? n : -1;
}

bool getVolumeSpace(const std::string &path, long long *freeBytes,
                    long long *totalBytes) {
  if (freeBytes) *freeBytes = 0;
  if (totalBytes) *totalBytes = 0;
  std::string p = existingAncestor(path);
  if (p.empty()) return false;
  ULARGE_INTEGER avail{}, total{}, totalFree{};
  if (!GetDiskFreeSpaceExW(w(p).c_str(), &avail, &total, &totalFree))
    return false;
  long long f = static_cast<long long>(avail.QuadPart);
  long long ov = testFreeBytesOverride();
  if (ov >= 0 && ov < f) f = ov;
  if (freeBytes) *freeBytes = f;
  if (totalBytes) *totalBytes = static_cast<long long>(total.QuadPart);
  return true;
}

long long dirSizeBytes(const std::string &dir) {
  long long total = 0;
  if (dir.empty() || !dirExists(dir)) return 0;
  std::error_code ec;
  for (auto it = std::filesystem::recursive_directory_iterator(
           std::filesystem::path(w(dir)),
           std::filesystem::directory_options::skip_permission_denied, ec);
       !ec && it != std::filesystem::recursive_directory_iterator();
       it.increment(ec)) {
    if (it->is_regular_file(ec)) {
      auto sz = it->file_size(ec);
      if (!ec) total += static_cast<long long>(sz);
    }
  }
  return total;
}

static bool ensureWritableDirectory(const std::string &dir, std::string *err) {
  if (fileExists(dir)) {
    if (err) *err = "路径已存在同名文件，无法作为目录：" + dir;
    return false;
  }
  if (!ensureDir(dir)) {
    if (err) *err = "无法创建目录：" + dir;
    return false;
  }
  std::string probe =
      pathJoin(dir, ".weiwei-write-test-" + randomHex(4) + ".tmp");
  if (!writeFileBytes(probe, "ok")) {
    if (err) *err = "目录不可写：" + dir;
    return false;
  }
  removeFile(probe);
  return true;
}

std::string storageSuggestRoot() {
  wchar_t winDir[MAX_PATH] = {0};
  GetWindowsDirectoryW(winDir, MAX_PATH);
  char sysDrive = winDir[0] ? static_cast<char>(towupper(winDir[0])) : 'C';
  std::string bestDrive;
  unsigned long long bestFree = 0;
  wchar_t drives[512] = {0};
  DWORD n = GetLogicalDriveStringsW(511, drives);
  if (n > 0 && n < 511) {
    for (wchar_t *p = drives; *p; p += wcslen(p) + 1) {
      if (GetDriveTypeW(p) != DRIVE_FIXED) continue;
      char d = static_cast<char>(towupper(p[0]));
      if (d == sysDrive) continue;
      ULARGE_INTEGER avail{}, total{}, totalFree{};
      if (!GetDiskFreeSpaceExW(p, &avail, &total, &totalFree)) continue;
      if (avail.QuadPart > bestFree) {
        bestFree = avail.QuadPart;
        bestDrive = std::string(1, d) + ":";
      }
    }
  }
  if (bestDrive.empty()) {
    std::string sys = std::string(1, sysDrive) + ":";
    ULARGE_INTEGER avail{}, total{}, totalFree{};
    if (GetDiskFreeSpaceExW(w(sys + "\\").c_str(), &avail, &total, &totalFree))
      bestDrive = sys;
  }
  if (bestDrive.empty()) return "";
  return bestDrive + "\\WeiweiSub";
}

// ---------------------------------------------------------------- settings init/save
static void computeDefaults(App &app) {
  std::string local = getEnv("LOCALAPPDATA");
  if (local.empty()) {
    std::string prof = getEnv("USERPROFILE");
    local = pathJoin(prof, "AppData\\Local");
  }
  app.defaultDataDir = pathJoin(local, "WeiweiSub");
  app.defaultModelsDir = pathJoin(app.dataDir, "models");
  app.defaultMediaDir = pathJoin(app.dataDir, "media");
  std::string profile = getEnv("USERPROFILE");
  if (profile.empty()) profile = getEnv("HOMEDRIVE") + getEnv("HOMEPATH");
  app.defaultExportsDir = pathJoin(profile, "Documents\\WeiweiSub");
  app.defaultVideosDir = pathJoin(profile, "Videos\\WeiweiSub");
  app.settingsPath = pathJoin(app.dataDir, "settings.json");
}

// CLI flag (--x-dir VALUE or --x-dir=VALUE) > env.
static std::string cliOrEnv(const std::vector<std::string> &args,
                            const char *flag, const char *envName) {
  std::string v;
  std::string f = flag;
  for (size_t i = 0; i < args.size(); i++) {
    if (args[i] == f && i + 1 < args.size()) {
      v = args[i + 1];
    } else if (startsWith(args[i], f + "=")) {
      v = args[i].substr(f.size() + 1);
    }
  }
  if (v.empty()) v = getEnv(envName);
  return trim(v);
}

void initStorage(App &app, const std::vector<std::string> &args) {
  computeDefaults(app);

  std::string rawModels, rawMedia, rawExports, rawVideos;
  std::string text = readFileText(app.settingsPath);
  if (!text.empty()) {
    std::string perr;
    Json j = Json::parse(text, &perr);
    if (perr.empty() && j.isObject()) {
      rawModels = trim(j["modelsDir"].asString());
      rawMedia = trim(j["mediaDir"].asString());
      rawExports = trim(j["exportsDir"].asString());
      rawVideos = trim(j["videosDir"].asString());
    } else {
      logf("settings.json parse error (%s); using defaults", perr.c_str());
    }
  }

  struct Item {
    const char *flag;
    const char *env;
    std::string *raw;
    std::string *eff;
    std::string def;
    bool *locked;
  };
  app.modelsDirLocked = app.mediaDirLocked = app.exportsDirLocked =
      app.videosDirLocked = false;
  app.rawModelsDir = rawModels;
  app.rawMediaDir = rawMedia;
  app.rawExportsDir = rawExports;
  app.rawVideosDir = rawVideos;

  Item items[4] = {
      {"--models-dir", "WEIWEISUB_MODELS_DIR", &app.rawModelsDir, &app.modelsDir,
       app.defaultModelsDir, &app.modelsDirLocked},
      {"--media-dir", "WEIWEISUB_MEDIA_DIR", &app.rawMediaDir, &app.mediaDir,
       app.defaultMediaDir, &app.mediaDirLocked},
      {"--exports-dir", "WEIWEISUB_EXPORTS_DIR", &app.rawExportsDir,
       &app.exportsDir, app.defaultExportsDir, &app.exportsDirLocked},
      {"--videos-dir", "WEIWEISUB_VIDEOS_DIR", &app.rawVideosDir, &app.videosDir,
       app.defaultVideosDir, &app.videosDirLocked},
  };
  for (auto &it : items) {
    std::string ov = cliOrEnv(args, it.flag, it.env);
    if (!ov.empty()) {
      // env/CLI override: effective = override, locked = true; persisted raw stays
      // whatever settings.json had, so a test override is never written back.
      bool ok = false;
      std::string err;
      std::string n = normalizeDirPath(ov, &ok, &err);
      if (ok) {
        *it.eff = n;
      } else {
        // Fall back to best-effort raw value (e.g. root) so locked semantics hold.
        *it.eff = ov;
        logf("storage override %s invalid (%s); using raw value", it.flag,
             err.c_str());
      }
      *it.locked = true;
      continue;
    }
    std::string raw = *it.raw;
    if (raw.empty()) {
      *it.eff = it.def;
    } else {
      bool ok = false;
      std::string err;
      std::string n = normalizeDirPath(raw, &ok, &err);
      if (ok) {
        *it.eff = n;
        *it.raw = n;
      } else {
        logf("settings.json value for %s invalid (%s); using default", it.flag,
             err.c_str());
      }
    }
  }
  logf("storage: modelsDir=%s mediaDir=%s exportsDir=%s videosDir=%s",
       app.modelsDir.c_str(), app.mediaDir.c_str(), app.exportsDir.c_str(),
       app.videosDir.c_str());
  // Best-effort ACL self-heal on startup. If this fails (folder owned by
  // Administrators), GUI mode asks for elevation once (main.cpp) or the
  // installer's post-install repair handles it.
  if (!app.checkPermissionsOnly) {
    std::string aclDetail;
    if (!repairStoragePermissions(app, &aclDetail)) {
      logf("storage: permission repair needed: %s", aclDetail.c_str());
    }
  }
}

bool saveStorageSettings(App &app, std::string *err) {
  auto st = app.storageState();
  Json j = Json::object();
  j["modelsDir"] = st.rawModelsDir;
  j["mediaDir"] = st.rawMediaDir;
  j["exportsDir"] = st.rawExportsDir;
  j["videosDir"] = st.rawVideosDir;
  ensureDir(app.dataDir);
  std::string tmp = app.settingsPath + ".tmp";
  if (!writeFileText(tmp, j.dump() + "\n")) {
    if (err) *err = "无法写入临时设置文件：" + tmp;
    return false;
  }
  if (!MoveFileExW(w(tmp).c_str(), w(app.settingsPath).c_str(),
                   MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
    DWORD e = GetLastError();
    removeFile(tmp);
    if (err) *err = "无法保存设置文件（error " + std::to_string(e) + "）";
    return false;
  }
  logf("settings saved: raw models='%s' media='%s' exports='%s' videos='%s'",
       st.rawModelsDir.c_str(), st.rawMediaDir.c_str(), st.rawExportsDir.c_str(),
       st.rawVideosDir.c_str());
  return true;
}

// ---------------------------------------------------------------- status / GET
static bool hasBusyJobs(App &app) {
  {
    std::lock_guard<std::mutex> lk(app.jobsMu);
    for (const auto &kv : app.jobs) {
      auto st = static_cast<JobState>(kv.second->state.load());
      if (st == JobState::Running || st == JobState::Queued) return true;
    }
  }
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    for (const auto &kv : app.downloads) {
      if (kv.second.state == "downloading" || kv.second.state == "verifying")
        return true;
    }
  }
  return false;
}

std::string storageLowSpaceMessage(const std::string &target,
                                   const std::string &path, long long free) {
  std::string label;
  std::string hint;
  if (target == "modelsDir") {
    label = "模型目录";
    hint = "下载/迁移大模型前建议改到其他磁盘。";
  } else if (target == "mediaDir") {
    label = "录音目录";
    hint = "建议改到其他磁盘。";
  } else if (target == "exportsDir") {
    label = "导出目录";
    hint = "建议改到其他磁盘。";
  } else {
    label = "视频目录";
    hint = "建议改到其他磁盘。";
  }
  return label + "所在磁盘（" + driveLabel(path) + "）可用空间仅 " +
         fmtGB(free) + "，" + hint;
}

static Json makeWarning(const std::string &target, const std::string &path,
                        long long free) {
  Json w = Json::object();
  w["code"] = "low_space";
  w["target"] = target;
  w["path"] = path;
  w["freeBytes"] = free;
  w["message"] = storageLowSpaceMessage(target, path, free);
  return w;
}

Json buildStorageInfo(App &app) {
  auto st = app.storageState();
  Json s = Json::object();
  s["dataDir"] = app.dataDir;
  s["dataDirDefault"] = app.defaultDataDir;

  struct T {
    const char *key;
    std::string dir;
    std::string def;
    bool locked;
  };
  T ts[4] = {
      {"modelsDir", st.modelsDir, app.defaultModelsDir, st.modelsLocked},
      {"mediaDir", st.mediaDir, app.defaultMediaDir, st.mediaLocked},
      {"exportsDir", st.exportsDir, app.defaultExportsDir, st.exportsLocked},
      {"videosDir", st.videosDir, app.defaultVideosDir, st.videosLocked},
  };
  for (const auto &t : ts) {
    s[t.key] = t.dir;
    s[std::string(t.key) + "Default"] = t.def;
    s[std::string(t.key) + "Custom"] = lowerAscii(t.dir) != lowerAscii(t.def);
  }
  Json locked = Json::object();
  for (const auto &t : ts) locked[t.key] = t.locked;
  s["locked"] = locked;

  Json freeB = Json::object();
  Json totalB = Json::object();
  long long dataFree = 0, dataTotal = 0;
  getVolumeSpace(app.dataDir, &dataFree, &dataTotal);
  freeB["dataDir"] = dataFree;
  totalB["dataDir"] = dataTotal;
  long long tfree[4] = {0, 0, 0, 0};
  long long ttotal[4] = {0, 0, 0, 0};
  for (int i = 0; i < 4; i++) {
    getVolumeSpace(ts[i].dir, &tfree[i], &ttotal[i]);
    freeB[ts[i].key] = tfree[i];
    totalB[ts[i].key] = ttotal[i];
  }
  s["freeBytes"] = freeB;
  s["totalBytes"] = totalB;

  Json usage = Json::object();
  usage["models"] = dirSizeBytes(st.modelsDir);
  usage["media"] = dirSizeBytes(st.mediaDir);
  usage["exports"] = dirSizeBytes(st.exportsDir);
  usage["videos"] = dirSizeBytes(st.videosDir);
  s["usageBytes"] = usage;

  long long threshold = lowSpaceThresholdBytes();
  s["lowSpaceThresholdBytes"] = threshold;
  Json warnings = Json::array();
  for (int i = 0; i < 4; i++) {
    if (ttotal[i] > 0 && tfree[i] < threshold) {
      warnings.push(makeWarning(ts[i].key, ts[i].dir, tfree[i]));
    }
  }
  s["warnings"] = warnings;

  Json sug = Json::object();
  std::string root = storageSuggestRoot();
  sug["root"] = root;
  sug["modelsDir"] = root.empty() ? "" : (root + "\\models");
  sug["mediaDir"] = root.empty() ? "" : (root + "\\recordings");
  sug["exportsDir"] = root.empty() ? "" : (root + "\\exports");
  sug["videosDir"] = root.empty() ? "" : (root + "\\videos");
  s["suggested"] = sug;
  s["canMigrate"] = !hasBusyJobs(app);
  return s;
}

Json settingsJson(App &app) {
  Json root = Json::object();
  root["ok"] = true;
  root["storage"] = buildStorageInfo(app);
  Json defaults = Json::object();
  defaults["modelsDir"] = app.defaultModelsDir;
  defaults["mediaDir"] = app.defaultMediaDir;
  defaults["exportsDir"] = app.defaultExportsDir;
  defaults["videosDir"] = app.defaultVideosDir;
  root["defaults"] = defaults;
  return root;
}

// ---------------------------------------------------------------- migration
static std::string uniqueChildName(const std::string &dir,
                                   const std::string &name) {
  if (!fileExists(pathJoin(dir, name)) && !dirExists(pathJoin(dir, name)))
    return name;
  std::string base = name, ext;
  size_t dot = name.find_last_of('.');
  if (dot != std::string::npos && dot > 0) {
    base = name.substr(0, dot);
    ext = name.substr(dot);
  }
  for (int i = 2; i < 10000; i++) {
    std::string cand = base + " (" + std::to_string(i) + ")" + ext;
    if (!fileExists(pathJoin(dir, cand)) && !dirExists(pathJoin(dir, cand)))
      return cand;
  }
  return name + " (" + randomHex(2) + ")";
}

// Move one file into dstDir with conflict-safe naming; creates dstDir.
static bool moveOneFile(const std::string &src, const std::string &dstDir,
                        const std::string &name, long long *movedBytes,
                        std::string *err) {
  if (!ensureDir(dstDir)) {
    if (err) *err = "无法创建目标目录：" + dstDir;
    return false;
  }
  std::string finalName = uniqueChildName(dstDir, name);
  std::string dst = pathJoin(dstDir, finalName);
  long long sz = std::max(0LL, fileSize(src));
  bool ok = false;
  if (driveKey(src) == driveKey(dst) && !driveKey(src).empty()) {
    ok = MoveFileExW(w(src).c_str(), w(dst).c_str(), MOVEFILE_REPLACE_EXISTING) != 0;
  }
  if (!ok) {
    if (CopyFileW(w(src).c_str(), w(dst).c_str(), TRUE)) {
      if (!DeleteFileW(w(src).c_str())) {
        if (err) *err = "已复制但无法删除源文件：" + src;
        return false;
      }
      ok = true;
    }
  }
  if (!ok) {
    if (err)
      *err = "移动文件失败：" + src + " -> " + dst + " (error " +
             std::to_string(GetLastError()) + ")";
    return false;
  }
  if (movedBytes) *movedBytes += sz;
  return true;
}

// Recursively move all regular files from srcDir into dstDir (relative paths
// preserved; conflicts renamed "name (2).ext"). Old empty directories remain.
static bool moveFileTree(const std::string &srcDir, const std::string &dstDir,
                         const std::string &relBase, int *count,
                         long long *movedBytes, std::string *err) {
  auto entries = listDir(srcDir);
  for (const auto &name : entries) {
    std::string sp = pathJoin(srcDir, name);
    std::string rel = relBase.empty() ? name : (relBase + "\\" + name);
    if (dirExists(sp)) {
      if (!moveFileTree(sp, dstDir, rel, count, movedBytes, err)) return false;
    } else if (fileExists(sp)) {
      std::string ddir = pathDir(pathJoin(dstDir, rel));
      if (!moveOneFile(sp, ddir, pathName(rel), movedBytes, err)) return false;
      if (count) (*count)++;
    }
  }
  return true;
}

// Move every top-level entry of oldDir into newDir (models): whole dirs are
// renamed when possible, merged with conflict-safe names when the target
// already has an entry with the same name. Count = top-level entries processed.
static bool migrateModelsDir(const std::string &oldDir, const std::string &newDir,
                             int *count, long long *movedBytes,
                             std::string *err) {
  *count = 0;
  if (!dirExists(oldDir)) return true;
  if (!ensureDir(newDir)) {
    if (err) *err = "无法创建目标模型目录：" + newDir;
    return false;
  }
  auto entries = listDir(oldDir);
  for (const auto &name : entries) {
    std::string sp = pathJoin(oldDir, name);
    std::string dp = pathJoin(newDir, name);
    if (fileExists(sp)) {
      long long sz = std::max(0LL, fileSize(sp));
      if (!moveOneFile(sp, newDir, name, nullptr, err)) return false;
      *movedBytes += sz;
      (*count)++;
      continue;
    }
    if (!dirExists(sp)) continue;
    long long sz = dirSizeBytes(sp);
    bool done = false;
    if (!dirExists(dp) && !fileExists(dp)) {
      // Fast path: rename whole entry (works on the same volume).
      if (driveKey(sp) == driveKey(dp) && !driveKey(sp).empty() &&
          MoveFileExW(w(sp).c_str(), w(dp).c_str(), 0)) {
        done = true;
      }
      if (!done) {
        if (!moveFileTree(sp, dp, "", nullptr, nullptr, err)) return false;
        removeDirRecursive(sp);
        done = true;
      }
    } else if (dirExists(dp)) {
      // Merge into existing target dir; conflicts get "(2)" etc.
      if (!moveFileTree(sp, dp, "", nullptr, nullptr, err)) return false;
      removeDirRecursive(sp);
      done = true;
    } else {
      // Target path is a file: conflict-safe rename of the incoming entry by
      // moving its contents into a fresh directory.
      std::string alt = uniqueChildName(newDir, name);
      std::string adp = pathJoin(newDir, alt);
      if (!moveFileTree(sp, adp, "", nullptr, nullptr, err)) return false;
      removeDirRecursive(sp);
      done = true;
    }
    if (done) {
      *movedBytes += sz;
      (*count)++;
    }
  }
  return true;
}

// ---------------------------------------------------------------- POST /api/settings/storage
static HttpResponse storageErr(int status, const std::string &message,
                               const std::string &code, const Json &details) {
  Json j = Json::object();
  j["ok"] = false;
  j["error"] = message;
  if (!code.empty()) j["code"] = code;
  if (!details.isNull()) j["details"] = details;
  HttpResponse r;
  r.status = status;
  r.contentType = "application/json; charset=utf-8";
  r.body = j.dump();
  return r;
}

HttpResponse updateStorageSettings(App &app, const Json &body) {
  if (!body.isObject())
    return jsonError(400, "请求体必须是 JSON 对象", "bad_json");

  auto st = app.storageState();
  const char *keys[4] = {"modelsDir", "mediaDir", "exportsDir", "videosDir"};
  std::string cur[4] = {st.modelsDir, st.mediaDir, st.exportsDir, st.videosDir};
  std::string def[4] = {app.defaultModelsDir, app.defaultMediaDir,
                        app.defaultExportsDir, app.defaultVideosDir};
  bool locked[4] = {st.modelsLocked, st.mediaLocked, st.exportsLocked,
                    st.videosLocked};
  std::string neu[4] = {cur[0], cur[1], cur[2], cur[3]};
  bool submitted[4] = {false, false, false, false};
  bool resetDefault[4] = {false, false, false, false};
  bool anyChange = false;
  bool anySubmit = false;

  for (int k = 0; k < 4; k++) {
    if (!body.contains(keys[k])) continue;
    anySubmit = true;
    submitted[k] = true;
    const Json &v = body[keys[k]];
    if (!v.isString())
      return jsonError(400, std::string(keys[k]) + " 必须是字符串", "bad_path");
    std::string raw = trim(v.asString());
    if (raw.empty()) {
      neu[k] = def[k];
      resetDefault[k] = true;
    } else {
      bool ok = false;
      std::string err;
      std::string n = normalizeDirPath(raw, &ok, &err);
      if (!ok) return jsonError(400, err, "bad_path");
      neu[k] = n;
    }
    if (lowerAscii(neu[k]) != lowerAscii(cur[k])) {
      anyChange = true;
      if (locked[k])
        return jsonError(400,
                         "该存储位置已被启动参数或环境变量锁定，无法修改：" +
                             std::string(keys[k]),
                         "locked");
    }
  }

  // migrate flags: {models, exports, videos}; media is never migrated.
  bool migModels = false, migExports = false, migVideos = false;
  if (body.contains("migrate") && body["migrate"].isObject()) {
    const Json &m = body["migrate"];
    migModels = m["models"].asBool(false);
    migExports = m["exports"].asBool(false);
    migVideos = m["videos"].asBool(false);
  }
  bool anyMigrateReq = migModels || migExports || migVideos;

  // Any path change / migration request requires an idle app.
  if ((anyChange || anyMigrateReq) && hasBusyJobs(app))
    return jsonError(409,
                     "当前有任务正在运行，请等待完成或取消后再更改存储位置",
                     "busy");

  // ---- validate the final target set ----
  for (int k = 0; k < 4; k++) {
    bool changed = lowerAscii(neu[k]) != lowerAscii(cur[k]);
    if (!changed) continue;
    bool isDefault = lowerAscii(neu[k]) == lowerAscii(def[k]);
    if (fileExists(neu[k]))
      return jsonError(400,
                       "路径已存在同名文件，无法作为目录：" + neu[k], "is_file");
    if (sameOrInside(neu[k], app.exeDir))
      return jsonError(400,
                       "不能选择安装目录或其子目录：" + neu[k], "inside_install");
    if (sameOrInside(app.dataDir, neu[k]))
      return jsonError(400,
                       "不能使用应用数据目录或其上级目录：" + neu[k],
                       "inside_data");
    std::string werr;
    bool wr = ensureWritableDirectory(neu[k], &werr);
    if (!wr && !isDefault) {
      return jsonError(400,
                       werr.empty() ? ("目录不可写：" + neu[k]) : werr,
                       "not_writable");
    }
    if (!wr) {
      // Resetting to a default path must always be possible (dirs are created
      // on first use); a locked-down default volume is not an error here.
      logf("storage: default dir not writable yet (%s): %s", neu[k].c_str(),
           werr.c_str());
    }
  }
  for (int i = 0; i < 4; i++) {
    for (int j = i + 1; j < 4; j++) {
      if (pathsOverlap(neu[i], neu[j]))
        return jsonError(400,
                         "存储目录不能相互重叠（" + std::string(keys[i]) + " 与 " +
                             std::string(keys[j]) + "）",
                         "overlap");
    }
  }
  // New directories must not overlap the old/source directories of other items
  // (prevents moving into a directory that is about to be drained / mixed).
  for (int k = 0; k < 4; k++) {
    if (lowerAscii(neu[k]) == lowerAscii(cur[k])) continue;
    if (pathsOverlap(neu[k], cur[k]))
      return jsonError(400,
                       "新目录不能与当前目录相同或相互包含：" +
                           std::string(keys[k]),
                       "migrate_overlap");
    for (int j = 0; j < 4; j++) {
      if (j == k) continue;
      if (lowerAscii(cur[j]) == lowerAscii(neu[j])) continue;  // not a source
      if (pathsOverlap(neu[k], cur[j]))
        return jsonError(400,
                         "目标目录与其它存储项的当前目录重叠，请先迁移或调整：" +
                             std::string(keys[k]) + " ↔ " + std::string(keys[j]),
                         "migrate_overlap");
    }
  }

  // ---- migration plan & space preflight ----
  bool doModels = migModels && lowerAscii(neu[0]) != lowerAscii(cur[0]);
  bool doExports = migExports && lowerAscii(neu[2]) != lowerAscii(cur[2]);
  bool doVideos = migVideos && lowerAscii(neu[3]) != lowerAscii(cur[3]);
  struct MigTarget {
    int k;
    bool on;
  };
  MigTarget mts[3] = {{0, doModels}, {2, doExports}, {3, doVideos}};
  struct DriveNeed {
    long long needed = 0;
    std::string targetKey;
    std::string targetDir;
    std::string targetPath;
  };
  std::map<std::string, DriveNeed> needs;
  for (const auto &mt : mts) {
    if (!mt.on) continue;
    int k = mt.k;
    long long srcBytes = dirSizeBytes(cur[k]);
    std::string drv = driveKey(neu[k]);
    DriveNeed &dn = needs[drv];
    dn.needed += srcBytes + kMigrationMarginBytes;
    if (dn.targetKey.empty()) {
      dn.targetKey = keys[k];
      dn.targetDir = neu[k];
      dn.targetPath = cur[k];
    }
  }
  for (auto &kv : needs) {
    DriveNeed &dn = kv.second;
    long long freeB = 0, totalB = 0;
    getVolumeSpace(dn.targetDir, &freeB, &totalB);
    if (totalB > 0 && freeB < dn.needed) {
      Json d = Json::object();
      d["neededBytes"] = dn.needed;
      d["freeBytes"] = freeB;
      d["target"] = dn.targetKey;
      return storageErr(
          409,
          "目标磁盘（" + driveLabel(dn.targetDir) + "）可用空间不足：迁移需要约 " +
              fmtGB(dn.needed) + "，可用 " + fmtGB(freeB) +
              "。请先释放空间或选择其他磁盘。",
          "insufficient_space", d);
    }
  }

  // ---- perform migrations (only after all validation passed) ----
  int cntModels = 0, cntExports = 0, cntVideos = 0;
  long long movedBytes = 0;
  auto migrateFail = [&](const std::string &detail) -> HttpResponse {
    Json d = Json::object();
    Json mig = Json::object();
    mig["models"] = cntModels;
    mig["exports"] = cntExports;
    mig["videos"] = cntVideos;
    mig["movedBytes"] = movedBytes;
    d["migrated"] = mig;
    logf("storage migration failed: %s (partial: models=%d exports=%d videos=%d bytes=%lld)",
         detail.c_str(), cntModels, cntExports, cntVideos, movedBytes);
    return storageErr(
        500,
        "迁移失败：" + detail + "（部分文件可能已移动，存储设置未更改）",
        "migrate_failed", d);
  };
  std::string merr;
  if (doModels) {
    if (!migrateModelsDir(cur[0], neu[0], &cntModels, &movedBytes, &merr))
      return migrateFail(merr.empty() ? "模型迁移失败" : merr);
  }
  if (doExports) {
    long long b0 = movedBytes;
    if (!moveFileTree(cur[2], neu[2], "", &cntExports, &movedBytes, &merr))
      return migrateFail(merr.empty() ? "导出文件迁移失败" : merr);
    (void)b0;
  }
  if (doVideos) {
    if (!moveFileTree(cur[3], neu[3], "", &cntVideos, &movedBytes, &merr))
      return migrateFail(merr.empty() ? "视频文件迁移失败" : merr);
  }

  // ---- switch in-memory settings, persist, reload models ----
  App::StorageState ns = st;
  ns.modelsDir = neu[0];
  ns.mediaDir = neu[1];
  ns.exportsDir = neu[2];
  ns.videosDir = neu[3];
  std::string *raws[4] = {&ns.rawModelsDir, &ns.rawMediaDir, &ns.rawExportsDir,
                          &ns.rawVideosDir};
  for (int k = 0; k < 4; k++) {
    if (!submitted[k]) continue;
    if (locked[k]) continue;  // locked keys never persist an override
    if (resetDefault[k] || lowerAscii(neu[k]) == lowerAscii(def[k]))
      *raws[k] = "";
    else
      *raws[k] = neu[k];
  }
  App::StorageState old = st;
  app.setStorageState(ns);
  std::string serr;
  if (!saveStorageSettings(app, &serr)) {
    app.setStorageState(old);
    return storageErr(500, "保存存储设置失败：" + serr, "save_failed", Json());
  }
  // Reload models, and make sure newly created/migrated folders are deletable
  // by the current user (new dirs may inherit a write-only ACL from the drive root).
  loadModels(app);
  std::string aclDetail;
  if (!repairStoragePermissions(app, &aclDetail)) {
    logf("storage: post-update permission repair needed: %s", aclDetail.c_str());
  }

  Json res = Json::object();
  res["ok"] = true;
  res["storage"] = buildStorageInfo(app);
  Json mig = Json::object();
  mig["models"] = cntModels;
  mig["exports"] = cntExports;
  mig["videos"] = cntVideos;
  mig["movedBytes"] = movedBytes;
  res["migrated"] = mig;
  res["message"] = anyChange ? "存储位置已更新" : "存储位置未变化";
  logf("storage updated: models=%s exports=%s videos=%s media=%s (migrated models=%d exports=%d videos=%d bytes=%lld)",
       app.modelsDir.c_str(), app.exportsDir.c_str(), app.videosDir.c_str(),
       app.mediaDir.c_str(), cntModels, cntExports, cntVideos, movedBytes);
  return jsonOk(res);
}

// ---------------------------------------------------------------- folder picker
static std::atomic<bool> g_folderPickerBusy{false};

bool pickFolderDialog(App &app, const std::string &title,
                      const std::string &startPath, std::string &outPath,
                      bool *cancelled, std::string *err, bool *busy) {
  outPath.clear();
  if (cancelled) *cancelled = false;
  if (busy) *busy = false;
  bool expected = false;
  if (!g_folderPickerBusy.compare_exchange_strong(expected, true)) {
    if (busy) *busy = true;
    return false;
  }
  struct BusyGuard {
    ~BusyGuard() { g_folderPickerBusy.store(false); }
  } guard;

  HRESULT hrInit = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
  bool didInit = SUCCEEDED(hrInit);
  bool ok = false;

  IFileOpenDialog *dlg = nullptr;
  HRESULT hr = CoCreateInstance(CLSID_FileOpenDialog, nullptr,
                                CLSCTX_INPROC_SERVER, IID_IFileOpenDialog,
                                reinterpret_cast<void **>(&dlg));
  if (SUCCEEDED(hr) && dlg) {
    DWORD opts = 0;
    dlg->GetOptions(&opts);
    dlg->SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM |
                    FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR);
    if (!title.empty()) dlg->SetTitle(w(title).c_str());
    if (!startPath.empty()) {
      std::string sp = startPath;
      bool sok = false;
      std::string serr;
      std::string n = normalizeDirPath(startPath, &sok, &serr);
      if (sok) sp = n;
      if (dirExists(sp)) {
        IShellItem *folder = nullptr;
        if (SUCCEEDED(SHCreateItemFromParsingName(
                w(sp).c_str(), nullptr, IID_IShellItem,
                reinterpret_cast<void **>(&folder))) &&
            folder) {
          dlg->SetFolder(folder);
          dlg->SetDefaultFolder(folder);
          folder->Release();
        }
      }
    }
    hr = dlg->Show(static_cast<HWND>(app.hwnd));
    if (SUCCEEDED(hr)) {
      IShellItem *item = nullptr;
      if (SUCCEEDED(dlg->GetResult(&item)) && item) {
        PWSTR p = nullptr;
        if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &p)) && p) {
          outPath = u8(p);
          CoTaskMemFree(p);
        }
        item->Release();
      }
      if (!outPath.empty()) ok = true;
      else if (err) *err = "未能获取所选文件夹路径";
    } else if (hr == HRESULT_FROM_WIN32(ERROR_CANCELLED)) {
      if (cancelled) *cancelled = true;
    } else {
      if (err)
        *err = "无法打开文件夹选择器 (HRESULT 0x" +
               std::to_string(static_cast<unsigned long>(hr)) + ")";
    }
    dlg->Release();
  } else {
    if (err) *err = "无法创建文件夹选择器 (HRESULT 0x" +
                    std::to_string(static_cast<unsigned long>(hr)) + ")";
  }
  if (didInit) CoUninitialize();
  if (ok && !outPath.empty()) {
    bool nok = false;
    std::string nerr;
    std::string n = normalizeDirPath(outPath, &nok, &nerr);
    if (nok) outPath = n;
  }
  return ok;
}

// ---------------------------------------------------------------- preflight checks
bool preflightModelDownload(App &app, long long modelBytes,
                            HttpResponse *errResp) {
  auto st = app.storageState();
  std::string dir = st.modelsDir;
  if (fileExists(dir)) {
    *errResp = jsonError(500, "模型目录路径被同名文件占用，无法下载：" + dir,
                         "models_dir_unwritable");
    return false;
  }
  std::string werr;
  if (!ensureWritableDirectory(dir, &werr)) {
    *errResp = jsonError(500,
                         "模型目录不可写：" + (werr.empty() ? dir : werr) +
                             "。请到「设置 → 存储与路径」更改模型位置后重试。",
                         "models_dir_unwritable");
    return false;
  }
  long long freeB = 0, totalB = 0;
  if (getVolumeSpace(dir, &freeB, &totalB) && totalB > 0) {
    long long needed = std::max(0LL, modelBytes) + kDownloadMarginBytes;
    if (freeB < needed) {
      Json j = Json::object();
      j["ok"] = false;
      j["error"] = "模型目录所在磁盘（" + driveLabel(dir) + "）可用空间不足：需要约 " +
                   fmtGB(needed) + "，可用 " + fmtGB(freeB) +
                   "。请到「设置 → 存储与路径」更改模型位置后重试。";
      j["code"] = "insufficient_space";
      Json d = Json::object();
      d["neededBytes"] = needed;
      d["freeBytes"] = freeB;
      j["details"] = d;
      HttpResponse r;
      r.status = 409;
      r.contentType = "application/json; charset=utf-8";
      r.body = j.dump();
      *errResp = r;
      return false;
    }
  }
  return true;
}

bool preflightOutputDir(App &app, const std::string &dir,
                        const std::string &target, const std::string &label,
                        HttpResponse *errResp) {
  if (fileExists(dir)) {
    *errResp = jsonError(500, label + "路径被同名文件占用，无法写入：" + dir,
                         "dir_unwritable");
    return false;
  }
  std::string werr;
  if (!ensureWritableDirectory(dir, &werr)) {
    *errResp = jsonError(500,
                         label + "不可写：" + (werr.empty() ? dir : werr) +
                             "。请到「设置 → 存储与路径」更改位置后重试。",
                         "dir_unwritable");
    return false;
  }
  long long freeB = 0, totalB = 0;
  if (getVolumeSpace(dir, &freeB, &totalB) && totalB > 0 &&
      freeB < kWriteLowSpaceBytes) {
    Json j = Json::object();
    j["ok"] = false;
    j["error"] = label + "所在磁盘（" + driveLabel(dir) + "）可用空间不足（可用 " +
                 fmtGB(freeB) +
                 "，至少需要 0.1 GB），无法写入。请到「设置 → 存储与路径」更改位置或释放磁盘空间。";
    j["code"] = "insufficient_space";
    Json d = Json::object();
    d["neededBytes"] = kWriteLowSpaceBytes;
    d["freeBytes"] = freeB;
    d["target"] = target;
    j["details"] = d;
    HttpResponse r;
    r.status = 409;
    r.contentType = "application/json; charset=utf-8";
    r.body = j.dump();
    *errResp = r;
    return false;
  }
  return true;
}

}  // namespace ww
