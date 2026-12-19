// WeiweiSub tiny HTTP/1.1 server on Winsock2 (loopback only, one thread per connection).
#pragma once

#include "json.hpp"
#include "util.hpp"

#include <winsock2.h>
#include <ws2tcpip.h>

#include <atomic>
#include <functional>
#include <map>
#include <mutex>
#include <thread>

namespace ww {

struct HttpRequest {
  std::string method;
  std::string target;
  std::string path;
  std::string query;
  std::string body;
  std::map<std::string, std::string> headers;
  std::map<std::string, std::string> params;

  std::string header(const std::string &k) const {
    auto it = headers.find(lowerAscii(k));
    return it == headers.end() ? "" : it->second;
  }
  std::string param(const std::string &k, const std::string &def = "") const {
    auto it = params.find(k);
    return it == params.end() ? def : it->second;
  }
  std::string jsonText(const std::string &k, const std::string &def = "") const {
    auto it = params.find(k);
    return it == params.end() ? def : it->second;
  }
};

struct HttpResponse {
  int status = 200;
  std::string contentType = "application/json; charset=utf-8";
  std::string body;
  std::vector<std::pair<std::string, std::string>> headers;
  // If streamFile is set, the server streams [streamStart, streamEnd] of the
  // file instead of `body`.
  std::string streamFile;
  long long streamStart = 0;
  long long streamEnd = -1;
};

inline HttpResponse jsonOk(Json j) {
  HttpResponse r;
  r.status = 200;
  r.contentType = "application/json; charset=utf-8";
  r.body = j.dump();
  return r;
}

inline HttpResponse jsonError(int status, const std::string &error,
                              const std::string &code = "") {
  Json j = Json::object();
  j["ok"] = false;
  j["error"] = error;
  if (!code.empty()) j["code"] = code;
  HttpResponse r;
  r.status = status;
  r.body = j.dump();
  return r;
}

inline const char *statusText(int code) {
  switch (code) {
  case 200:
    return "OK";
  case 201:
    return "Created";
  case 204:
    return "No Content";
  case 206:
    return "Partial Content";
  case 400:
    return "Bad Request";
  case 403:
    return "Forbidden";
  case 404:
    return "Not Found";
  case 405:
    return "Method Not Allowed";
  case 409:
    return "Conflict";
  case 413:
    return "Payload Too Large";
  case 416:
    return "Range Not Satisfiable";
  case 500:
    return "Internal Server Error";
  case 501:
    return "Not Implemented";
  case 503:
    return "Service Unavailable";
  default:
    return "OK";
  }
}

class HttpServer {
public:
  using Handler = std::function<HttpResponse(const HttpRequest &)>;

  explicit HttpServer(Handler handler) : handler_(std::move(handler)) {}
  ~HttpServer() { stop(); }

  bool start(int port, std::string *err) {
    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
      if (err) *err = "WSAStartup 失败";
      return false;
    }
    wsaStarted_ = true;
    listenSock_ = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (listenSock_ == INVALID_SOCKET) {
      if (err) *err = "创建 socket 失败";
      return false;
    }
    BOOL excl = TRUE;
    setsockopt(listenSock_, SOL_SOCKET, SO_EXCLUSIVEADDRUSE,
               reinterpret_cast<const char *>(&excl), sizeof(excl));
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = htons(static_cast<u_short>(port));
    if (bind(listenSock_, reinterpret_cast<sockaddr *>(&addr), sizeof(addr)) ==
        SOCKET_ERROR) {
      if (err)
        *err = "绑定 127.0.0.1:" + std::to_string(port) + " 失败 (error " +
               std::to_string(WSAGetLastError()) + ")";
      closesocket(listenSock_);
      listenSock_ = INVALID_SOCKET;
      return false;
    }
    if (listen(listenSock_, 64) == SOCKET_ERROR) {
      if (err) *err = "listen 失败";
      closesocket(listenSock_);
      listenSock_ = INVALID_SOCKET;
      return false;
    }
    sockaddr_in bound{};
    int blen = sizeof(bound);
    if (getsockname(listenSock_, reinterpret_cast<sockaddr *>(&bound), &blen) ==
        0) {
      port_ = ntohs(bound.sin_port);
    }
    running_.store(true);
    acceptThread_ = std::thread([this] { acceptLoop(); });
    return true;
  }

  int port() const { return port_; }

  void stop() {
    if (!running_.exchange(false)) return;
    if (listenSock_ != INVALID_SOCKET) {
      closesocket(listenSock_);
      listenSock_ = INVALID_SOCKET;
    }
    if (acceptThread_.joinable()) acceptThread_.join();
  }

private:
  Handler handler_;
  SOCKET listenSock_ = INVALID_SOCKET;
  std::atomic<bool> running_{false};
  bool wsaStarted_ = false;
  int port_ = 0;
  std::thread acceptThread_;

  void acceptLoop() {
    while (running_.load()) {
      SOCKET c = accept(listenSock_, nullptr, nullptr);
      if (c == INVALID_SOCKET) {
        if (!running_.load()) break;
        Sleep(20);
        continue;
      }
      std::thread([this, c] {
        handleConn(c);
        closesocket(c);
      }).detach();
    }
  }

  static bool sendAll(SOCKET s, const char *data, size_t n) {
    size_t done = 0;
    while (done < n) {
      int chunk = static_cast<int>(std::min<size_t>(n - done, 1u << 20));
      int r = send(s, data + done, chunk, 0);
      if (r <= 0) return false;
      done += static_cast<size_t>(r);
    }
    return true;
  }

  void handleConn(SOCKET s) {
    DWORD rcvTimeout = 10000;
    DWORD sndTimeout = 30000;
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO,
               reinterpret_cast<const char *>(&rcvTimeout), sizeof(rcvTimeout));
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO,
               reinterpret_cast<const char *>(&sndTimeout), sizeof(sndTimeout));

    std::string raw;
    raw.reserve(4096);
    char buf[16384];
    size_t headerEnd = std::string::npos;
    while (raw.size() < 256 * 1024) {
      int n = recv(s, buf, sizeof(buf), 0);
      if (n <= 0) return;
      raw.append(buf, static_cast<size_t>(n));
      headerEnd = raw.find("\r\n\r\n");
      if (headerEnd != std::string::npos) break;
    }
    if (headerEnd == std::string::npos) return;

    HttpRequest req;
    std::string head = raw.substr(0, headerEnd);
    size_t bodyStart = headerEnd + 4;
    {
      size_t lineEnd = head.find("\r\n");
      std::string line = lineEnd == std::string::npos ? head : head.substr(0, lineEnd);
      auto parts = split(line, ' ');
      if (parts.size() < 3) return;
      req.method = parts[0];
      req.target = parts[1];
      size_t q = req.target.find('?');
      if (q == std::string::npos) {
        req.path = urlDecode(req.target);
      } else {
        req.path = urlDecode(req.target.substr(0, q));
        req.query = req.target.substr(q + 1);
      }
      if (!req.query.empty()) {
        for (const auto &kv : split(req.query, '&')) {
          if (kv.empty()) continue;
          size_t eq = kv.find('=');
          if (eq == std::string::npos)
            req.params[urlDecode(kv)] = "";
          else
            req.params[urlDecode(kv.substr(0, eq))] =
                urlDecode(kv.substr(eq + 1));
        }
      }
      size_t pos = lineEnd == std::string::npos ? head.size() : lineEnd + 2;
      while (pos < head.size()) {
        size_t e = head.find("\r\n", pos);
        std::string hl =
            e == std::string::npos ? head.substr(pos) : head.substr(pos, e - pos);
        pos = e == std::string::npos ? head.size() : e + 2;
        size_t colon = hl.find(':');
        if (colon == std::string::npos) continue;
        std::string name = lowerAscii(trim(hl.substr(0, colon)));
        std::string val = trim(hl.substr(colon + 1));
        req.headers[name] = val;
      }
    }
    long long contentLen = 0;
    {
      auto it = req.headers.find("content-length");
      if (it != req.headers.end()) contentLen = std::strtoll(it->second.c_str(), nullptr, 10);
    }
    if (contentLen > 128LL * 1024 * 1024) {
      std::string r = "HTTP/1.1 413 Payload Too Large\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
      sendAll(s, r.data(), r.size());
      return;
    }
    if (req.header("expect") == "100-continue") {
      const char *cont = "HTTP/1.1 100 Continue\r\n\r\n";
      sendAll(s, cont, std::strlen(cont));
    }
    if (contentLen > 0) {
      req.body = raw.substr(bodyStart);
      while (static_cast<long long>(req.body.size()) < contentLen) {
        int n = recv(s, buf, sizeof(buf), 0);
        if (n <= 0) return;
        req.body.append(buf, static_cast<size_t>(n));
      }
      req.body.resize(static_cast<size_t>(contentLen));
    }

    HttpResponse resp;
    try {
      resp = handler_(req);
    } catch (const std::exception &e) {
      resp = jsonError(500, std::string("服务器内部错误: ") + e.what(), "internal");
    } catch (...) {
      resp = jsonError(500, "服务器内部错误", "internal");
    }
    if (req.method == "HEAD") resp.body.clear();

    bool streaming = !resp.streamFile.empty();
    long long streamLen = 0;
    if (streaming) {
      streamLen = resp.streamEnd - resp.streamStart + 1;
      if (streamLen < 0) streamLen = 0;
    }

    std::string out;
    out.reserve(512);
    out += "HTTP/1.1 " + std::to_string(resp.status) + " " +
           statusText(resp.status) + "\r\n";
    out += "Content-Type: " + resp.contentType + "\r\n";
    if (streaming) {
      out += "Content-Length: " + std::to_string(streamLen) + "\r\n";
    } else {
      out += "Content-Length: " + std::to_string(resp.body.size()) + "\r\n";
    }
    out += "Connection: close\r\n";
    out += "X-Content-Type-Options: nosniff\r\n";
    if (startsWith(resp.contentType, "application/json") || streaming) {
      out += "Cache-Control: no-store\r\n";
    } else {
      out += "Cache-Control: no-cache\r\n";
    }
    for (const auto &h : resp.headers) out += h.first + ": " + h.second + "\r\n";
    out += "\r\n";
    if (!sendAll(s, out.data(), out.size())) return;
    if (req.method == "HEAD") return;

    if (streaming) {
      HANDLE h = CreateFileW(w(resp.streamFile).c_str(), GENERIC_READ,
                             FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                             nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL,
                             nullptr);
      if (h == INVALID_HANDLE_VALUE) return;
      LARGE_INTEGER li{};
      li.QuadPart = resp.streamStart;
      if (!SetFilePointerEx(h, li, nullptr, FILE_BEGIN)) {
        CloseHandle(h);
        return;
      }
      long long remaining = streamLen;
      std::vector<char> chunk(256 * 1024);
      while (remaining > 0) {
        DWORD want = static_cast<DWORD>(std::min<long long>(remaining, chunk.size()));
        DWORD got = 0;
        if (!ReadFile(h, chunk.data(), want, &got, nullptr) || got == 0) break;
        if (!sendAll(s, chunk.data(), got)) break;
        remaining -= got;
      }
      CloseHandle(h);
      return;
    }
    if (!resp.body.empty()) sendAll(s, resp.body.data(), resp.body.size());
  }
};

}  // namespace ww
