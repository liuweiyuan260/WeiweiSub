// WeiweiSub local HTTP API router (docs/API.md v1).
#include "app.hpp"

#include <algorithm>

namespace ww {

static std::string lowerPath(const std::string &p) {
  std::string s = p;
  for (auto &c : s) {
    if (c == '/') c = '\\';
    else if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  }
  return s;
}

static std::string fullPathOf(const std::string &p) {
  wchar_t buf[4096];
  DWORD n = GetFullPathNameW(w(p).c_str(), 4096, buf, nullptr);
  if (n == 0 || n >= 4096) return p;
  return u8(std::wstring(buf, n));
}

static bool pathInsideDir(const std::string &file, const std::string &dir) {
  std::string f = lowerPath(fullPathOf(file));
  std::string d = lowerPath(fullPathOf(dir));
  if (!d.empty() && d.back() != '\\') d += '\\';
  return f.size() > d.size() && f.compare(0, d.size(), d) == 0;
}

static std::string windowActionFromString(const std::string &a) {
  if (a == "minimize") return "minimize";
  if (a == "maximize" || a == "toggleMaximize") return "toggleMaximize";
  if (a == "restore") return "restore";
  if (a == "close") return "close";
  if (a == "drag") return "drag";
  return "";
}

HttpResponse App::handleApi(const HttpRequest &req) {
  App &app = *this;
  const std::string &m = req.method;
  const std::string &p = req.path;

  auto parseBody = [&](Json &body, HttpResponse &errResp) -> bool {
    if (req.body.empty()) {
      body = Json::object();
      return true;
    }
    std::string perr;
    body = Json::parse(req.body, &perr);
    if (!perr.empty()) {
      errResp = jsonError(400, "请求体不是有效的 JSON：" + perr, "bad_json");
      return false;
    }
    if (!body.isObject()) {
      errResp = jsonError(400, "请求体必须是 JSON 对象", "bad_json");
      return false;
    }
    return true;
  };

  // ---------------- GET ----------------
  if (m == "GET" || m == "HEAD") {
    if (p == "/api/health") return jsonOk(healthJson(app));
    if (p == "/api/models") return jsonOk(modelsJson(app));
    if (p == "/api/job") {
      std::string id = req.param("id");
      if (id.empty()) return jsonError(400, "缺少 id 参数", "bad_request");
      auto job = app.getJob(id);
      if (!job) return jsonError(404, "任务不存在: " + id, "job_not_found");
      Json j = job->toJson();
      j["ok"] = true;
      return jsonOk(j);
    }
    if (p == "/api/jobs") {
      Json root = Json::object();
      root["ok"] = true;
      root["jobs"] = app.jobsJson();
      return jsonOk(root);
    }
    if (p == "/api/settings") {
      return jsonOk(settingsJson(app));
    }
    if (p == "/api/file") {
      std::string path = req.param("path");
      if (path.empty()) return jsonError(400, "缺少 path 参数", "bad_request");
      if (!fileExists(path)) return jsonError(404, "文件不存在", "not_found");
      if (!pathInsideDir(path, app.storageState().exportsDir)) {
        // Contract: exportsDir only (v1.1: current, possibly reconfigured, exportsDir).
        return jsonError(403, "仅允许读取导出目录中的文件", "forbidden");
      }
      std::string text = readFileText(path);
      if (text.size() > 32 * 1024 * 1024)
        return jsonError(413, "文件过大，无法预览", "too_large");
      HttpResponse r;
      r.status = 200;
      r.contentType = "text/plain; charset=utf-8";
      r.body = text;
      return r;
    }
    if (p == "/api/project") {
      Json root = Json::object();
      root["ok"] = true;
      std::string text = readFileText(pathJoin(app.dataDir, "project.json"));
      Json proj;
      if (!text.empty()) {
        std::string perr;
        proj = Json::parse(text, &perr);
        if (!perr.empty()) proj = Json();
      }
      root["project"] = proj;
      return jsonOk(root);
    }
    if (p == "/api/window/action") {
      std::string action = windowActionFromString(req.param("action"));
      if (action.empty()) return jsonError(400, "未知的窗口操作", "bad_action");
      if (app.onWindowAction) app.onWindowAction(action);
      Json j = Json::object();
      j["ok"] = true;
      return jsonOk(j);
    }
    return jsonError(404, "接口不存在: " + p, "not_found");
  }

  if (m != "POST") return jsonError(405, "不支持的请求方法", "method_not_allowed");

  // ---------------- POST ----------------
  Json body;
  {
    HttpResponse errResp;
    if (!parseBody(body, errResp)) return errResp;
  }

  if (p == "/api/settings/storage") {
    return updateStorageSettings(app, body);
  }
  if (p == "/api/models/download") {
    std::string id = body["id"].asString();
    if (id.empty()) return jsonError(400, "缺少模型 id", "bad_request");
    int status = 200;
    std::string err;
    std::string ecode;
    Json edetails;
    Json res = startModelDownload(app, id, &status, &err, &ecode, &edetails);
    if (status != 200) {
      // Preserve structured error bodies (insufficient_space + details, busy, ...).
      Json e = Json::object();
      e["ok"] = false;
      e["error"] = err.empty() ? "模型下载失败" : err;
      e["code"] = ecode.empty() ? (status == 404 ? "model_not_found" : "download_error") : ecode;
      if (!edetails.isNull()) e["details"] = edetails;
      HttpResponse r;
      r.status = status;
      r.contentType = "application/json; charset=utf-8";
      r.body = e.dump();
      return r;
    }
    res["ok"] = true;
    return jsonOk(res);
  }
  if (p == "/api/models/cancel") {
    std::string id = body["id"].asString();
    if (id.empty()) return jsonError(400, "缺少模型 id", "bad_request");
    std::string err;
    cancelModelDownload(app, id, &err);
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  if (p == "/api/models/remove") {
    std::string id = body["id"].asString();
    if (id.empty()) return jsonError(400, "缺少模型 id", "bad_request");
    std::string err;
    if (!removeModel(app, id, &err))
      return jsonError(409, err.empty() ? "无法删除模型" : err, "model_busy");
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  if (p == "/api/job/cancel") {
    std::string id = body["id"].asString();
    if (id.empty()) return jsonError(400, "缺少任务 id", "bad_request");
    if (!app.cancelJob(id)) return jsonError(404, "任务不存在: " + id, "job_not_found");
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  if (p == "/api/media/pick") {
    std::string outPath;
    bool cancelled = false;
    std::string err;
    bool ok = pickMediaFile(outPath, &cancelled, &err);
    if (!ok) {
      if (cancelled) {
        Json j = Json::object();
        j["ok"] = false;
        j["cancelled"] = true;
        return jsonOk(j);
      }
      return jsonError(500, err.empty() ? "无法打开文件选择器" : err, "pick_failed");
    }
    std::string perr;
    Json media = probeMedia(outPath, app.ffmpegPath, &perr);
    if (media.isNull())
      return jsonError(400, perr.empty() ? "无法解析媒体文件" : perr, "bad_media");
    Json j = Json::object();
    j["ok"] = true;
    j["media"] = media;
    return jsonOk(j);
  }
  if (p == "/api/media/inspect") {
    std::string path = body["path"].asString();
    if (path.empty()) return jsonError(400, "缺少 path 参数", "bad_request");
    if (!fileExists(path)) return jsonError(404, "文件不存在: " + path, "not_found");
    std::string err;
    Json media = probeMedia(path, app.ffmpegPath, &err);
    if (media.isNull())
      return jsonError(400, err.empty() ? "无法解析媒体文件" : err, "bad_media");
    Json j = Json::object();
    j["ok"] = true;
    j["media"] = media;
    return jsonOk(j);
  }
  if (p == "/api/media/waveform") {
    std::string path = body["path"].asString();
    if (path.empty()) return jsonError(400, "缺少 path 参数", "bad_request");
    if (!fileExists(path)) return jsonError(404, "文件不存在: " + path, "not_found");
    int buckets = static_cast<int>(body["buckets"].asInt(600));
    std::string err;
    Json wf = waveformData(path, buckets, app.ffmpegPath, &err);
    if (wf.isNull())
      return jsonError(500, err.empty() ? "波形生成失败" : err, "waveform_failed");
    wf["ok"] = true;
    return jsonOk(wf);
  }
  if (p == "/api/record/start") {
    if (!recordingSupported())
      return jsonError(501, "当前设备不支持录音（未检测到麦克风）", "record_unsupported");
    std::string err;
    auto sdirs = app.storageState();
    if (!recordStart(&err, sdirs.mediaDir))
      return jsonError(500, err.empty() ? "无法开始录音" : err, "record_failed");
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  if (p == "/api/record/stop") {
    std::string err;
    Json media = recordStop(app.ffmpegPath, &err);
    if (media.isNull())
      return jsonError(400, err.empty() ? "当前没有正在进行的录音" : err, "record_failed");
    Json j = Json::object();
    j["ok"] = true;
    j["media"] = media;
    return jsonOk(j);
  }
  if (p == "/api/transcribe") {
    std::string path = body["path"].asString();
    std::string modelId = body["modelId"].asString("sensevoice");
    if (modelId.empty()) modelId = "sensevoice";
    if (path.empty()) return jsonError(400, "缺少素材路径 path", "bad_request");
    if (!fileExists(path)) return jsonError(404, "素材文件不存在: " + path, "not_found");
    if (app.ffmpegPath.empty() || !app.ffmpegOk)
      return jsonError(503, "FFmpeg 不可用，无法转写", "ffmpeg_unavailable");
    // Runtime checks.
    {
      bool sherpaOk = !app.sherpaDir.empty() &&
                      fileExists(pathJoin(app.sherpaDir, "sherpa-onnx-c-api.dll"));
      if (!sherpaOk)
        return jsonError(503, "语音识别运行时不可用（sherpa-onnx）", "asr_unavailable");
      if (app.vadModelPath.empty() || !fileExists(app.vadModelPath))
        return jsonError(503, "Silero VAD 模型缺失，无法转写", "asr_unavailable");
    }
    {
      bool found = false;
      std::string name = modelId;
      {
        std::lock_guard<std::mutex> lk(app.modelsMu);
        for (const auto &md : app.models)
          if (md.id == modelId) {
            found = true;
            name = md.name;
            break;
          }
      }
      if (!found) return jsonError(400, "未知的识别模型: " + modelId, "model_not_found");
      if (!modelDownloaded(app, modelId))
        return jsonError(400, "模型尚未下载：" + name + "。请先在模型中心下载。",
                         "model_missing");
    }
    // Media must contain audio.
    {
      std::string perr;
      Json mi = probeMedia(path, app.ffmpegPath, &perr);
      if (mi.isNull())
        return jsonError(400, perr.empty() ? "无法解析媒体文件" : perr, "bad_media");
      if (!mi["hasAudio"].asBool())
        return jsonError(400, "文件不包含音频轨，无法转写", "no_audio");
    }
    std::string language = body["language"].asString("auto");
    if (language != "auto" && language != "zh" && language != "en" &&
        language != "ja" && language != "ko" && language != "yue")
      language = "auto";
    int maxChars = static_cast<int>(body["maxChars"].asInt(18));
    if (maxChars < 8) maxChars = 8;
    if (maxChars > 40) maxChars = 40;
    auto job = app.startJob("transcribe", "tr",
                            [&app, path, modelId, language, maxChars](
                                std::shared_ptr<Job> j) {
                              runTranscribeJob(app, j, path, modelId, language,
                                               maxChars);
                            });
    {
      std::lock_guard<std::mutex> lk(job->mu);
      job->modelId = modelId;
    }
    Json j = Json::object();
    j["ok"] = true;
    j["jobId"] = job->id;
    return jsonOk(j);
  }
  if (p == "/api/llm/correct") {
    std::string level = body["level"].asString("standard");
    if (level != "standard" && level != "strict") level = "standard";
    std::vector<Cue> cues;
    if (body.contains("cues") && body["cues"].isArray()) {
      int n = 0;
      for (const auto &c : body["cues"].items()) {
        Cue cue;
        cue.id = c["id"].asString();
        if (cue.id.empty()) cue.id = "c" + std::to_string(++n);
        cue.text = c["text"].asString();
        if (c.contains("start")) cue.start = c["start"].asInt();
        if (c.contains("end")) cue.end = c["end"].asInt();
        cue.speaker = c["speaker"].asString();
        cues.push_back(cue);
      }
    }
    if (cues.empty()) return jsonError(400, "没有需要校对的字幕", "bad_request");
    std::string qerr;
    if (!qwenPreloadCheck(app, &qerr)) {
      Json j = Json::object();
      j["ok"] = false;
      j["error"] = "Qwen 纠错模型不可用";
      j["code"] = "qwen_unavailable";
      j["detail"] = qerr;
      HttpResponse r;
      r.status = 503;
      r.body = j.dump();
      return r;
    }
    auto job = app.startJob(
        "correct", "llm",
        [&app, cues, level](std::shared_ptr<Job> j) {
          runCorrectJob(app, j, cues, level);
        });
    Json j = Json::object();
    j["ok"] = true;
    j["jobId"] = job->id;
    return jsonOk(j);
  }
  if (p == "/api/burn") {
    std::string media = body["media"].asString();
    if (media.empty()) return jsonError(400, "缺少素材路径 media", "bad_request");
    if (!fileExists(media)) return jsonError(404, "素材文件不存在: " + media, "not_found");
    if (app.ffmpegPath.empty() || !app.ffmpegOk)
      return jsonError(503, "FFmpeg 不可用，无法烧录", "ffmpeg_unavailable");
    std::vector<Cue> cues = cuesFromJson(body["cues"]);
    if (cues.empty()) return jsonError(400, "没有可烧录的字幕", "bad_request");
    {
      std::string perr;
      Json mi = probeMedia(media, app.ffmpegPath, &perr);
      if (mi.isNull())
        return jsonError(400, perr.empty() ? "无法解析素材" : perr, "bad_media");
      if (!mi["hasVideo"].asBool())
        return jsonError(400, "仅支持含视频轨的文件", "no_video");
    }
    Json style = body.contains("style") && body["style"].isObject() ? body["style"] : Json::object();
    int crf = static_cast<int>(body["crf"].asInt(20));
    if (crf < 16) crf = 16;
    if (crf > 28) crf = 28;
    std::string preset = lowerAscii(body["preset"].asString("medium"));
    if (preset != "ultrafast" && preset != "fast" && preset != "medium" &&
        preset != "slow" && preset != "veryslow")
      preset = "medium";
    std::string outputName = body["outputName"].asString();
    // v1.1: write to the current (configurable) videosDir; ensure writable + >=100MB free.
    {
      auto sdirs = app.storageState();
      HttpResponse pre;
      if (!preflightOutputDir(app, sdirs.videosDir, "videosDir", "视频目录", &pre))
        return pre;
    }
    auto job = app.startJob(
        "burn", "burn",
        [&app, media, cues, style, crf, preset, outputName](
            std::shared_ptr<Job> j) {
          runBurnJob(app, j, media, cues, style, crf, preset, outputName);
        });
    Json j = Json::object();
    j["ok"] = true;
    j["jobId"] = job->id;
    return jsonOk(j);
  }
  if (p == "/api/export") {
    std::string format = lowerAscii(body["format"].asString("srt"));
    if (format != "srt" && format != "vtt" && format != "ass" &&
        format != "txt" && format != "lrc")
      return jsonError(400, "不支持的导出格式: " + format, "bad_format");
    std::vector<Cue> cues = cuesFromJson(body["cues"]);
    if (cues.empty()) return jsonError(400, "没有可导出的字幕", "bad_request");
    Json style = body.contains("style") && body["style"].isObject() ? body["style"] : Json::object();
    std::string title = body["title"].asString();
    bool includeTimestamps = body["includeTimestamps"].asBool(false);
    bool includeSpeakers = body["includeSpeakers"].asBool(false);
    std::string outputName = body["outputName"].asString();
    // v1.1: write to the current (configurable) exportsDir; ensure writable + >=100MB free.
    {
      auto sdirs = app.storageState();
      HttpResponse pre;
      if (!preflightOutputDir(app, sdirs.exportsDir, "exportsDir", "导出目录", &pre))
        return pre;
    }
    auto job = app.runJobInline(
        "export", "exp",
        [&app, format, cues, style, title, includeTimestamps, includeSpeakers,
         outputName](std::shared_ptr<Job> j) {
          runExportJob(app, j, format, cues, style, title, includeTimestamps,
                       includeSpeakers, outputName);
        });
    Json j = Json::object();
    j["ok"] = true;
    j["jobId"] = job->id;
    return jsonOk(j);
  }
  if (p == "/api/system/pick-folder") {
    // Headless mode: no native UI available (contract: 501).
    if (app.headless || app.noWebview || !app.hwnd)
      return jsonError(501, "当前为无界面模式，无法打开文件夹选择器", "headless");
    std::string title = body["title"].asString("选择存储位置");
    std::string startPath = body["startPath"].asString();
    std::string out;
    bool cancelled = false;
    bool busy = false;
    std::string err;
    bool ok = pickFolderDialog(app, title, startPath, out, &cancelled, &err, &busy);
    if (!ok) {
      if (cancelled) {
        Json j = Json::object();
        j["ok"] = false;
        j["cancelled"] = true;
        return jsonOk(j);
      }
      if (busy)
        return jsonError(409, "文件夹选择器已打开，请先完成当前选择", "picker_busy");
      return jsonError(500, err.empty() ? "无法打开文件夹选择器" : err,
                       "pick_folder_failed");
    }
    Json j = Json::object();
    j["ok"] = true;
    j["path"] = out;
    return jsonOk(j);
  }
  if (p == "/api/system/open") {
    std::string path = body["path"].asString();
    if (path.empty()) return jsonError(400, "缺少 path 参数", "bad_request");
    if (!fileExists(path) && !dirExists(path))
      return jsonError(404, "路径不存在: " + path, "not_found");
    if (!shellOpen(path))
      return jsonError(500, "无法打开路径: " + path, "open_failed");
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  if (p == "/api/system/share") {
    std::string path = body["path"].asString();
    if (path.empty()) return jsonError(400, "缺少 path 参数", "bad_request");
    bool ok = false;
    if (fileExists(path)) ok = revealInExplorer(path);
    else if (dirExists(path)) ok = shellOpen(path);
    if (!ok) return jsonError(500, "无法打开所在位置", "share_failed");
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  if (p == "/api/quit") {
    if (app.onQuit) app.onQuit();
    else app.quitRequested = true;
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  if (p == "/api/window/action") {
    std::string action = windowActionFromString(body["action"].asString());
    if (action.empty()) return jsonError(400, "未知的窗口操作", "bad_action");
    if (app.onWindowAction) app.onWindowAction(action);
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  if (p == "/api/project") {
    // Persist arbitrary project JSON; reject non-object.
    if (!body.isObject()) return jsonError(400, "项目数据必须是 JSON 对象", "bad_request");
    if (!writeFileText(pathJoin(app.dataDir, "project.json"), body.dump()))
      return jsonError(500, "保存项目失败", "write_failed");
    Json j = Json::object();
    j["ok"] = true;
    return jsonOk(j);
  }
  return jsonError(404, "接口不存在: " + p, "not_found");
}

}  // namespace ww
