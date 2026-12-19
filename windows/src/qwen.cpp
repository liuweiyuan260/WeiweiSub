// WeiweiSub Qwen3.5-0.8B typo/punctuation correction via onnxruntime-genai legacy Generator C API.
#include "app.hpp"

#include <algorithm>
#include <mutex>

namespace ww {

// ---- OGA C API declarations (subset; dynamically loaded from onnxruntime-genai.dll) ----
struct OgaResult;
struct OgaConfig;
struct OgaModel;
struct OgaTokenizer;
struct OgaTokenizerStream;
struct OgaSequences;
struct OgaGeneratorParams;
struct OgaGenerator;

struct OgaApi {
  HMODULE mod = nullptr;
  const char *(*resultGetError)(const OgaResult *) = nullptr;
  void (*destroyResult)(OgaResult *) = nullptr;
  OgaResult *(*createModel)(const char *, OgaModel **) = nullptr;
  void (*destroyModel)(OgaModel *) = nullptr;
  OgaResult *(*createTokenizer)(const OgaModel *, OgaTokenizer **) = nullptr;
  void (*destroyTokenizer)(OgaTokenizer *) = nullptr;
  OgaResult *(*createSequences)(OgaSequences **) = nullptr;
  void (*destroySequences)(OgaSequences *) = nullptr;
  OgaResult *(*tokenizerEncode)(const OgaTokenizer *, const char *, OgaSequences *) = nullptr;
  OgaResult *(*tokenizerStreamDecode)(OgaTokenizerStream *, int32_t, const char **) = nullptr;
  OgaResult *(*createTokenizerStream)(const OgaTokenizer *, OgaTokenizerStream **) = nullptr;
  void (*destroyTokenizerStream)(OgaTokenizerStream *) = nullptr;
  OgaResult *(*tokenizerGetEosTokenIds)(const OgaTokenizer *, const int32_t **, size_t *) = nullptr;
  OgaResult *(*createGeneratorParams)(const OgaModel *, OgaGeneratorParams **) = nullptr;
  void (*destroyGeneratorParams)(OgaGeneratorParams *) = nullptr;
  OgaResult *(*paramsSetSearchNumber)(OgaGeneratorParams *, const char *, double) = nullptr;
  OgaResult *(*paramsSetSearchBool)(OgaGeneratorParams *, const char *, bool) = nullptr;
  OgaResult *(*createGenerator)(const OgaModel *, const OgaGeneratorParams *, OgaGenerator **) = nullptr;
  void (*destroyGenerator)(OgaGenerator *) = nullptr;
  OgaResult *(*appendTokenSequences)(OgaGenerator *, const OgaSequences *) = nullptr;
  OgaResult *(*generateNextToken)(OgaGenerator *) = nullptr;
  bool (*isDone)(OgaGenerator *) = nullptr;
  OgaResult *(*getNextTokens)(const OgaGenerator *, const int32_t **, size_t *) = nullptr;
  OgaResult *(*generatorTokenCount)(const OgaGenerator *) = nullptr;
};

static std::mutex g_ogaMu;
static OgaApi g_oga;
static bool g_ogaTried = false;

static bool loadOga(App &app, OgaApi **out, std::string *err) {
  std::lock_guard<std::mutex> lk(g_ogaMu);
  if (g_oga.mod) {
    *out = &g_oga;
    return true;
  }
  if (g_ogaTried) {
    if (err) *err = "onnxruntime-genai 运行时加载失败";
    return false;
  }
  g_ogaTried = true;
  std::string dll = pathJoin(app.genaiDir, "onnxruntime-genai.dll");
  if (!fileExists(dll)) {
    if (err) *err = "未找到 onnxruntime-genai.dll（请检查安装目录 resources/genai）";
    return false;
  }
  HMODULE mod = LoadLibraryExW(w(dll).c_str(), nullptr, LOAD_WITH_ALTERED_SEARCH_PATH);
  if (!mod) {
    DWORD e = GetLastError();
    if (err)
      *err = "加载 onnxruntime-genai.dll 失败 (error " + std::to_string(e) +
             ")，请确认 onnxruntime.dll 同目录存在";
    return false;
  }
  auto sym = [&](const char *name) -> FARPROC { return GetProcAddress(mod, name); };
  OgaApi api;
  api.mod = mod;
  bool ok = true;
  auto req = [&](auto &fn, const char *name) {
    fn = reinterpret_cast<std::remove_reference_t<decltype(fn)>>(sym(name));
    if (!fn) ok = false;
  };
  req(api.resultGetError, "OgaResultGetError");
  req(api.destroyResult, "OgaDestroyResult");
  req(api.createModel, "OgaCreateModel");
  req(api.destroyModel, "OgaDestroyModel");
  req(api.createTokenizer, "OgaCreateTokenizer");
  req(api.destroyTokenizer, "OgaDestroyTokenizer");
  req(api.createSequences, "OgaCreateSequences");
  req(api.destroySequences, "OgaDestroySequences");
  req(api.tokenizerEncode, "OgaTokenizerEncode");
  req(api.tokenizerStreamDecode, "OgaTokenizerStreamDecode");
  req(api.createTokenizerStream, "OgaCreateTokenizerStream");
  req(api.destroyTokenizerStream, "OgaDestroyTokenizerStream");
  req(api.tokenizerGetEosTokenIds, "OgaTokenizerGetEosTokenIds");
  req(api.createGeneratorParams, "OgaCreateGeneratorParams");
  req(api.destroyGeneratorParams, "OgaDestroyGeneratorParams");
  req(api.paramsSetSearchNumber, "OgaGeneratorParamsSetSearchNumber");
  req(api.paramsSetSearchBool, "OgaGeneratorParamsSetSearchBool");
  req(api.createGenerator, "OgaCreateGenerator");
  req(api.destroyGenerator, "OgaDestroyGenerator");
  req(api.appendTokenSequences, "OgaGenerator_AppendTokenSequences");
  req(api.generateNextToken, "OgaGenerator_GenerateNextToken");
  req(api.isDone, "OgaGenerator_IsDone");
  req(api.getNextTokens, "OgaGenerator_GetNextTokens");
  if (!ok) {
    if (err) *err = "onnxruntime-genai.dll 缺少所需导出函数（版本不匹配？）";
    return false;
  }
  g_oga = api;
  *out = &g_oga;
  logf("onnxruntime-genai runtime loaded from %s", app.genaiDir.c_str());
  return true;
}

// ---------------------------------------------------------------- engine cache
namespace {
struct QwenEngine {
  std::mutex mu;
  bool loaded = false;
  bool loadTried = false;
  std::string loadError;
  OgaApi *api = nullptr;
  OgaModel *model = nullptr;
  OgaTokenizer *tokenizer = nullptr;
  int32_t eosId = 248044;
};

QwenEngine &qwenEngine() {
  static QwenEngine e;
  return e;
}

std::string ogaErr(OgaApi &api, OgaResult *r) {
  std::string msg = "unknown";
  if (r) {
    const char *s = api.resultGetError ? api.resultGetError(r) : nullptr;
    if (s) msg = s;
    if (api.destroyResult) api.destroyResult(r);
  }
  return msg;
}

#define OGA_TRY(api, expr, outErr)                                  \
  do {                                                              \
    OgaResult *__r = (expr);                                        \
    if (__r) {                                                      \
      std::string __m = ogaErr((api), __r);                         \
      (outErr) = __m;                                               \
      return false;                                                 \
    }                                                               \
  } while (0)

bool ensureLoaded(App &app, QwenEngine *&eng, std::string *err) {
  QwenEngine &e = qwenEngine();
  std::lock_guard<std::mutex> lk(e.mu);
  if (e.loaded) {
    eng = &e;
    return true;
  }
  if (e.loadTried) {
    if (err) *err = e.loadError.empty() ? "Qwen 模型加载失败" : e.loadError;
    return false;
  }
  e.loadTried = true;
  if (!qwenPreloadCheck(app, &e.loadError)) {
    if (err) *err = e.loadError;
    return false;
  }
  if (app.qwenDir.empty()) {
    e.loadError = "Qwen 模型目录缺失";
    if (err) *err = e.loadError;
    return false;
  }
  OgaApi *api = nullptr;
  if (!loadOga(app, &api, &e.loadError)) {
    if (err) *err = e.loadError;
    return false;
  }
  e.api = api;
  logf("loading Qwen model from %s ...", app.qwenDir.c_str());
  long long t0 = steadyMs();
  OgaResult *r = api->createModel(app.qwenDir.c_str(), &e.model);
  if (r || !e.model) {
    std::string m = r ? ogaErr(*api, r) : "OgaCreateModel 返回空模型";
    e.loadError = "Qwen 模型加载失败：" + m;
    if (err) *err = e.loadError;
    logf("%s", e.loadError.c_str());
    return false;
  }
  r = api->createTokenizer(e.model, &e.tokenizer);
  if (r || !e.tokenizer) {
    std::string m = r ? ogaErr(*api, r) : "OgaCreateTokenizer 返回空";
    e.loadError = "Qwen 分词器加载失败：" + m;
    if (err) *err = e.loadError;
    return false;
  }
  const int32_t *eosIds = nullptr;
  size_t eosCount = 0;
  if (api->tokenizerGetEosTokenIds &&
      api->tokenizerGetEosTokenIds(e.tokenizer, &eosIds, &eosCount) == nullptr &&
      eosIds && eosCount > 0) {
    e.eosId = eosIds[0];
  }
  e.loaded = true;
  eng = &e;
  logf("Qwen model loaded in %lldms (eos=%d)", static_cast<long long>(steadyMs() - t0),
       e.eosId);
  return true;
}

bool generateText(QwenEngine *e, const std::string &prompt, int maxNewTokens,
                  std::atomic<bool> *cancel, std::string *out, std::string *err) {
  OgaApi &api = *e->api;
  OgaSequences *seqs = nullptr;
  OgaGeneratorParams *params = nullptr;
  OgaGenerator *gen = nullptr;
  OgaTokenizerStream *stream = nullptr;
  auto cleanup = [&] {
    if (stream && api.destroyTokenizerStream) api.destroyTokenizerStream(stream);
    if (gen && api.destroyGenerator) api.destroyGenerator(gen);
    if (params && api.destroyGeneratorParams) api.destroyGeneratorParams(params);
    if (seqs && api.destroySequences) api.destroySequences(seqs);
  };
  if (api.createSequences(&seqs) != nullptr || !seqs) {
    *err = "OgaCreateSequences 失败";
    cleanup();
    return false;
  }
  {
    OgaResult *r = api.tokenizerEncode(e->tokenizer, prompt.c_str(), seqs);
    if (r) {
      *err = "分词失败：" + ogaErr(api, r);
      cleanup();
      return false;
    }
  }
  int promptTokens = 0;
  if (api.generatorTokenCount) {
    // not needed; token count is known from the tokenizer sequences count API
  }
  // Prompt token count: use sequence count via exported helper (OgaSequencesGetSequenceCount).
  // We avoid requiring another symbol: max_length = prompt + maxNew, and prompt length
  // is estimated from sequences via OgaSequencesGetSequenceCount if available.
  {
    OgaResult *r = api.createGeneratorParams(e->model, &params);
    if (r || !params) {
      *err = "创建生成参数失败：" + (r ? ogaErr(api, r) : "null");
      cleanup();
      return false;
    }
  }
  // Estimate prompt tokens (UTF-8 byte length is a safe upper bound for token count
  // for Qwen's tokenizer? No: BPE tokens <= bytes, so bytes >= tokens; use bytes as
  // an upper bound so max_length is never too small; context is 256k).
  promptTokens = static_cast<int>(prompt.size());
  api.paramsSetSearchNumber(params, "max_length", static_cast<double>(promptTokens + maxNewTokens + 16));
  api.paramsSetSearchBool(params, "do_sample", false);
  api.paramsSetSearchNumber(params, "temperature", 0.0);
  {
    OgaResult *r = api.createGenerator(e->model, params, &gen);
    if (r || !gen) {
      *err = "创建生成器失败：" + (r ? ogaErr(api, r) : "null");
      cleanup();
      return false;
    }
  }
  {
    OgaResult *r = api.appendTokenSequences(gen, seqs);
    if (r) {
      *err = "写入提示词失败：" + ogaErr(api, r);
      cleanup();
      return false;
    }
  }
  {
    OgaResult *r = api.createTokenizerStream(e->tokenizer, &stream);
    if (r || !stream) {
      *err = "创建解码流失败：" + (r ? ogaErr(api, r) : "null");
      cleanup();
      return false;
    }
  }
  std::string text;
  text.reserve(512);
  int generated = 0;
  long long tGen0 = steadyMs();
  while (generated < maxNewTokens && !api.isDone(gen)) {
    if (cancel && cancel->load()) {
      cleanup();
      *err = "cancelled";
      return false;
    }
    OgaResult *r = api.generateNextToken(gen);
    if (r) {
      *err = "生成失败：" + ogaErr(api, r);
      cleanup();
      return false;
    }
    generated++;
    const int32_t *next = nullptr;
    size_t nextCount = 0;
    r = api.getNextTokens(gen, &next, &nextCount);
    if (r || !next || nextCount == 0) {
      if (r) {
        *err = "读取 token 失败：" + ogaErr(api, r);
        cleanup();
        return false;
      }
      break;
    }
    int32_t tok = next[0];
    if (tok == e->eosId) break;
    const char *piece = nullptr;
    if (api.tokenizerStreamDecode(stream, tok, &piece) == nullptr && piece) {
      text += piece;
    }
    if (text.find("<|im_end|>") != std::string::npos) break;
  }
  long long genMs = steadyMs() - tGen0;
  logf("qwen generate: %d tokens in %lldms (maxNew=%d, eos=%d)", generated,
       genMs, maxNewTokens, e->eosId);
  cleanup();
  *out = text;
  return true;
}

#undef OGA_TRY

// ---------------------------------------------------------------- prompt building
std::string stripThink(const std::string &raw) {
  std::string s = raw;
  // Remove any completed <think>...</think> blocks.
  for (;;) {
    size_t a = s.find("<think>");
    if (a == std::string::npos) break;
    size_t b = s.find("</think>", a);
    if (b == std::string::npos) {
      s.erase(a);
      break;
    }
    s.erase(a, b + 8 - a);
  }
  // If an unclosed <think> remains, drop everything before it.
  size_t a = s.find("<think>");
  if (a != std::string::npos) s = s.substr(a + 7);
  // Drop stray closing tag.
  size_t b;
  while ((b = s.find("</think>")) != std::string::npos) s.erase(b, 8);
  return s;
}

static std::string chatWrap(const std::string &system, const std::string &user) {
  std::string p;
  if (!system.empty())
    p += "<|im_start|>system\n" + system + "<|im_end|>\n";
  p += "<|im_start|>user\n" + user + "<|im_end|>\n";
  p += "<|im_start|>assistant\n<think>\n\n</think>\n\n";
  return p;
}

static std::string batchSystemPrompt(const std::string &level) {
  std::string s;
  s += "你是一名专业的中文字幕校对员。请修正下面每条字幕中的错别字、同音字、标点和明显口误。\n";
  if (level == "strict") {
    s += "要求：只修正明显的错误；没有明显错误的条目必须原样返回；不要润色、不要改写、不要替换同义词；不改变原意，不增删内容，不合并或拆分条目，保留原有数字和英文。\n";
  } else {
    s += "要求：不改变原意，不增删内容，不合并或拆分条目，保留原有数字和英文，每条字幕保持简短。\n";
  }
  s += "只输出一个 JSON 字符串数组，数组长度必须等于下面的字幕条数，每个元素是对应编号修改后的字幕文本；没有错误的条目原样返回。\n";
  s += "不要输出解释、Markdown、编号或其它文字。\n\n";
  s += "示例：\n输入：\n1. 我们下期在见。\n2. 今天天气真不错，我们一起去公园完吧。\n";
  s += "3. 很多人每天早上做的第一件是就是打开手机查看消息。\n4. 今天我们来聊一聊人工只能如何改变生活。\n输出：\n";
  s += "[\"我们下期再见。\",\"今天天气真不错，我们一起去公园玩吧。\","
       "\"很多人每天早上做的第一件事就是打开手机查看消息。\","
       "\"今天我们来聊一聊人工智能如何改变生活。\"]\n\n";
  return s;
}

static std::string singlePrompt(const std::string &text, const std::string &level) {
  std::string user = "请修正下面这句字幕中的错别字、同音字和标点";
  if (level == "strict")
    user += "（只改明显错误，没有错误就原样输出，不要润色或改写）";
  user += "。只输出修正后的文本，不要解释、不要编号、不要引号：\n" + text;
  return chatWrap("", user);
}

// Strip leading list numbering like "1. ", "1、", "[1] " and wrapping quotes.
static std::string cleanItem(std::string s, bool stripNumber) {
  s = trim(s);
  auto uc = [](const std::string &x, size_t i) -> unsigned char {
    return i < x.size() ? static_cast<unsigned char>(x[i]) : 0;
  };
  if (stripNumber) {
    if (!s.empty() && s[0] == '[') {
      size_t j = s.find(']');
      if (j != std::string::npos && j <= 5 && j >= 2) {
        bool digits = true;
        for (size_t k = 1; k < j; k++)
          if (s[k] < '0' || s[k] > '9') digits = false;
        if (digits) s = trim(s.substr(j + 1));
      }
    } else {
      size_t j = 0;
      while (j < s.size() && s[j] >= '0' && s[j] <= '9') j++;
      if (j > 0 && j < s.size()) {
        if (s[j] == '.' || s[j] == ')' || s[j] == ']') {
          s = trim(s.substr(j + 1));
        } else if (j + 3 <= s.size() && uc(s, j) == 0xE3 && uc(s, j + 1) == 0x80 &&
                   uc(s, j + 2) == 0x81) {  // "、"
          s = trim(s.substr(j + 3));
        }
      }
    }
  }
  if (s.size() >= 2) {
    char a = s.front(), b = s.back();
    if ((a == '"' && b == '"') || (a == '\'' && b == '\'')) {
      s = trim(s.substr(1, s.size() - 2));
    } else if (s.size() >= 6 && uc(s, 0) == 0xE2 && uc(s, 1) == 0x80 &&
               (uc(s, 2) == 0x9C || uc(s, 2) == 0x9D) && uc(s, s.size() - 3) == 0xE2 &&
               uc(s, s.size() - 2) == 0x80) {  // “ ... ” / ‘ ... ’
      s = trim(s.substr(3, s.size() - 6));
    }
  }
  return s;
}

// Remove spaces the model inserts between CJK and ASCII/digits,
// e.g. "2025 年" -> "2025年", "AI 助手" -> "AI助手", "60% 的" -> "60%的".
// Pure Latin phrases keep their spaces.
static std::string normalizeCjkSpaces(const std::string &in) {
  auto isCjk = [](uint32_t c) {
    return (c >= 0x2E80 && c <= 0x9FFF) || (c >= 0xF900 && c <= 0xFAFF) ||
           (c >= 0xFF00 && c <= 0xFFEF) || (c >= 0x3000 && c <= 0x303F);
  };
  auto isWordChar = [](uint32_t c) {
    return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') ||
           (c >= 'A' && c <= 'Z') || c == '%' || c == '.';
  };
  auto cps = utf8Cps(in);
  std::vector<uint32_t> out;
  out.reserve(cps.size());
  for (size_t i = 0; i < cps.size(); i++) {
    uint32_t c = cps[i];
    if (c == ' ') {
      uint32_t prev = out.empty() ? 0 : out.back();
      size_t j = i + 1;
      while (j < cps.size() && cps[j] == ' ') j++;
      uint32_t next = j < cps.size() ? cps[j] : 0;
      bool prevCjk = isCjk(prev);
      bool nextCjk = isCjk(next);
      if ((prevCjk && (nextCjk || isWordChar(next))) ||
          (nextCjk && isWordChar(prev))) {
        i = j - 1;
        continue;
      }
      out.push_back(' ');
      i = j - 1;
      continue;
    }
    out.push_back(c);
  }
  return utf8FromCps(out);
}

// Guard against model rewrites: reject results that add/drop too much content.
static bool correctionPlausible(const std::string &before, const std::string &after) {
  std::string a = trim(after);
  if (a.empty()) return false;
  size_t lb = cpCount(before), la = cpCount(a);
  if (lb == 0) return false;
  if (la + 4 < lb) return false;   // dropped more than 4 chars
  if (la > lb + 10) return false;  // added more than 10 chars
  if (la > lb * 2 + 8) return false;
  return true;
}

// Parse a batch response: JSON array of strings (primary), arrays of objects,
// or object {"corrections":[...]}. Returns items mapped to cue order; empty on failure.
static bool parseBatchJson(const std::string &raw, const std::vector<Cue> &cues,
                           std::vector<std::string> &after) {
  std::string text = stripThink(raw);
  // Strip code fences.
  text = replaceAll(text, "```json", "");
  text = replaceAll(text, "```", "");
  text = trim(text);
  // Extract the first JSON array or object.
  size_t arr = text.find('[');
  size_t obj = text.find('{');
  size_t start = std::string::npos;
  char open = 0, close = 0;
  if (arr != std::string::npos && (obj == std::string::npos || arr < obj)) {
    start = arr;
    open = '[';
    close = ']';
  } else if (obj != std::string::npos) {
    start = obj;
    open = '{';
    close = '}';
  }
  if (start == std::string::npos) return false;
  // Find matching closer (respecting strings/escapes) by scanning; use last occurrence fallback.
  int depth = 0;
  bool inStr = false, esc = false;
  size_t end = std::string::npos;
  for (size_t i = start; i < text.size(); i++) {
    char c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c == '\\') esc = true;
      else if (c == '"') inStr = false;
      continue;
    }
    if (c == '"') {
      inStr = true;
      continue;
    }
    if (c == open) depth++;
    else if (c == close) {
      depth--;
      if (depth == 0) {
        end = i;
        break;
      }
    }
  }
  if (end == std::string::npos) end = text.rfind(close);
  if (end == std::string::npos) return false;
  std::string js = text.substr(start, end - start + 1);
  std::string perr;
  Json root = Json::parse(js, &perr);
  if (!perr.empty()) return false;

  struct Item {
    std::string id;
    std::string text;
  };
  std::vector<Item> items;
  auto fromArray = [&](const Json &a) -> bool {
    if (!a.isArray()) return false;
    for (const auto &v : a.items()) {
      if (v.isString()) {
        items.push_back({"", v.asString()});
      } else if (v.isObject()) {
        std::string id = v["id"].isString() ? v["id"].asString() : "";
        if (id.empty()) id = v["cueId"].isString() ? v["cueId"].asString() : "";
        if (id.empty() && v["index"].isNumber())
          id = "c" + std::to_string(v["index"].asInt());
        std::string t;
        for (const char *k : {"text", "after", "corrected", "value", "result"}) {
          if (v.contains(k) && v[k].isString()) {
            t = v[k].asString();
            break;
          }
        }
        items.push_back({id, t});
      } else {
        return false;
      }
    }
    return !items.empty();
  };
  bool ok = false;
  if (root.isArray()) {
    ok = fromArray(root);
  } else if (root.isObject()) {
    for (const char *key : {"corrections", "results", "items", "data", "subtitles"}) {
      if (root.contains(key) && root[key].isArray()) {
        ok = fromArray(root[key]);
        break;
      }
    }
    if (!ok) {
      // Single object {id,text}? not a batch.
      return false;
    }
  }
  if (!ok) return false;

  // Decide mapping mode.
  bool idsUsable = false;
  if (items.size() == cues.size() && !items[0].id.empty()) {
    idsUsable = true;
    for (size_t i = 0; i < cues.size(); i++)
      if (items[i].id != cues[i].id) {
        idsUsable = false;
        break;
      }
  }
  if (idsUsable) {
    after.clear();
    for (const auto &it : items) after.push_back(cleanItem(it.text, false));
    return true;
  }
  // Try mapping by id if ids present and all matched.
  if (!items.empty() && !items[0].id.empty()) {
    std::vector<std::string> mapped(cues.size());
    std::vector<bool> seen(cues.size(), false);
    bool allFound = true;
    for (size_t ci = 0; ci < cues.size(); ci++) {
      bool found = false;
      for (const auto &it : items) {
        if (it.id == cues[ci].id) {
          mapped[ci] = cleanItem(it.text, false);
          seen[ci] = true;
          found = true;
          break;
        }
      }
      if (!found) {
        allFound = false;
        break;
      }
    }
    if (allFound) {
      after = mapped;
      return true;
    }
  }
  if (items.size() != cues.size()) return false;
  after.clear();
  for (const auto &it : items) after.push_back(cleanItem(it.text, true));
  return true;
}

// Fallback for non-JSON numbered output, e.g.
//   [1. 文本一, 2. 文本二]     or     1. 文本一\n2. 文本二
static bool parseNumberedLines(const std::string &text, const std::vector<Cue> &cues,
                               std::vector<std::string> &after) {
  std::vector<std::string> items;
  for (const auto &rawLine : split(text, '\n')) {
    std::string line = trim(rawLine);
    if (line.empty()) continue;
    // Strip wrapping brackets/quotes/commas from the line.
    auto isJunkFront = [](char c) { return c == '[' || c == ' ' || c == '"' || c == '\''; };
    auto isJunkBack = [](char c) {
      return c == ']' || c == ',' || c == ' ' || c == '"' || c == '\'';
    };
    while (!line.empty() && isJunkFront(line.front())) line.erase(line.begin());
    while (!line.empty() && isJunkBack(line.back())) line.pop_back();
    if (line.empty()) continue;
    size_t i = 0;
    while (i < line.size() && line[i] >= '0' && line[i] <= '9') i++;
    if (i == 0 || i >= line.size()) continue;
    char sep = line[i];
    size_t k = i + 1;
    bool okSep = (sep == '.' || sep == ')' || sep == ']' || sep == ':' ||
                  static_cast<unsigned char>(sep) == 0xE3);
    if (static_cast<unsigned char>(sep) == 0xE3) {
      // UTF-8 "、" = E3 80 81
      if (i + 2 < line.size() &&
          static_cast<unsigned char>(line[i + 1]) == 0x80 &&
          static_cast<unsigned char>(line[i + 2]) == 0x81) {
        k = i + 3;
      } else {
        okSep = false;
      }
    }
    if (!okSep) continue;
    std::string t = trim(line.substr(k));
    while (!t.empty() && (t.back() == ',' || t.back() == ']')) t.pop_back();
    t = cleanItem(t, false);
    if (t.empty()) continue;
    items.push_back(t);
  }
  if (items.size() != cues.size()) return false;
  after = items;
  return true;
}

static bool parseBatchResponse(const std::string &raw, const std::vector<Cue> &cues,
                               std::vector<std::string> &after) {
  if (parseBatchJson(raw, cues, after)) return true;
  std::string text = stripThink(raw);
  text = replaceAll(text, "```json", "");
  text = replaceAll(text, "```", "");
  text = trim(text);
  return parseNumberedLines(text, cues, after);
}

}  // namespace

// ---------------------------------------------------------------- public
bool qwenPreloadCheck(App &app, std::string *err) {
  if (app.qwenDir.empty()) {
    if (err)
      *err = app.qwenError.empty() ? "Qwen 模型文件缺失（随安装包内置）" : app.qwenError;
    return false;
  }
  if (app.genaiDir.empty() ||
      !fileExists(pathJoin(app.genaiDir, "onnxruntime-genai.dll"))) {
    if (err) *err = "onnxruntime-genai.dll 缺失（resources/genai）";
    return false;
  }
  if (!fileExists(pathJoin(app.genaiDir, "onnxruntime.dll"))) {
    if (err) *err = "onnxruntime.dll 缺失（resources/genai）";
    return false;
  }
  return true;
}

void runCorrectJob(App &app, std::shared_ptr<Job> job, std::vector<Cue> cues,
                   std::string level) {
  if (level != "standard" && level != "strict") level = "standard";
  if (cues.empty()) {
    Json res = Json::object();
    res["corrections"] = Json::array();
    res["changedCount"] = 0;
    job->complete(res);
    return;
  }
  job->setStage("prepare", 0.02, "正在加载 Qwen 模型…");
  // Serialize corrections so only one generator runs at a time.
  static std::mutex useMu;
  std::lock_guard<std::mutex> useLock(useMu);
  QwenEngine *eng = nullptr;
  std::string err;
  if (!ensureLoaded(app, eng, &err)) {
    job->fail(err.empty() ? "Qwen 纠错模型不可用" : err);
    return;
  }
  if (job->cancelled()) {
    job->markCancelled();
    return;
  }

  const size_t n = cues.size();
  std::vector<std::string> after(n);
  for (size_t i = 0; i < n; i++) after[i] = cues[i].text;
  bool anyOk = false;
  std::string lastErr;
  const size_t kBatch = 8;  // models-qa recommendation: 8 cues per batch
  size_t done = 0;
  job->setStage("correct", 0.06, "正在校对字幕…");
  auto acceptCorrection = [&](size_t idx, const std::string &cand) -> bool {
    std::string t = normalizeCjkSpaces(trim(cand));
    if (t.empty()) return false;
    if (!correctionPlausible(cues[idx].text, t)) return false;
    after[idx] = t;
    return true;
  };
  auto firstLine = [](const std::string &rawOut) -> std::string {
    std::string t = stripThink(rawOut);
    for (const auto &ln : split(t, '\n')) {
      if (!trim(ln).empty()) return cleanItem(trim(ln), true);
    }
    return "";
  };
  while (done < n) {
    if (job->cancelled()) {
      job->markCancelled();
      return;
    }
    size_t cnt = std::min(kBatch, n - done);
    if (n == 1) {
      // Single cue: a dedicated "fix this line" prompt is more reliable than JSON.
      std::string p = singlePrompt(cues[0].text, level);
      std::string out, e2;
      int maxLine = std::max(48, static_cast<int>(cues[0].text.size()) * 3 + 24);
      if (generateText(eng, p, maxLine, &job->cancelRequested, &out, &e2)) {
        if (acceptCorrection(0, firstLine(out))) anyOk = true;
      } else {
        if (job->cancelled()) {
          job->markCancelled();
          return;
        }
        lastErr = e2;
      }
      done = 1;
      job->setStage("correct", 0.96, "正在校对 1/1 条…");
      break;
    }
    std::vector<Cue> batch(cues.begin() + done, cues.begin() + done + cnt);
    std::string user;
    for (size_t i = 0; i < batch.size(); i++)
      user += std::to_string(i + 1) + ". " + batch[i].text + "\n";
    std::string prompt = chatWrap(batchSystemPrompt(level), user);
    int maxNew = 64 + 32 * static_cast<int>(cnt);
    std::string raw;
    std::string gerr;
    bool genOk = generateText(eng, prompt, maxNew, &job->cancelRequested, &raw, &gerr);
    if (job->cancelled()) {
      job->markCancelled();
      return;
    }
    std::vector<std::string> parsed;
    bool batchOk = genOk && parseBatchResponse(raw, batch, parsed) &&
                   parsed.size() == batch.size();
    bool acceptedAny = false;
    if (batchOk) {
      for (size_t i = 0; i < cnt; i++) {
        if (acceptCorrection(done + i, parsed[i])) {
          acceptedAny = true;
          anyOk = true;
        }
      }
    }
    if (!acceptedAny) {
      lastErr = genOk ? "批量结果解析失败" : gerr;
      logf("qwen batch at %zu failed (%s); raw head: %s", done,
           genOk ? "parse" : gerr.c_str(), raw.substr(0, 160).c_str());
      // Per-line fallback for this batch.
      for (size_t i = 0; i < cnt; i++) {
        if (job->cancelled()) {
          job->markCancelled();
          return;
        }
        std::string p = singlePrompt(batch[i].text, level);
        std::string out, e2;
        int maxLine = std::max(48, static_cast<int>(batch[i].text.size()) * 3 + 24);
        if (!generateText(eng, p, maxLine, &job->cancelRequested, &out, &e2)) {
          if (job->cancelled()) {
            job->markCancelled();
            return;
          }
          lastErr = e2;
          continue;
        }
        if (acceptCorrection(done + i, firstLine(out))) anyOk = true;
      }
    }
    done += cnt;
    double p = 0.06 + 0.9 * static_cast<double>(done) / static_cast<double>(n);
    job->setStage("correct", p, "正在校对 " + std::to_string(done) + "/" +
                                   std::to_string(n) + " 条…");
  }
  if (!anyOk && !lastErr.empty()) {
    job->fail("Qwen 生成失败：" + lastErr);
    return;
  }
  if (job->cancelled()) {
    job->markCancelled();
    return;
  }
  Json arr = Json::array();
  int changed = 0;
  for (size_t i = 0; i < n; i++) {
    std::string a = trim(after[i]);
    if (a.empty()) a = cues[i].text;
    bool ch = a != cues[i].text;
    if (ch) changed++;
    Json c = Json::object();
    c["id"] = cues[i].id;
    c["before"] = cues[i].text;
    c["after"] = a;
    c["changed"] = ch;
    arr.push(c);
  }
  Json res = Json::object();
  res["corrections"] = arr;
  res["changedCount"] = changed;
  res["level"] = level;
  res["model"] = "Qwen3.5-0.8B";
  job->setStage("done", 1.0, "校对完成");
  job->complete(res);
  logf("correct done: %zu cues, %d changed", n, changed);
}

}  // namespace ww
