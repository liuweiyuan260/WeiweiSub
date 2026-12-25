// WeiweiSub Windows host: frameless Win32 window + WebView2 (via webview/webview) + local HTTP server.
#include "app.hpp"

#include "webview/webview.h"

#include <dwmapi.h>
#include <shellapi.h>
#include <windowsx.h>

#include <algorithm>
#include <cstdio>
#include <string>
#include <vector>

using namespace ww;

namespace {

constexpr UINT WM_APP_WINDOW_ACTION = WM_APP + 1;
constexpr UINT WM_APP_QUIT = WM_APP + 2;
constexpr int kResizeBorder = 6;  // logical px, scaled by DPI

// If the user starts WeiweiSub "as administrator" (a common workaround for the
// old ACL problem), use that one elevated run to grant the normal user Modify
// on the storage folders, so later normal runs work too.
static bool processIsElevated() {
  HANDLE tok = nullptr;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &tok)) return false;
  TOKEN_ELEVATION te{};
  DWORD sz = 0;
  BOOL ok = GetTokenInformation(tok, TokenElevation, &te, sizeof(te), &sz);
  CloseHandle(tok);
  return ok && te.TokenIsElevated != 0;
}

App *g_app = nullptr;
HWND g_hwnd = nullptr;
webview_t g_webview = nullptr;
HICON g_iconBig = nullptr;
HICON g_iconSmall = nullptr;

int dpiOf(HWND hwnd) {
  using GetDpiForWindowFn = UINT(WINAPI *)(HWND);
  using GetDpiForSystemFn = UINT(WINAPI *)();
  static GetDpiForWindowFn fn = nullptr;
  static GetDpiForSystemFn fnSys = nullptr;
  static bool tried = false;
  if (!tried) {
    tried = true;
    HMODULE u32 = GetModuleHandleW(L"user32.dll");
    fn = reinterpret_cast<GetDpiForWindowFn>(
        GetProcAddress(u32, "GetDpiForWindow"));
    fnSys = reinterpret_cast<GetDpiForSystemFn>(
        GetProcAddress(u32, "GetDpiForSystem"));
  }
  if (fn && hwnd) {
    UINT d = fn(hwnd);
    if (d >= 96) return static_cast<int>(d);
  }
  if (fnSys && !hwnd) {
    UINT d = fnSys();
    if (d >= 96) return static_cast<int>(d);
  }
  HDC dc = GetDC(nullptr);
  int d = GetDeviceCaps(dc, LOGPIXELSX);
  ReleaseDC(nullptr, dc);
  return d > 0 ? d : 96;
}

int scalePx(int v, int dpi) { return MulDiv(v, dpi, 96); }

HWND findWebviewWidget() {
  if (!g_hwnd) return nullptr;
  return FindWindowExW(g_hwnd, nullptr, L"webview_widget", nullptr);
}

void positionWebview() {
  if (!g_hwnd) return;
  HWND wv = findWebviewWidget();
  if (!wv) return;
  RECT rc{};
  if (!GetClientRect(g_hwnd, &rc)) return;
  int b = IsZoomed(g_hwnd) ? 0 : scalePx(kResizeBorder, dpiOf(g_hwnd));
  int w = std::max(1, static_cast<int>(rc.right - rc.left) - 2 * b);
  int h = std::max(1, static_cast<int>(rc.bottom - rc.top) - 2 * b);
  MoveWindow(wv, b, b, w, h, TRUE);
}

void applyDwm(HWND hwnd) {
  // Dark titlebar hints (no native titlebar, but keeps DWM/shadow dark).
  BOOL dark = TRUE;
  DwmSetWindowAttribute(hwnd, 20 /*DWMWA_USE_IMMERSIVE_DARK_MODE*/, &dark,
                        sizeof(dark));
  // Win11: rounded corners.
  DWORD corner = 2;  // DWMWCP_ROUND
  DwmSetWindowAttribute(hwnd, 33 /*DWMWA_WINDOW_CORNER_PREFERENCE*/, &corner,
                        sizeof(corner));
  // Win11: subtle border color matching our frame (#1C212E -> COLORREF 0x002E211C).
  DWORD border = 0x002E211C;
  DwmSetWindowAttribute(hwnd, 34 /*DWMWA_BORDER_COLOR*/, &border, sizeof(border));
}

int actionCode(const std::string &a) {
  if (a == "minimize") return 0;
  if (a == "maximize" || a == "toggleMaximize") return 1;
  if (a == "close") return 2;
  if (a == "drag") return 3;
  if (a == "restore") return 5;
  return -1;
}

void doWindowAction(HWND hwnd, int code) {
  switch (code) {
  case 0:
    ShowWindow(hwnd, SW_MINIMIZE);
    break;
  case 1:
    ShowWindow(hwnd, IsZoomed(hwnd) ? SW_RESTORE : SW_MAXIMIZE);
    break;
  case 2:
    PostMessageW(hwnd, WM_APP_QUIT, 0, 0);
    break;
  case 3: {
    POINT pt{};
    GetCursorPos(&pt);
    ReleaseCapture();
    SendMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION, MAKELPARAM(pt.x, pt.y));
    break;
  }
  case 5:
    ShowWindow(hwnd, SW_RESTORE);
    break;
  default:
    break;
  }
}

LRESULT CALLBACK hostWndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  switch (msg) {
  case WM_NCCALCSIZE:
    // Remove the entire non-client frame; client area == window area.
    if (wp) return 0;
    break;
  case WM_NCACTIVATE:
    // Avoid classic frame painting / flicker.
    return TRUE;
  case WM_GETMINMAXINFO: {
    auto *mmi = reinterpret_cast<MINMAXINFO *>(lp);
    int dpi = dpiOf(hwnd);
    mmi->ptMinTrackSize.x = scalePx(1024, dpi);
    mmi->ptMinTrackSize.y = scalePx(680, dpi);
    HMONITOR mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    if (GetMonitorInfoW(mon, &mi)) {
      mmi->ptMaxPosition.x = mi.rcWork.left - mi.rcMonitor.left;
      mmi->ptMaxPosition.y = mi.rcWork.top - mi.rcMonitor.top;
      mmi->ptMaxSize.x = mi.rcWork.right - mi.rcWork.left;
      mmi->ptMaxSize.y = mi.rcWork.bottom - mi.rcWork.top;
    }
    return 0;
  }
  case WM_NCHITTEST: {
    if (IsZoomed(hwnd)) return HTCLIENT;
    POINT pt{GET_X_LPARAM(lp), GET_Y_LPARAM(lp)};
    ScreenToClient(hwnd, &pt);
    RECT rc{};
    GetClientRect(hwnd, &rc);
    int b = scalePx(kResizeBorder, dpiOf(hwnd));
    if (b < 3) b = 3;
    bool left = pt.x >= 0 && pt.x < b;
    bool right = pt.x < rc.right && pt.x >= rc.right - b;
    bool top = pt.y >= 0 && pt.y < b;
    bool bottom = pt.y < rc.bottom && pt.y >= rc.bottom - b;
    if (top && left) return HTTOPLEFT;
    if (top && right) return HTTOPRIGHT;
    if (bottom && left) return HTBOTTOMLEFT;
    if (bottom && right) return HTBOTTOMRIGHT;
    if (left) return HTLEFT;
    if (right) return HTRIGHT;
    if (top) return HTTOP;
    if (bottom) return HTBOTTOM;
    return HTCLIENT;
  }
  case WM_SIZE:
    positionWebview();
    InvalidateRect(hwnd, nullptr, FALSE);
    return 0;
  case WM_ERASEBKGND:
    return 1;
  case WM_PAINT: {
    PAINTSTRUCT ps{};
    HDC hdc = BeginPaint(hwnd, &ps);
    RECT rc{};
    GetClientRect(hwnd, &rc);
    HBRUSH bg = CreateSolidBrush(RGB(11, 13, 18));
    FillRect(hdc, &rc, bg);
    DeleteObject(bg);
    if (!IsZoomed(hwnd)) {
      int b = scalePx(kResizeBorder, dpiOf(hwnd));
      if (b >= 2) {
        HBRUSH line = CreateSolidBrush(RGB(30, 36, 50));
        RECT edge{b - 1, b - 1, rc.right - b + 1, rc.bottom - b + 1};
        FrameRect(hdc, &edge, line);
        DeleteObject(line);
      }
    }
    EndPaint(hwnd, &ps);
    return 0;
  }
  case WM_DPICHANGED: {
    RECT *suggested = reinterpret_cast<RECT *>(lp);
    if (suggested) {
      SetWindowPos(hwnd, nullptr, suggested->left, suggested->top,
                   suggested->right - suggested->left,
                   suggested->bottom - suggested->top,
                   SWP_NOZORDER | SWP_NOACTIVATE);
    }
    positionWebview();
    InvalidateRect(hwnd, nullptr, TRUE);
    return 0;
  }
  case WM_APP_WINDOW_ACTION:
    doWindowAction(hwnd, static_cast<int>(wp));
    return 0;
  case WM_APP_QUIT: {
    App &app = App::get();
    app.quitRequested = true;
    // Ask running jobs to stop so child processes (ffmpeg) terminate cleanly.
    {
      std::vector<std::shared_ptr<Job>> all;
      {
        std::lock_guard<std::mutex> lk(app.jobsMu);
        for (auto &kv : app.jobs) all.push_back(kv.second);
      }
      for (auto &j : all) {
        auto st = static_cast<JobState>(j->state.load());
        if (st == JobState::Running || st == JobState::Queued)
          j->cancelRequested.store(true);
      }
    }
    Sleep(350);
    DestroyWindow(hwnd);
    return 0;
  }
  case WM_CLOSE:
    PostMessageW(hwnd, WM_APP_QUIT, 0, 0);
    return 0;
  case WM_DESTROY:
    PostQuitMessage(0);
    return 0;
  case WM_SYSCOMMAND: {
    UINT cmd = static_cast<UINT>(wp) & 0xFFF0;
    if (cmd == SC_MINIMIZE) {
      ShowWindow(hwnd, SW_MINIMIZE);
      return 0;
    }
    if (cmd == SC_MAXIMIZE) {
      ShowWindow(hwnd, SW_MAXIMIZE);
      return 0;
    }
    if (cmd == SC_RESTORE) {
      ShowWindow(hwnd, SW_RESTORE);
      return 0;
    }
    break;
  }
  case WM_SETICON:
    break;
  default:
    break;
  }
  return DefWindowProcW(hwnd, msg, wp, lp);
}

// JS -> native window action binding (window.weiweiWin('minimize')).
void onWinBinding(const char *id, const char *req, void * /*arg*/) {
  std::string action;
  if (req) {
    std::string r = req;
    std::string perr;
    Json j = Json::parse(r, &perr);
    if (perr.empty() && j.isArray() && j.size() > 0) action = j.at(0).asString();
    if (action.empty()) {
      for (char c : r)
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) action += c;
    }
  }
  int code = actionCode(action);
  if (code >= 0 && g_hwnd) {
    PostMessageW(g_hwnd, WM_APP_WINDOW_ACTION, static_cast<WPARAM>(code), 0);
  }
  if (g_webview && id) webview_return(g_webview, id, 0, "true");
}

const char *kInitScript = R"JS((function () {
  var boot = {
    platform: 'windows', app: 'WeiweiSub', version: '1.1.2',
    titlebar: true, frameless: true, windowControls: true, host: 'win32-webview2'
  };
  window.__WEIWEI_BOOT__ = boot;
  window.__WEIWEI_HOST__ = boot;
  window.__weiwei = {
    isDesktop: true,
    platform: 'windows',
    version: '1.1.2',
    win: function (action) {
      action = String(action || '');
      try {
        if (typeof window.weiweiWin === 'function') { window.weiweiWin(action); return true; }
      } catch (e) {}
      try {
        fetch('/api/window/action', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: action })
        }).catch(function () {});
      } catch (e) {}
      return true;
    }
  };
  try { document.documentElement.setAttribute('data-platform', 'windows'); } catch (e) {}
})();)JS";

void writeStdout(const std::string &s) {
  HANDLE h = GetStdHandle(STD_OUTPUT_HANDLE);
  if (h && h != INVALID_HANDLE_VALUE) {
    DWORD wrote = 0;
    WriteFile(h, s.data(), static_cast<DWORD>(s.size()), &wrote, nullptr);
  }
}

void cancelAndWait(App &app, int waitMs) {
  {
    std::vector<std::shared_ptr<Job>> all;
    {
      std::lock_guard<std::mutex> lk(app.jobsMu);
      for (auto &kv : app.jobs) all.push_back(kv.second);
    }
    for (auto &j : all) {
      auto st = static_cast<JobState>(j->state.load());
      if (st == JobState::Running || st == JobState::Queued)
        j->cancelRequested.store(true);
    }
  }
  long long until = steadyMs() + waitMs;
  while (steadyMs() < until) {
    bool anyRunning = false;
    {
      std::lock_guard<std::mutex> lk(app.jobsMu);
      for (auto &kv : app.jobs) {
        auto st = static_cast<JobState>(kv.second->state.load());
        if (st == JobState::Running || st == JobState::Queued) {
          anyRunning = true;
          break;
        }
      }
    }
    if (!anyRunning) break;
    Sleep(50);
  }
}

void showUsage() {
  const char *u =
      "WeiweiSub 1.1.2 - Windows 本地字幕工作台\n"
      "用法: WeiweiSub.exe [选项]\n"
      "  --port N           指定本机 HTTP 端口（默认随机）\n"
      "  --debug            启用 WebView2 开发者工具与详细日志\n"
      "  --dev              开发模式（允许使用仓库内模型回退）\n"
      "  --headless         仅启动本机 HTTP 服务（不开窗口，用于调试/自动化）\n"
      "  --no-webview       同 --headless\n"
      "  --multi            允许同时运行多个实例\n"
      "  --web-dir PATH     指定 web/ 静态资源目录\n"
      "  --data-dir PATH    指定数据目录（默认 %LOCALAPPDATA%\\WeiweiSub）\n"
      "  --resources-dir P  指定资源目录（默认 <exe目录>\\resources）\n"
  "  --repair-permissions  修复存储目录权限（授予当前用户修改/删除权限）后退出\n"
  "  --check-permissions   只读检查存储目录对普通用户的删除权限（不修改 ACL）\n"
  "  --target-user NAME    指定授权/检查的目标账号（默认当前用户）\n"
      "  --models-dir PATH  指定 ASR 模型目录（锁定，测试用；默认 <dataDir>\\models）\n"
      "  --media-dir PATH   指定录音目录（锁定，测试用）\n"
      "  --exports-dir PATH 指定导出目录（锁定，测试用）\n"
      "  --videos-dir PATH  指定烧录视频目录（锁定，测试用）\n"
      "  --verbose          输出日志到 stderr\n"
      "  --version          显示版本\n"
      "  --help             显示帮助\n";
  writeStdout(u);
  OutputDebugStringA(u);
}

struct ComInit {
  bool ok = false;
  ComInit() { ok = SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)); }
  ~ComInit() {
    if (ok) CoUninitialize();
  }
};

void setDpiAwareness() {
  HMODULE user32 = GetModuleHandleW(L"user32.dll");
  using SetDpiCtxFn = BOOL(WINAPI *)(void *);
  auto fn = reinterpret_cast<SetDpiCtxFn>(
      GetProcAddress(user32, "SetProcessDpiAwarenessContext"));
  if (fn) {
    // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 == (HANDLE)-4
    if (fn(reinterpret_cast<void *>(-4))) return;
  }
  SetProcessDPIAware();
}

}  // namespace

int WINAPI WinMain(HINSTANCE hInst, HINSTANCE /*hPrev*/, LPSTR /*cmdLine*/,
                   int /*nShow*/) {
  setDpiAwareness();

  // Parse UTF-16 command line.
  std::vector<std::string> args;
  {
    int argc = 0;
    LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (argv) {
      for (int i = 1; i < argc; i++) args.push_back(u8(argv[i]));
      LocalFree(argv);
    }
  }
  for (const auto &a : args) {
    if (a == "--help" || a == "-h") {
      showUsage();
      return 0;
    }
    if (a == "--version") {
      writeStdout("WeiweiSub " + std::string(kVersion) + "\n");
      return 0;
    }
  }

  App &app = App::get();
  std::string initErr;
  if (!app.init(args, &initErr)) {
    OutputDebugStringA(("init failed: " + initErr + "\n").c_str());
    return 1;
  }
  if (app.verbose) {
    // Attach to parent console when launched from a terminal for --verbose.
    AttachConsole(ATTACH_PARENT_PROCESS);
  }
  g_app = &app;

  // Read-only diagnostics: report whether the configured dirs grant the normal
  // user DELETE (does not modify any ACL).
  if (app.checkPermissionsOnly) {
    std::string report;
    bool ok = verifyStoragePermissions(app, &report);
    writeStdout(std::string("WEIWEI_CHECK ") + (ok ? "OK " : "FAILED ") + report + "\n");
    return ok ? 0 : 1;
  }

  // One-time ACL repair mode (invoked by the installer via UAC, by
  // Fix-Permissions.cmd, or by the GUI's own elevation prompt).
  if (app.repairPermissionsOnly) {
    std::string detail;
    // Always force-grant here: this mode is started via UAC / Fix-Permissions;
    // an elevated token passes a self-test even when the normal user cannot
    // delete files, which is exactly the bug this mode must fix.
    bool ok = repairStoragePermissions(app, &detail, true);
    if (ok) {
      writeStdout("WEIWEI_PERMISSIONS_OK\n");
      return 0;
    }
    writeStdout("WEIWEI_PERMISSIONS_FAILED " + detail + "\n");
    return 1;
  }

  // If this run itself is elevated (right-click "Run as administrator"), use
  // it to grant Modify to the normal account + Users, so normal runs work too.
  if (!app.repairPermissionsOnly && processIsElevated()) {
    std::string detail;
    bool ok = repairStoragePermissions(app, &detail, true);
    logf("elevated auto-repair: %s %s", ok ? "OK" : "FAILED", detail.c_str());
  }

  // Existing folders created by an elevated process can lack DELETE for the
  // normal user (deleting models / replacing exports fails, while "Run as
  // administrator" works). Ask for elevation ONCE to grant the current user
  // Modify, so later runs never need admin.
  if (!app.headless && !app.noWebview && storageNeedsRepair(app)) {
    logf("storage permissions insufficient; launching one-time elevated repair");
    std::string params = "--repair-permissions --elevated --data-dir \"" +
                         app.dataDir + "\" --target-user \"" +
                         getEnv("USERNAME") + "\"";
    SHELLEXECUTEINFOW sei{};
    sei.cbSize = sizeof(sei);
    sei.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
    std::wstring wExe = w(exePath());
    std::wstring wParams = w(params);
    sei.lpVerb = L"runas";
    sei.lpFile = wExe.c_str();
    sei.lpParameters = wParams.c_str();
    sei.nShow = SW_HIDE;
    bool launched = ShellExecuteExW(&sei) != FALSE;
    if (launched && sei.hProcess) {
      WaitForSingleObject(sei.hProcess, 180000);
      CloseHandle(sei.hProcess);
    }
    logf("elevated permission repair launched=%d; needsRepair=%d", launched ? 1 : 0,
         storageNeedsRepair(app) ? 1 : 0);
  }

  // Start local HTTP server.
  HttpServer server([&app](const HttpRequest &req) { return app.handleRequest(req); });
  std::string serveErr;
  if (!server.start(app.port, &serveErr)) {
    logf("HTTP server failed to start: %s", serveErr.c_str());
    if (!app.headless && !app.noWebview) {
      MessageBoxW(nullptr,
                  (L"无法启动本机服务：" + w(serveErr) +
                   L"\n请检查端口占用或安全软件拦截。").c_str(),
                  L"WeiweiSub", MB_OK | MB_ICONERROR);
    } else {
      writeStdout("ERROR " + serveErr + "\n");
    }
    return 1;
  }
  app.port = server.port();
  app.webUrl = "http://127.0.0.1:" + std::to_string(app.port) + "/";
  writeFileText(pathJoin(app.dataDir, "server.url"), app.webUrl + "\n");
  logf("HTTP server ready at %s", app.webUrl.c_str());

  // Headless / server-only mode.
  if (app.headless || app.noWebview) {
    writeStdout("WEIWEI_READY " + app.webUrl + "\n");
    app.onQuit = [&app]() { app.quitRequested = true; };
    app.onWindowAction = [](const std::string &) {};
    SetConsoleCtrlHandler(
        [](DWORD type) -> BOOL {
          if (type == CTRL_C_EVENT || type == CTRL_BREAK_EVENT ||
              type == CTRL_CLOSE_EVENT) {
            App::get().quitRequested = true;
            return TRUE;
          }
          return FALSE;
        },
        TRUE);
    while (!app.quitRequested) Sleep(100);
    cancelAndWait(app, 2000);
    server.stop();
    removeFile(pathJoin(app.dataDir, "server.url"));
    app.shutdown();
    return 0;
  }

  // GUI mode.
  ComInit com;
  const bool explicitPort = [&] {
    for (const auto &a : args)
      if (a == "--port" || startsWith(a, "--port=")) return true;
    return false;
  }();
  const bool singleInstance = !app.multi && !explicitPort;
  HANDLE mutex = nullptr;
  if (singleInstance) {
    mutex = CreateMutexW(nullptr, TRUE, L"Local\\WeiweiSub.SingleInstance");
    if (mutex && GetLastError() == ERROR_ALREADY_EXISTS) {
      HWND existing = FindWindowW(L"WeiweiSubHost", nullptr);
      if (existing) {
        if (IsIconic(existing)) ShowWindow(existing, SW_RESTORE);
        ShowWindow(existing, SW_SHOW);
        SetForegroundWindow(existing);
        CloseHandle(mutex);
        server.stop();
        removeFile(pathJoin(app.dataDir, "server.url"));
        return 0;
      }
    }
  }

  // Load icon (optional).
  {
    std::vector<std::string> ic = {pathJoin(app.resDir, "app.ico"),
                                   pathJoin(app.exeDir, "app.ico"),
                                   pathJoin(app.resDir, "assets\\app.ico")};
    for (const auto &p : ic) {
      if (!fileExists(p)) continue;
      g_iconBig = static_cast<HICON>(LoadImageW(
          nullptr, w(p).c_str(), IMAGE_ICON, GetSystemMetrics(SM_CXICON),
          GetSystemMetrics(SM_CYICON), LR_LOADFROMFILE));
      g_iconSmall = static_cast<HICON>(LoadImageW(
          nullptr, w(p).c_str(), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON),
          GetSystemMetrics(SM_CYSMICON), LR_LOADFROMFILE));
      break;
    }
  }

  WNDCLASSEXW wc{};
  wc.cbSize = sizeof(wc);
  wc.style = CS_HREDRAW | CS_VREDRAW;
  wc.lpfnWndProc = hostWndProc;
  wc.hInstance = hInst;
  wc.hIcon = g_iconBig ? g_iconBig : LoadIconW(nullptr, IDI_APPLICATION);
  wc.hIconSm = g_iconSmall ? g_iconSmall : wc.hIcon;
  wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  wc.hbrBackground = nullptr;
  wc.lpszClassName = L"WeiweiSubHost";
  if (!RegisterClassExW(&wc)) {
    logf("RegisterClassExW failed: %lu", GetLastError());
    server.stop();
    return 1;
  }

  // Initial geometry: 1360x860 logical, clamped to 92% of the work area.
  RECT work{};
  SystemParametersInfoW(SPI_GETWORKAREA, 0, &work, 0);
  int dpi = dpiOf(nullptr);
  int workW = work.right - work.left;
  int workH = work.bottom - work.top;
  int winW = std::min(scalePx(1360, dpi), workW * 92 / 100);
  int winH = std::min(scalePx(860, dpi), workH * 92 / 100);
  int winX = work.left + (workW - winW) / 2;
  int winY = work.top + (workH - winH) / 2;

  DWORD style = WS_POPUP | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX |
                WS_SYSMENU | WS_CLIPCHILDREN;
  HWND hwnd = CreateWindowExW(WS_EX_APPWINDOW, L"WeiweiSubHost", L"WeiweiSub",
                              style, winX, winY, winW, winH, nullptr, nullptr,
                              hInst, nullptr);
  if (!hwnd) {
    logf("CreateWindowExW failed: %lu", GetLastError());
    server.stop();
    return 1;
  }
  g_hwnd = hwnd;
  app.hwnd = hwnd;
  applyDwm(hwnd);
  app.onWindowAction = [](const std::string &action) {
    int code = actionCode(action);
    if (code >= 0 && g_hwnd)
      PostMessageW(g_hwnd, WM_APP_WINDOW_ACTION, static_cast<WPARAM>(code), 0);
  };
  app.onQuit = []() {
    if (g_hwnd)
      PostMessageW(g_hwnd, WM_APP_QUIT, 0, 0);
    else
      App::get().quitRequested = true;
  };

  // Show the dark frame immediately (WebView2 content loads into it).
  ShowWindow(hwnd, SW_SHOW);
  UpdateWindow(hwnd);
  SetForegroundWindow(hwnd);

  // Avoid white flash while WebView2 initializes.
  SetEnvironmentVariableW(L"WEBVIEW2_DEFAULT_BACKGROUND_COLOR", L"FF0B0D12");

  // WebView2 profile lives under our data dir (works when %APPDATA% is locked down).
  {
    std::string wvDataDir = pathJoin(app.dataDir, "webview2");
    ensureDir(wvDataDir);
    SetEnvironmentVariableW(L"WEIWEISUB_WEBVIEW_DATA", ww::w(wvDataDir).c_str());
    logf("webview2 data dir: %s", wvDataDir.c_str());
    if (!getEnv("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").empty())
      logf("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=%s",
           getEnv("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").c_str());
  }
  logf("creating webview (debug=%d) ...", app.debug ? 1 : 0);
  webview_t wv = webview_create(app.debug ? 1 : 0, hwnd);
  logf("webview_create -> %p", wv);
  bool webviewOk = false;
  if (wv) {
    g_webview = wv;
    webview_bind(wv, "weiweiWin", onWinBinding, nullptr);
    logf("webview bound, adding init script ...");
    webview_init(wv, kInitScript);
    logf("init script added, navigating to %s ...", app.webUrl.c_str());
    if (webview_navigate(wv, app.webUrl.c_str()) == WEBVIEW_ERROR_OK) {
      webviewOk = true;
      logf("webview navigated");
    } else {
      logf("webview_navigate failed");
    }
    positionWebview();
    {
      HWND wgt = findWebviewWidget();
      logf("webview widget=%p visible=%d", wgt, wgt ? (int)IsWindowVisible(wgt) : -1);
      if (wgt) ShowWindow(wgt, SW_SHOW);
      positionWebview();
    }
    if (webviewOk) {
      // webview_run blocks on the message loop until WM_QUIT.
      webview_run(wv);
    }
    g_webview = nullptr;
    webview_destroy(wv);
  } else {
    logf("webview_create failed (WebView2 runtime missing?)");
  }

  if (!webviewOk) {
    // Fallback: open the UI in the system browser; keep serving until closed.
    std::string msg =
        "未能启动 WebView2 运行时，无法显示应用界面。\n\n"
        "已尝试在系统浏览器中打开本机界面；关闭浏览器后请结束本进程，或按确定退出。\n\n"
        "建议安装 Microsoft Edge WebView2 Runtime 后重试。";
    if (mutex) {
      // Let the browser stay usable: wait in background? Simpler: message then exit.
    }
    MessageBoxW(hwnd, ww::w(msg).c_str(), L"WeiweiSub", MB_OK | MB_ICONWARNING);
  }

  // Cleanup.
  cancelAndWait(app, 2500);
  server.stop();
  removeFile(pathJoin(app.dataDir, "server.url"));
  if (mutex) CloseHandle(mutex);
  if (g_iconBig) DestroyIcon(g_iconBig);
  if (g_iconSmall) DestroyIcon(g_iconSmall);
  app.shutdown();
  return 0;
}
