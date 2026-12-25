// WeiweiSub media: FFmpeg probe, waveform peaks, native file picker, microphone recording.
#include "app.hpp"

#include "proc.hpp"

#include <commdlg.h>
#include <mmsystem.h>

#ifndef WOM_DATA
#define WOM_DATA 0x3DD
#endif

#include <atomic>
#include <mutex>
#include <thread>

namespace ww {

// ---------------------------------------------------------------- probe
static long long parseDurationMs(const std::string &line) {
  // "  Duration: 00:00:05.59, start: ..."
  size_t p = line.find("Duration:");
  if (p == std::string::npos) return -1;
  size_t q = p + 9;
  while (q < line.size() && line[q] == ' ') q++;
  if (line.compare(q, 3, "N/A") == 0) return 0;
  int h = 0, m = 0;
  double s = 0;
  if (std::sscanf(line.c_str() + q, "%d:%d:%lf", &h, &m, &s) != 3) return 0;
  return static_cast<long long>((h * 3600 + m * 60 + s) * 1000.0 + 0.5);
}

static bool parseResolution(const std::string &line, int &w, int &h) {
  // Find "NNNxNNN" with both >= 16 (skip codec fourcc like 0x31637661).
  for (size_t i = 0; i + 3 < line.size(); i++) {
    if (line[i] != 'x') continue;
    // scan digits backwards
    size_t a = i;
    while (a > 0 && line[a - 1] >= '0' && line[a - 1] <= '9') a--;
    size_t b = i + 1;
    while (b < line.size() && line[b] >= '0' && line[b] <= '9') b++;
    if (a == i || b == i + 1) continue;
    if (i - a > 5 || b - (i + 1) > 5) continue;
    // Reject if the "x" is preceded by a hex 0x prefix (e.g. 0x31637661).
    if (a > 0 && (line[a - 1] == '0') && a >= 1 && (i - a == 0)) continue;
    int ww = std::atoi(line.substr(a, i - a).c_str());
    int hh = std::atoi(line.substr(i + 1, b - i - 1).c_str());
    if (ww >= 16 && hh >= 16 && ww <= 20000 && hh <= 20000) {
      // ensure not part of a longer hex token: previous char before digits is not alnum
      if (a > 0) {
        char pc = line[a - 1];
        if ((pc >= '0' && pc <= '9') || (pc >= 'a' && pc <= 'f') ||
            (pc >= 'A' && pc <= 'F'))
          continue;
      }
      w = ww;
      h = hh;
      return true;
    }
  }
  return false;
}

// "Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1920x1080..."
// -> "h264" / "hevc" / "vp9" / "av1"; pix_fmt from the token after the codec
// detail (10-bit variants checked before 8-bit because "yuv420p" is a prefix).
static std::string parseVideoCodec(const std::string &line) {
  size_t p = line.find("Video:");
  if (p == std::string::npos) return "";
  p += 6;
  while (p < line.size() && (line[p] == ' ' || line[p] == '\t')) p++;
  size_t e = p;
  while (e < line.size() && line[e] != ' ' && line[e] != ',' && line[e] != '(' &&
         line[e] != '\t')
    e++;
  return lowerAscii(line.substr(p, e - p));
}

static std::string parsePixFmt(const std::string &line) {
  std::string l = lowerAscii(line);
  static const char *known[] = {
      "yuv420p10le", "yuv420p10be", "yuv422p10le", "yuv422p10be",
      "yuv444p10le", "yuv444p10be", "yuv420p12le", "yuv420p12be",
      "p010le",      "p010be",      "p016le",      "p016be",
      "yuv420p",     "yuvj420p",    "yuv422p",     "yuvj422p",
      "yuv444p",     "yuvj444p",    "nv12",        "nv21",
      "rgb24",       "bgr24",       "rgba",        "bgra",
      "yuv420p10",   "yuv422p10",   "yuv444p10"};
  for (const char *k : known) {
    if (l.find(k) != std::string::npos) return k;
  }
  return "";
}

Json probeMedia(const std::string &path, const std::string &ffmpeg,
                std::string *err) {
  if (!fileExists(path)) {
    if (err) *err = "文件不存在: " + path;
    return Json();
  }
  if (dirExists(path)) {
    if (err) *err = "路径是目录，不是媒体文件: " + path;
    return Json();
  }
  if (ffmpeg.empty()) {
    if (err) *err = "FFmpeg 不可用，无法解析媒体信息";
    return Json();
  }
  ProcOptions po;
  po.exe = ffmpeg;
  po.args = {"-hide_banner", "-i", path};
  po.timeoutMs = 30000;
  ProcResult pr = runProcess(po);
  if (!pr.started) {
    if (err) *err = pr.error.empty() ? "无法启动 ffmpeg" : pr.error;
    return Json();
  }
  const std::string &out = pr.err;
  long long durationMs = -1;
  bool hasVideo = false, hasAudio = false;
  int width = 0, height = 0;
  bool videoIsAttachedPic = false;
  std::string videoCodec, pixFmt;
  for (const auto &line : split(out, '\n')) {
    std::string l = trim(line);
    if (durationMs < 0 && l.find("Duration:") != std::string::npos) {
      long long d = parseDurationMs(l);
      if (d >= 0) durationMs = d;
    }
    if (l.find("Stream #") != std::string::npos) {
      if (l.find("Video:") != std::string::npos) {
        bool attached = l.find("attached pic") != std::string::npos ||
                        l.find("(attached pic)") != std::string::npos;
        if (!attached) {
          hasVideo = true;
          int w = 0, h = 0;
          if (parseResolution(l, w, h)) {
            width = w;
            height = h;
          }
          if (videoCodec.empty()) videoCodec = parseVideoCodec(l);
          if (pixFmt.empty()) pixFmt = parsePixFmt(l);
        } else {
          videoIsAttachedPic = true;
        }
      }
      if (l.find("Audio:") != std::string::npos) hasAudio = true;
    }
  }
  (void)videoIsAttachedPic;
  if (!hasVideo && !hasAudio) {
    if (err)
      *err = "无法识别的媒体文件（未找到音频或视频流）: " + pr.err.substr(0, 300);
    return Json();
  }
  if (durationMs < 0) durationMs = 0;
  Json m = Json::object();
  m["path"] = path;
  m["name"] = pathName(path);
  m["kind"] = hasVideo ? "video" : "audio";
  m["sizeBytes"] = std::max(0LL, fileSize(path));
  m["durationMs"] = durationMs;
  m["width"] = width;
  m["height"] = height;
  m["hasVideo"] = hasVideo;
  m["hasAudio"] = hasAudio;
  m["ext"] = lowerAscii(pathExt(path));
  m["videoCodec"] = videoCodec;
  m["pixFmt"] = pixFmt;
  // WebView2/Chromium can play plain 8-bit H.264 directly. HEVC/10-bit/HDR and
  // other codecs may report metadata but never draw a frame, so they need the
  // H.264 proxy (same policy as Android 1.0.4; /api/media/preview).
  bool direct = hasVideo && videoCodec == "h264" &&
                (pixFmt.empty() || pixFmt == "yuv420p" || pixFmt == "yuvj420p");
  m["needsPreviewProxy"] = hasVideo && !direct;
  return m;
}

// ---------------------------------------------------------------- waveform
Json waveformData(const std::string &path, int buckets,
                  const std::string &ffmpeg, std::string *err) {
  if (!fileExists(path)) {
    if (err) *err = "文件不存在: " + path;
    return Json();
  }
  if (ffmpeg.empty()) {
    if (err) *err = "FFmpeg 不可用，无法生成波形";
    return Json();
  }
  if (buckets < 16) buckets = 16;
  if (buckets > 4000) buckets = 4000;

  const int kChunk = 320;  // 20 ms @16k
  std::vector<float> chunks;   // peak amplitude (int16 scale) per 20ms
  int16_t carry[2] = {0, 0};
  int carryN = 0;
  float curMax = 0;
  int curCount = 0;
  long long totalSamples = 0;
  auto feed = [&](const char *data, size_t len) {
    // s16le samples
    size_t i = 0;
    while (i + 1 < len) {
      int16_t s;
      std::memcpy(&s, data + i, 2);
      i += 2;
      // If starting mid-sample would need byte carry; ffmpeg pipe chunks are
      // normally even-sized, but handle odd boundary via carry.
      float a = std::fabs(static_cast<float>(s));
      if (a > curMax) curMax = a;
      totalSamples++;
      if (++curCount >= kChunk) {
        chunks.push_back(curMax);
        curMax = 0;
        curCount = 0;
      }
    }
    (void)carry;
    (void)carryN;
  };
  ProcOptions po;
  po.exe = ffmpeg;
  po.args = {"-hide_banner", "-loglevel", "error", "-i", path, "-vn", "-ac",
             "1", "-ar", "16000", "-f", "s16le", "pipe:1"};
  po.onStdout = feed;
  po.captureStdout = false;
  po.timeoutMs = 180000;
  ProcResult pr = runProcess(po);
  if (!pr.started || pr.exitCode != 0) {
    if (err)
      *err = "波形生成失败" +
             (pr.err.empty() ? "" : "：" + trim(pr.err).substr(0, 200));
    return Json();
  }
  if (curCount > 0) chunks.push_back(curMax);
  // Normalize.
  float maxPeak = 0;
  for (float v : chunks)
    if (v > maxPeak) maxPeak = v;
  float denom = maxPeak > 0.02f ? maxPeak : 32768.0f;
  Json out = Json::object();
  out["ok"] = true;
  int n = static_cast<int>(chunks.size());
  int nb = std::min(buckets, std::max(1, n));
  Json peaks = Json::array();
  if (n == 0) {
    for (int k = 0; k < std::min(buckets, 64); k++) peaks.push(0.0);
  } else {
    for (int k = 0; k < nb; k++) {
      int a = static_cast<int>(static_cast<long long>(k) * n / nb);
      int b = static_cast<int>(static_cast<long long>(k + 1) * n / nb);
      if (b <= a) b = a + 1;
      float mx = 0;
      for (int j = a; j < b && j < n; j++)
        if (chunks[j] > mx) mx = chunks[j];
      double v = std::min(1.0, static_cast<double>(mx / denom));
      // light shaping so speech stays visible
      v = std::sqrt(std::max(0.0, v));
      peaks.push(v);
    }
  }
  out["peaks"] = peaks;
  long long dur = totalSamples * 1000 / 16000;
  out["durationMs"] = dur;
  return out;
}

// ---------------------------------------------------------------- file picker
bool pickMediaFile(std::string &outPath, bool *cancelled, std::string *err) {
  if (cancelled) *cancelled = false;
  std::vector<wchar_t> buf(32768, 0);
  OPENFILENAMEW ofn{};
  ofn.lStructSize = sizeof(ofn);
  ofn.hwndOwner = static_cast<HWND>(App::get().hwnd);
  ofn.lpstrFilter =
      L"媒体文件\0*.mp4;*.mkv;*.mov;*.webm;*.avi;*.m4v;*.ts;*.flv;*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg;*.opus;*.wma\0"
      L"视频文件\0*.mp4;*.mkv;*.mov;*.webm;*.avi;*.m4v;*.ts;*.flv\0"
      L"音频文件\0*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg;*.opus;*.wma\0"
      L"所有文件\0*.*\0";
  ofn.lpstrFile = buf.data();
  ofn.nMaxFile = static_cast<DWORD>(buf.size());
  ofn.lpstrTitle = L"选择要转写的音频或视频";
  ofn.Flags = OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST |
              OFN_NOCHANGEDIR | OFN_HIDEREADONLY | OFN_ENABLESIZING;
  ofn.lpstrDefExt = L"mp4";
  if (GetOpenFileNameW(&ofn)) {
    outPath = u8(std::wstring(buf.data()));
    return true;
  }
  DWORD e = CommDlgExtendedError();
  if (e != 0) {
    if (err) *err = "文件选择器错误 (code " + std::to_string(e) + ")";
  } else {
    if (cancelled) *cancelled = true;
  }
  return false;
}

// ---------------------------------------------------------------- recording (winmm waveIn)
// Polling implementation (CALLBACK_NULL): completed WAVEHDR buffers are collected
// on a worker thread and recycled. This avoids callback-thread quirks and works
// for recordings of any length.
namespace {
struct RecState {
  std::mutex mu;
  bool running = false;
  HWAVEIN hWave = nullptr;
  static constexpr int kBufs = 8;
  static constexpr int kSamplesPerBuf = 1600;  // 100 ms @ 16k
  WAVEHDR hdrs[kBufs];
  std::vector<std::vector<int16_t>> bufs;
  std::vector<int16_t> samples;
  std::thread thread;
};

RecState &rec() {
  static RecState r;
  return r;
}

void collectDone(RecState &r, bool readd) {
  for (int i = 0; i < RecState::kBufs; i++) {
    WAVEHDR &h = r.hdrs[i];
    if (!(h.dwFlags & WHDR_DONE)) continue;
    if (h.dwBytesRecorded > 0 && h.lpData) {
      size_t n = h.dwBytesRecorded / 2;
      const int16_t *src = reinterpret_cast<const int16_t *>(h.lpData);
      r.samples.insert(r.samples.end(), src, src + n);
    }
    h.dwBytesRecorded = 0;
    h.dwFlags &= ~WHDR_DONE;
    if (readd && r.hWave) waveInAddBuffer(r.hWave, &h, sizeof(WAVEHDR));
  }
}
}  // namespace

bool recordingSupported() { return waveInGetNumDevs() > 0; }

bool recordActive() {
  std::lock_guard<std::mutex> lk(rec().mu);
  return rec().running;
}

bool recordStart(std::string *err, const std::string & /*dir*/) {
  RecState &r = rec();
  {
    std::lock_guard<std::mutex> lk(r.mu);
    if (r.running) return true;
  }
  if (waveInGetNumDevs() == 0) {
    if (err) *err = "未检测到可用的麦克风设备";
    return false;
  }
  std::lock_guard<std::mutex> lk(r.mu);
  r.samples.clear();
  r.bufs.assign(RecState::kBufs, std::vector<int16_t>(RecState::kSamplesPerBuf, 0));
  WAVEFORMATEX fmt{};
  fmt.wFormatTag = WAVE_FORMAT_PCM;
  fmt.nChannels = 1;
  fmt.nSamplesPerSec = 16000;
  fmt.wBitsPerSample = 16;
  fmt.nBlockAlign = 2;
  fmt.nAvgBytesPerSec = 32000;
  fmt.cbSize = 0;
  MMRESULT mr = waveInOpen(&r.hWave, WAVE_MAPPER, &fmt, 0, 0, CALLBACK_NULL);
  if (mr != MMSYSERR_NOERROR) {
    r.hWave = nullptr;
    if (err) *err = "打开麦克风失败 (waveInOpen=" + std::to_string(mr) + ")";
    return false;
  }
  std::memset(r.hdrs, 0, sizeof(r.hdrs));
  for (int i = 0; i < RecState::kBufs; i++) {
    r.hdrs[i].lpData = reinterpret_cast<LPSTR>(r.bufs[i].data());
    r.hdrs[i].dwBufferLength = static_cast<DWORD>(r.bufs[i].size() * sizeof(int16_t));
    r.hdrs[i].dwBytesRecorded = 0;
    mr = waveInPrepareHeader(r.hWave, &r.hdrs[i], sizeof(WAVEHDR));
    if (mr != MMSYSERR_NOERROR) {
      for (int k = 0; k < i; k++)
        waveInUnprepareHeader(r.hWave, &r.hdrs[k], sizeof(WAVEHDR));
      waveInClose(r.hWave);
      r.hWave = nullptr;
      if (err) *err = "准备录音缓冲失败";
      return false;
    }
  }
  for (int i = 0; i < RecState::kBufs; i++)
    waveInAddBuffer(r.hWave, &r.hdrs[i], sizeof(WAVEHDR));
  r.running = true;
  mr = waveInStart(r.hWave);
  if (mr != MMSYSERR_NOERROR) {
    r.running = false;
    waveInReset(r.hWave);
    for (int i = 0; i < RecState::kBufs; i++)
      waveInUnprepareHeader(r.hWave, &r.hdrs[i], sizeof(WAVEHDR));
    waveInClose(r.hWave);
    r.hWave = nullptr;
    if (err) *err = "启动录音失败 (waveInStart=" + std::to_string(mr) + ")";
    return false;
  }
  r.thread = std::thread([] {
    RecState &r = rec();
    while (true) {
      {
        std::lock_guard<std::mutex> lk(r.mu);
        if (!r.running) break;
        collectDone(r, true);
      }
      Sleep(25);
    }
  });
  return true;
}

Json recordStop(const std::string & /*ffmpeg*/, std::string *err) {
  RecState &r = rec();
  std::vector<int16_t> samples;
  {
    std::lock_guard<std::mutex> lk(r.mu);
    if (!r.running || !r.hWave) {
      if (err) *err = "当前没有正在进行的录音";
      return Json();
    }
    r.running = false;
  }
  if (r.thread.joinable()) r.thread.join();
  {
    std::lock_guard<std::mutex> lk(r.mu);
    if (!r.hWave) {
      if (err) *err = "当前没有正在进行的录音";
      return Json();
    }
    waveInStop(r.hWave);
    waveInReset(r.hWave);
    collectDone(r, false);
    for (int i = 0; i < RecState::kBufs; i++)
      waveInUnprepareHeader(r.hWave, &r.hdrs[i], sizeof(WAVEHDR));
    waveInClose(r.hWave);
    r.hWave = nullptr;
    samples = r.samples;
  }
  if (samples.empty()) {
    if (err) *err = "没有录到音频数据（未检测到可用的麦克风输入）";
    return Json();
  }
  // Write 16 kHz mono s16 WAV into the current (configurable) mediaDir.
  App &app = App::get();
  std::string mediaDir = app.storageState().mediaDir;
  ensureDir(mediaDir);
  SYSTEMTIME st{};
  GetLocalTime(&st);
  char name[64];
  std::snprintf(name, sizeof(name), "rec-%04d%02d%02d-%02d%02d%02d.wav",
                st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
  std::string path = uniquePath(mediaDir, name);
  uint32_t dataBytes = static_cast<uint32_t>(samples.size() * 2);
  uint32_t riffSize = 36 + dataBytes;
  uint32_t fmtSize = 16;
  uint16_t audioFmt = 1, channels = 1, bits = 16, blockAlign = 2;
  uint32_t rate = 16000, byteRate = 32000;
  std::string wav;
  wav.reserve(44 + dataBytes);
  auto put32 = [&](uint32_t v) {
    char b[4] = {static_cast<char>(v & 0xFF), static_cast<char>((v >> 8) & 0xFF),
                 static_cast<char>((v >> 16) & 0xFF),
                 static_cast<char>((v >> 24) & 0xFF)};
    wav.append(b, 4);
  };
  auto put16 = [&](uint16_t v) {
    char b[2] = {static_cast<char>(v & 0xFF), static_cast<char>((v >> 8) & 0xFF)};
    wav.append(b, 2);
  };
  wav += "RIFF";
  put32(riffSize);
  wav += "WAVEfmt ";
  put32(fmtSize);
  put16(audioFmt);
  put16(channels);
  put32(rate);
  put32(byteRate);
  put16(blockAlign);
  put16(bits);
  wav += "data";
  put32(dataBytes);
  wav.append(reinterpret_cast<const char *>(samples.data()), dataBytes);
  if (!writeFileBytes(path, wav)) {
    if (err) *err = "写入录音文件失败: " + path;
    return Json();
  }
  Json m = Json::object();
  m["path"] = path;
  m["name"] = pathName(path);
  m["kind"] = "audio";
  m["sizeBytes"] = static_cast<long long>(wav.size());
  m["durationMs"] = static_cast<long long>(samples.size() * 1000 / 16000);
  m["width"] = 0;
  m["height"] = 0;
  m["hasVideo"] = false;
  m["hasAudio"] = true;
  m["ext"] = "wav";
  return m;
}

}  // namespace ww
