// WeiweiSub ASR: FFmpeg extract -> Silero VAD -> sherpa-onnx offline recognizer -> cues.
// Cue building follows tests/asr_pipeline_ref.py (validated reference pipeline).
#include "app.hpp"

#include "proc.hpp"

#include <sherpa-onnx/c-api/c-api.h>

#include <algorithm>
#include <cmath>
#include <mutex>

namespace ww {

// ---------------------------------------------------------------- sherpa dynamic API
struct SherpaApi {
  HMODULE mod = nullptr;
  decltype(&SherpaOnnxCreateOfflineRecognizer) createOffline = nullptr;
  decltype(&SherpaOnnxDestroyOfflineRecognizer) destroyOffline = nullptr;
  decltype(&SherpaOnnxCreateOfflineStream) createStream = nullptr;
  decltype(&SherpaOnnxDestroyOfflineStream) destroyStream = nullptr;
  decltype(&SherpaOnnxAcceptWaveformOffline) accept = nullptr;
  decltype(&SherpaOnnxDecodeOfflineStream) decode = nullptr;
  decltype(&SherpaOnnxGetOfflineStreamResult) getResult = nullptr;
  decltype(&SherpaOnnxDestroyOfflineRecognizerResult) destroyResult = nullptr;
  decltype(&SherpaOnnxCreateVoiceActivityDetector) createVad = nullptr;
  decltype(&SherpaOnnxDestroyVoiceActivityDetector) destroyVad = nullptr;
  decltype(&SherpaOnnxVoiceActivityDetectorAcceptWaveform) vadAccept = nullptr;
  decltype(&SherpaOnnxVoiceActivityDetectorEmpty) vadEmpty = nullptr;
  decltype(&SherpaOnnxVoiceActivityDetectorFront) vadFront = nullptr;
  decltype(&SherpaOnnxVoiceActivityDetectorPop) vadPop = nullptr;
  decltype(&SherpaOnnxVoiceActivityDetectorFlush) vadFlush = nullptr;
  decltype(&SherpaOnnxDestroySpeechSegment) destroySeg = nullptr;
};

static std::mutex g_sherpaMu;
static SherpaApi g_sherpa;
static bool g_sherpaTried = false;

static bool loadSherpa(App &app, SherpaApi **out, std::string *err) {
  std::lock_guard<std::mutex> lk(g_sherpaMu);
  if (g_sherpa.mod) {
    *out = &g_sherpa;
    return true;
  }
  if (g_sherpaTried) {
    if (err) *err = "sherpa-onnx 运行时加载失败";
    return false;
  }
  g_sherpaTried = true;
  std::string dll = pathJoin(app.sherpaDir, "sherpa-onnx-c-api.dll");
  if (!fileExists(dll)) {
    if (err)
      *err = "未找到 sherpa-onnx-c-api.dll（请检查安装目录 resources/sherpa）";
    return false;
  }
  if (app.sherpaDir == "D:\\astrbot-voice-libs\\sherpa_onnx\\lib" && !app.dev) {
    // dev-only fallback should not be used in production; still allow loading.
  }
  HMODULE mod = LoadLibraryExW(w(dll).c_str(), nullptr, LOAD_WITH_ALTERED_SEARCH_PATH);
  if (!mod) {
    DWORD e = GetLastError();
    if (err)
      *err = "加载 sherpa-onnx-c-api.dll 失败 (error " + std::to_string(e) +
             ")，请确认 onnxruntime.dll 同目录存在";
    return false;
  }
  auto sym = [&](const char *name) -> FARPROC {
    return GetProcAddress(mod, name);
  };
  SherpaApi api;
  api.mod = mod;
  bool ok = true;
  auto req = [&](auto &fn, const char *name) {
    fn = reinterpret_cast<std::remove_reference_t<decltype(fn)>>(sym(name));
    if (!fn) ok = false;
  };
  req(api.createOffline, "SherpaOnnxCreateOfflineRecognizer");
  req(api.destroyOffline, "SherpaOnnxDestroyOfflineRecognizer");
  req(api.createStream, "SherpaOnnxCreateOfflineStream");
  req(api.destroyStream, "SherpaOnnxDestroyOfflineStream");
  req(api.accept, "SherpaOnnxAcceptWaveformOffline");
  req(api.decode, "SherpaOnnxDecodeOfflineStream");
  req(api.getResult, "SherpaOnnxGetOfflineStreamResult");
  req(api.destroyResult, "SherpaOnnxDestroyOfflineRecognizerResult");
  req(api.createVad, "SherpaOnnxCreateVoiceActivityDetector");
  req(api.destroyVad, "SherpaOnnxDestroyVoiceActivityDetector");
  req(api.vadAccept, "SherpaOnnxVoiceActivityDetectorAcceptWaveform");
  req(api.vadEmpty, "SherpaOnnxVoiceActivityDetectorEmpty");
  req(api.vadFront, "SherpaOnnxVoiceActivityDetectorFront");
  req(api.vadPop, "SherpaOnnxVoiceActivityDetectorPop");
  req(api.vadFlush, "SherpaOnnxVoiceActivityDetectorFlush");
  req(api.destroySeg, "SherpaOnnxDestroySpeechSegment");
  if (!ok) {
    if (err) *err = "sherpa-onnx-c-api.dll 缺少所需导出函数（版本不匹配？）";
    return false;
  }
  g_sherpa = api;
  *out = &g_sherpa;
  logf("sherpa-onnx runtime loaded from %s", app.sherpaDir.c_str());
  return true;
}

// ---------------------------------------------------------------- text / cue helpers
namespace {

constexpr uint32_t CP_DOT = 0x3002;      // 。
constexpr uint32_t CP_EXCL = 0xFF01;     // ！
constexpr uint32_t CP_QUEST = 0xFF1F;    // ？
constexpr uint32_t CP_ELLIPSIS = 0x2026; // …
constexpr uint32_t CP_COMMA = 0xFF0C;    // ，
constexpr uint32_t CP_IDEO_COMMA = 0x3001;  // 、
constexpr uint32_t CP_SEMI = 0xFF1B;     // ；
constexpr uint32_t CP_COLON = 0xFF1A;    // ：
constexpr uint32_t CP_RQUOTE = 0x201D;   // ”
constexpr uint32_t CP_RQUOTE2 = 0x2019;  // ’
constexpr uint32_t CP_RBRACKET = 0x300D; // 」
constexpr uint32_t CP_RBRACKET2 = 0x300F; // 』
constexpr uint32_t CP_RPAREN_FULL = 0xFF09; // ）
constexpr uint32_t CP_RBRACKET_SQ = 0x3011; // 】
constexpr uint32_t CP_RANGLE = 0x300B;   // 》
constexpr uint32_t CP_LQUOTE = 0x201C;   // “
constexpr uint32_t CP_LQUOTE2 = 0x2018;  // ‘
constexpr uint32_t CP_LBRACKET = 0x300C; // 「
constexpr uint32_t CP_LBRACKET2 = 0x300E; // 『
constexpr uint32_t CP_LPAREN_FULL = 0xFF08; // （
constexpr uint32_t CP_LBRACKET_SQ = 0x3010; // 【
constexpr uint32_t CP_LANGLE = 0x300A;   // 《

bool isSentEnd(uint32_t c) {
  return c == CP_DOT || c == CP_EXCL || c == CP_QUEST || c == '!' || c == '?' ||
         c == CP_ELLIPSIS;
}
bool isSoft(uint32_t c) {
  return c == CP_COMMA || c == ',' || c == CP_IDEO_COMMA || c == CP_SEMI ||
         c == ';' || c == CP_COLON || c == ':';
}
bool isCloser(uint32_t c) {
  return c == CP_RQUOTE || c == CP_RQUOTE2 || c == CP_RBRACKET ||
         c == CP_RBRACKET2 || c == CP_RPAREN_FULL || c == ')' || c == ']' ||
         c == CP_RBRACKET_SQ || c == CP_RANGLE || c == '"' || c == '\'';
}
bool isAlnum(uint32_t c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
         (c >= '0' && c <= '9');
}
bool isSpaceCp(uint32_t c) {
  return c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == '\f' ||
         c == '\v' || c == 0xA0 || c == 0x3000;
}
bool isPunctForVisible(uint32_t c) {
  return isSentEnd(c) || isSoft(c) || c == '.' || c == '-' || c == 0x2014 ||
         c == '~' || c == 0xFF5E || c == '"' || c == '\'' || c == CP_LQUOTE ||
         c == CP_RQUOTE || c == CP_LQUOTE2 || c == CP_RQUOTE2 ||
         c == CP_LPAREN_FULL || c == CP_RPAREN_FULL || c == '(' || c == ')' ||
         c == '[' || c == ']' || c == CP_LBRACKET_SQ || c == CP_RBRACKET_SQ ||
         c == CP_LANGLE || c == CP_RANGLE || c == CP_LBRACKET || c == CP_RBRACKET ||
         c == CP_LBRACKET2 || c == CP_RBRACKET2;
}

std::vector<uint32_t> trimCps(const std::vector<uint32_t> &v) {
  size_t a = 0, b = v.size();
  while (a < b && isSpaceCp(v[a])) a++;
  while (b > a && isSpaceCp(v[b - 1])) b--;
  return std::vector<uint32_t>(v.begin() + a, v.begin() + b);
}

std::vector<uint32_t> normalizeCps(const std::vector<uint32_t> &in) {
  std::vector<uint32_t> out;
  bool lastSpace = false;
  for (uint32_t c : in) {
    if (isSpaceCp(c)) {
      if (!out.empty() && !lastSpace) {
        out.push_back(' ');
        lastSpace = true;
      }
    } else {
      out.push_back(c);
      lastSpace = false;
    }
  }
  return trimCps(out);
}

int visibleLen(const std::vector<uint32_t> &cps) {
  int n = 0;
  for (uint32_t c : cps)
    if (!isSpaceCp(c) && !isPunctForVisible(c)) n++;
  return n;
}

bool endsSentenceCps(const std::vector<uint32_t> &cps) {
  std::vector<uint32_t> t = trimCps(cps);
  while (!t.empty() && isCloser(t.back())) t.pop_back();
  return !t.empty() && isSentEnd(t.back());
}

bool cutInWord(const std::vector<uint32_t> &t, size_t k) {
  if (k == 0 || k >= t.size()) return false;
  uint32_t a = t[k - 1], b = t[k];
  if (isAlnum(a) && isAlnum(b)) return true;
  if (isAlnum(a) && (b == '.' || b == '%') && k + 1 < t.size() &&
      isAlnum(t[k + 1]))
    return true;
  if ((a == '.' || a == '%') && isAlnum(b) && k >= 2 && isAlnum(t[k - 2]))
    return true;
  return false;
}

std::vector<std::vector<uint32_t>> hardSplit(const std::vector<uint32_t> &t,
                                             int maxChars) {
  size_t n = t.size();
  std::vector<std::vector<uint32_t>> out;
  if (static_cast<int>(n) <= maxChars) {
    out.push_back(t);
    return out;
  }
  int parts = static_cast<int>((n + maxChars - 1) / maxChars);
  int target = static_cast<int>((n + parts - 1) / parts);
  size_t i = 0;
  while (i < n) {
    if (static_cast<int>(n - i) <= maxChars) {
      out.emplace_back(t.begin() + i, t.end());
      break;
    }
    size_t j = std::min(i + static_cast<size_t>(target), n);
    size_t k = j;
    while (k > i + 1 && cutInWord(t, k)) k--;
    size_t m = k;
    while (m < n && isCloser(t[m])) m++;
    if (static_cast<int>(m - i) > maxChars) m = j;
    if (m <= i) m = j;
    out.emplace_back(t.begin() + i, t.begin() + m);
    i = m;
  }
  while (out.size() >= 2 && out.back().size() <= 2 &&
         static_cast<int>(out[out.size() - 2].size() + out.back().size()) <=
             maxChars + 2) {
    auto &prev = out[out.size() - 2];
    prev.insert(prev.end(), out.back().begin(), out.back().end());
    out.pop_back();
  }
  return out;
}

std::vector<std::vector<uint32_t>> splitSentence(const std::vector<uint32_t> &sentence,
                                                 int maxChars) {
  std::vector<std::vector<uint32_t>> atoms;
  std::vector<uint32_t> cur;
  for (uint32_t c : sentence) {
    if (cur.empty() && isCloser(c) && !atoms.empty()) {
      atoms.back().push_back(c);
      continue;
    }
    cur.push_back(c);
    if (isSoft(c) || isSentEnd(c)) {
      atoms.push_back(cur);
      cur.clear();
    }
  }
  if (!trimCps(cur).empty()) atoms.push_back(cur);

  std::vector<std::vector<uint32_t>> cues, out;
  std::vector<uint32_t> buf;
  for (auto &raw : atoms) {
    auto atom = trimCps(raw);
    if (atom.empty()) continue;
    if (static_cast<int>(atom.size()) > maxChars) {
      if (!buf.empty()) {
        cues.push_back(buf);
        buf.clear();
      }
      auto pieces = hardSplit(atom, maxChars);
      for (auto &p : pieces) cues.push_back(p);
      continue;
    }
    if (static_cast<int>(buf.size() + atom.size()) <= maxChars) {
      buf.insert(buf.end(), atom.begin(), atom.end());
    } else {
      if (!buf.empty()) cues.push_back(buf);
      buf = atom;
    }
  }
  if (!buf.empty()) cues.push_back(buf);
  for (auto &c : cues) {
    auto t = trimCps(c);
    if (!t.empty()) out.push_back(t);
  }
  return out;
}

std::vector<std::vector<uint32_t>> splitSentences(const std::vector<uint32_t> &cps) {
  std::vector<std::vector<uint32_t>> sents;
  std::vector<uint32_t> cur;
  for (uint32_t c : cps) {
    if (cur.empty() && isCloser(c) && !sents.empty()) {
      sents.back().push_back(c);
      continue;
    }
    cur.push_back(c);
    if (isSentEnd(c)) {
      sents.push_back(cur);
      cur.clear();
    }
  }
  if (!trimCps(cur).empty()) sents.push_back(cur);
  std::vector<std::vector<uint32_t>> out;
  for (auto &s : sents) {
    auto t = trimCps(s);
    if (!t.empty()) out.push_back(t);
  }
  return out;
}

std::vector<std::vector<uint32_t>> splitText(const std::vector<uint32_t> &norm,
                                             int maxChars) {
  if (norm.empty()) return {};
  std::vector<std::vector<uint32_t>> cues;
  for (const auto &s : splitSentences(norm)) {
    auto pieces = splitSentence(s, maxChars);
    for (auto &p : pieces) cues.push_back(p);
  }
  // Drop trailing soft punctuation at cue boundaries.
  std::vector<std::vector<uint32_t>> out;
  for (auto &c : cues) {
    if (!c.empty() && isSoft(c.back())) {
      c.pop_back();
      c = trimCps(c);
    }
    if (!c.empty()) out.push_back(c);
  }
  return out;
}

bool isSpecialToken(const std::string &t) {
  if (t.size() >= 4 && t.compare(0, 2, "<|") == 0 &&
      t.compare(t.size() - 2, 2, "|>") == 0)
    return true;
  return t == "<s>" || t == "</s>" || t == "<pad>" || t == "<unk>";
}

// Build per-codepoint start times for the segment text.
std::vector<double> buildCharTimes(const std::vector<uint32_t> &segCps,
                                   const std::vector<std::string> &tokens,
                                   const std::vector<double> &timestamps,
                                   double segStart, double segEnd,
                                   std::string *mode) {
  size_t n = segCps.size();
  std::vector<double> fallback(n);
  for (size_t j = 0; j < n; j++)
    fallback[j] = segStart + (segEnd - segStart) * (static_cast<double>(j) / n);
  *mode = "proportional";
  if (n == 0 || tokens.empty() || timestamps.empty()) return fallback;

  // Pair tokens with timestamps (timestamps are parallel to tokens).
  std::vector<std::pair<std::string, double>> pair;
  for (size_t i = 0; i < tokens.size(); i++) {
    if (isSpecialToken(tokens[i])) continue;
    if (i >= timestamps.size()) continue;
    pair.emplace_back(tokens[i], timestamps[i]);
  }
  if (pair.empty()) return fallback;

  double dur = segEnd - segStart;
  double maxTs = 0;
  for (const auto &p : pair) maxTs = std::max(maxTs, p.second);
  double shift = (maxTs <= dur + 1.0) ? segStart : 0.0;

  std::vector<uint32_t> tokChars;
  std::vector<double> tokTimes;
  for (size_t i = 0; i < pair.size(); i++) {
    double t0 = shift + pair[i].second;
    bool hasNext = i + 1 < pair.size();
    double t1 = hasNext ? shift + pair[i + 1].second
                        : std::max(segEnd, t0 + 0.08);
    if (t1 <= t0) t1 = t0 + 0.08;
    if (segEnd > segStart) {
      t0 = std::min(std::max(t0, segStart), segEnd);
      t1 = std::min(std::max(t1, t0 + 0.04), std::max(segEnd, t0 + 0.04));
    }
    auto cps = utf8Cps(pair[i].first);
    std::vector<uint32_t> chars;
    for (uint32_t c : cps) {
      if (c == 0x2581 || c == 0x0120) continue;  // ▁ / Ġ BPE markers
      if (isSpaceCp(c)) continue;
      chars.push_back(c);
    }
    for (size_t k = 0; k < chars.size(); k++) {
      tokChars.push_back(chars[k]);
      tokTimes.push_back(t0 + (t1 - t0) * (static_cast<double>(k) / chars.size()));
    }
  }
  if (tokChars.empty()) return fallback;

  // Greedy alignment between token chars and segment chars.
  const double kNaN = -1e300;
  std::vector<double> out(n, kNaN);
  size_t ti = 0;
  size_t matched = 0;
  for (size_t j = 0; j < n; j++) {
    uint32_t c = segCps[j];
    if (isSpaceCp(c)) continue;
    size_t k = ti;
    size_t limit = std::min(tokChars.size(), ti + 16);
    while (k < limit && tokChars[k] != c) k++;
    if (k < limit) {
      out[j] = tokTimes[k];
      ti = k + 1;
      matched++;
    }
  }
  if (matched < 0.6 * std::min(tokChars.size(), n)) return fallback;
  double prev = segStart;
  for (size_t j = 0; j < n; j++) {
    if (out[j] == kNaN) out[j] = prev;
    prev = out[j];
  }
  for (size_t j = 1; j < n; j++)
    if (out[j] < out[j - 1]) out[j] = out[j - 1];
  *mode = "tokens";
  return out;
}

struct Icue {
  std::string text;
  std::vector<uint32_t> cps;
  std::vector<double> charTimes;
  double start = 0;
  double end = 0;
  int seg = 0;
};

std::vector<std::vector<uint32_t>> splitTextStr(const std::string &text,
                                                int maxChars) {
  return splitText(normalizeCps(utf8Cps(text)), maxChars);
}

// Port of build_segment_cues.
std::vector<Icue> buildSegmentCues(const std::string &rawText,
                                   const std::vector<std::string> &tokens,
                                   const std::vector<double> &timestamps,
                                   double segStart, double segEnd, int maxChars,
                                   bool modelHasTs, std::string *alignMode) {
  auto segCps = normalizeCps(utf8Cps(rawText));
  std::vector<Icue> out;
  *alignMode = "none";
  if (segCps.empty()) return out;
  auto cueCps = splitText(segCps, maxChars);
  if (cueCps.empty()) return out;

  std::vector<double> charTimes;
  if (modelHasTs)
    charTimes = buildCharTimes(segCps, tokens, timestamps, segStart, segEnd,
                               alignMode);
  else
    charTimes = buildCharTimes(segCps, {}, {}, segStart, segEnd, alignMode);

  // Locate cue spans in segCps.
  std::vector<std::pair<size_t, size_t>> spans;
  bool spansOk = true;
  size_t cursor = 0;
  for (const auto &cc : cueCps) {
    bool found = false;
    for (size_t pos = cursor; pos + cc.size() <= segCps.size(); pos++) {
      bool eq = true;
      for (size_t k = 0; k < cc.size(); k++)
        if (segCps[pos + k] != cc[k]) {
          eq = false;
          break;
        }
      if (eq) {
        spans.emplace_back(pos, pos + cc.size());
        cursor = pos + cc.size();
        found = true;
        break;
      }
    }
    if (!found) {
      spansOk = false;
      break;
    }
  }
  if (!spansOk) {
    // Proportional fallback.
    spans.clear();
    size_t total = 0;
    for (const auto &c : cueCps) total += std::max<size_t>(1, c.size());
    size_t acc = 0;
    for (const auto &c : cueCps) {
      size_t a = static_cast<size_t>(std::llround(static_cast<double>(segCps.size()) * acc / total));
      acc += std::max<size_t>(1, c.size());
      size_t b = static_cast<size_t>(std::llround(static_cast<double>(segCps.size()) * acc / total));
      a = std::min(a, segCps.empty() ? 0 : segCps.size() - 1);
      b = std::min(segCps.size(), std::max(a + 1, b));
      spans.emplace_back(a, b);
    }
    *alignMode = "proportional";
  }

  for (size_t i = 0; i < spans.size() && i < cueCps.size(); i++) {
    size_t a = spans[i].first, b = spans[i].second;
    std::vector<double> ct;
    if (b <= charTimes.size()) ct.assign(charTimes.begin() + a, charTimes.begin() + b);
    double end;
    if (i + 1 < spans.size()) {
      size_t na = spans[i + 1].first;
      end = na < charTimes.size() ? charTimes[na] : segEnd;
    } else {
      end = segEnd;
    }
    double start = ct.empty() ? segStart : ct[0];
    if (end <= start) {
      end = (segEnd > start) ? std::min(segEnd, start + 0.25) : start + 0.25;
    }
    Icue c;
    c.text = utf8FromCps(cueCps[i]);
    c.cps = cueCps[i];
    c.charTimes = std::move(ct);
    c.start = start;
    c.end = end;
    c.seg = static_cast<int>(std::llround(segStart * 1000));
    out.push_back(std::move(c));
  }
  return out;
}

std::vector<Icue> mergeShortCues(std::vector<Icue> cues, int maxChars, int minChars,
                                 int mergeGapMs, double maxDurMs) {
  size_t i = 0;
  while (i + 1 < cues.size()) {
    Icue &a = cues[i];
    Icue &b = cues[i + 1];
    double gapMs = (b.start - a.end) * 1000.0;
    double durMs = (b.end - a.start) * 1000.0;
    std::vector<uint32_t> comb = a.cps;
    comb.insert(comb.end(), b.cps.begin(), b.cps.end());
    bool shortA = visibleLen(a.cps) < minChars;
    bool shortB = visibleLen(b.cps) < minChars;
    bool okLen = static_cast<int>(comb.size()) <= maxChars;
    bool okTime = gapMs <= mergeGapMs && durMs <= maxDurMs;
    if ((shortA || shortB) && okLen && okTime) {
      a.text += b.text;
      a.cps = std::move(comb);
      a.charTimes.insert(a.charTimes.end(), b.charTimes.begin(), b.charTimes.end());
      a.end = b.end;
      cues.erase(cues.begin() + static_cast<long long>(i + 1));
    } else {
      i++;
    }
  }
  return cues;
}

std::vector<Icue> splitLongCues(const std::vector<Icue> &cues, int maxChars,
                                double maxDurMs) {
  std::vector<Icue> out;
  for (const auto &c : cues) {
    double durMs = (c.end - c.start) * 1000.0;
    if (durMs <= maxDurMs || c.cps.size() < 6) {
      out.push_back(c);
      continue;
    }
    const auto &tc = c.cps;
    size_t n = tc.size();
    size_t lo = static_cast<size_t>(n * 0.3);
    size_t hi = std::max(lo + 1, static_cast<size_t>(n * 0.7));
    size_t best = 0;
    bool hasBest = false;
    size_t upper = std::min(hi, n >= 2 ? n - 2 : 0);
    for (size_t j = lo; j <= upper; j++) {
      if (j == 0) continue;
      if (isSoft(tc[j - 1]) || isSentEnd(tc[j - 1])) {
        best = j;
        hasBest = true;
        break;
      }
    }
    size_t cut = hasBest ? best : n / 2;
    if (cut == 0 || cut >= n) cut = n / 2;
    double tSplit;
    if (!c.charTimes.empty() && cut < c.charTimes.size())
      tSplit = c.charTimes[cut];
    else
      tSplit = c.start + (c.end - c.start) * static_cast<double>(cut) / n;
    tSplit = std::min(std::max(tSplit, c.start + 0.2), c.end - 0.2);
    auto leftCps = trimCps(std::vector<uint32_t>(tc.begin(), tc.begin() + cut));
    auto rightCps = trimCps(std::vector<uint32_t>(tc.begin() + cut, tc.end()));
    Icue left, right;
    left.text = utf8FromCps(leftCps);
    left.cps = leftCps;
    left.charTimes.assign(c.charTimes.begin(),
                          c.charTimes.begin() + std::min(cut, c.charTimes.size()));
    left.start = c.start;
    left.end = tSplit;
    left.seg = c.seg;
    right.text = utf8FromCps(rightCps);
    right.cps = rightCps;
    if (cut < c.charTimes.size())
      right.charTimes.assign(c.charTimes.begin() + cut, c.charTimes.end());
    right.start = tSplit;
    right.end = c.end;
    right.seg = c.seg;
    if (!left.cps.empty() && isSoft(left.cps.back())) {
      left.cps.pop_back();
      left.cps = trimCps(left.cps);
      left.text = utf8FromCps(left.cps);
    }
    if (!left.text.empty()) out.push_back(left);
    if (!right.text.empty()) out.push_back(right);
  }
  return out;
}

std::vector<Cue> enforceTiming(const std::vector<Icue> &cues, double audioEndSec) {
  std::vector<Cue> out;
  if (cues.empty()) return out;
  size_t n = cues.size();
  std::vector<double> starts(n), ends(n);
  for (size_t i = 0; i < n; i++) {
    starts[i] = std::max(0.0, cues[i].start);
    ends[i] = std::max(cues[i].start + 0.08, cues[i].end);
  }
  const double minDurMs = 650.0;
  const double maxCps = 9.0;
  for (size_t i = 0; i < n; i++) {
    int chars = std::max(1, visibleLen(cues[i].cps));
    double want = std::max(minDurMs / 1000.0, chars / std::max(0.1, maxCps));
    if (ends[i] - starts[i] < want) {
      double limit = (i + 1 < n) ? starts[i + 1]
                                 : (audioEndSec > 0 ? audioEndSec : 1e9);
      ends[i] = std::min(std::max(ends[i], starts[i] + want),
                         std::max(starts[i] + 0.08, limit));
    }
  }
  long long prevEnd = 0;
  for (size_t i = 0; i < n; i++) {
    long long s = static_cast<long long>(std::llround(starts[i] * 1000.0));
    long long e = static_cast<long long>(std::llround(ends[i] * 1000.0));
    if (s < prevEnd) s = prevEnd;
    if (e < s + 80) e = s + 80;
    Cue c;
    c.start = s;
    c.end = e;
    c.text = cues[i].text;
    // No speaker diarization in v1: leave speaker empty so exports/burn do not
    // invent an "S1:" prefix unless the user explicitly enables speaker labels.
    out.push_back(c);
    prevEnd = e;
  }
  return out;
}

struct VadSeg {
  long long start = 0;  // sample index
  std::vector<float> samples;
};

}  // namespace

// ---------------------------------------------------------------- transcribe job
void runTranscribeJob(App &app, std::shared_ptr<Job> job, std::string path,
                      std::string modelId, std::string language, int maxChars) {
  const long long tAll = steadyMs();
  if (maxChars < 6) maxChars = 6;
  if (maxChars > 60) maxChars = 60;

  // Resolve model.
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
    job->fail("未知模型: " + modelId);
    return;
  }
  std::string modelDir = resolveModelDir(app, modelId);
  if (modelDir.empty()) {
    job->fail("模型尚未下载：" + md.name + "。请先在模型中心下载。");
    return;
  }
  auto findModelFile = [&](const std::string &name) -> std::string {
    std::string p = pathJoin(modelDir, name);
    return fileExists(p) ? p : "";
  };
  std::string modelPath, tokensPath, whisperEnc, whisperDec;
  if (modelId == "sensevoice" || modelId == "paraformer") {
    modelPath = findModelFile("model.int8.onnx");
    if (modelPath.empty()) modelPath = findModelFile("model.onnx");
    tokensPath = findModelFile("tokens.txt");
  } else if (modelId == "whisper-base") {
    whisperEnc = findModelFile("base-encoder.int8.onnx");
    if (whisperEnc.empty()) whisperEnc = findModelFile("base-encoder.onnx");
    whisperDec = findModelFile("base-decoder.int8.onnx");
    if (whisperDec.empty()) whisperDec = findModelFile("base-decoder.onnx");
    tokensPath = findModelFile("base-tokens.txt");
  }
  if ((modelPath.empty() && (whisperEnc.empty() || whisperDec.empty())) ||
      tokensPath.empty()) {
    job->fail("模型文件不完整，请删除后重新下载：" + md.name);
    return;
  }
  if (app.ffmpegPath.empty()) {
    job->fail("FFmpeg 不可用，无法提取音频");
    return;
  }
  if (app.vadModelPath.empty() || !fileExists(app.vadModelPath)) {
    job->fail("未找到 Silero VAD 模型（resources/models/silero_vad.onnx）");
    return;
  }
  SherpaApi *api = nullptr;
  std::string apiErr;
  if (!loadSherpa(app, &api, &apiErr)) {
    job->fail(apiErr);
    return;
  }

  // ---- 1. extract 16k mono s16le via ffmpeg ----
  job->setStage("extract", 0.02, "正在提取音频…");
  std::vector<int16_t> pcm;
  pcm.reserve(16000 * 60);
  bool oddByte = false;
  unsigned char carryByte = 0;
  auto feedPcm = [&](const char *data, size_t len) {
    size_t i = 0;
    if (oddByte && len > 0) {
      int16_t s = static_cast<int16_t>(static_cast<uint16_t>(carryByte) |
                                       (static_cast<uint16_t>(static_cast<unsigned char>(data[0])) << 8));
      pcm.push_back(s);
      oddByte = false;
      i = 1;
    }
    for (; i + 1 < len; i += 2) {
      int16_t s;
      std::memcpy(&s, data + i, 2);
      pcm.push_back(s);
    }
    if (i < len) {
      carryByte = static_cast<unsigned char>(data[i]);
      oddByte = true;
    }
  };
  {
    ProcOptions po;
    po.exe = app.ffmpegPath;
    po.args = {"-hide_banner", "-loglevel", "error", "-y", "-i", path, "-vn",
               "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"};
    po.onStdout = feedPcm;
    po.captureStdout = false;
    po.cancel = &job->cancelRequested;
    ProcResult pr = runProcess(po);
    if (job->cancelled()) {
      job->markCancelled();
      return;
    }
    if (!pr.started || pr.exitCode != 0 || pcm.empty()) {
      std::string detail = trim(pr.err);
      if (detail.size() > 400) detail = detail.substr(0, 400);
      job->fail("音频提取失败" + (detail.empty() ? "" : "：" + detail));
      return;
    }
  }
  const long long extractMs = steadyMs() - tAll;
  const size_t totalSamples = pcm.size();
  const double duration = static_cast<double>(totalSamples) / 16000.0;
  std::vector<float> samples(totalSamples);
  for (size_t i = 0; i < totalSamples; i++)
    samples[i] = static_cast<float>(pcm[i]) / 32768.0f;
  pcm.clear();
  pcm.shrink_to_fit();

  // ---- 2. VAD ----
  job->setStage("vad", 0.08, "正在检测语音活动…");
  const long long tv0 = steadyMs();
  std::vector<VadSeg> segs;
  {
    SherpaOnnxVadModelConfig cfg{};
    cfg.silero_vad.model = app.vadModelPath.c_str();
    cfg.silero_vad.threshold = 0.5f;
    cfg.silero_vad.min_silence_duration = 0.3f;
    cfg.silero_vad.min_speech_duration = 0.25f;
    cfg.silero_vad.max_speech_duration = 14.0f;
    cfg.silero_vad.window_size = 512;
    cfg.sample_rate = 16000;
    cfg.num_threads = 1;
    cfg.provider = "cpu";
    cfg.debug = 0;
    const SherpaOnnxVoiceActivityDetector *vad = api->createVad(&cfg, 60.0f);
    if (!vad) {
      job->fail("VAD 模型加载失败（silero_vad.onnx）");
      return;
    }
    auto drain = [&]() {
      while (!api->vadEmpty(vad)) {
        const SherpaOnnxSpeechSegment *seg = api->vadFront(vad);
        if (!seg) break;
        VadSeg vs;
        vs.start = seg->start;
        if (seg->samples && seg->n > 0)
          vs.samples.assign(seg->samples, seg->samples + seg->n);
        api->destroySeg(seg);
        api->vadPop(vad);
        if (!vs.samples.empty()) segs.push_back(std::move(vs));
      }
    };
    const size_t win = 512;
    const size_t totalChunks = (totalSamples + win - 1) / win;
    std::vector<float> chunk(win, 0.0f);
    for (size_t i = 0; i < totalSamples; i += win) {
      if ((i / win) % 200 == 0) {
        if (job->cancelled()) {
          api->destroyVad(vad);
          job->markCancelled();
          return;
        }
        double p = 0.08 + 0.07 * static_cast<double>(i) / std::max<size_t>(1, totalSamples);
        job->setStage("vad", p, "正在检测语音活动…");
      }
      size_t n = std::min(win, totalSamples - i);
      std::memcpy(chunk.data(), samples.data() + i, n * sizeof(float));
      if (n < win) std::fill(chunk.begin() + n, chunk.end(), 0.0f);
      api->vadAccept(vad, chunk.data(), static_cast<int32_t>(win));
      drain();
      (void)totalChunks;
    }
    api->vadFlush(vad);
    drain();
    api->destroyVad(vad);
  }
  std::sort(segs.begin(), segs.end(),
            [](const VadSeg &a, const VadSeg &b) { return a.start < b.start; });
  const long long vadMs = steadyMs() - tv0;
  long long speechSamples = 0;
  for (const auto &s : segs) speechSamples += static_cast<long long>(s.samples.size());
  if (job->cancelled()) {
    job->markCancelled();
    return;
  }
  if (segs.empty()) {
    Json result = Json::object();
    result["cues"] = Json::array();
    result["language"] = language == "auto" ? "auto" : language;
    result["modelId"] = modelId;
    result["durationMs"] = static_cast<long long>(std::llround(duration * 1000.0));
    Json stats = Json::object();
    stats["speechMs"] = 0;
    stats["segments"] = 0;
    stats["elapsedMs"] = steadyMs() - tAll;
    stats["extractMs"] = extractMs;
    stats["vadMs"] = vadMs;
    stats["asrMs"] = 0;
    result["stats"] = stats;
    Json cfgj = Json::object();
    cfgj["maxChars"] = maxChars;
    cfgj["language"] = language;
    cfgj["align"] = "none";
    result["config"] = cfgj;
    result["segments"] = Json::array();
    job->complete(result);
    return;
  }

  // ---- 3. recognizer ----
  job->setStage("asr", 0.16, "正在加载识别模型…");
  const long long ta0 = steadyMs();
  std::string langForAsr = language;
  if (langForAsr.empty()) langForAsr = "auto";
  SherpaOnnxOfflineRecognizerConfig rcfg{};
  rcfg.feat_config.sample_rate = 16000;
  rcfg.feat_config.feature_dim = 80;
  rcfg.model_config.num_threads = 4;
  rcfg.model_config.provider = "cpu";
  rcfg.model_config.debug = 0;
  rcfg.decoding_method = "greedy_search";
  rcfg.max_active_paths = 4;
  rcfg.model_config.tokens = tokensPath.c_str();
  bool modelHasTs = false;
  std::string senseLang = "auto";
  std::string whisperLang;
  std::string whisperTask = "transcribe";
  if (modelId == "sensevoice") {
    senseLang = (langForAsr == "auto" || langForAsr == "zh" ||
                 langForAsr == "en" || langForAsr == "ja" ||
                 langForAsr == "ko" || langForAsr == "yue")
                    ? langForAsr
                    : "auto";
    rcfg.model_config.sense_voice.model = modelPath.c_str();
    rcfg.model_config.sense_voice.language = senseLang.c_str();
    rcfg.model_config.sense_voice.use_itn = 1;
    modelHasTs = true;
  } else if (modelId == "paraformer") {
    rcfg.model_config.paraformer.model = modelPath.c_str();
    // Paraformer returns per-char tokens but no timestamps (models-qa verified):
    // cue times use proportional char distribution.
    modelHasTs = false;
  } else if (modelId == "whisper-base") {
    whisperLang = (langForAsr == "auto") ? "" : langForAsr;
    rcfg.model_config.whisper.encoder = whisperEnc.c_str();
    rcfg.model_config.whisper.decoder = whisperDec.c_str();
    rcfg.model_config.whisper.language = whisperLang.c_str();
    rcfg.model_config.whisper.task = whisperTask.c_str();
    rcfg.model_config.whisper.tail_paddings = -1;
    rcfg.model_config.whisper.enable_token_timestamps = 0;
    rcfg.model_config.whisper.enable_segment_timestamps = 0;
    modelHasTs = false;
  }
  const SherpaOnnxOfflineRecognizer *rec = api->createOffline(&rcfg);
  if (!rec) {
    job->fail("识别模型加载失败（" + md.name + "），请检查模型文件是否完整");
    return;
  }

  // ---- 4. recognize each VAD segment ----
  std::vector<Icue> allCues;
  Json segArr = Json::array();
  long long asrTotalMs = 0;
  std::string detectedLang;
  const size_t nSeg = segs.size();
  for (size_t k = 0; k < nSeg; k++) {
    if (job->cancelled()) {
      api->destroyOffline(rec);
      job->markCancelled();
      return;
    }
    const VadSeg &seg = segs[k];
    double segStart = static_cast<double>(seg.start) / 16000.0;
    double segEnd = segStart + static_cast<double>(seg.samples.size()) / 16000.0;
    const long long ts0 = steadyMs();
    const SherpaOnnxOfflineStream *stream = api->createStream(rec);
    if (!stream) {
      api->destroyOffline(rec);
      job->fail("创建识别流失败");
      return;
    }
    api->accept(stream, 16000, seg.samples.data(),
                static_cast<int32_t>(seg.samples.size()));
    api->decode(rec, stream);
    const SherpaOnnxOfflineRecognizerResult *r = api->getResult(stream);
    std::string text;
    std::string lang;
    std::vector<std::string> tokens;
    std::vector<double> timestamps;
    if (r) {
      if (r->text) text = r->text;
      if (r->lang) lang = r->lang;
      if (r->tokens_arr && r->count > 0) {
        for (int32_t i = 0; i < r->count; i++) {
          const char *tk = r->tokens_arr[i];
          tokens.push_back(tk ? tk : "");
        }
      }
      if (r->timestamps && r->count > 0) {
        for (int32_t i = 0; i < r->count; i++)
          timestamps.push_back(static_cast<double>(r->timestamps[i]));
      }
      api->destroyResult(r);
    }
    api->destroyStream(stream);
    asrTotalMs += steadyMs() - ts0;

    // Strip special SenseVoice tags from text if any remain.
    if (text.find("<|") != std::string::npos) {
      std::string cleaned;
      size_t i = 0;
      while (i < text.size()) {
        if (text.compare(i, 2, "<|") == 0) {
          size_t e = text.find("|>", i + 2);
          if (e != std::string::npos) {
            i = e + 2;
            continue;
          }
        }
        cleaned += text[i++];
      }
      text = cleaned;
    }
    text = trim(text);
    std::string segLang = lang;
    if (segLang.size() >= 4 && segLang.compare(0, 2, "<|") == 0 &&
        segLang.compare(segLang.size() - 2, 2, "|>") == 0)
      segLang = segLang.substr(2, segLang.size() - 4);
    if (detectedLang.empty() && !segLang.empty()) detectedLang = segLang;

    std::string alignMode = "none";
    std::vector<Icue> cues;
    if (!text.empty()) {
      cues = buildSegmentCues(text, tokens, timestamps, segStart, segEnd,
                              maxChars, modelHasTs, &alignMode);
      for (auto &c : cues) c.seg = static_cast<int>(k);
      allCues.insert(allCues.end(), cues.begin(), cues.end());
    }
    Json sj = Json::object();
    sj["index"] = static_cast<long long>(k);
    sj["startMs"] = static_cast<long long>(std::llround(segStart * 1000.0));
    sj["endMs"] = static_cast<long long>(std::llround(segEnd * 1000.0));
    sj["text"] = text;
    sj["lang"] = segLang;
    sj["alignMode"] = alignMode;
    sj["nCues"] = static_cast<long long>(cues.size());
    sj["asrMs"] = steadyMs() - ts0;
    segArr.push(sj);

    double p = 0.16 + 0.72 * static_cast<double>(k + 1) / static_cast<double>(nSeg);
    job->setStage("asr", p, "正在识别 " + std::to_string(k + 1) + "/" +
                                std::to_string(nSeg) + " 段…");
  }
  api->destroyOffline(rec);
  const long long asrMs = steadyMs() - ta0;
  if (job->cancelled()) {
    job->markCancelled();
    return;
  }

  // ---- 5. merge / split / timing ----
  job->setStage("merge", 0.9, "正在合并与切分字幕…");
  {
    auto merged = mergeShortCues(std::move(allCues), maxChars, 4, 250, 6500.0);
    auto split = splitLongCues(merged, maxChars, 6500.0);
    std::vector<Cue> finalCues = enforceTiming(split, duration);
    int idx = 1;
    for (auto &c : finalCues) c.id = "c" + std::to_string(idx++);

    Json result = Json::object();
    Json cuesArr = Json::array();
    for (const auto &c : finalCues) cuesArr.push(cueToJson(c));
    result["cues"] = cuesArr;
    std::string outLang = !detectedLang.empty()
                              ? detectedLang
                              : (language == "auto" ? "auto" : language);
    result["language"] = outLang;
    result["modelId"] = modelId;
    result["durationMs"] = static_cast<long long>(std::llround(duration * 1000.0));
    Json stats = Json::object();
    stats["speechMs"] = speechSamples * 1000 / 16000;
    stats["segments"] = static_cast<long long>(nSeg);
    stats["elapsedMs"] = steadyMs() - tAll;
    stats["extractMs"] = extractMs;
    stats["vadMs"] = vadMs;
    stats["asrMs"] = asrMs;
    stats["asrTotalMs"] = asrTotalMs;
    result["stats"] = stats;
    Json cfgj = Json::object();
    cfgj["maxChars"] = maxChars;
    cfgj["language"] = language;
    cfgj["useItn"] = true;
    Json vadCfg = Json::object();
    vadCfg["threshold"] = 0.5;
    vadCfg["minSilence"] = 0.3;
    vadCfg["minSpeech"] = 0.25;
    vadCfg["maxSpeech"] = 14.0;
    cfgj["vad"] = vadCfg;
    cfgj["align"] = modelHasTs ? "token timestamps" : "proportional char distribution";
    result["config"] = cfgj;
    result["segments"] = segArr;
    job->setStage("done", 1.0, "转写完成");
    job->complete(result);
    logf("transcribe done: path=%s model=%s cues=%zu segments=%zu elapsed=%lldms",
         path.c_str(), modelId.c_str(), finalCues.size(), nSeg,
         static_cast<long long>(steadyMs() - tAll));
  }
}

}  // namespace ww
