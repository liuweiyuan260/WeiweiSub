// WeiweiSub child process runner (CreateProcessW + pipes + streaming callbacks + cancel).
#pragma once

#include "util.hpp"

#include <functional>
#include <thread>

namespace ww {

struct ProcOptions {
  std::string exe;
  std::vector<std::string> args;
  std::function<void(const char *, size_t)> onStdout;
  std::function<void(const char *, size_t)> onStderr;
  std::atomic<bool> *cancel = nullptr;
  int timeoutMs = 0;  // 0 = no timeout
  bool captureStdout = true;
  bool captureStderr = true;
  std::string cwd;  // working directory (optional)
};

struct ProcResult {
  bool started = false;
  bool cancelled = false;
  bool timedOut = false;
  int exitCode = -1;
  std::string out;
  std::string err;
  std::string error;
};

inline std::string quoteWinArg(const std::string &a) {
  if (a.empty()) return "\"\"";
  bool need = false;
  for (char c : a) {
    if (c == ' ' || c == '\t' || c == '"' || c == '\n' || c == '\v') {
      need = true;
      break;
    }
  }
  if (!need) return a;
  std::string out = "\"";
  size_t bs = 0;
  for (char c : a) {
    if (c == '\\') {
      bs++;
    } else if (c == '"') {
      out.append(bs * 2 + 1, '\\');
      out += '"';
      bs = 0;
    } else {
      out.append(bs, '\\');
      bs = 0;
      out += c;
    }
  }
  if (bs) out.append(bs * 2, '\\');
  out += '"';
  return out;
}

inline ProcResult runProcess(const ProcOptions &opt) {
  ProcResult res;
  if (!fileExists(opt.exe)) {
    res.error = "找不到可执行文件: " + opt.exe;
    return res;
  }
  SECURITY_ATTRIBUTES sa{};
  sa.nLength = sizeof(sa);
  sa.bInheritHandle = TRUE;

  HANDLE outR = nullptr, outW = nullptr, errR = nullptr, errW = nullptr;
  HANDLE nulIn = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                             &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (!CreatePipe(&outR, &outW, &sa, 0) || !CreatePipe(&errR, &errW, &sa, 0)) {
    res.error = "创建管道失败";
    if (outR) CloseHandle(outR);
    if (outW) CloseHandle(outW);
    if (errR) CloseHandle(errR);
    if (errW) CloseHandle(errW);
    if (nulIn != INVALID_HANDLE_VALUE) CloseHandle(nulIn);
    return res;
  }
  SetHandleInformation(outR, HANDLE_FLAG_INHERIT, 0);
  SetHandleInformation(errR, HANDLE_FLAG_INHERIT, 0);

  std::string cmd = quoteWinArg(opt.exe);
  for (const auto &a : opt.args) {
    cmd += " ";
    cmd += quoteWinArg(a);
  }
  std::wstring wcmd = w(cmd);
  std::wstring wexe = w(opt.exe);

  STARTUPINFOW si{};
  si.cb = sizeof(si);
  si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
  si.wShowWindow = SW_HIDE;
  si.hStdInput = nulIn;
  si.hStdOutput = outW;
  si.hStdError = errW;
  PROCESS_INFORMATION pi{};

  std::wstring wcwd;
  if (!opt.cwd.empty()) wcwd = w(opt.cwd);
  BOOL ok = CreateProcessW(wexe.c_str(), wcmd.data(), nullptr, nullptr, TRUE,
                           CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT,
                           nullptr,
                           wcwd.empty() ? nullptr : wcwd.c_str(), &si, &pi);
  if (!ok) {
    res.error = "启动进程失败 (error " + std::to_string(GetLastError()) + "): " +
                opt.exe;
    CloseHandle(outR);
    CloseHandle(outW);
    CloseHandle(errR);
    CloseHandle(errW);
    if (nulIn != INVALID_HANDLE_VALUE) CloseHandle(nulIn);
    return res;
  }
  res.started = true;
  CloseHandle(outW);
  CloseHandle(errW);
  if (nulIn != INVALID_HANDLE_VALUE) CloseHandle(nulIn);
  CloseHandle(pi.hThread);

  std::thread tOut([&] {
    char buf[65536];
    DWORD n = 0;
    while (ReadFile(outR, buf, sizeof(buf), &n, nullptr) && n > 0) {
      if (opt.onStdout) opt.onStdout(buf, n);
      if (opt.captureStdout) res.out.append(buf, n);
    }
  });
  std::thread tErr([&] {
    char buf[65536];
    DWORD n = 0;
    while (ReadFile(errR, buf, sizeof(buf), &n, nullptr) && n > 0) {
      if (opt.onStderr) opt.onStderr(buf, n);
      if (opt.captureStderr) res.err.append(buf, n);
    }
  });

  long long start = steadyMs();
  bool killed = false;
  while (true) {
    DWORD wr = WaitForSingleObject(pi.hProcess, 100);
    if (wr == WAIT_OBJECT_0) break;
    if (opt.cancel && opt.cancel->load()) {
      res.cancelled = true;
      TerminateProcess(pi.hProcess, 1);
      WaitForSingleObject(pi.hProcess, 3000);
      killed = true;
      break;
    }
    if (opt.timeoutMs > 0 && steadyMs() - start > opt.timeoutMs) {
      res.timedOut = true;
      TerminateProcess(pi.hProcess, 1);
      WaitForSingleObject(pi.hProcess, 3000);
      killed = true;
      break;
    }
  }
  DWORD code = 0;
  GetExitCodeProcess(pi.hProcess, &code);
  res.exitCode = static_cast<int>(code);
  CloseHandle(pi.hProcess);
  // Closing our read ends makes the reader threads exit even if a grandchild
  // inherited the write handles; join with a bounded wait.
  WaitForSingleObject(pi.hProcess, 0);
  tOut.join();
  tErr.join();
  CloseHandle(outR);
  CloseHandle(errR);
  if (killed && res.cancelled) res.error = "cancelled";
  return res;
}

}  // namespace ww
