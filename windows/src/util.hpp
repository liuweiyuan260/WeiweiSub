// WeiweiSub Windows helpers: UTF-8/UTF-16, paths, files, strings, logging.
#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <shellapi.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <mutex>
#include <random>
#include <sstream>
#include <string>
#include <vector>

namespace ww {

inline std::wstring w(const std::string &s) {
  if (s.empty()) return {};
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()),
                              nullptr, 0);
  std::wstring out(static_cast<size_t>(n), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()),
                      out.data(), n);
  return out;
}

inline std::string u8(const std::wstring &s) {
  if (s.empty()) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()),
                              nullptr, 0, nullptr, nullptr);
  std::string out(static_cast<size_t>(n), '\0');
  WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()),
                      out.data(), n, nullptr, nullptr);
  return out;
}

inline std::string getEnv(const char *name) {
  wchar_t buf[4096];
  DWORD n = GetEnvironmentVariableW(w(name).c_str(), buf, 4096);
  if (n == 0 || n >= 4096) return "";
  return u8(std::wstring(buf, n));
}

inline std::string exePath() {
  wchar_t buf[4096];
  DWORD n = GetModuleFileNameW(nullptr, buf, 4096);
  return u8(std::wstring(buf, n));
}

inline std::string pathDir(const std::string &p) {
  size_t pos = p.find_last_of("\\/");
  if (pos == std::string::npos) return ".";
  if (pos == 0) return p.substr(0, 1);
  return p.substr(0, pos);
}

inline std::string pathName(const std::string &p) {
  size_t pos = p.find_last_of("\\/");
  return pos == std::string::npos ? p : p.substr(pos + 1);
}

inline std::string pathExt(const std::string &p) {
  std::string n = pathName(p);
  size_t pos = n.find_last_of('.');
  if (pos == std::string::npos) return "";
  return n.substr(pos + 1);
}

inline std::string pathJoin(const std::string &a, const std::string &b) {
  if (a.empty()) return b;
  if (b.empty()) return a;
  if (b.size() >= 2 && (b[1] == ':' || b[0] == '\\' || b[0] == '/')) return b;
  if (a.back() == '\\' || a.back() == '/') return a + b;
  return a + "\\" + b;
}

inline std::string lowerAscii(std::string s) {
  for (auto &c : s)
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  return s;
}

inline std::string upperAscii(std::string s) {
  for (auto &c : s)
    if (c >= 'a' && c <= 'z') c = static_cast<char>(c - 'a' + 'A');
  return s;
}

inline bool startsWith(const std::string &s, const std::string &p) {
  return s.size() >= p.size() && s.compare(0, p.size(), p) == 0;
}
inline bool endsWith(const std::string &s, const std::string &p) {
  return s.size() >= p.size() &&
         s.compare(s.size() - p.size(), p.size(), p) == 0;
}
inline bool startsWithI(const std::string &s, const std::string &p) {
  return lowerAscii(s.substr(0, p.size())) == lowerAscii(p) &&
         s.size() >= p.size();
}

inline std::string trim(const std::string &s) {
  size_t a = 0, b = s.size();
  auto sp = [](unsigned char c) {
    return c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == '\f' ||
           c == '\v';
  };
  while (a < b && sp(static_cast<unsigned char>(s[a]))) a++;
  while (b > a && sp(static_cast<unsigned char>(s[b - 1]))) b--;
  return s.substr(a, b - a);
}

inline std::vector<std::string> split(const std::string &s, char sep) {
  std::vector<std::string> out;
  size_t start = 0;
  while (true) {
    size_t p = s.find(sep, start);
    if (p == std::string::npos) {
      out.push_back(s.substr(start));
      break;
    }
    out.push_back(s.substr(start, p - start));
    start = p + 1;
  }
  return out;
}

inline std::string replaceAll(std::string s, const std::string &from,
                              const std::string &to) {
  if (from.empty()) return s;
  size_t pos = 0;
  while ((pos = s.find(from, pos)) != std::string::npos) {
    s.replace(pos, from.size(), to);
    pos += to.size();
  }
  return s;
}

// ---------- UTF-8 codepoint helpers ----------
inline std::vector<uint32_t> utf8Cps(const std::string &s) {
  std::vector<uint32_t> out;
  size_t i = 0;
  while (i < s.size()) {
    unsigned char c = static_cast<unsigned char>(s[i]);
    uint32_t cp = 0;
    size_t n = 1;
    if (c < 0x80) {
      cp = c;
    } else if ((c & 0xE0) == 0xC0) {
      cp = c & 0x1F;
      n = 2;
    } else if ((c & 0xF0) == 0xE0) {
      cp = c & 0x0F;
      n = 3;
    } else if ((c & 0xF8) == 0xF0) {
      cp = c & 0x07;
      n = 4;
    } else {
      cp = 0xFFFD;
    }
    for (size_t k = 1; k < n && i + k < s.size(); k++) {
      unsigned char cc = static_cast<unsigned char>(s[i + k]);
      if ((cc & 0xC0) != 0x80) {
        n = k;
        break;
      }
      cp = (cp << 6) | (cc & 0x3F);
    }
    out.push_back(cp);
    i += n;
  }
  return out;
}

inline std::string utf8FromCps(const std::vector<uint32_t> &cps) {
  std::string out;
  for (uint32_t cp : cps) {
    if (cp <= 0x7F) {
      out += static_cast<char>(cp);
    } else if (cp <= 0x7FF) {
      out += static_cast<char>(0xC0 | (cp >> 6));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else if (cp <= 0xFFFF) {
      out += static_cast<char>(0xE0 | (cp >> 12));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else {
      out += static_cast<char>(0xF0 | (cp >> 18));
      out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    }
  }
  return out;
}

inline size_t cpCount(const std::string &s) { return utf8Cps(s).size(); }

inline std::string utf8SubstrCp(const std::string &s, size_t start,
                                size_t count) {
  auto cps = utf8Cps(s);
  if (start >= cps.size()) return "";
  size_t end = std::min(cps.size(), start + count);
  return utf8FromCps(std::vector<uint32_t>(cps.begin() + start,
                                           cps.begin() + end));
}

// ---------- URL ----------
inline std::string urlDecode(const std::string &s) {
  std::string out;
  out.reserve(s.size());
  for (size_t i = 0; i < s.size(); i++) {
    char c = s[i];
    if (c == '+') {
      out += ' ';
    } else if (c == '%' && i + 2 < s.size()) {
      auto hex = [](char h) -> int {
        if (h >= '0' && h <= '9') return h - '0';
        if (h >= 'a' && h <= 'f') return h - 'a' + 10;
        if (h >= 'A' && h <= 'F') return h - 'A' + 10;
        return -1;
      };
      int a = hex(s[i + 1]), b = hex(s[i + 2]);
      if (a >= 0 && b >= 0) {
        out += static_cast<char>((a << 4) | b);
        i += 2;
      } else {
        out += c;
      }
    } else {
      out += c;
    }
  }
  return out;
}

inline std::string urlEncode(const std::string &s) {
  static const char *hex = "0123456789ABCDEF";
  std::string out;
  for (unsigned char c : s) {
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.' ||
        c == '~') {
      out += static_cast<char>(c);
    } else {
      out += '%';
      out += hex[c >> 4];
      out += hex[c & 15];
    }
  }
  return out;
}

// ---------- filesystem ----------
inline bool fileExists(const std::string &p) {
  DWORD a = GetFileAttributesW(w(p).c_str());
  return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}
inline bool dirExists(const std::string &p) {
  DWORD a = GetFileAttributesW(w(p).c_str());
  return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY);
}
inline long long fileSize(const std::string &p) {
  WIN32_FILE_ATTRIBUTE_DATA d{};
  if (!GetFileAttributesExW(w(p).c_str(), GetFileExInfoStandard, &d))
    return -1;
  if (d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) return -1;
  return (static_cast<long long>(d.nFileSizeHigh) << 32) | d.nFileSizeLow;
}
inline bool ensureDir(const std::string &p) {
  if (p.empty()) return false;
  if (dirExists(p)) return true;
  std::error_code ec;
  std::filesystem::create_directories(std::filesystem::path(w(p)), ec);
  return dirExists(p);
}
inline bool ensureParentDir(const std::string &file) {
  return ensureDir(pathDir(file));
}
inline bool readFileBytes(const std::string &p, std::string &out) {
  HANDLE h = CreateFileW(w(p).c_str(), GENERIC_READ,
                         FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                         nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  LARGE_INTEGER li{};
  if (!GetFileSizeEx(h, &li)) {
    CloseHandle(h);
    return false;
  }
  out.resize(static_cast<size_t>(li.QuadPart));
  size_t done = 0;
  bool ok = true;
  while (done < out.size()) {
    DWORD chunk = static_cast<DWORD>(
        std::min<size_t>(out.size() - done, 1u << 24));
    DWORD got = 0;
    if (!ReadFile(h, out.data() + done, chunk, &got, nullptr) || got == 0) {
      ok = false;
      break;
    }
    done += got;
  }
  CloseHandle(h);
  if (!ok) out.resize(done);
  return ok;
}
inline std::string readFileText(const std::string &p) {
  std::string out;
  if (!readFileBytes(p, out)) return "";
  if (out.size() >= 3 && static_cast<unsigned char>(out[0]) == 0xEF &&
      static_cast<unsigned char>(out[1]) == 0xBB &&
      static_cast<unsigned char>(out[2]) == 0xBF)
    out.erase(0, 3);
  return out;
}
inline bool writeFileBytes(const std::string &p, const std::string &data) {
  ensureParentDir(p);
  HANDLE h = CreateFileW(w(p).c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr,
                         CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  size_t done = 0;
  bool ok = true;
  while (done < data.size()) {
    DWORD chunk = static_cast<DWORD>(
        std::min<size_t>(data.size() - done, 1u << 24));
    DWORD wrote = 0;
    if (!WriteFile(h, data.data() + done, chunk, &wrote, nullptr) ||
        wrote == 0) {
      ok = false;
      break;
    }
    done += wrote;
  }
  CloseHandle(h);
  return ok;
}
inline bool writeFileText(const std::string &p, const std::string &s) {
  return writeFileBytes(p, s);
}
inline bool removeFile(const std::string &p) {
  if (!fileExists(p)) return true;
  for (int i = 0; i < 10; i++) {
    if (DeleteFileW(w(p).c_str())) return true;
    Sleep(50);
  }
  return false;
}
inline bool removeDirRecursive(const std::string &p) {
  std::error_code ec;
  std::filesystem::remove_all(std::filesystem::path(w(p)), ec);
  return !ec && !dirExists(p);
}
inline std::vector<std::string> listDir(const std::string &dir) {
  std::vector<std::string> out;
  WIN32_FIND_DATAW fd{};
  HANDLE h = FindFirstFileW(w(pathJoin(dir, "*")).c_str(), &fd);
  if (h == INVALID_HANDLE_VALUE) return out;
  do {
    std::string n = u8(fd.cFileName);
    if (n == "." || n == "..") continue;
    out.push_back(n);
  } while (FindNextFileW(h, &fd));
  FindClose(h);
  return out;
}

// Deduplicate output file name: "demo.mp4" -> "demo (2).mp4".
inline std::string uniquePath(const std::string &dir, const std::string &name) {
  ensureDir(dir);
  std::string base = name;
  std::string ext;
  size_t dot = name.find_last_of('.');
  if (dot != std::string::npos && dot > 0) {
    base = name.substr(0, dot);
    ext = name.substr(dot);
  }
  std::string cand = pathJoin(dir, name);
  for (int i = 2; fileExists(cand) && i < 10000; i++) {
    cand = pathJoin(dir, base + " (" + std::to_string(i) + ")" + ext);
  }
  return cand;
}

inline std::string sanitizeFileName(const std::string &name,
                                    const std::string &fallback = "output") {
  std::string s = trim(name);
  for (auto &c : s) {
    if (c == '<' || c == '>' || c == ':' || c == '"' || c == '/' || c == '\\' ||
        c == '|' || c == '?' || c == '*' || static_cast<unsigned char>(c) < 32)
      c = '_';
  }
  while (!s.empty() && (s.back() == '.' || s.back() == ' ')) s.pop_back();
  if (s.empty()) s = fallback;
  return s;
}

// ---------- time / ids ----------
inline long long nowMs() {
  return std::chrono::duration_cast<std::chrono::milliseconds>(
             std::chrono::system_clock::now().time_since_epoch())
      .count();
}
inline long long steadyMs() {
  return std::chrono::duration_cast<std::chrono::milliseconds>(
             std::chrono::steady_clock::now().time_since_epoch())
      .count();
}
inline std::string randomHex(int nbytes) {
  static std::mutex mu;
  static std::mt19937_64 rng{[] {
    std::random_device rd;
    return (static_cast<uint64_t>(rd()) << 32) ^ rd() ^
           static_cast<uint64_t>(nowMs());
  }()};
  static const char *hex = "0123456789abcdef";
  std::lock_guard<std::mutex> lk(mu);
  std::string out;
  for (int i = 0; i < nbytes; i++) {
    unsigned v = static_cast<unsigned>(rng() & 0xFF);
    out += hex[v >> 4];
    out += hex[v & 15];
  }
  return out;
}
inline std::string newId(const std::string &prefix) {
  return prefix + "_" + randomHex(4);
}

// ---------- logging ----------
inline std::mutex &logMutex() {
  static std::mutex m;
  return m;
}
inline std::string &logFilePath() {
  static std::string p;
  return p;
}
inline std::atomic<bool> &logVerbose() {
  static std::atomic<bool> v{false};
  return v;
}
inline void setLogFile(const std::string &p) { logFilePath() = p; }
inline void logLine(const std::string &msg) {
  std::lock_guard<std::mutex> lk(logMutex());
  SYSTEMTIME st{};
  GetLocalTime(&st);
  char ts[48];
  std::snprintf(ts, sizeof(ts), "%04d-%02d-%02d %02d:%02d:%02d.%03d",
                st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond,
                st.wMilliseconds);
  std::string line = std::string("[") + ts + "] " + msg + "\n";
  std::string &p = logFilePath();
  if (!p.empty()) {
    HANDLE h = CreateFileW(w(p).c_str(), FILE_APPEND_DATA,
                           FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                           OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
      DWORD wrote = 0;
      WriteFile(h, line.data(), static_cast<DWORD>(line.size()), &wrote,
                nullptr);
      CloseHandle(h);
    }
  }
  OutputDebugStringA(line.c_str());
  if (logVerbose().load()) {
    fwrite(line.data(), 1, line.size(), stderr);
    fflush(stderr);
  }
}
inline void logf(const char *fmt, ...) {
  char buf[4096];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof(buf), fmt, ap);
  va_end(ap);
  logLine(buf);
}

// ---------- misc ----------
inline std::string mimeForExt(std::string ext) {
  ext = lowerAscii(ext);
  if (ext == "html" || ext == "htm") return "text/html; charset=utf-8";
  if (ext == "css") return "text/css; charset=utf-8";
  if (ext == "js" || ext == "mjs") return "text/javascript; charset=utf-8";
  if (ext == "json") return "application/json; charset=utf-8";
  if (ext == "svg") return "image/svg+xml";
  if (ext == "png") return "image/png";
  if (ext == "jpg" || ext == "jpeg") return "image/jpeg";
  if (ext == "webp") return "image/webp";
  if (ext == "gif") return "image/gif";
  if (ext == "ico") return "image/x-icon";
  if (ext == "woff2") return "font/woff2";
  if (ext == "woff") return "font/woff";
  if (ext == "ttf") return "font/ttf";
  if (ext == "mp4" || ext == "m4v") return "video/mp4";
  if (ext == "webm") return "video/webm";
  if (ext == "mov") return "video/quicktime";
  if (ext == "mkv") return "video/x-matroska";
  if (ext == "avi") return "video/x-msvideo";
  if (ext == "mp3") return "audio/mpeg";
  if (ext == "wav") return "audio/wav";
  if (ext == "m4a") return "audio/mp4";
  if (ext == "aac") return "audio/aac";
  if (ext == "flac") return "audio/flac";
  if (ext == "ogg" || ext == "opus") return "audio/ogg";
  if (ext == "txt" || ext == "srt" || ext == "vtt" || ext == "ass" ||
      ext == "lrc")
    return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

inline bool shellOpen(const std::string &path) {
  HINSTANCE r = ShellExecuteW(nullptr, L"open", w(path).c_str(), nullptr,
                              nullptr, SW_SHOWNORMAL);
  return reinterpret_cast<INT_PTR>(r) > 32;
}

inline bool revealInExplorer(const std::string &path) {
  std::wstring args = L"/select,\"" + w(path) + L"\"";
  HINSTANCE r = ShellExecuteW(nullptr, L"open", L"explorer.exe", args.c_str(),
                              nullptr, SW_SHOWNORMAL);
  return reinterpret_cast<INT_PTR>(r) > 32;
}

}  // namespace ww
