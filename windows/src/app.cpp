// WeiweiSub application core: job manager, path discovery, static/media HTTP.
#include "app.hpp"

#include "proc.hpp"

#include <algorithm>

namespace ww {

// ------------------------------ Job ----------------------------------------
void Job::setStage(const std::string &st, double p, const std::string &msg,
                   bool updateMsg) {
  std::lock_guard<std::mutex> lk(mu);
  stage = st;
  if (p >= 0) {
    double np = std::max(0.0, std::min(1.0, p));
    if (np > progress) progress = np;
  }
  if (updateMsg) message = msg;
  updatedAt = nowMs();
}

void Job::setProgress(double p, const std::string &msg) {
  std::lock_guard<std::mutex> lk(mu);
  double np = std::max(0.0, std::min(1.0, p));
  if (np > progress) progress = np;
  if (!msg.empty()) message = msg;
  updatedAt = nowMs();
}

void Job::setMessage(const std::string &msg) {
  std::lock_guard<std::mutex> lk(mu);
  message = msg;
  updatedAt = nowMs();
}

void Job::complete(Json res) {
  std::lock_guard<std::mutex> lk(mu);
  result = std::move(res);
  state.store(static_cast<int>(JobState::Done));
  stage = "done";
  if (message.empty()) message = "完成";
  progress = 1.0;
  updatedAt = nowMs();
}

void Job::fail(const std::string &err) {
  std::lock_guard<std::mutex> lk(mu);
  error = err;
  message = err;
  result = Json();
  state.store(static_cast<int>(JobState::Error));
  stage = "error";
  updatedAt = nowMs();
}

void Job::markCancelled() {
  std::lock_guard<std::mutex> lk(mu);
  state.store(static_cast<int>(JobState::Cancelled));
  stage = "cancelled";
  error = "已取消";
  message = "已取消";
  updatedAt = nowMs();
}

std::string Job::stateStr() const {
  switch (static_cast<JobState>(state.load())) {
  case JobState::Queued:
    return "queued";
  case JobState::Running:
    return "running";
  case JobState::Done:
    return "done";
  case JobState::Error:
    return "error";
  case JobState::Cancelled:
    return "cancelled";
  }
  return "queued";
}

Json Job::toJson() const {
  std::lock_guard<std::mutex> lk(mu);
  Json j = Json::object();
  j["id"] = id;
  j["type"] = type;
  j["state"] = stateStr();
  j["stage"] = stage;
  j["progress"] = progress;
  j["message"] = message;
  j["error"] = error.empty() ? Json() : Json(error);
  j["result"] = (static_cast<JobState>(state.load()) == JobState::Done)
                    ? result
                    : Json();
  if (!modelId.empty()) j["modelId"] = modelId;
  j["createdAt"] = createdAt;
  j["updatedAt"] = updatedAt;
  return j;
}

// ------------------------------ App ----------------------------------------
App &App::get() {
  static App app;
  return app;
}

static bool findFileInDirs(const std::vector<std::string> &dirs,
                           const std::string &rel, std::string *found) {
  for (const auto &d : dirs) {
    if (d.empty()) continue;
    std::string p = pathJoin(d, rel);
    if (fileExists(p)) {
      if (found) *found = p;
      return true;
    }
  }
  return false;
}

static std::string findDllDir(const std::vector<std::string> &cands,
                              const std::string &dllName) {
  for (const auto &d : cands) {
    if (d.empty()) continue;
    if (fileExists(pathJoin(d, dllName))) return d;
  }
  return cands.empty() ? "" : cands[0];
}

static std::string findDirContaining(const std::vector<std::string> &cands,
                                     const std::vector<std::string> &files) {
  for (const auto &d : cands) {
    if (d.empty()) continue;
    bool all = true;
    for (const auto &f : files)
      if (!fileExists(pathJoin(d, f))) {
        all = false;
        break;
      }
    if (all) return d;
  }
  return "";
}

bool App::init(const std::vector<std::string> &args, std::string *err) {
  std::string webOverride, dataOverride, resOverride;
  int portOverride = 0;
  for (size_t i = 0; i < args.size(); i++) {
    const std::string &a = args[i];
    auto next = [&]() -> std::string {
      if (i + 1 < args.size()) return args[++i];
      return "";
    };
    if (a == "--debug") debug = true;
    else if (a == "--dev") dev = true;
    else if (a == "--headless" || a == "--server-only") headless = true;
    else if (a == "--no-webview") noWebview = true;
    else if (a == "--multi") multi = true;
    else if (a == "--verbose") verbose = true;
    else if (a == "--repair-permissions") repairPermissionsOnly = true;
    else if (a == "--check-permissions") checkPermissionsOnly = true;
    else if (a == "--elevated") { /* accepted marker for the UAC helper */ }
    else if (a == "--target-user") targetUser = next();
    else if (startsWith(a, "--target-user=")) targetUser = a.substr(14);
    else if (a == "--port") portOverride = std::atoi(next().c_str());
    else if (startsWith(a, "--port=")) portOverride = std::atoi(a.substr(7).c_str());
    else if (a == "--web-dir") webOverride = next();
    else if (startsWith(a, "--web-dir=")) webOverride = a.substr(10);
    else if (a == "--data-dir") dataOverride = next();
    else if (startsWith(a, "--data-dir=")) dataOverride = a.substr(11);
    else if (a == "--resources-dir") resOverride = next();
    else if (startsWith(a, "--resources-dir=")) resOverride = a.substr(16);
  }

  logVerbose().store(verbose || debug);
  exeDir = pathDir(exePath());

  // Resources dir: <exeDir>/resources, or override, or exeDir.
  if (!resOverride.empty()) {
    resDir = resOverride;
  } else if (dirExists(pathJoin(exeDir, "resources"))) {
    resDir = pathJoin(exeDir, "resources");
  } else {
    resDir = exeDir;
  }

  // Web dir: override > <exeDir>/web > <resDir>/web > repo web (dev).
  std::vector<std::string> webCands;
  if (!webOverride.empty()) webCands.push_back(webOverride);
  if (!getEnv("WEIWEISUB_WEB_DIR").empty())
    webCands.push_back(getEnv("WEIWEISUB_WEB_DIR"));
  webCands.push_back(pathJoin(exeDir, "web"));
  webCands.push_back(pathJoin(resDir, "web"));
  webCands.push_back(pathJoin(exeDir, "..\\..\\web"));
  webCands.push_back(pathJoin(exeDir, "..\\..\\..\\web"));
  webDir = "";
  for (const auto &c : webCands) {
    if (fileExists(pathJoin(c, "index.html"))) {
      webDir = c;
      break;
    }
  }
  if (webDir.empty()) {
    for (const auto &c : webCands) {
      if (dirExists(c)) {
        webDir = c;
        break;
      }
    }
  }
  if (webDir.empty()) webDir = webCands.empty() ? "" : webCands.front();

  // Data dir: override > env > %LOCALAPPDATA%\WeiweiSub.
  if (dataOverride.empty()) dataOverride = getEnv("WEIWEISUB_DATA_DIR");
  if (dataOverride.empty()) {
    std::string local = getEnv("LOCALAPPDATA");
    if (local.empty()) local = pathJoin(getEnv("USERPROFILE"), "AppData\\Local");
    dataOverride = pathJoin(local, "WeiweiSub");
  }
  // Normalize --data-dir/WEIWEISUB_DATA_DIR to an absolute path (settings and
  // storage paths are always reported absolute).
  {
    wchar_t dbuf[4096];
    DWORD dn = GetFullPathNameW(w(dataOverride).c_str(), 4096, dbuf, nullptr);
    if (dn > 0 && dn < 4096) dataOverride = u8(std::wstring(dbuf, dn));
  }
  dataDir = dataOverride;
  cacheDir = pathJoin(dataDir, "cache");
  logsDir = pathJoin(dataDir, "logs");
  ensureDir(dataDir);
  ensureDir(cacheDir);
  ensureDir(logsDir);
  setLogFile(pathJoin(logsDir, "app.log"));

  // v1.1: configurable storage paths (docs/API.md §7). Loads <dataDir>\settings.json,
  // applies env/CLI overrides (locked), computes defaults + effective
  // modelsDir/mediaDir/exportsDir/videosDir. Directories are created on first
  // use, so a full or read-only default volume never blocks startup.
  initStorage(*this, args);

  // ffmpeg.
  std::vector<std::string> ffCands;
  ffCands.push_back(pathJoin(resDir, "ffmpeg.exe"));
  ffCands.push_back(pathJoin(exeDir, "ffmpeg.exe"));
  ffCands.push_back(pathJoin(resDir, "bin\\ffmpeg.exe"));
  ffCands.push_back(pathJoin(exeDir, "bin\\ffmpeg.exe"));
  ffCands.push_back(pathJoin(exeDir, "..\\..\\_third\\win\\bin\\ffmpeg.exe"));
  ffCands.push_back(pathJoin(exeDir, "..\\..\\_third\\win\\ffmpeg.exe"));
  ffCands.push_back(pathJoin(exeDir, "..\\..\\..\\_third\\win\\bin\\ffmpeg.exe"));
  ffCands.push_back(pathJoin(exeDir, "..\\..\\..\\_third\\win\\ffmpeg.exe"));
  ffCands.push_back(pathJoin(resDir, "..\\_third\\win\\bin\\ffmpeg.exe"));
  ffmpegPath = "";
  for (const auto &c : ffCands) {
    if (fileExists(c)) {
      ffmpegPath = c;
      break;
    }
  }
  if (ffmpegPath.empty()) {
    wchar_t found[MAX_PATH];
    if (SearchPathW(nullptr, L"ffmpeg.exe", nullptr, MAX_PATH, found, nullptr))
      ffmpegPath = u8(found);
  }
  if (!ffmpegPath.empty()) {
    ProcOptions po;
    po.exe = ffmpegPath;
    po.args = {"-hide_banner", "-version"};
    po.timeoutMs = 15000;
    ProcResult pr = runProcess(po);
    if (pr.started && pr.exitCode == 0) {
      ffmpegOk = true;
      std::string first = pr.out.substr(0, pr.out.find('\n'));
      // "ffmpeg version 7.1-essentials_build-www.gyan.dev Copyright ..."
      size_t vp = first.find("version ");
      if (vp != std::string::npos) {
        std::string rest = first.substr(vp + 8);
        size_t sp = rest.find_first_of(" \t\r\n");
        std::string full = sp == std::string::npos ? rest : rest.substr(0, sp);
        // Clean version for the UI: "7.1-essentials_build-www.gyan.dev" -> "7.1".
        size_t dash = full.find_first_of("-_");
        ffmpegVersion = dash == std::string::npos ? full : full.substr(0, dash);
      } else {
        ffmpegVersion = "unknown";
      }
    }
  }

  // sherpa-onnx runtime dir.
  std::vector<std::string> sherpaCands = {
      pathJoin(resDir, "sherpa"),
      pathJoin(resDir, "sherpa-onnx"),
      pathJoin(exeDir, "sherpa"),
      pathJoin(exeDir, "..\\..\\_third\\win\\sherpa"),
      pathJoin(exeDir, "..\\..\\_third\\win\\sherpa-onnx"),
      pathJoin(exeDir, "..\\..\\..\\_third\\win\\sherpa"),
      pathJoin(exeDir, "..\\..\\..\\_third\\win\\sherpa-onnx"),
      "D:\\astrbot-voice-libs\\sherpa_onnx\\lib",
  };
  sherpaDir = findDllDir(sherpaCands, "sherpa-onnx-c-api.dll");

  // onnxruntime-genai runtime dir.
  std::vector<std::string> genaiCands = {
      pathJoin(resDir, "genai"),
      pathJoin(resDir, "ortgenai"),
      pathJoin(exeDir, "genai"),
      pathJoin(exeDir, "..\\..\\_third\\win\\ortgenai\\bin"),
      pathJoin(exeDir, "..\\..\\_third\\win\\ortgenai"),
      pathJoin(exeDir, "..\\..\\_third\\win\\ortgenai\\lib"),
      pathJoin(exeDir, "..\\..\\..\\_third\\win\\ortgenai\\bin"),
      pathJoin(exeDir, "..\\..\\..\\_third\\win\\ortgenai"),
      pathJoin(exeDir, "..\\..\\..\\_third\\win\\ortgenai\\lib"),
  };
  genaiDir = findDllDir(genaiCands, "onnxruntime-genai.dll");

  // Bundled Qwen model dir.
  std::vector<std::string> qwenCands = {
      pathJoin(resDir, "models\\qwen\\cpu"),
      pathJoin(resDir, "qwen\\cpu"),
      pathJoin(exeDir, "models\\qwen\\cpu"),
      pathJoin(exeDir, "..\\..\\_models\\qwen\\cpu"),
      pathJoin(exeDir, "..\\..\\models\\qwen\\cpu"),
      pathJoin(exeDir, "..\\..\\..\\_models\\qwen\\cpu"),
      pathJoin(exeDir, "..\\..\\..\\models\\qwen\\cpu"),
      pathJoin(dataDir, "models\\qwen\\cpu"),
  };
  const std::vector<std::string> qwenFiles = {"genai_config.json", "text.onnx",
                                              "embedding.onnx"};
  qwenDir = findDirContaining(qwenCands, qwenFiles);
  if (qwenDir.empty()) {
    // Partial detection for a useful diagnostic: first candidate that has any file.
    for (const auto &c : qwenCands) {
      if (fileExists(pathJoin(c, "genai_config.json")) ||
          fileExists(pathJoin(c, "text.onnx"))) {
        qwenDir = c;
        break;
      }
    }
    qwenError = "Qwen 模型文件不完整（需 genai_config.json / text.onnx / embedding.onnx 及 .data）";
  } else {
    qwenError.clear();
  }

  // Silero VAD model (bundled).
  std::vector<std::string> vadCands = {
      pathJoin(resDir, "models\\silero_vad.onnx"),
      pathJoin(resDir, "silero_vad.onnx"),
      pathJoin(resDir, "vad\\silero_vad.onnx"),
      pathJoin(exeDir, "..\\..\\_models\\vad\\silero_vad.onnx"),
      pathJoin(exeDir, "..\\..\\..\\_models\\vad\\silero_vad.onnx"),
      pathJoin(exeDir, "..\\..\\..\\models\\vad\\silero_vad.onnx"),
      pathJoin(modelsDir, "silero_vad.onnx"),
      "D:\\astrbot-voice-libs\\sensevoice\\silero_vad.onnx",
  };
  vadModelPath = "";
  for (const auto &c : vadCands) {
    if (fileExists(c)) {
      vadModelPath = c;
      break;
    }
  }

  loadModels(*this);

  port = portOverride;
  logf("init: exeDir=%s resDir=%s webDir=%s dataDir=%s ffmpeg=%s (%s) sherpa=%s genai=%s qwen=%s vad=%s models=%zu",
       exeDir.c_str(), resDir.c_str(), webDir.c_str(), dataDir.c_str(),
       ffmpegPath.c_str(), ffmpegVersion.c_str(), sherpaDir.c_str(),
       genaiDir.c_str(), qwenDir.c_str(), vadModelPath.c_str(), models.size());
  if (err) err->clear();
  return true;
}

void App::shutdown() { logLine("shutdown"); }

// ------------------------------ Jobs management ----------------------------
std::shared_ptr<Job> App::startJob(const std::string &type,
                                   const std::string &prefix,
                                   std::function<void(std::shared_ptr<Job>)> fn) {
  auto job = std::make_shared<Job>(newId(prefix), type);
  job->state.store(static_cast<int>(JobState::Running));
  {
    std::lock_guard<std::mutex> lk(jobsMu);
    jobs[job->id] = job;
    jobOrder.push_back(job->id);
    // prune old finished jobs beyond 200
    while (jobOrder.size() > 200) {
      auto it = jobs.find(jobOrder.front());
      if (it != jobs.end()) {
        auto st = static_cast<JobState>(it->second->state.load());
        if (st == JobState::Running || st == JobState::Queued) break;
        jobs.erase(it);
      }
      jobOrder.erase(jobOrder.begin());
    }
  }
  std::thread([this, job, fn = std::move(fn)] {
    try {
      fn(job);
    } catch (const std::exception &e) {
      job->fail(std::string("任务异常: ") + e.what());
    } catch (...) {
      job->fail("任务异常（未知错误）");
    }
    if (static_cast<JobState>(job->state.load()) == JobState::Running) {
      if (job->cancelled())
        job->markCancelled();
      else
        job->complete(Json());
    }
    logf("job %s (%s) finished: %s", job->id.c_str(), job->type.c_str(),
         job->stateStr().c_str());
  }).detach();
  return job;
}

std::shared_ptr<Job> App::runJobInline(const std::string &type,
                                       const std::string &prefix,
                                       std::function<void(std::shared_ptr<Job>)> fn) {
  auto job = std::make_shared<Job>(newId(prefix), type);
  job->state.store(static_cast<int>(JobState::Running));
  {
    std::lock_guard<std::mutex> lk(jobsMu);
    jobs[job->id] = job;
    jobOrder.push_back(job->id);
  }
  try {
    fn(job);
  } catch (const std::exception &e) {
    job->fail(std::string("任务异常: ") + e.what());
  } catch (...) {
    job->fail("任务异常（未知错误）");
  }
  if (static_cast<JobState>(job->state.load()) == JobState::Running) {
    if (job->cancelled())
      job->markCancelled();
    else
      job->complete(Json());
  }
  return job;
}

std::shared_ptr<Job> App::getJob(const std::string &id) {
  std::lock_guard<std::mutex> lk(jobsMu);
  auto it = jobs.find(id);
  return it == jobs.end() ? nullptr : it->second;
}

Json App::jobsJson() {
  std::lock_guard<std::mutex> lk(jobsMu);
  Json arr = Json::array();
  int n = 0;
  for (auto it = jobOrder.rbegin(); it != jobOrder.rend() && n < 20;
       ++it, ++n) {
    auto jt = jobs.find(*it);
    if (jt != jobs.end()) arr.push(jt->second->toJson());
  }
  return arr;
}

bool App::cancelJob(const std::string &id) {
  auto job = getJob(id);
  if (!job) return false;
  job->cancelRequested.store(true);
  if (static_cast<JobState>(job->state.load()) == JobState::Queued)
    job->markCancelled();
  logf("job cancel requested: %s", id.c_str());
  return true;
}

// ------------------------------ HTTP ---------------------------------------
static std::string builtinPlaceholderHtml() {
  return R"HTML(<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>WeiweiSub</title><style>
html,body{margin:0;height:100%;background:#0b0d12;color:#e8ecf4;font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif}
.wrap{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px}
h1{font-size:28px;font-weight:650;letter-spacing:.5px;margin:0;background:linear-gradient(90deg,#7aa2ff,#c084fc);-webkit-background-clip:text;color:transparent}
p{color:#8b93a7;margin:0}.tag{padding:3px 10px;border-radius:99px;background:#171b26;border:1px solid #262c3d;color:#9aa4bb;font-size:12px}
</style></head><body><div class="wrap"><div class="tag">WeiweiSub · Windows 本机服务已就绪</div>
<h1>共享前端尚未构建</h1><p>请先构建 weiweiSub/web/，然后重新启动应用。本机 API 已可用。</p></div></body></html>)HTML";
}

HttpResponse App::handleStatic(const HttpRequest &req) {
  if (req.method != "GET" && req.method != "HEAD")
    return jsonError(405, "不支持的请求方法", "method_not_allowed");
  std::string rel = req.path;
  if (rel == "/" || rel.empty()) rel = "/index.html";
  if (rel[0] == '/') rel = rel.substr(1);
  // Reject traversal / absolute / drive paths.
  if (rel.find("..") != std::string::npos || rel.find(':') != std::string::npos ||
      (!rel.empty() && rel[0] == '\\')) {
    return jsonError(403, "非法路径", "forbidden");
  }
  std::string relWin = replaceAll(rel, "/", "\\");
  std::string full = webDir.empty() ? "" : pathJoin(webDir, relWin);
  if ((webDir.empty() || !fileExists(full)) && rel == "index.html") {
    HttpResponse r;
    r.status = 200;
    r.contentType = "text/html; charset=utf-8";
    r.body = builtinPlaceholderHtml();
    return r;
  }
  if (webDir.empty() || !fileExists(full)) {
    HttpResponse r;
    r.status = 404;
    r.contentType = "text/plain; charset=utf-8";
    r.body = "404 Not Found";
    return r;
  }
  std::string data;
  if (!readFileBytes(full, data)) {
    HttpResponse r;
    r.status = 500;
    r.contentType = "text/plain; charset=utf-8";
    r.body = "500 Read Failed";
    return r;
  }
  HttpResponse r;
  r.status = 200;
  r.contentType = mimeForExt(pathExt(full));
  r.body = std::move(data);
  return r;
}

HttpResponse App::handleMedia(const HttpRequest &req) {
  if (req.method != "GET" && req.method != "HEAD")
    return jsonError(405, "不支持的请求方法", "method_not_allowed");
  std::string path = req.param("path");
  if (path.empty()) return jsonError(400, "缺少 path 参数", "bad_request");
  if (!fileExists(path)) return jsonError(404, "媒体文件不存在", "not_found");
  long long size = fileSize(path);
  if (size < 0) return jsonError(404, "媒体文件不存在", "not_found");

  std::string range = req.header("range");
  long long start = 0, end = size - 1;
  int status = 200;
  if (!range.empty() && startsWithI(range, "bytes=")) {
    std::string spec = trim(range.substr(6));
    size_t comma = spec.find(',');
    if (comma != std::string::npos) spec = spec.substr(0, comma);
    size_t dash = spec.find('-');
    if (dash == std::string::npos)
      return jsonError(416, "无效的 Range", "bad_range");
    std::string a = trim(spec.substr(0, dash));
    std::string b = trim(spec.substr(dash + 1));
    if (a.empty()) {
      // suffix range: last N bytes
      long long suffix = std::atoll(b.c_str());
      if (suffix <= 0) return jsonError(416, "无效的 Range", "bad_range");
      start = std::max(0LL, size - suffix);
      end = size - 1;
    } else {
      start = std::atoll(a.c_str());
      end = b.empty() ? size - 1 : std::atoll(b.c_str());
    }
    if (start < 0 || start >= size || end < start) {
      HttpResponse r = jsonError(416, "请求范围超出文件大小", "bad_range");
      r.headers.push_back({"Content-Range", "bytes */" + std::to_string(size)});
      return r;
    }
    if (end >= size) end = size - 1;
    status = 206;
  }
  HttpResponse r;
  r.status = status;
  r.contentType = mimeForExt(pathExt(path));
  r.streamFile = path;
  r.streamStart = start;
  r.streamEnd = end;
  r.headers.push_back({"Accept-Ranges", "bytes"});
  if (status == 206) {
    r.headers.push_back({"Content-Range", "bytes " + std::to_string(start) +
                                              "-" + std::to_string(end) + "/" +
                                              std::to_string(size)});
  }
  return r;
}

HttpResponse App::handleRequest(const HttpRequest &req) {
  if (req.path == "/media") return handleMedia(req);
  if (startsWith(req.path, "/api/")) return handleApi(req);
  return handleStatic(req);
}

}  // namespace ww
