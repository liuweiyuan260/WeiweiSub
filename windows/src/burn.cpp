// WeiweiSub burn-in (FFmpeg + libass) and subtitle exports (SRT/VTT/ASS/TXT/LRC).
#include "app.hpp"

#include "proc.hpp"

#include <algorithm>
#include <cmath>

namespace ww {

// ---------------------------------------------------------------- style
struct StyleOpts {
  std::string font = "sans";
  double fontSize = 46;
  bool bold = true;
  std::string textColor = "#FFFFFF";
  std::string outlineColor = "#000000";
  double outlineWidth = 3;
  double shadow = 1;
  double textOpacity = 1;
  bool bgEnabled = false;
  std::string bgColor = "#000000";
  double bgOpacity = 0.55;
  std::string position = "bottom";
  double marginV = 56;
  std::string align = "center";
  double maxWidth = 84;
  double lineHeight = 1.25;
};

static double clampd(double v, double lo, double hi) {
  if (!(v == v)) return lo;  // NaN
  return std::max(lo, std::min(hi, v));
}

static std::string jstr(const Json &j, const char *k, const std::string &def) {
  if (j.contains(k) && j[k].isString()) return j[k].asString();
  return def;
}
static double jnum(const Json &j, const char *k, double def) {
  if (j.contains(k) && (j[k].isNumber() || j[k].isString())) return j[k].asDouble(def);
  return def;
}
static bool jbool(const Json &j, const char *k, bool def) {
  if (j.contains(k) && j[k].isBool()) return j[k].asBool();
  return def;
}

static StyleOpts parseStyle(const Json &j) {
  StyleOpts s;
  s.font = jstr(j, "font", "sans");
  s.fontSize = clampd(jnum(j, "fontSize", 46), 8, 300);
  s.bold = jbool(j, "bold", true);
  s.textColor = jstr(j, "textColor", "#FFFFFF");
  s.outlineColor = jstr(j, "outlineColor", "#000000");
  s.outlineWidth = clampd(jnum(j, "outlineWidth", 3), 0, 24);
  s.shadow = clampd(jnum(j, "shadow", 1), 0, 10);
  s.textOpacity = clampd(jnum(j, "textOpacity", 1), 0, 1);
  s.bgEnabled = jbool(j, "bgEnabled", false);
  s.bgColor = jstr(j, "bgColor", "#000000");
  s.bgOpacity = clampd(jnum(j, "bgOpacity", 0.55), 0, 1);
  s.position = jstr(j, "position", "bottom");
  s.marginV = clampd(jnum(j, "marginV", 56), 0, 800);
  s.align = jstr(j, "align", "center");
  s.maxWidth = clampd(jnum(j, "maxWidth", 84), 30, 100);
  s.lineHeight = clampd(jnum(j, "lineHeight", 1.25), 1.0, 2.0);
  return s;
}

// ---------------------------------------------------------------- formatters
static std::string pad2(int v) {
  char b[8];
  std::snprintf(b, sizeof(b), "%02d", v);
  return b;
}

static std::string fmtSrt(long long ms) {
  if (ms < 0) ms = 0;
  long long h = ms / 3600000, m = (ms / 60000) % 60, s = (ms / 1000) % 60,
            z = ms % 1000;
  char b[32];
  std::snprintf(b, sizeof(b), "%02lld:%02lld:%02lld,%03lld", h, m, s, z);
  return b;
}
static std::string fmtVtt(long long ms) {
  if (ms < 0) ms = 0;
  long long h = ms / 3600000, m = (ms / 60000) % 60, s = (ms / 1000) % 60,
            z = ms % 1000;
  char b[32];
  std::snprintf(b, sizeof(b), "%02lld:%02lld:%02lld.%03lld", h, m, s, z);
  return b;
}
static std::string fmtAss(long long ms) {
  if (ms < 0) ms = 0;
  long long h = ms / 3600000, m = (ms / 60000) % 60, s = (ms / 1000) % 60,
            cs = (ms % 1000) / 10;
  char b[32];
  std::snprintf(b, sizeof(b), "%lld:%02lld:%02lld.%02lld", h, m, s, cs);
  return b;
}
static std::string fmtClock(long long ms) {
  if (ms < 0) ms = 0;
  long long h = ms / 3600000, m = (ms / 60000) % 60, s = (ms / 1000) % 60;
  char b[32];
  if (h > 0)
    std::snprintf(b, sizeof(b), "%lld:%02lld:%02lld", h, m, s);
  else
    std::snprintf(b, sizeof(b), "%02lld:%02lld", m, s);
  return b;
}
static std::string fmtLrc(long long ms) {
  if (ms < 0) ms = 0;
  long long m = ms / 60000, s = (ms / 1000) % 60, cs = (ms % 1000) / 10;
  char b[32];
  std::snprintf(b, sizeof(b), "[%02lld:%02lld.%02lld]", m, s, cs);
  return b;
}

static std::string textOf(const Cue &c, bool includeSpeakers) {
  std::string t = c.text;
  if (includeSpeakers && !c.speaker.empty()) t = c.speaker + ": " + t;
  return t;
}

// ---------------------------------------------------------------- export writers
std::string buildSrt(const std::vector<Cue> &cues, bool includeSpeakers) {
  std::string out;
  for (size_t i = 0; i < cues.size(); i++) {
    if (i) out += "\n";
    out += std::to_string(i + 1) + "\n" + fmtSrt(cues[i].start) + " --> " +
           fmtSrt(cues[i].end) + "\n" + textOf(cues[i], includeSpeakers) + "\n";
  }
  if (out.empty()) out = "\n";
  return out;
}

std::string buildVtt(const std::vector<Cue> &cues, const std::string &title,
                     bool includeSpeakers) {
  std::string out = "WEBVTT";
  if (!title.empty()) out += "\nNOTE " + title;
  out += "\n\n";
  for (size_t i = 0; i < cues.size(); i++) {
    if (i) out += "\n";
    out += std::to_string(i + 1) + "\n" + fmtVtt(cues[i].start) + " --> " +
           fmtVtt(cues[i].end) + "\n" + textOf(cues[i], includeSpeakers) + "\n";
  }
  return out;
}

std::string buildTxt(const std::vector<Cue> &cues, bool includeTimestamps,
                     bool includeSpeakers) {
  std::string out;
  for (size_t i = 0; i < cues.size(); i++) {
    std::string line = textOf(cues[i], includeSpeakers);
    if (includeTimestamps) line = "[" + fmtClock(cues[i].start) + "] " + line;
    out += line + "\n";
  }
  return out;
}

std::string buildLrc(const std::vector<Cue> &cues, const std::string &title,
                     bool includeSpeakers) {
  std::string out = "[ti:" + title + "]\n";
  for (size_t i = 0; i < cues.size(); i++) {
    out += fmtLrc(cues[i].start) + textOf(cues[i], includeSpeakers) + "\n";
  }
  return out;
}

static std::string assColor(const std::string &hexIn, double alpha) {
  std::string h = hexIn;
  if (!h.empty() && h[0] == '#') h = h.substr(1);
  if (h.size() == 3)
    h = std::string{h[0], h[0], h[1], h[1], h[2], h[2]};
  if (h.size() != 6) h = "000000";
  auto hv = [](char c) -> int {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return 0;
  };
  int r = hv(h[0]) * 16 + hv(h[1]);
  int g = hv(h[2]) * 16 + hv(h[3]);
  int b = hv(h[4]) * 16 + hv(h[5]);
  int a = static_cast<int>(std::lround(clampd(alpha, 0, 1) * 255.0));
  char buf[24];
  std::snprintf(buf, sizeof(buf), "&H%02X%02X%02X%02X", a, b, g, r);
  return buf;
}

static std::string assEscape(const std::string &in) {
  std::string out;
  out.reserve(in.size() + 8);
  for (size_t i = 0; i < in.size(); i++) {
    char c = in[i];
    if (c == '{' || c == '}') continue;
    if (c == '\r') continue;
    if (c == '\n') {
      out += "\\N";
      continue;
    }
    out += c;
  }
  return out;
}

std::string buildAss(const std::vector<Cue> &cues, const Json &styleJson,
                     int width, int height, const std::string &title,
                     bool includeSpeakers) {
  StyleOpts st = parseStyle(styleJson);
  int playResX = 1920, playResY = 1080;
  if (width > 0 && height > 0) {
    playResY = 1080;
    playResX = static_cast<int>(std::lround(1080.0 * width / height));
    playResX = std::max(320, std::min(4096, playResX));
  }
  static const std::map<std::string, std::string> fontMap = {
      {"sans", "Microsoft YaHei"}, {"serif", "SimSun"},
      {"round", "YouYuan"},        {"mono", "Consolas"}};
  auto fit = fontMap.find(st.font);
  std::string fontName = fit == fontMap.end() ? "Microsoft YaHei" : fit->second;

  int alignment;
  if (st.position == "top")
    alignment = st.align == "left" ? 7 : (st.align == "right" ? 9 : 8);
  else if (st.position == "center")
    alignment = st.align == "left" ? 4 : (st.align == "right" ? 6 : 5);
  else
    alignment = st.align == "left" ? 1 : (st.align == "right" ? 3 : 2);

  double outlineAlpha = st.bgEnabled ? (1.0 - st.bgOpacity) : 0.0;
  std::string outlineColour = st.bgEnabled ? assColor(st.bgColor, outlineAlpha)
                                           : assColor(st.outlineColor, 0);
  std::string primary = assColor(st.textColor, 1.0 - st.textOpacity);
  std::string back = assColor("#000000", 0.55);
  int borderStyle = st.bgEnabled ? 3 : 1;
  // Match the preview: ASS BorderStyle=3 uses OutlineColour for the box and Outline
  // as uniform padding (0.14em); no shadow on the box.
  double outline = st.bgEnabled ? std::max(3.0, 0.14 * st.fontSize) : st.outlineWidth;
  double shadow = st.bgEnabled ? 0.0 : st.shadow;
  // libass renders Fontsize ~0.69x of a CSS em; compensate so burnt text matches the
  // WebView preview (same 1.45 factor as the Android Ass builder).
  double assFontSize = st.fontSize * 1.45;
  int marginSide =
      static_cast<int>(std::lround(playResX * (100.0 - st.maxWidth) / 200.0));
  if (marginSide < 0) marginSide = 0;

  std::string titleClean = replaceAll(replaceAll(title, "\r", " "), "\n", " ");
  if (titleClean.empty()) titleClean = "WeiweiSub";
  std::string out;
  out += "[Script Info]\n";
  out += "; Generated by WeiweiSub\n";
  out += "Title: " + titleClean + "\n";
  out += "ScriptType: v4.00+\n";
  out += "PlayResX: " + std::to_string(playResX) + "\n";
  out += "PlayResY: " + std::to_string(playResY) + "\n";
  out += "WrapStyle: 0\n";
  out += "ScaledBorderAndShadow: yes\n";
  out += "YCbCr Matrix: TV.709\n\n";
  out += "[V4+ Styles]\n";
  out += "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
         "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
         "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
         "Alignment, MarginL, MarginR, MarginV, Encoding\n";
  char styleBuf[1024];
  std::snprintf(styleBuf, sizeof(styleBuf),
                "Style: Default,%s,%.2f,%s,%s,%s,%s,%d,0,0,0,100,100,0,0,%d,%.2f,%.2f,%d,%d,%d,%d,1\n",
                fontName.c_str(), assFontSize, primary.c_str(), primary.c_str(),
                outlineColour.c_str(), back.c_str(), st.bold ? -1 : 0,
                borderStyle, outline, shadow, alignment, marginSide,
                marginSide, static_cast<int>(std::lround(st.marginV)));
  out += styleBuf;
  out += "\n[Events]\n";
  out += "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, "
         "Effect, Text\n";
  for (const auto &c : cues) {
    std::string txt = assEscape(c.text);
    if (includeSpeakers && !c.speaker.empty())
      txt = assEscape(c.speaker) + ": " + txt;
    out += "Dialogue: 0," + fmtAss(c.start) + "," + fmtAss(c.end) +
           ",Default,,0,0,0,," + txt + "\n";
  }
  return out;
}

// ---------------------------------------------------------------- burn job
static bool validPreset(const std::string &p) {
  return p == "ultrafast" || p == "fast" || p == "medium" || p == "slow" ||
         p == "veryslow";
}

void runBurnJob(App &app, std::shared_ptr<Job> job, std::string media,
                std::vector<Cue> cues, Json style, int crf, std::string preset,
                std::string outputName) {
  job->setStage("prepare", 0.02, "正在准备烧录…");
  if (app.ffmpegPath.empty()) {
    job->fail("FFmpeg 不可用，无法烧录");
    return;
  }
  if (cues.empty()) {
    job->fail("没有可烧录的字幕");
    return;
  }
  if (!fileExists(media)) {
    job->fail("素材文件不存在: " + media);
    return;
  }
  crf = std::max(16, std::min(28, crf));
  if (!validPreset(preset)) preset = "medium";

  std::string probeErr;
  Json mediaInfo = probeMedia(media, app.ffmpegPath, &probeErr);
  if (mediaInfo.isNull()) {
    job->fail(probeErr.empty() ? "无法解析素材信息" : probeErr);
    return;
  }
  if (!mediaInfo["hasVideo"].asBool()) {
    job->fail("仅支持含视频轨的文件，音频素材请使用“导出”");
    return;
  }
  int width = static_cast<int>(mediaInfo["width"].asInt(0));
  int height = static_cast<int>(mediaInfo["height"].asInt(0));
  long long durationMs = mediaInfo["durationMs"].asInt(0);

  // Output path.
  std::string base = trim(outputName);
  if (base.empty()) {
    std::string stem = pathName(media);
    size_t dot = stem.find_last_of('.');
    if (dot != std::string::npos && dot > 0) stem = stem.substr(0, dot);
    base = stem + "_字幕版";
  }
  base = sanitizeFileName(base, "output_字幕版");
  if (endsWith(lowerAscii(base), ".mp4")) base = base.substr(0, base.size() - 4);
  auto sdirs = app.storageState();
  ensureDir(sdirs.videosDir);
  std::string outPath = uniquePath(sdirs.videosDir, base + ".mp4");
  std::string outName = pathName(outPath);

  // ASS file in cache dir, simple ASCII basename; run ffmpeg with cwd=cacheDir.
  ensureDir(app.cacheDir);
  std::string assName = "burn_" + job->id + ".ass";
  std::string assPath = pathJoin(app.cacheDir, assName);
  // v1 has no speaker diarization; burn-in never invents speaker labels.
  std::string assText = buildAss(cues, style, width, height, base, false);
  if (!writeFileBytes(assPath, assText)) {
    job->fail("无法写入字幕样式文件");
    return;
  }

  job->setStage("burn", 0.05, "正在烧录字幕（FFmpeg + libass）…");
  std::string outTimeBuf;
  long long lastPct = 0;
  long long lastUpdate = 0;
  auto onStdout = [&](const char *data, size_t len) {
    outTimeBuf.append(data, len);
    size_t nl;
    while ((nl = outTimeBuf.find('\n')) != std::string::npos) {
      std::string line = trim(outTimeBuf.substr(0, nl));
      outTimeBuf.erase(0, nl + 1);
      if (startsWith(line, "out_time_us=") || startsWith(line, "out_time_ms=")) {
        long long us = std::atoll(line.substr(line.find('=') + 1).c_str());
        long long ms = us / 1000;
        double frac = durationMs > 0
                          ? std::min(1.0, static_cast<double>(ms) / durationMs)
                          : 0.0;
        double p = 0.05 + 0.9 * std::max(0.0, std::min(1.0, frac));
        long long now = steadyMs();
        if (now - lastUpdate > 250 || p > lastPct) {
          lastUpdate = now;
          lastPct = static_cast<long long>(p * 100);
          char msg[128];
          std::snprintf(msg, sizeof(msg), "正在烧录字幕… %d%%",
                        static_cast<int>(p * 100));
          job->setStage("burn", p, msg);
        }
      }
    }
  };
  ProcOptions po;
  po.exe = app.ffmpegPath;
  po.cwd = app.cacheDir;
  po.args = {"-hide_banner", "-loglevel", "error", "-nostats", "-y",
             "-progress", "pipe:1",
             "-i", media,
             "-vf", "ass=" + assName,
             "-map", "0:v:0",
             "-map", "0:a:0?",
             "-sn", "-dn",
             "-c:v", "libx264",
             "-preset", preset,
             "-crf", std::to_string(crf),
             "-pix_fmt", "yuv420p",
             "-c:a", "aac",
             "-b:a", "192k",
             "-movflags", "+faststart",
             outPath};
  po.onStdout = onStdout;
  po.captureStdout = false;
  po.captureStderr = true;
  po.cancel = &job->cancelRequested;
  ProcResult pr = runProcess(po);
  removeFile(assPath);
  if (job->cancelled() || pr.cancelled) {
    removeFile(outPath);
    job->markCancelled();
    return;
  }
  if (!pr.started) {
    removeFile(outPath);
    job->fail(pr.error.empty() ? "无法启动 FFmpeg" : pr.error);
    return;
  }
  if (pr.exitCode != 0 || !fileExists(outPath) || fileSize(outPath) <= 0) {
    removeFile(outPath);
    std::string detail = trim(pr.err);
    if (detail.size() > 600) detail = detail.substr(detail.size() - 600);
    job->fail("烧录失败" + (detail.empty() ? "" : "：" + detail));
    return;
  }
  long long size = fileSize(outPath);
  Json res = Json::object();
  res["outputPath"] = outPath;
  res["fileName"] = outName;
  res["sizeBytes"] = size;
  res["shareUri"] = Json();
  job->setStage("done", 1.0, "烧录完成");
  job->complete(res);
  logf("burn done: %s -> %s (%lld bytes)", media.c_str(), outPath.c_str(), size);
}

// ---------------------------------------------------------------- export job
void runExportJob(App &app, std::shared_ptr<Job> job, std::string format,
                  std::vector<Cue> cues, Json style, std::string title,
                  bool includeTimestamps, bool includeSpeakers,
                  std::string outputName) {
  job->setStage("export", 0.2, "正在生成字幕文件…");
  format = lowerAscii(format);
  if (format != "srt" && format != "vtt" && format != "ass" &&
      format != "txt" && format != "lrc") {
    job->fail("不支持的导出格式: " + format);
    return;
  }
  if (title.empty()) title = "WeiweiSub 字幕";
  std::string base = trim(outputName);
  if (base.empty()) base = trim(title);
  if (base.empty()) base = "subtitles";
  if (endsWith(lowerAscii(base), "." + format)) base = base.substr(0, base.size() - format.size() - 1);
  base = sanitizeFileName(base, "subtitles");
  auto sdirs = app.storageState();
  ensureDir(sdirs.exportsDir);
  std::string outPath = uniquePath(sdirs.exportsDir, base + "." + format);
  std::string content;
  if (format == "srt")
    content = buildSrt(cues, includeSpeakers);
  else if (format == "vtt")
    content = buildVtt(cues, title, includeSpeakers);
  else if (format == "ass")
    content = buildAss(cues, style, 1920, 1080, title, includeSpeakers);
  else if (format == "txt")
    content = buildTxt(cues, includeTimestamps, includeSpeakers);
  else
    content = buildLrc(cues, title, includeSpeakers);
  if (!writeFileBytes(outPath, content)) {
    job->fail("写入导出文件失败: " + outPath);
    return;
  }
  long long size = fileSize(outPath);
  Json res = Json::object();
  res["outputPath"] = outPath;
  res["fileName"] = pathName(outPath);
  res["sizeBytes"] = size;
  res["shareUri"] = Json();
  job->setStage("done", 1.0, "导出完成");
  job->complete(res);
  logf("export done: %s (%s, %lld bytes)", outPath.c_str(), format.c_str(), size);
}

}  // namespace ww
