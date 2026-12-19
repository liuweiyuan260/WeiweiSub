// WeiweiSub compact JSON value (parse / build / serialize), C++20, no deps.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <utility>
#include <vector>

#if defined(__cpp_lib_to_chars) && __cpp_lib_to_chars >= 201611L
#include <charconv>
#endif

namespace ww {

class Json {
public:
  enum class Type { Null, Bool, Number, String, Array, Object };

  Json() = default;
  Json(std::nullptr_t) {}
  Json(bool b) : t_(Type::Bool), b_(b) {}
  Json(int v) : t_(Type::Number), n_(v) {}
  Json(unsigned v) : t_(Type::Number), n_(v) {}
  Json(long v) : t_(Type::Number), n_(static_cast<double>(v)) {}
  Json(unsigned long v) : t_(Type::Number), n_(static_cast<double>(v)) {}
  Json(long long v) : t_(Type::Number), n_(static_cast<double>(v)) {}
  Json(unsigned long long v)
      : t_(Type::Number), n_(static_cast<double>(v)) {}
  Json(double v) : t_(Type::Number), n_(v) {}
  Json(const char *s) : t_(Type::String), s_(s ? s : "") {}
  Json(std::string s) : t_(Type::String), s_(std::move(s)) {}

  static Json array() {
    Json j;
    j.t_ = Type::Array;
    return j;
  }
  static Json object() {
    Json j;
    j.t_ = Type::Object;
    return j;
  }

  Type type() const { return t_; }
  bool isNull() const { return t_ == Type::Null; }
  bool isBool() const { return t_ == Type::Bool; }
  bool isNumber() const { return t_ == Type::Number; }
  bool isString() const { return t_ == Type::String; }
  bool isArray() const { return t_ == Type::Array; }
  bool isObject() const { return t_ == Type::Object; }

  bool asBool(bool def = false) const {
    if (t_ == Type::Bool) return b_;
    if (t_ == Type::Number) return n_ != 0;
    return def;
  }
  double asDouble(double def = 0) const {
    if (t_ == Type::Number) return n_;
    if (t_ == Type::Bool) return b_ ? 1 : 0;
    if (t_ == Type::String) {
      char *end = nullptr;
      double v = std::strtod(s_.c_str(), &end);
      if (end && end != s_.c_str()) return v;
    }
    return def;
  }
  long long asInt(long long def = 0) const {
    if (t_ == Type::Number) return static_cast<long long>(std::llround(n_));
    if (t_ == Type::Bool) return b_ ? 1 : 0;
    if (t_ == Type::String) {
      char *end = nullptr;
      long long v = std::strtoll(s_.c_str(), &end, 10);
      if (end && end != s_.c_str()) return v;
    }
    return def;
  }
  std::string asString(const std::string &def = "") const {
    if (t_ == Type::String) return s_;
    if (t_ == Type::Number) {
      Json copy = *this;
      return copy.dump();
    }
    if (t_ == Type::Bool) return b_ ? "true" : "false";
    return def;
  }

  // Object access. Missing key returns shared null.
  const Json &operator[](const std::string &key) const {
    static const Json kNull;
    if (t_ == Type::Object) {
      for (const auto &kv : o_)
        if (kv.first == key) return kv.second;
    }
    return kNull;
  }
  Json &operator[](const std::string &key) {
    if (t_ != Type::Object) {
      t_ = Type::Object;
      o_.clear();
    }
    for (auto &kv : o_)
      if (kv.first == key) return kv.second;
    o_.emplace_back(key, Json());
    return o_.back().second;
  }
  const Json &at(size_t i) const {
    static const Json kNull;
    if (t_ == Type::Array && i < a_.size()) return a_[i];
    return kNull;
  }
  Json &push(Json v) {
    if (t_ != Type::Array) {
      t_ = Type::Array;
      a_.clear();
    }
    a_.push_back(std::move(v));
    return a_.back();
  }
  size_t size() const {
    if (t_ == Type::Array) return a_.size();
    if (t_ == Type::Object) return o_.size();
    return 0;
  }
  bool empty() const { return size() == 0; }
  bool contains(const std::string &key) const {
    if (t_ != Type::Object) return false;
    for (const auto &kv : o_)
      if (kv.first == key) return true;
    return false;
  }
  void erase(const std::string &key) {
    if (t_ != Type::Object) return;
    o_.erase(std::remove_if(o_.begin(), o_.end(),
                            [&](const auto &kv) { return kv.first == key; }),
             o_.end());
  }

  const std::vector<Json> &items() const {
    static const std::vector<Json> kEmpty;
    return t_ == Type::Array ? a_ : kEmpty;
  }
  const std::vector<std::pair<std::string, Json>> &entries() const {
    static const std::vector<std::pair<std::string, Json>> kEmpty;
    return t_ == Type::Object ? o_ : kEmpty;
  }

  std::string dump() const {
    std::string out;
    out.reserve(256);
    dumpTo(out);
    return out;
  }

  static Json parse(const std::string &text, std::string *err = nullptr) {
    Parser p{text};
    Json j;
    p.skipWs();
    if (!p.value(j)) {
      if (err) *err = p.err.empty() ? "JSON 解析失败" : p.err;
      return Json();
    }
    p.skipWs();
    if (p.i != p.s.size()) {
      if (err) *err = "JSON 末尾存在多余内容";
      return Json();
    }
    return j;
  }

private:
  Type t_ = Type::Null;
  bool b_ = false;
  double n_ = 0;
  std::string s_;
  std::vector<Json> a_;
  std::vector<std::pair<std::string, Json>> o_;

  void dumpTo(std::string &out) const {
    switch (t_) {
    case Type::Null:
      out += "null";
      break;
    case Type::Bool:
      out += b_ ? "true" : "false";
      break;
    case Type::Number: {
      if (!std::isfinite(n_)) {
        out += "0";
        break;
      }
      if (n_ == std::floor(n_) && std::fabs(n_) < 9007199254740992.0) {
        char buf[32];
        std::snprintf(buf, sizeof(buf), "%lld", static_cast<long long>(n_));
        out += buf;
      } else {
#if defined(__cpp_lib_to_chars) && __cpp_lib_to_chars >= 201611L
        char buf[40];
        auto res = std::to_chars(buf, buf + sizeof(buf), n_);
        if (res.ec == std::errc()) out.append(buf, res.ptr);
        else {
          std::snprintf(buf, sizeof(buf), "%.15g", n_);
          out += buf;
        }
#else
        char buf[40];
        std::snprintf(buf, sizeof(buf), "%.15g", n_);
        out += buf;
#endif
      }
      break;
    }
    case Type::String:
      dumpString(out, s_);
      break;
    case Type::Array: {
      out += '[';
      for (size_t i = 0; i < a_.size(); i++) {
        if (i) out += ',';
        a_[i].dumpTo(out);
      }
      out += ']';
      break;
    }
    case Type::Object: {
      out += '{';
      for (size_t i = 0; i < o_.size(); i++) {
        if (i) out += ',';
        dumpString(out, o_[i].first);
        out += ':';
        o_[i].second.dumpTo(out);
      }
      out += '}';
      break;
    }
    }
  }

  static void dumpString(std::string &out, const std::string &s) {
    out += '"';
    for (unsigned char c : s) {
      switch (c) {
      case '"':
        out += "\\\"";
        break;
      case '\\':
        out += "\\\\";
        break;
      case '\b':
        out += "\\b";
        break;
      case '\f':
        out += "\\f";
        break;
      case '\n':
        out += "\\n";
        break;
      case '\r':
        out += "\\r";
        break;
      case '\t':
        out += "\\t";
        break;
      default:
        if (c < 0x20) {
          char buf[8];
          std::snprintf(buf, sizeof(buf), "\\u%04x", c);
          out += buf;
        } else {
          out += static_cast<char>(c);
        }
      }
    }
    out += '"';
  }

  struct Parser {
    const std::string &s;
    size_t i = 0;
    std::string err;
    int depth = 0;

    explicit Parser(const std::string &str) : s(str) {
      if (s.size() >= 3 && static_cast<unsigned char>(s[0]) == 0xEF &&
          static_cast<unsigned char>(s[1]) == 0xBB &&
          static_cast<unsigned char>(s[2]) == 0xBF)
        i = 3;
    }
    void skipWs() {
      while (i < s.size()) {
        char c = s[i];
        if (c == ' ' || c == '\t' || c == '\n' || c == '\r') i++;
        else break;
      }
    }
    bool fail(const char *m) {
      if (err.empty()) err = m;
      return false;
    }
    bool value(Json &out) {
      if (++depth > 256) return fail("JSON 嵌套过深");
      skipWs();
      if (i >= s.size()) return fail("JSON 意外结束");
      char c = s[i];
      bool ok = false;
      switch (c) {
      case '{':
        ok = object(out);
        break;
      case '[':
        ok = array(out);
        break;
      case '"':
        out = Json();
        out.t_ = Type::String;
        ok = string(out.s_);
        break;
      case 't':
        ok = literal("true", out, true);
        break;
      case 'f':
        ok = literal("false", out, false);
        break;
      case 'n':
        ok = literal("null", out);
        break;
      default:
        ok = number(out);
      }
      depth--;
      return ok;
    }
    bool literal(const char *lit, Json &out, bool b = false) {
      size_t n = std::strlen(lit);
      if (s.compare(i, n, lit) != 0) return fail("JSON 字面量错误");
      i += n;
      out = (lit[0] == 'n') ? Json() : Json(b);
      return true;
    }
    bool number(Json &out) {
      size_t start = i;
      if (i < s.size() && (s[i] == '-' || s[i] == '+')) i++;
      bool digits = false;
      while (i < s.size() && s[i] >= '0' && s[i] <= '9') {
        i++;
        digits = true;
      }
      if (i < s.size() && s[i] == '.') {
        i++;
        while (i < s.size() && s[i] >= '0' && s[i] <= '9') {
          i++;
          digits = true;
        }
      }
      if (digits && i < s.size() && (s[i] == 'e' || s[i] == 'E')) {
        size_t save = i;
        i++;
        if (i < s.size() && (s[i] == '+' || s[i] == '-')) i++;
        bool ed = false;
        while (i < s.size() && s[i] >= '0' && s[i] <= '9') {
          i++;
          ed = true;
        }
        if (!ed) i = save;
      }
      if (!digits) return fail("JSON 数字错误");
      out = Json(std::strtod(s.substr(start, i - start).c_str(), nullptr));
      return true;
    }
    static void appendUtf8(std::string &out, uint32_t cp) {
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
    bool hex4(uint32_t &v) {
      if (i + 4 > s.size()) return fail("JSON \\u 转义错误");
      v = 0;
      for (int k = 0; k < 4; k++) {
        char c = s[i++];
        v <<= 4;
        if (c >= '0' && c <= '9') v |= c - '0';
        else if (c >= 'a' && c <= 'f') v |= c - 'a' + 10;
        else if (c >= 'A' && c <= 'F') v |= c - 'A' + 10;
        else return fail("JSON \\u 转义错误");
      }
      return true;
    }
    bool string(std::string &out) {
      if (i >= s.size() || s[i] != '"') return fail("JSON 字符串错误");
      i++;
      out.clear();
      while (i < s.size()) {
        unsigned char c = static_cast<unsigned char>(s[i++]);
        if (c == '"') return true;
        if (c == '\\') {
          if (i >= s.size()) return fail("JSON 转义错误");
          char e = s[i++];
          switch (e) {
          case '"':
            out += '"';
            break;
          case '\\':
            out += '\\';
            break;
          case '/':
            out += '/';
            break;
          case 'b':
            out += '\b';
            break;
          case 'f':
            out += '\f';
            break;
          case 'n':
            out += '\n';
            break;
          case 'r':
            out += '\r';
            break;
          case 't':
            out += '\t';
            break;
          case 'u': {
            uint32_t cp = 0;
            if (!hex4(cp)) return false;
            if (cp >= 0xD800 && cp <= 0xDBFF && i + 1 < s.size() &&
                s[i] == '\\' && s[i + 1] == 'u') {
              i += 2;
              uint32_t lo = 0;
              if (!hex4(lo)) return false;
              if (lo >= 0xDC00 && lo <= 0xDFFF)
                cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
            }
            appendUtf8(out, cp);
            break;
          }
          default:
            return fail("JSON 转义错误");
          }
        } else {
          out += static_cast<char>(c);
        }
      }
      return fail("JSON 字符串未闭合");
    }
    bool object(Json &out) {
      out = Json::object();
      i++;  // {
      skipWs();
      if (i < s.size() && s[i] == '}') {
        i++;
        return true;
      }
      while (true) {
        skipWs();
        if (i >= s.size() || s[i] != '"') return fail("JSON 对象键错误");
        std::string key;
        if (!string(key)) return false;
        skipWs();
        if (i >= s.size() || s[i] != ':') return fail("JSON 缺少冒号");
        i++;
        Json v;
        if (!value(v)) return false;
        out.o_.emplace_back(std::move(key), std::move(v));
        skipWs();
        if (i < s.size() && s[i] == ',') {
          i++;
          continue;
        }
        if (i < s.size() && s[i] == '}') {
          i++;
          return true;
        }
        return fail("JSON 对象未闭合");
      }
    }
    bool array(Json &out) {
      out = Json::array();
      i++;  // [
      skipWs();
      if (i < s.size() && s[i] == ']') {
        i++;
        return true;
      }
      while (true) {
        Json v;
        if (!value(v)) return false;
        out.a_.push_back(std::move(v));
        skipWs();
        if (i < s.size() && s[i] == ',') {
          i++;
          continue;
        }
        if (i < s.size() && s[i] == ']') {
          i++;
          return true;
        }
        return fail("JSON 数组未闭合");
      }
    }
  };
};

}  // namespace ww
