// WeiweiSub model registry, model status, ASR model downloads (WinHTTP + SHA-256).
#include "app.hpp"

#include <bcrypt.h>
#include <winhttp.h>

#include <algorithm>
#include <atomic>
#include <thread>

namespace ww {

// ---------------------------------------------------------------- helpers
static std::string jstr(const Json &j, std::initializer_list<const char *> keys,
                        const std::string &def = "") {
  for (const char *k : keys) {
    if (j.contains(k)) {
      const Json &v = j[k];
      if (v.isString() && !v.asString().empty()) return v.asString();
      if (v.isNumber()) return v.asString();
    }
  }
  return def;
}

static long long jint(const Json &j, std::initializer_list<const char *> keys,
                      long long def = 0) {
  for (const char *k : keys) {
    if (j.contains(k) && j[k].isNumber()) return j[k].asInt(def);
  }
  return def;
}

static bool jbool(const Json &j, std::initializer_list<const char *> keys,
                  bool def = false) {
  for (const char *k : keys) {
    if (j.contains(k) && j[k].isBool()) return j[k].asBool();
  }
  return def;
}

static std::vector<std::string> jstrarr(const Json &j,
                                        std::initializer_list<const char *> keys) {
  for (const char *k : keys) {
    if (j.contains(k) && j[k].isArray()) {
      std::vector<std::string> out;
      for (const auto &v : j[k].items())
        if (v.isString()) out.push_back(v.asString());
      return out;
    }
  }
  return {};
}

static std::string fmtSize(long long b) {
  if (b < 0) b = 0;
  char buf[64];
  if (b >= 1024LL * 1024 * 1024)
    std::snprintf(buf, sizeof(buf), "%.2f GB", b / 1073741824.0);
  else if (b >= 1024LL * 1024)
    std::snprintf(buf, sizeof(buf), "%.1f MB", b / 1048576.0);
  else if (b >= 1024)
    std::snprintf(buf, sizeof(buf), "%.0f KB", b / 1024.0);
  else
    std::snprintf(buf, sizeof(buf), "%lld B", b);
  return buf;
}

// dirSizeBytes() lives in storage.cpp (shared with settings/usage reporting).

// ---------------------------------------------------------------- registry
static const char *HF_MIRROR = "https://hf-mirror.com";
static const char *HF_ORIGIN = "https://huggingface.co";

static std::string baseUrlJoin(const std::string &base, const std::string &repo,
                               const std::string &file) {
  if (startsWith(file, "http://") || startsWith(file, "https://")) return file;
  std::string r = repo;
  while (!r.empty() && r.back() == '/') r.pop_back();
  std::string f = file;
  while (!f.empty() && f.front() == '/') f.erase(f.begin());
  if (startsWith(r, "http://") || startsWith(r, "https://")) {
    if (r.find("/resolve/") != std::string::npos) return r + "/" + f;
    return r + "/resolve/main/" + f;
  }
  std::string b = base;
  while (!b.empty() && b.back() == '/') b.pop_back();
  if (r.empty()) return b + "/" + f;
  if (r.find("/resolve/") != std::string::npos) return b + "/" + r + "/" + f;
  return b + "/" + r + "/resolve/main/" + f;
}

static void dedupeUrls(std::vector<std::string> &urls) {
  std::vector<std::string> out;
  for (auto &u : urls) {
    if (u.empty()) continue;
    if (std::find(out.begin(), out.end(), u) == out.end()) out.push_back(u);
  }
  urls = out;
}

static std::vector<ModelDef> builtinModels(const std::vector<std::string> &bases) {
  std::vector<ModelDef> out;
  auto mk = [&](const std::string &id, const std::string &name,
                const std::string &subtitle, const std::string &desc,
                const std::vector<std::string> &langs,
                const std::vector<std::string> &tags, long long size,
                int order, bool def, const std::string &repo,
                const std::vector<std::pair<std::string, long long>> &files) {
    ModelDef m;
    m.id = id;
    m.name = name;
    m.subtitle = subtitle;
    m.description = desc;
    m.languages = langs;
    m.tags = tags;
    m.sizeBytes = size;
    m.order = order;
    m.isDefault = def;
    m.source = std::string(HF_MIRROR) + "/" + repo;
    for (const auto &f : files) {
      ModelFile mf;
      mf.name = pathName(f.first);
      mf.path = f.first;
      mf.sizeBytes = f.second;
      for (const auto &b : bases)
        mf.urls.push_back(baseUrlJoin(b, repo, f.first));
      dedupeUrls(mf.urls);
      m.files.push_back(mf);
    }
    out.push_back(m);
  };
  mk("sensevoice", "SenseVoice Small", "主模型 · 中英日韩粤",
     "多语种识别，速度快、准确率高，适合大多数视频。",
     {"zh", "en", "ja", "ko", "yue"}, {"主模型", "推荐"}, 239549735LL, 1, true,
     "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17",
     {{"model.int8.onnx", 239233841LL}, {"tokens.txt", 315894LL}});
  mk("paraformer", "Paraformer 中文", "中文/英文 · 高准确率",
     "中文识别准确，适合纯中文口播、访谈与课程。", {"zh", "en"},
     {"中文", "高准确率"}, 227430000LL, 2, false,
     "csukuangfj/sherpa-onnx-paraformer-zh-2024-03-09",
     {{"model.int8.onnx", 227330205LL}, {"tokens.txt", 0LL}});
  mk("whisper-base", "Whisper Base", "多语种 · 通用",
     "多语种识别，适合中英混合与外语内容。", {"zh", "en", "ja", "ko", "yue"},
     {"多语种"}, 160609290LL, 3, false, "csukuangfj/sherpa-onnx-whisper-base",
     {{"base-encoder.int8.onnx", 29120534LL},
      {"base-decoder.int8.onnx", 130672026LL},
      {"base-tokens.txt", 816730LL}});
  std::sort(out.begin(), out.end(),
            [](const ModelDef &a, const ModelDef &b) { return a.order < b.order; });
  return out;
}

static std::vector<ModelDef> parseRegistry(const Json &root,
                                           std::vector<std::string> bases) {
  std::vector<ModelDef> out;
  std::vector<std::string> topBases = jstrarr(
      root, {"baseUrls", "base_urls", "sources", "mirrors", "downloadBases", "bases"});
  if (!topBases.empty()) bases = topBases;
  if (bases.empty()) bases = {HF_MIRROR, HF_ORIGIN};

  Json arr = Json::array();
  if (root.isArray()) arr = root;
  else if (root.contains("models") && root["models"].isArray()) arr = root["models"];
  else if (root.contains("asr") && root["asr"].isArray()) arr = root["asr"];
  int idx = 0;
  for (const auto &m : arr.items()) {
    if (!m.isObject()) continue;
    ModelDef md;
    md.id = jstr(m, {"id", "modelId", "model_id", "key"});
    if (md.id.empty()) continue;
    md.name = jstr(m, {"name", "title", "displayName"}, md.id);
    md.subtitle = jstr(m, {"subtitle", "tagline", "short"});
    md.description = jstr(m, {"description", "desc"});
    md.kind = jstr(m, {"kind", "type"}, "asr");
    md.languages = jstrarr(m, {"languages", "langs", "language"});
    md.tags = jstrarr(m, {"tags", "badges"});
    md.sizeBytes = jint(m, {"sizeBytes", "size_bytes", "size", "totalBytes"}, 0);
    md.order = static_cast<int>(jint(m, {"order", "sort", "priority"}, idx + 1));
    md.isDefault = jbool(m, {"default", "isDefault", "recommended"}, idx == 0);
    std::string repo = jstr(m, {"repo", "repoId", "repo_id", "repository",
                                "hfRepo", "modelRepo", "repoPath"});
    md.source = jstr(m, {"source", "page", "homepage", "url"});
    if (md.source.empty() && !repo.empty())
      md.source = std::string(HF_MIRROR) + "/" + repo;
    std::vector<std::string> mb = jstrarr(m, {"baseUrls", "base_urls", "sources", "mirrors"});
    if (!mb.empty()) bases = mb;
    std::vector<std::string> mb2 = jstrarr(m, {"urls"});  // plain URL list fallback
    auto addFile = [&](const std::string &localName, const std::string &urlPath,
                       long long size, const std::string &sha,
                       std::vector<std::string> explicitUrls) {
      if (localName.empty()) return;
      ModelFile f;
      f.name = localName;
      f.path = urlPath.empty() ? localName : urlPath;
      f.sizeBytes = size;
      f.sha256 = sha;
      if (!explicitUrls.empty()) {
        for (auto &u : explicitUrls) {
          if (startsWith(u, "http://") || startsWith(u, "https://"))
            f.urls.push_back(u);
          else
            f.urls.push_back(baseUrlJoin(bases[0], repo, u));
        }
      } else if (!repo.empty()) {
        for (const auto &b : bases)
          f.urls.push_back(baseUrlJoin(b, repo, f.path));
      }
      dedupeUrls(f.urls);
      md.files.push_back(f);
    };

    if (m.contains("files") && m["files"].isArray()) {
      for (const auto &f : m["files"].items()) {
        if (f.isString()) {
          std::string s = f.asString();
          std::string name = startsWith(s, "http") ? pathName(s.substr(0, s.find('?'))) : pathName(s);
          addFile(name, s, 0, "", {});
        } else if (f.isObject()) {
          std::string name = jstr(f, {"name", "filename", "file"});
          std::string repoPath = jstr(f, {"repoPath", "repo_path", "rfilename"});
          std::string p = jstr(f, {"path", "name", "filename", "file", "rfilename"});
          std::vector<std::string> urls = jstrarr(f, {"urls", "downloadUrls", "mirrors"});
          std::string one = jstr(f, {"url", "downloadUrl", "download_url", "href"});
          if (!one.empty()) urls.push_back(one);
          long long size = jint(f, {"sizeBytes", "size_bytes", "size", "bytes"}, 0);
          std::string sha = jstr(f, {"sha256", "hash", "checksum", "sha"});
          if (!repoPath.empty()) {
            // Registry v1: URL = baseUrl + "/" + repoPath.
            for (const auto &b : bases) {
              std::string base = b;
              while (!base.empty() && base.back() == '/') base.pop_back();
              std::string rp = repoPath;
              while (!rp.empty() && rp.front() == '/') rp.erase(rp.begin());
              urls.push_back(base + "/" + rp);
            }
            if (name.empty()) name = pathName(repoPath);
            addFile(name, name, size, sha, urls);
          } else if (size == 0 && sha.empty() && urls.empty() && startsWith(p, "http")) {
            addFile(pathName(p.substr(0, p.find('?'))), p, 0, "", {});
          } else {
            addFile(pathName(p), p, size, sha, urls);
          }
        }
      }
    } else if (!mb2.empty()) {
      for (auto &u : mb2) {
        std::string name = pathName(u.substr(0, u.find('?')));
        addFile(name, u, 0, "", {});
      }
    } else {
      std::vector<std::string> req = jstrarr(m, {"requiredFiles", "required_files"});
      for (auto &r : req) addFile(pathName(r), r, 0, "", {});
    }
    if (md.files.empty()) continue;
    if (md.sizeBytes <= 0) {
      long long total = 0;
      for (const auto &f : md.files) total += std::max(0LL, f.sizeBytes);
      md.sizeBytes = total;
    }
    out.push_back(md);
    idx++;
  }
  std::sort(out.begin(), out.end(),
            [](const ModelDef &a, const ModelDef &b) { return a.order < b.order; });
  return out;
}

void loadModels(App &app) {
  std::vector<std::string> bases = {HF_MIRROR, HF_ORIGIN};
  std::vector<std::string> cands;
  // Test/ops override: WEIWEISUB_MODEL_REGISTRY points to an alternate registry
  // (e.g. a local HTTP mirror for offline/sandbox testing).
  std::string regOverride = getEnv("WEIWEISUB_MODEL_REGISTRY");
  if (!regOverride.empty()) cands.push_back(regOverride);
  cands.push_back(pathJoin(app.resDir, "model_registry.json"));
  cands.push_back(pathJoin(app.exeDir, "model_registry.json"));
  cands.push_back(pathJoin(app.resDir, "models\\model_registry.json"));
  cands.push_back(pathJoin(app.exeDir, "..\\..\\tools\\model_registry.json"));
  cands.push_back(pathJoin(app.exeDir, "..\\..\\..\\tools\\model_registry.json"));
  cands.push_back(pathJoin(app.resDir, "..\\..\\tools\\model_registry.json"));
  cands.push_back(pathJoin(app.exeDir, "..\\..\\..\\..\\tools\\model_registry.json"));
  std::vector<ModelDef> models;
  for (const auto &p : cands) {
    if (!fileExists(p)) continue;
    std::string text = readFileText(p);
    std::string perr;
    Json root = Json::parse(text, &perr);
    if (!perr.empty()) {
      logf("registry parse error (%s): %s", p.c_str(), perr.c_str());
      continue;
    }
    models = parseRegistry(root, bases);
    if (!models.empty()) {
      app.registryLoadedFrom = p;
      logf("registry loaded: %s (%zu models)", p.c_str(), models.size());
      break;
    }
  }
  if (models.empty()) {
    models = builtinModels(bases);
    logf("registry missing or empty; using builtin model definitions (%zu)", models.size());
  }
  std::lock_guard<std::mutex> lk(app.modelsMu);
  app.models = std::move(models);
}

static std::vector<std::string> requiredFiles(const ModelDef &md) {
  std::vector<std::string> out;
  for (const auto &f : md.files) out.push_back(f.name);
  if (out.empty()) {
    if (md.id == "sensevoice" || md.id == "paraformer")
      out = {"model.int8.onnx", "tokens.txt"};
    else if (md.id == "whisper-base")
      out = {"base-encoder.int8.onnx", "base-decoder.int8.onnx", "base-tokens.txt"};
  }
  return out;
}

static bool dirHasModel(const std::string &dir, const ModelDef &md) {
  if (dir.empty() || !dirExists(dir)) return false;
  auto req = requiredFiles(md);
  if (req.empty()) return false;
  for (const auto &f : req)
    if (!fileExists(pathJoin(dir, f))) return false;
  return true;
}

// Resolve a downloaded model directory. Caller must not hold modelsMu.
std::string resolveModelDir(App &app, const std::string &id) {
  ModelDef md;
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    bool found = false;
    for (const auto &m : app.models)
      if (m.id == id) {
        md = m;
        found = true;
        break;
      }
    if (!found) return "";
  }
  // Snapshot: modelsDir can change at runtime via /api/settings/storage.
  std::string modelsDir = app.storageState().modelsDir;
  std::vector<std::string> cands = {
      pathJoin(modelsDir, md.id),
      pathJoin(modelsDir, replaceAll(md.id, "-", "_")),
  };
  // Dev-only fallbacks (repo layout + local reference model). In a normal /
  // installed run only %LOCALAPPDATA%\WeiweiSub\models\<id> counts, so a fresh
  // install correctly reports models as "missing" until downloaded in-app.
  if (app.dev) {
    for (const char *rel : {"..\\..\\models\\", "..\\..\\..\\models\\",
                            "..\\..\\_models\\", "..\\..\\..\\_models\\"}) {
      cands.push_back(pathJoin(app.exeDir, std::string(rel) + md.id));
      cands.push_back(pathJoin(app.exeDir, std::string(rel) + replaceAll(md.id, "-", "_")));
    }
    if (md.id == "sensevoice")
      cands.push_back("D:\\astrbot-voice-libs\\sensevoice");
  }
  for (const auto &c : cands)
    if (dirHasModel(c, md)) return c;
  return "";
}

bool modelDownloaded(App &app, const std::string &id) {
  return !resolveModelDir(app, id).empty();
}

static bool genaiRuntimeReady(App &app) {
  if (app.genaiDir.empty()) return false;
  return fileExists(pathJoin(app.genaiDir, "onnxruntime-genai.dll")) &&
         fileExists(pathJoin(app.genaiDir, "onnxruntime.dll"));
}

static bool qwenFilesReady(App &app) {
  return !app.qwenDir.empty() &&
         fileExists(pathJoin(app.qwenDir, "genai_config.json")) &&
         fileExists(pathJoin(app.qwenDir, "text.onnx")) &&
         fileExists(pathJoin(app.qwenDir, "embedding.onnx")) &&
         fileExists(pathJoin(app.qwenDir, "text.onnx.data"));
}

static bool qwenReady(App &app) {
  return qwenFilesReady(app) && genaiRuntimeReady(app);
}

static long long qwenSizeBytes(App &app) {
  if (app.qwenDir.empty()) return 0;
  return dirSizeBytes(app.qwenDir);
}

Json qwenStatus(App &app) {
  Json q = Json::object();
  bool ready = qwenReady(app);
  q["ready"] = ready;
  q["name"] = "Qwen3.5-0.8B";
  q["bundled"] = true;
  q["sizeBytes"] = qwenSizeBytes(app);
  q["description"] = "本地错别字与标点修正（随安装包内置）";
  if (!ready) {
    std::string err;
    if (!qwenFilesReady(app))
      err = app.qwenError.empty() ? "Qwen 模型文件缺失" : app.qwenError;
    else if (!genaiRuntimeReady(app))
      err = "onnxruntime-genai.dll 或 onnxruntime.dll 缺失";
    q["error"] = err;
  }
  return q;
}

static Json downloadStateJson(App &app, const ModelDef &md, bool downloaded) {
  if (downloaded) return Json();  // caller fills
  DownloadState ds;
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    auto it = app.downloads.find(md.id);
    if (it != app.downloads.end()) ds = it->second;
  }
  Json j = Json::object();
  if (ds.state == "downloading" || ds.state == "verifying") {
    j["state"] = ds.state;
    j["progress"] = ds.progress;
  } else if (ds.state == "error") {
    j["state"] = "error";
    j["progress"] = ds.progress;
    j["error"] = ds.error;
  } else {
    j["state"] = "missing";
    j["progress"] = 0.0;
  }
  return j;
}

Json modelsJson(App &app) {
  Json root = Json::object();
  root["ok"] = true;
  Json arr = Json::array();
  std::vector<ModelDef> models;
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    models = app.models;
  }
  for (const auto &md : models) {
    bool downloaded = !resolveModelDir(app, md.id).empty();
    Json j = Json::object();
    j["id"] = md.id;
    j["name"] = md.name;
    j["subtitle"] = md.subtitle;
    j["description"] = md.description;
    Json langs = Json::array();
    for (const auto &l : md.languages) langs.push(l);
    j["languages"] = langs;
    Json tags = Json::array();
    for (const auto &t : md.tags) tags.push(t);
    j["tags"] = tags;
    j["sizeBytes"] = md.sizeBytes;
    j["downloaded"] = downloaded;
    if (downloaded) {
      j["state"] = "ready";
      j["progress"] = 1.0;
    } else {
      Json st = downloadStateJson(app, md, downloaded);
      for (const auto &kv : st.entries()) j[kv.first] = kv.second;
      if (j["state"].asString() == "missing") {
        j["state"] = "missing";
        j["progress"] = 0.0;
      }
    }
    j["default"] = md.isDefault;
    std::string src = md.source;
    if (src.empty() && !md.files.empty() && !md.files[0].urls.empty())
      src = md.files[0].urls[0];
    j["source"] = src;
    arr.push(j);
  }
  root["models"] = arr;
  root["qwen"] = qwenStatus(app);
  Json storage = Json::object();
  auto dirs = app.storageState();
  {
    // Actual disk usage of downloaded/ready ASR models (including dev fallbacks)
    // plus any in-progress .part downloads.
    long long bytes = 0;
    for (const auto &md : models) {
      std::string d = resolveModelDir(app, md.id);
      if (!d.empty()) bytes += dirSizeBytes(d);
      std::string part = pathJoin(dirs.modelsDir, md.id + ".part");
      if (dirExists(part)) bytes += dirSizeBytes(part);
    }
    storage["modelsBytes"] = bytes;
  }
  // v1.1: free/total reflect the modelsDir volume (not dataDir).
  long long freeB = 0, totalB = 0;
  getVolumeSpace(dirs.modelsDir, &freeB, &totalB);
  long long threshold = lowSpaceThresholdBytes();
  bool lowSpace = (totalB > 0 && freeB < threshold);
  storage["freeBytes"] = freeB;
  storage["totalBytes"] = totalB;
  storage["modelsDir"] = dirs.modelsDir;
  storage["lowSpace"] = lowSpace;
  if (lowSpace) {
    Json w = Json::object();
    w["code"] = "low_space";
    w["target"] = "modelsDir";
    w["path"] = dirs.modelsDir;
    w["freeBytes"] = freeB;
    w["message"] = storageLowSpaceMessage("modelsDir", dirs.modelsDir, freeB);
    storage["warning"] = w;
  } else {
    storage["warning"] = Json();
  }
  root["storage"] = storage;
  if (!app.registryLoadedFrom.empty()) root["registry"] = app.registryLoadedFrom;
  return root;
}

Json healthJson(App &app) {
  Json root = Json::object();
  root["ok"] = true;
  root["app"] = kAppName;
  root["version"] = kVersion;
  root["platform"] = "windows";
  bool asrOk = !app.sherpaDir.empty() &&
               fileExists(pathJoin(app.sherpaDir, "sherpa-onnx-c-api.dll")) &&
               !app.vadModelPath.empty();
  bool qwenOk = qwenReady(app);
  bool recOk = recordingSupported();
  Json caps = Json::object();
  caps["asr"] = asrOk;
  caps["qwen"] = qwenOk;
  caps["ffmpeg"] = app.ffmpegOk;
  caps["record"] = recOk;
  caps["share"] = false;
  caps["customPaths"] = true;  // v1.1: Windows storage paths are configurable
  root["capabilities"] = caps;
  Json ff = Json::object();
  ff["available"] = app.ffmpegOk;
  ff["version"] = app.ffmpegOk ? app.ffmpegVersion : "";
  ff["path"] = app.ffmpegPath;
  root["ffmpeg"] = ff;
  root["qwen"] = qwenStatus(app);
  Json paths = Json::object();
  auto sdirs = app.storageState();
  paths["dataDir"] = app.dataDir;
  paths["modelsDir"] = sdirs.modelsDir;
  paths["mediaDir"] = sdirs.mediaDir;
  paths["exportsDir"] = sdirs.exportsDir;
  paths["videosDir"] = sdirs.videosDir;
  paths["webDir"] = app.webDir;
  paths["logsDir"] = app.logsDir;
  root["paths"] = paths;
  std::string def = "sensevoice";
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    for (const auto &m : app.models)
      if (m.isDefault) {
        def = m.id;
        break;
      }
  }
  root["defaultModelId"] = def;
  Json host = Json::object();
  host["titlebar"] = true;
  host["windowControls"] = true;
  host["frameless"] = true;
  host["platform"] = "windows";
  root["host"] = host;
  root["asr"] = Json::object();
  root["asr"]["runtime"] = asrOk;
  root["asr"]["vadModel"] = app.vadModelPath;
  return root;
}

std::string findModelFile(App &app, const std::string &id,
                          const std::string &relPath) {
  std::string dir = resolveModelDir(app, id);
  if (dir.empty()) return "";
  std::string p = pathJoin(dir, relPath);
  return fileExists(p) ? p : "";
}

// ---------------------------------------------------------------- SHA-256
static std::string sha256File(const std::string &path, std::atomic<bool> *cancel,
                              bool *ok, std::string *err) {
  *ok = false;
  BCRYPT_ALG_HANDLE hAlg = nullptr;
  BCRYPT_HASH_HANDLE hHash = nullptr;
  std::string out;
  if (BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA256_ALGORITHM, nullptr, 0) != 0) {
    if (err) *err = "BCryptOpenAlgorithmProvider 失败";
    return out;
  }
  DWORD hashLen = 0, cbData = 0;
  BCryptGetProperty(hAlg, BCRYPT_HASH_LENGTH, reinterpret_cast<PUCHAR>(&hashLen),
                    sizeof(hashLen), &cbData, 0);
  std::vector<unsigned char> digest(hashLen);
  if (BCryptCreateHash(hAlg, &hHash, nullptr, 0, nullptr, 0, 0) != 0) {
    BCryptCloseAlgorithmProvider(hAlg, 0);
    if (err) *err = "BCryptCreateHash 失败";
    return out;
  }
  HANDLE h = CreateFileW(w(path).c_str(), GENERIC_READ,
                         FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) {
    BCryptDestroyHash(hHash);
    BCryptCloseAlgorithmProvider(hAlg, 0);
    if (err) *err = "无法读取文件";
    return out;
  }
  bool readOk = true;
  std::vector<unsigned char> buf(1 << 20);
  while (true) {
    if (cancel && cancel->load()) {
      readOk = false;
      if (err) *err = "已取消";
      break;
    }
    DWORD got = 0;
    if (!ReadFile(h, buf.data(), static_cast<DWORD>(buf.size()), &got, nullptr)) {
      readOk = false;
      if (err) *err = "读取文件失败";
      break;
    }
    if (got == 0) break;
    if (BCryptHashData(hHash, buf.data(), got, 0) != 0) {
      readOk = false;
      if (err) *err = "BCryptHashData 失败";
      break;
    }
  }
  CloseHandle(h);
  if (readOk && BCryptFinishHash(hHash, digest.data(), hashLen, 0) == 0) {
    static const char *hex = "0123456789abcdef";
    out.reserve(hashLen * 2);
    for (unsigned char c : digest) {
      out += hex[c >> 4];
      out += hex[c & 15];
    }
    *ok = true;
  }
  BCryptDestroyHash(hHash);
  BCryptCloseAlgorithmProvider(hAlg, 0);
  return out;
}

// ---------------------------------------------------------------- WinHTTP download
static bool dlOneUrl(const std::string &url, const std::string &dest,
                     long long expectedSize, std::atomic<bool> *cancel,
                     const std::function<void(long long, long long)> &onProgress,
                     bool *cancelled, std::string *err) {
  *cancelled = false;
  std::wstring wurl = w(url);
  URL_COMPONENTS uc{};
  uc.dwStructSize = sizeof(uc);
  wchar_t host[512] = {0};
  wchar_t path[4096] = {0};
  uc.lpszHostName = host;
  uc.dwHostNameLength = 511;
  uc.lpszUrlPath = path;
  uc.dwUrlPathLength = 4095;
  if (!WinHttpCrackUrl(wurl.c_str(), static_cast<DWORD>(wurl.size()), 0, &uc)) {
    if (err) *err = "URL 解析失败: " + url;
    return false;
  }
  std::wstring whost(host, uc.dwHostNameLength);
  std::wstring wpath(path, uc.dwUrlPathLength);
  bool loopback = (whost == L"127.0.0.1" || whost == L"localhost" || whost == L"::1");
  HINTERNET hSession = WinHttpOpen(
      L"WeiweiSub/1.0 (Windows; model downloader)",
      loopback ? WINHTTP_ACCESS_TYPE_NO_PROXY : WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
      WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
  if (!hSession) {
    hSession = WinHttpOpen(L"WeiweiSub/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY,
                           WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
  }
  if (!hSession) {
    if (err) *err = "WinHttpOpen 失败";
    return false;
  }
  // Model files can take a while to start streaming; allow a generous receive gap.
  WinHttpSetTimeouts(hSession, 10000, 20000, 30000, 120000);
  DWORD redirPolicy = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS;
  WinHttpSetOption(hSession, WINHTTP_OPTION_REDIRECT_POLICY, &redirPolicy,
                   sizeof(redirPolicy));
  HINTERNET hConnect = WinHttpConnect(hSession, whost.c_str(), uc.nPort, 0);
  if (!hConnect) {
    if (err) *err = "WinHttpConnect 失败";
    WinHttpCloseHandle(hSession);
    return false;
  }
  HINTERNET hRequest = WinHttpOpenRequest(
      hConnect, L"GET", wpath.c_str(), nullptr, WINHTTP_NO_REFERER,
      WINHTTP_DEFAULT_ACCEPT_TYPES,
      uc.nScheme == INTERNET_SCHEME_HTTPS ? WINHTTP_FLAG_SECURE : 0);
  if (!hRequest) {
    if (err) *err = "WinHttpOpenRequest 失败";
    WinHttpCloseHandle(hConnect);
    WinHttpCloseHandle(hSession);
    return false;
  }

  // Some CDNs (e.g. hf-mirror behind certain TLS terminators) send a TLS
  // CertificateRequest; WinHTTP then tries the user's default client cert and
  // fails with ERROR_WINHTTP_CLIENT_CERT_NO_PRIVATE_KEY (12185). Explicitly
  // select "no client certificate" — we only download public model files.
  WinHttpSetOption(hRequest, WINHTTP_OPTION_CLIENT_CERT_CONTEXT,
                   nullptr, 0);

  auto cleanup = [&] {
    if (hRequest) WinHttpCloseHandle(hRequest);
    if (hConnect) WinHttpCloseHandle(hConnect);
    if (hSession) WinHttpCloseHandle(hSession);
  };

  long long existing = fileExists(dest) ? std::max(0LL, fileSize(dest)) : 0;
  if (expectedSize > 0 && existing > expectedSize) existing = 0;
  if (expectedSize > 0 && existing == expectedSize) {
    cleanup();
    return true;
  }
  std::wstring headers = L"Accept: */*\r\n";
  if (existing > 0)
    headers += L"Range: bytes=" + std::to_wstring(existing) + L"-\r\n";
  if (!WinHttpSendRequest(hRequest, headers.c_str(),
                          static_cast<DWORD>(headers.size()),
                          WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
      !WinHttpReceiveResponse(hRequest, nullptr)) {
    DWORD e = GetLastError();
    if (err) *err = "网络请求失败 (" + url + ", error " + std::to_string(e) + ")";
    cleanup();
    return false;
  }
  DWORD status = 0, sz = sizeof(status);
  WinHttpQueryHeaders(hRequest,
                      WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                      WINHTTP_HEADER_NAME_BY_INDEX, &status, &sz,
                      WINHTTP_NO_HEADER_INDEX);
  if (status == 416 && expectedSize > 0 && existing == expectedSize) {
    cleanup();
    return true;
  }
  if (status != 200 && status != 206) {
    if (err) *err = "服务器返回 HTTP " + std::to_string(status) + " (" + url + ")";
    cleanup();
    return false;
  }
  long long contentLen = 0;
  {
    wchar_t cl[64] = {0};
    DWORD cls = sizeof(cl);
    if (WinHttpQueryHeaders(hRequest, WINHTTP_QUERY_CONTENT_LENGTH,
                            WINHTTP_HEADER_NAME_BY_INDEX, cl, &cls,
                            WINHTTP_NO_HEADER_INDEX)) {
      contentLen = _wtoi64(cl);
    }
  }
  bool append = (status == 206 && existing > 0);
  if (!append) existing = 0;
  long long total = expectedSize > 0 ? expectedSize
                                     : (contentLen > 0 ? existing + contentLen : 0);
  HANDLE h = CreateFileW(w(dest).c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr,
                         append ? OPEN_ALWAYS : CREATE_ALWAYS,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) {
    if (err) *err = "无法写入文件: " + dest;
    cleanup();
    return false;
  }
  if (append) {
    LARGE_INTEGER li{};
    li.QuadPart = existing;
    SetFilePointerEx(h, li, nullptr, FILE_BEGIN);
  }
  long long written = existing;
  bool ok = true;
  std::vector<char> buf(256 * 1024);
  while (true) {
    if (cancel && cancel->load()) {
      *cancelled = true;
      ok = false;
      if (err) *err = "已取消";
      break;
    }
    DWORD avail = 0;
    if (!WinHttpQueryDataAvailable(hRequest, &avail)) {
      DWORD e = GetLastError();
      if (err) *err = "读取数据失败 (error " + std::to_string(e) + ")";
      ok = false;
      break;
    }
    if (avail == 0) break;
    DWORD want = static_cast<DWORD>(std::min<size_t>(avail, buf.size()));
    DWORD got = 0;
    if (!WinHttpReadData(hRequest, buf.data(), want, &got)) {
      DWORD e = GetLastError();
      if (err) *err = "读取数据失败 (error " + std::to_string(e) + ")";
      ok = false;
      break;
    }
    if (got == 0) break;
    DWORD wrote = 0;
    if (!WriteFile(h, buf.data(), got, &wrote, nullptr) || wrote != got) {
      if (err) *err = "写入文件失败（磁盘空间不足？）";
      ok = false;
      break;
    }
    written += got;
    if (onProgress) onProgress(written, total);
  }
  CloseHandle(h);
  cleanup();
  if (!ok) return false;
  if (expectedSize > 0 && written != expectedSize) {
    if (err) *err = "文件大小不匹配：期望 " + std::to_string(expectedSize) +
                    "，实际 " + std::to_string(written);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------- download state
static void updateDlState(App &app, const std::string &id,
                          const std::string &state, double progress,
                          std::shared_ptr<Job> job = nullptr,
                          const std::string &error = "") {
  std::lock_guard<std::mutex> lk(app.modelsMu);
  auto it = app.downloads.find(id);
  if (it == app.downloads.end()) {
    DownloadState ds;
    ds.job = job;
    ds.jobId = job ? job->id : "";
    app.downloads[id] = ds;
    it = app.downloads.find(id);
  }
  it->second.state = state;
  it->second.progress = progress;
  it->second.error = error;
  if (job) {
    it->second.job = job;
    it->second.jobId = job->id;
  }
}

static void runDownloadJob(App &app, std::shared_ptr<Job> job,
                           const std::string &modelId) {
  ModelDef md;
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    for (const auto &m : app.models)
      if (m.id == modelId) {
        md = m;
        break;
      }
  }
  if (md.id.empty()) {
    updateDlState(app, modelId, "error", 0, job, "模型不存在");
    job->fail("模型不存在: " + modelId);
    return;
  }
  {
    std::lock_guard<std::mutex> lk(job->mu);
    job->modelId = modelId;
  }
  job->setStage("download", 0.01, "准备下载 " + md.name);
  // Snapshot modelsDir; settings changes are rejected while a job runs, so this
  // is stable for the whole download. Part files live next to the target dir so
  // a later resume/restart finds them.
  const std::string dlModelsDir = app.storageState().modelsDir;
  std::string partDir = pathJoin(dlModelsDir, modelId + ".part");
  ensureDir(partDir);
  long long totalExpected = 0;
  for (const auto &f : md.files) totalExpected += std::max(0LL, f.sizeBytes);
  long long doneBytes = 0;
  int idx = 0;
  const int nfiles = static_cast<int>(md.files.size());

  for (const auto &f : md.files) {
    if (job->cancelled()) {
      job->markCancelled();
      updateDlState(app, modelId, "missing", 0, job);
      return;
    }
    std::string dest = pathJoin(partDir, f.name);
    bool already = false;
    if (fileExists(dest) && f.sizeBytes > 0 && fileSize(dest) == f.sizeBytes) {
      if (f.sha256.empty()) {
        already = true;
      } else {
        bool hok = false;
        std::string herr;
        std::string hex = sha256File(dest, &job->cancelRequested, &hok, &herr);
        if (job->cancelled()) {
          job->markCancelled();
          updateDlState(app, modelId, "missing", 0, job);
          return;
        }
        already = hok && lowerAscii(hex) == lowerAscii(f.sha256);
      }
    }
    if (!already) {
      if (fileExists(dest) && f.sizeBytes > 0 && fileSize(dest) > f.sizeBytes)
        removeFile(dest);
      bool ok = false;
      bool wasCancelled = false;
      std::string lastErr = "没有可用的下载地址";
      for (const auto &url : f.urls) {
        for (int attempt = 0; attempt < 2 && !ok; attempt++) {
          if (job->cancelled()) {
            wasCancelled = true;
            break;
          }
          auto prog = [&](long long cur, long long tot) {
            double frac;
            if (f.sizeBytes > 0)
              frac = std::min(1.0, static_cast<double>(cur) / f.sizeBytes);
            else if (tot > 0)
              frac = std::min(1.0, static_cast<double>(cur) / tot);
            else
              frac = 0.5;
            double p;
            if (totalExpected > 0) {
              long long known = std::min(cur, f.sizeBytes > 0 ? f.sizeBytes : cur);
              p = static_cast<double>(doneBytes + known) / totalExpected;
            } else {
              p = (idx + frac) / std::max(1, nfiles);
            }
            double overall = 0.02 + 0.86 * std::min(1.0, std::max(0.0, p));
            std::string msg = "正在下载 " + f.name + "  " + fmtSize(cur) +
                              (f.sizeBytes > 0 ? " / " + fmtSize(f.sizeBytes) : "");
            job->setStage("download", overall, msg);
            updateDlState(app, modelId, "downloading", overall, job);
          };
          bool cancelled = false;
          std::string err;
          ok = dlOneUrl(url, dest, f.sizeBytes, &job->cancelRequested, prog,
                        &cancelled, &err);
          if (ok) break;
          if (cancelled || job->cancelRequested) {
            wasCancelled = true;
            break;
          }
          lastErr = err;
          logf("download %s (model %s) attempt %d failed: %s", url.c_str(),
               modelId.c_str(), attempt + 1, err.c_str());
          Sleep(400);
        }
        if (ok || wasCancelled) break;
      }
      if (wasCancelled || job->cancelled()) {
        job->markCancelled();
        updateDlState(app, modelId, "missing", 0, job);
        return;
      }
      if (!ok) {
        updateDlState(app, modelId, "error", 0, job, lastErr);
        job->fail("模型下载失败：" + lastErr + "。请检查网络后重试。");
        return;
      }
      if (f.sizeBytes > 0 && fileSize(dest) != f.sizeBytes) {
        updateDlState(app, modelId, "error", 0, job, "文件大小校验失败");
        job->fail("文件大小校验失败: " + f.name);
        return;
      }
    }
    doneBytes += std::max(0LL, f.sizeBytes);
    idx++;
    double p = totalExpected > 0
                   ? static_cast<double>(doneBytes) / totalExpected
                   : static_cast<double>(idx) / std::max(1, nfiles);
    job->setStage("download", 0.02 + 0.86 * p, "已下载 " + f.name);
    updateDlState(app, modelId, "downloading", 0.02 + 0.86 * p, job);
  }

  // Verify SHA-256 for files that declare it.
  bool anySha = false;
  for (const auto &f : md.files)
    if (!f.sha256.empty()) anySha = true;
  if (anySha) {
    job->setStage("verifying", 0.9, "正在校验文件完整性…");
    updateDlState(app, modelId, "verifying", 0.9, job);
    for (const auto &f : md.files) {
      if (f.sha256.empty()) continue;
      if (job->cancelled()) {
        job->markCancelled();
        updateDlState(app, modelId, "missing", 0, job);
        return;
      }
      bool hok = false;
      std::string herr;
      std::string hex = sha256File(pathJoin(partDir, f.name), &job->cancelRequested,
                                   &hok, &herr);
      if (job->cancelled()) {
        job->markCancelled();
        updateDlState(app, modelId, "missing", 0, job);
        return;
      }
      if (!hok || lowerAscii(hex) != lowerAscii(f.sha256)) {
        removeFile(pathJoin(partDir, f.name));
        std::string msg = "SHA-256 校验失败: " + f.name;
        updateDlState(app, modelId, "error", 0, job, msg);
        job->fail(msg);
        return;
      }
    }
  } else {
    job->setStage("verifying", 0.94, "正在校验文件大小…");
    updateDlState(app, modelId, "verifying", 0.94, job);
  }

  if (job->cancelled()) {
    job->markCancelled();
    updateDlState(app, modelId, "missing", 0, job);
    return;
  }
  // Move into place.
  std::string finalDir = pathJoin(dlModelsDir, modelId);
  ensureDir(finalDir);
  for (const auto &f : md.files) {
    std::string src = pathJoin(partDir, f.name);
    std::string dst = pathJoin(finalDir, f.name);
    ensureParentDir(dst);
    if (fileExists(dst)) removeFile(dst);
    if (!MoveFileExW(w(src).c_str(), w(dst).c_str(), MOVEFILE_REPLACE_EXISTING)) {
      std::string msg = "移动模型文件失败: " + f.name;
      updateDlState(app, modelId, "error", 0, job, msg);
      job->fail(msg);
      return;
    }
  }
  removeDirRecursive(partDir);
  long long actual = 0;
  for (const auto &f : md.files) actual += std::max(0LL, fileSize(pathJoin(finalDir, f.name)));
  updateDlState(app, modelId, "ready", 1.0, job);
  job->setStage("done", 1.0, "模型已就绪");
  Json res = Json::object();
  res["modelId"] = modelId;
  res["sizeBytes"] = actual;
  job->complete(res);
  logf("model %s downloaded: %lld bytes", modelId.c_str(), actual);
}

// ---------------------------------------------------------------- public ops
Json startModelDownload(App &app, const std::string &id, int *httpStatus,
                        std::string *err, std::string *errCode,
                        Json *errDetails) {
  *httpStatus = 200;
  if (errCode) errCode->clear();
  if (errDetails) *errDetails = Json();
  ModelDef md;
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    for (const auto &m : app.models)
      if (m.id == id) {
        md = m;
        break;
      }
  }
  if (md.id.empty()) {
    *httpStatus = 404;
    *err = "模型不存在: " + id;
    return Json();
  }
  if (modelDownloaded(app, id)) {
    auto job = app.runJobInline("download", "dl", [id, &app](std::shared_ptr<Job> j) {
      Json res = Json::object();
      res["modelId"] = id;
      std::string rd = resolveModelDir(app, id);
      res["sizeBytes"] = rd.empty() ? 0LL : dirSizeBytes(rd);
      j->complete(res);
    });
    Json out = Json::object();
    out["ok"] = true;
    out["jobId"] = job->id;
    out["alreadyDownloaded"] = true;
    return out;
  }
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    auto it = app.downloads.find(id);
    if (it != app.downloads.end() && it->second.job) {
      auto st = static_cast<JobState>(it->second.job->state.load());
      if (st == JobState::Running || st == JobState::Queued) {
        Json out = Json::object();
        out["ok"] = true;
        out["jobId"] = it->second.jobId;
        return out;
      }
    }
  }
  // v1.1: preflight — modelsDir must be writable and have model size + 256MB free.
  {
    HttpResponse pre;
    if (!preflightModelDownload(app, md.sizeBytes, &pre)) {
      std::string perr;
      Json ej = Json::parse(pre.body, &perr);
      *httpStatus = pre.status;
      *err = ej["error"].asString("模型目录空间不足，无法下载");
      if (errCode) *errCode = ej["code"].asString();
      if (errDetails && ej.contains("details")) *errDetails = ej["details"];
      return Json();
    }
  }
  auto job = std::make_shared<Job>(newId("dl"), "download");
  job->modelId = id;
  job->state.store(static_cast<int>(JobState::Running));
  {
    std::lock_guard<std::mutex> lk(app.jobsMu);
    app.jobs[job->id] = job;
    app.jobOrder.push_back(job->id);
  }
  updateDlState(app, id, "downloading", 0.01, job);
  std::thread([&app, job, id] {
    try {
      runDownloadJob(app, job, id);
    } catch (const std::exception &e) {
      updateDlState(app, id, "error", 0, job, e.what());
      job->fail(std::string("下载异常: ") + e.what());
    } catch (...) {
      updateDlState(app, id, "error", 0, job, "未知错误");
      job->fail("下载异常（未知错误）");
    }
    if (static_cast<JobState>(job->state.load()) == JobState::Running) {
      if (job->cancelled()) {
        updateDlState(app, id, "missing", 0, job);
        job->markCancelled();
      } else {
        updateDlState(app, id, "error", 0, job, "下载未完成");
        job->fail("下载未完成");
      }
    }
    logf("job %s (download %s) finished: %s", job->id.c_str(), id.c_str(),
         job->stateStr().c_str());
  }).detach();
  Json out = Json::object();
  out["ok"] = true;
  out["jobId"] = job->id;
  return out;
}

bool cancelModelDownload(App &app, const std::string &id, std::string *err) {
  std::shared_ptr<Job> job;
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    auto it = app.downloads.find(id);
    if (it != app.downloads.end()) job = it->second.job;
  }
  if (job) {
    job->cancelRequested.store(true);
    return true;
  }
  // No active job: also cancel any download job for this model.
  std::vector<std::shared_ptr<Job>> all;
  {
    std::lock_guard<std::mutex> lk(app.jobsMu);
    for (const auto &kv : app.jobs) all.push_back(kv.second);
  }
  bool found = false;
  for (auto &j : all) {
    if (j->type == "download" && j->modelId == id &&
        static_cast<JobState>(j->state.load()) == JobState::Running) {
      j->cancelRequested.store(true);
      found = true;
    }
  }
  return found || job != nullptr;
}

bool removeModel(App &app, const std::string &id, std::string *err) {
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    auto it = app.downloads.find(id);
    if (it != app.downloads.end() && it->second.job) {
      auto st = static_cast<JobState>(it->second.job->state.load());
      if (st == JobState::Running || st == JobState::Queued) {
        if (err) *err = "模型正在下载中，请先取消下载";
        return false;
      }
    }
  }
  bool any = false;
  const std::string modelsDir = app.storageState().modelsDir;
  for (const auto &cand :
       {pathJoin(modelsDir, id), pathJoin(modelsDir, id + ".part"),
        pathJoin(modelsDir, replaceAll(id, "-", "_"))}) {
    if (dirExists(cand)) {
      removeDirRecursive(cand);
      any = true;
    }
  }
  {
    std::lock_guard<std::mutex> lk(app.modelsMu);
    app.downloads.erase(id);
  }
  logf("model %s removed (%s)", id.c_str(), any ? "files deleted" : "nothing to delete");
  return true;
}

}  // namespace ww
