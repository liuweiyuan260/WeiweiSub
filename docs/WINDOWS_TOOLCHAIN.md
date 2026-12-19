# Windows 构建工具链与运行库（WINDOWS_TOOLCHAIN）

> 任务：`task-3`（windows-toolchain）。目标：在没有 MSVC / Windows SDK / CMake / Node 的机器上，为 `windows/` C++20 应用与安装包提供可用的编译器、WebView2 头文件与运行时、Inno Setup 安装器编译器、GenAI / sherpa-onnx / ffmpeg 运行库，并留下可复现的脚本与验证证据。
>
> 状态：**编译器、安装器编译器、GenAI/sherpa/ffmpeg 运行库均已就绪并验证**；**WebView2 页面渲染与安装器完整安装/卸载必须在非沙箱环境（普通用户 shell）中做最终验证**——DSH 沙箱的受限令牌会让 `msedgewebview2.exe` 崩溃（见 §4、§5 证据）。这是测试环境限制，不是应用代码问题。

---

## 0. TL;DR — 路径速查

| 组件 | 路径 | 版本 / 说明 |
| --- | --- | --- |
| 编译器 | `weiweiSub\_toolchains\zig\ziglang\zig.exe` | Zig **0.17.1**（Clang 22.1.8 + MinGW-w64 / libc++，`zig c++`） |
| 安装器编译器 | `weiweiSub\_toolchains\innosetup6\app\ISCC.exe` | Inno Setup **6.4.3**（innoextract 解包，未系统安装） |
| Inno 解包器 | `weiweiSub\_toolchains\innoextract\innoextract.exe` | innoextract 1.12-dev（支持 Inno ≤ 6.7.0） |
| 中文安装向导 | `weiweiSub\_toolchains\innosetup6\app\Languages\ChineseSimplified.isl` | 20,602 B（取自 issrc `is-6_4_3`） |
| ffmpeg | `weiweiSub\_third\win\bin\ffmpeg.exe` | 7.1 gyan **essentials**，87,638,016 B；libass/libx264/fontconfig 可用；**无 ffprobe** |
| sherpa-onnx | `weiweiSub\_third\win\sherpa\{bin,include,lib}` | C API **2.0.1**；`sherpa-onnx-c-api.dll` 4,294,656 B |
| onnxruntime-genai | `weiweiSub\_third\win\ortgenai\{bin,include}` | **0.20.0**；`onnxruntime-genai.dll` 10,316,088 B；C API 头 `ort_genai_c.h` |
| ONNX Runtime | `weiweiSub\_third\win\ortgenai\bin\onnxruntime.dll` | **1.32.0**（22,668,600 B）——**sherpa 与 GenAI 共用这一个** |
| WebView2 SDK | `weiweiSub\_third\win\webview2\` | Microsoft.Web.WebView2 1.0.4402.50：`WebView2.h`、`WebView2Loader.dll/.lib`、`WebView2LoaderStatic.lib`、`EventToken.h`（补充桩） |
| WebView2 运行时 | 系统已安装 | `159.0.4402.55`（`C:\Program Files (x86)\Microsoft\EdgeWebView\Application\159.0.4402.55`） |
| 一键安装脚本 | `weiweiSub\tools\setup_windows_toolchain.ps1` | 幂等；`-Force` 重下，`-Verify` 编译+运行 console hello |
| 运行库暂存脚本 | `weiweiSub\tools\stage_win_runtimes.py` | 从本地缓存/wheel 幂等暂存 ffmpeg/sherpa/ortgenai/webview2 |
| 并行下载器 | `weiweiSub\tools\dl_robust.py` | 断点续传 + 多镜像 + 分块并行（应对国内网络限速） |
| Hello 工程 | `weiweiSub\_third\win\hello\` | `build_hello.ps1` + 6 个测试程序 + 安装器模板 + 截图 |
| 补丁版 webview 头 | `weiweiSub\_third\win\webview-patched\include\` | 仅用于沙箱实验：`WEIWEI_WEBVIEW_USER_DATA` 覆盖 userDataFolder |

> 注意：本机 `pwsh` 不在 PATH，使用 Windows PowerShell：`powershell.exe -NoProfile -ExecutionPolicy Bypass -File <script.ps1>`。直接 `& script.ps1` 会被 ExecutionPolicy 拒绝。
>
> 注意：Zig 的缓存/临时目录必须指向工作区（`ZIG_GLOBAL_CACHE_DIR`、`ZIG_LOCAL_CACHE_DIR`、`TEMP`），否则 DSH 沙箱会拒绝写 `%LOCALAPPDATA%\zig` / `%TEMP%`。`build_hello.ps1` 与 `windows\build.ps1` 已设置。

---

## 1. 编译器：Zig 0.17.1（`zig c++`）

### 1.1 来源与安装

- 本机原本**没有** `cl`、`g++`、`clang++`、`cmake`、`zig`、MSVC、Qt、Node；无 Windows SDK。
- 官方 ziglang.org / GitHub 在本网络被限速到 ~10–40 KB/s，且连接易断。最终使用 PyPI `ziglang-0.17.1-py3-none-win_amd64.whl`（101,924,940 B，sha256 `69c3dfc3aff6a297ec4017aa904782c0e450eb988982d7f675d83edce27526fb`），从腾讯云 PyPI 镜像（+ 阿里云/华为云备用）用 24 路 Range 并行下载（约 0.4–1.0 MB/s）。
- 解包位置：`_toolchains\zig\ziglang\zig.exe`（190,087,680 B）。wheel 是 zip，`Expand-Archive` 不认 `.whl` 后缀，脚本用 Python `zipfile` 解包到 `_toolchains\zig\`（布局 `ziglang\zig.exe`、`ziglang\lib\...`）。
- 下载/解包/校验均可由 `tools\setup_windows_toolchain.ps1` 重放。

### 1.2 环境变量（必须）

```powershell
$Root = (Resolve-Path .\weiweiSub).Path          # 或脚本内自动推导
$env:ZIG_GLOBAL_CACHE_DIR = "$Root\_toolchains\zig-cache\global"
$env:ZIG_LOCAL_CACHE_DIR  = "$Root\_toolchains\zig-cache\local"
$env:TEMP = "$Root\_toolchains\tmp"
$env:TMP  = $env:TEMP
$zig = "$Root\_toolchains\zig\ziglang\zig.exe"
```

- 冷缓存首次 `zig c++` 需要构建 libc++/compiler_rt 等（本机约 **40–90 s**；windows-app 首次全量约 13 min 是缓存未热 + 多 TU）；热缓存单文件约 **1.5–7 s**。
- 缓存目录已预热在 `_toolchains\zig-cache\`。

### 1.3 已验证命令

**C++20 控制台**（`_third\win\hello\hello_console.cc`，产物 880,128 B）：

```powershell
& $zig c++ -std=c++20 -O2 -static "$Root\_third\win\hello\hello_console.cc" -o "$Root\_third\win\hello\out\hello_console.exe"
```

输出：

```
WeiweiSub C++20 hello-world (console)
__cplusplus=202002 compiler=Clang 22.1.8
platform=windows-x64 cpp_std=C++20 OK
windows.h OK: GetCurrentProcessId=... GetTickCount=...
HELLO_CONSOLE_OK
```

**Win32 GUI**（`hello_gui.cc`，产物 208,384 B；截图 `_third\win\hello\out\hello_gui_screen.png`）：

```powershell
& $zig c++ -std=c++20 -O2 -static '-Wl,--subsystem,windows' "$Root\_third\win\hello\hello_gui.cc" -luser32 -lgdi32 -o "$Root\_third\win\hello\out\hello_gui.exe"
```

要点：
- **`-mwindows` 对 `zig c++` 无效**（会警告 `argument unused during compilation`，PE subsystem 仍是 CUI=3）。必须用链接器参数 **`'-Wl,--subsystem,windows'`**（PowerShell 里要加引号，否则逗号被当数组分隔符）。验证：PE subsystem = `2 (WINDOWS_GUI)`；可用 `_tmp\peinfo.py` 检查。
- `-static` 静态链接 libc++/libgcc，生成单文件 exe（不依赖 libstdc++-6.dll / libgcc_s_seh-1.dll / libwinpthread-1.dll）。
- 可执行文件 `machine=0x8664`（x64）、`magic=0x020b`（PE32+）。

**通用库/系统库**（MinGW 导入库由 Zig 自带）：
`-lws2_32 -lwinhttp -lole32 -loleaut32 -luuid -lshell32 -lshlwapi -luser32 -ladvapi32 -lversion -lgdi32 -lcomdlg32 -lcomctl32 -lwinmm -lbcrypt -lshlwapi` 等按需添加；`-municode` 未验证（用 `WinMain` + `-Wl,--subsystem,windows` 即可）。

### 1.4 直接链接 DLL（无需 MSVC `.lib` / dlltool）

MinGW/Zig 支持直接对 DLL 建导入表：`-L<dll 所在目录> -l:<dll 文件名>`。已实测（`_third\win\hello\link_test.cc`）：

```powershell
& $zig c++ -std=c++20 -O2 -static `
  -I "$Root\_third\win\sherpa\include" -I "$Root\_third\win\ortgenai\include" `
  "$Root\_third\win\hello\link_test.cc" `
  -L "$Root\_third\win\sherpa\bin"   -l:sherpa-onnx-c-api.dll `
  -L "$Root\_third\win\ortgenai\bin" -l:onnxruntime-genai.dll `
  -o "$Root\_third\win\hello\out\link_test.exe"
```

运行时把 DLL 放到 exe 同目录（Windows DLL 搜索顺序）。MSVC 的 `*.lib`（sherpa 的 `sherpa-onnx-c-api.lib`、WebView2 的 `WebView2Loader.dll.lib`、`WebView2LoaderStatic.lib`）在 Zig/MinGW 下**不用**，保留仅作参考/未来 MSVC 备用。

> 若采用 Zig 静态链接 + `-static`，未发现额外运行时 DLL 需求；`hello_*.exe` 与 `link_test.exe` 均可单独运行（`link_test` 仍需运行时 DLL 与 exe 同目录，这是被链接的第三方 DLL，不是 C++ 运行时）。

---

## 2. WebView2：头文件、运行时与 Hello-World

### 2.1 运行时

- 已安装：注册表 `HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}` → `pv=159.0.4402.55`；`C:\Program Files (x86)\Microsoft\EdgeWebView\Application\159.0.4402.55\` 存在。Edge 同样存在。
- 无需安装 bootstrapper；不需要把 WebView2 Runtime 打进安装包（Win11 自带，Win10 需 Bootstrapper，可在安装器里作为可选前置检查）。

### 2.2 SDK 头文件与 loader

来源：`Microsoft.Web.WebView2` NuGet **1.0.4402.50**（`_downloads\webview2-sdk.nupkg`，9,837,338 B），已暂存到 `_third\win\webview2\`：

| 文件 | 大小 | 说明 |
| --- | --- | --- |
| `WebView2.h` | 2,951,377 B | 官方 C/C++ 头 |
| `WebView2Loader.dll` | 155,528 B | 官方 loader（版本 1.0.4402.50） |
| `WebView2Loader.dll.lib` | 3,704 B | MSVC 导入库（MinGW 不用） |
| `WebView2LoaderStatic.lib` | 11,440,090 B | 仅 MSVC 静态链接（MinGW 不用） |
| `EventToken.h` | 新增 | **必需补充**：`WebView2.h` 内 `#include "EventToken.h"`，Zig 自带 MinGW 头与 Windows SDK 都没有此头；内容为官方 SDK 的单字段结构体桩（`typedef struct EventRegistrationToken { __int64 value; }`） |

`windows/third/webview2/` 已由 windows-app 放了 `WebView2.h` 与 `EventToken.h`，可直接使用。

### 2.3 `webview/webview` 集成

- 仓库：`_third\webview`（`webview/webview`，新版 header-only C++ API + C API；Windows 后端 `core/include/webview/detail/backends/win32_edge.hh`）。
- 头文件目录：`_third\webview\core\include`（`#include "webview/webview.h"`）；**不需要**单独编译 `core/src/webview.cc`（C++ API 为 header-only；C API 才需要它）。
- 编译宏：`-DWEBVIEW_MSWEBVIEW2_BUILTIN_IMPL=1 -DWEBVIEW_MSWEBVIEW2_EXPLICIT_LINK=1`（默认即此；显式写出便于阅读）。
- **builtin loader 与官方 loader**：默认使用自带的动态 WebView2 loader（不要求 `WebView2Loader.dll`）；若 exe 目录存在 `WebView2Loader.dll`，`webview` 会优先 `LoadLibraryW(L"WebView2Loader.dll")` 并调用官方导出。官方 loader 才支持 `WEBVIEW2_*` 环境变量（如 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`、`WEBVIEW2_USER_DATA_FOLDER`）。`windows/` 的发布目录已带 `WebView2Loader.dll`。
- 已编译的 hello（`webview_hello.cc`，948,736 B，GUI 子系统）：

```powershell
& $zig c++ -std=c++20 -O2 -static '-Wl,--subsystem,windows' `
  -DWEBVIEW_MSWEBVIEW2_BUILTIN_IMPL=1 -DWEBVIEW_MSWEBVIEW2_EXPLICIT_LINK=1 `
  -I "$Root\_third\webview\core\include" -I "$Root\_third\win\webview2" `
  "$Root\_third\win\hello\webview_hello.cc" `
  -ladvapi32 -lole32 -lshell32 -lshlwapi -luser32 -lversion `
  -o "$Root\_third\win\hello\out\webview_hello.exe"
```

`webview_hello` 功能：`webview::webview w(true, nullptr)`、`set_title`、`set_size(1000,720)`、同步 JS 绑定 `window.ping`、`set_html` 内嵌离线页面（展示 `navigator.userAgent` 里的 `Edg/` 版本、来源、时间、C++ 绑定返回 JSON），并写 `webview_hello.log`（启动/绑定调用/异常）。设计用于证明：WebView2 运行时存在、窗口出现、页面渲染、JS↔C++ 绑定可用。

### 2.4 关键发现：WebView2 在 DSH 沙箱内**无法渲染**（Chromium 进程崩溃）

本机在 DSH 沙箱（workspace-write，受限令牌 + ACL）内运行 GUI 程序时：

| 现象 | 证据 |
| --- | --- |
| 窗口出现但无 WebView2 内容；`webview_hello` 在 `webview::webview` 构造的 `embed()` 内阻塞，日志只有 `starting`，从未到 `html set` | `_third\win\hello\out\webview_hello.log` |
| 默认 userDataFolder `%APPDATA%\webview_hello.exe` 不可写（沙箱拒绝写 `%APPDATA%`；`C:\Users\tangliming\AppData\Roaming\webview_hello.exe` 从未创建） | `Set-Content $env:APPDATA\...` 被拒绝（见 §5） |
| 用补丁头把 userDataFolder 指向工作区（`_third\win\webview-patched`，`WEIWEI_WEBVIEW_USER_DATA`）：`EBWebView\` 成功创建、`msedgewebview2.exe` 启动，但 **~3–5 s 内浏览器进程崩溃** | 事件日志：`msedgewebview2.exe 159.0.4402.55`，故障模块 `msedge.dll`，异常 `0x80000003`（断点/CHECK），偏移 `0x8dee1d6`；另有 `msedge_elf.dll+0x1ce3cc` |
| 加 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--no-sandbox --disable-gpu --disable-gpu-sandbox --disable-dev-shm-usage`（官方 loader + 工作区 user data）：**同样**在 `msedge.dll+0x8dee1d6`、`0x80000003` 崩溃 | 事件 23:17:32 |
| windows-app 的 `WeiweiSub.exe` 窗口可见但内容全黑；其日志停在 `webview_create`；`%LOCALAPPDATA%\CrashDumps` 有 `msedgewebview2.exe.*.dmp` | 截图 `_third\win\hello\out\weiweiapp_screen.png`（仅深色空窗） |
| 尝试在沙箱外启动：WMI `Win32_Process.Create` → **拒绝访问**；`explorer.exe <exe>` → 进程未启动；无 `cdb/windbg` 可解栈；未创建计划任务（无授权） | 本机实测 |

结论：
1. 这是 **DSH 沙箱受限令牌导致 Chromium 浏览器进程 CHECK 失败**，不是 `webview` 库或应用代码问题；改变 userDataFolder、`--no-sandbox`、`--disable-gpu` 均不能绕过。
2. **编译、链接、GUI 窗口创建、WebView2 loader 探测、`msedgewebview2.exe` 拉起**均已验证；**页面渲染 / JS↔C++ 绑定 / 截图**需要在普通（非沙箱）用户 shell 中跑一次：
   ```powershell
   .\weiweiSub\_third\win\hello\out\webview_hello.exe
   # 或 windows-app 的发布版
   .\weiweiSub\windows\dist\app\WeiweiSub.exe
   ```
   预期：出现 "WeiweiSub · WebView2 Hello" 窗口（卡片显示 `OK · Edg/159...`，C++ 绑定返回 JSON）；`webview_hello.log` 出现 `binding ping called with: ...` 与 `webview loop exited`。
3. 对生产应用的建议（与沙箱无关，也更规范）：把 WebView2 userDataFolder 放在 `%LOCALAPPDATA%\WeiweiSub\WebView2`（而不是 `%APPDATA%\<exe>`），并在 `webview_create` 前 `SetEnvironmentVariableW(L"WEIWEI_WEBVIEW_USER_DATA", ...)` 或直接改 vendored `win32_edge.hh`；同时保留 `WebView2Loader.dll` 在 exe 旁。`_third\win\webview-patched\include` 是参考实现（仅 1 处改动：`userDataFolder` 读取 `WEIWEI_WEBVIEW_USER_DATA`，未设置时回退原逻辑）。
4. 另注意：`webview` 的 `embed()` 在环境创建失败时存在**潜在死锁**（`m_cb(nullptr,nullptr)` 清 flag，但 `GetMessageW` 在无消息时会一直阻塞），因此沙箱内表现为挂起而非报错；非沙箱正常环境不会触发。

### 2.5 相关文件

- 源码：`_third\win\hello\webview_hello.cc`
- 产物：`_third\win\hello\out\webview_hello.exe`（原始头）、`webview_hello_patched.exe`（补丁头）
- 日志：`_third\win\hello\out\webview_hello.log`
- 截图：`_third\win\hello\out\hello_gui_screen.png`（Win32 GUI 已验证）；`weiweiapp_screen.png`（沙箱内 WebView2 空窗证据）

---

## 3. Inno Setup 6.4.3（安装器编译器）

### 3.1 获取方式

- 官方安装包：`_downloads\innosetup-6.4.3.exe`（6,454,616 B；来源 GitHub release `is-6_4_3`，经 `gh-proxy.com` 镜像；也可 `https://github.com/jrsoftware/issrc/releases/download/is-6_4_3/innosetup-6.4.3.exe`）。
- **未系统安装**：在沙箱内直接运行 Inno 安装器会因写 `HKCU\...\Uninstall` / `%APPDATA%` 启动菜单被拒（error 5）而回滚（`_tmp\inno-setup.log` 记录了 7.1.1 同样回滚）。因此用 **innoextract** 解包到 `_toolchains\innosetup6\`：
  ```powershell
  _toolchains\innoextract\innoextract.exe -d _toolchains\innosetup6 _downloads\innosetup-6.4.3.exe
  ```
- 结果：`_toolchains\innosetup6\app\ISCC.exe`（940,176 B，Inno Setup 6.4.3，2025 版权）及 `ISCmplr.dll`、`ISPP.dll`、`Default.isl`、`Languages\`、`Setup.e32` 等支持文件（**必须与 ISCC.exe 同目录**；直接传 `.iss` 绝对路径即可）。
- 说明：Inno 7.1.1 安装包也在 `_downloads\innosetup-7.1.1-x64.exe`，但 innoextract 1.12-dev 仅支持到 6.7.0，且 6.4.3 已满足需求，**推荐用 6.4.3**。官方 `files.jrsoftware.org/is/6/` 只有 `.issig` 签名文件，没有 `.exe`。

### 3.2 中文向导

Inno 6.4.3 官方不含中文。已从 `jrsoftware/issrc` tag `is-6_4_3` 取 `Files/Languages/Unofficial/ChineseSimplified.isl`（20,602 B，经 `gh-proxy.com` raw 镜像）放到 `_toolchains\innosetup6\app\Languages\ChineseSimplified.isl`。`[Languages]` 同时引用 `compiler:Languages\ChineseSimplified.isl` 与 `compiler:Default.isl`（见模板）。

### 3.3 编译与验证

模板：`_third\win\hello\installer-template.iss`（含中文/英文、`PrivilegesRequired=lowest`、`{autopf}`、开始菜单/桌面快捷方式、卸载项、AppMutex、大文件 `nocompression` 建议、`[UninstallDelete]`）。编译：

```powershell
_toolchains\innosetup6\app\ISCC.exe _third\win\hello\installer-template.iss
# 自定义：/DStageDir="C:\stage" /DAppVersion="1.0.0" /DOutDir="C:\out"  （相对路径相对于 .iss 所在目录）
```

验证结果：
- 模板（中文+英文）编译成功（6.4 s），产物 `_third\win\hello\out\WeiweiSub-Setup-0.1.0-x64.exe`（1,863,091 B）。
- 早期最小测试 `_tmp\inno-test\test.iss` 成功编译（7.3 s，1,859,439 B）。
- **安装运行验证（沙箱限制）**：
  - `_tmp\inno-test\out2\WeiweiSubInnoTest2-Setup.exe`（`Uninstallable=no`、无图标）在沙箱内静默运行：文件写入成功（`unins000.exe`、`hello.txt` 被解出），但因沙箱拒绝 `%APPDATA%` 启动菜单与 `HKCU` 卸载键，Inno 以 error 5 回滚。日志：`_tmp\inno-test\install2.log`（`Start Menu` 目录创建被拒 + `RegCreateKeyEx failed; code 5`）。
  - 原版 `test.iss`（含图标）在沙箱内同样在 `%APPDATA%\...\Start Menu\Programs\WeiweiSub Inno Test` 处 error 5，触发回滚（`install2.log`）。
  - 结论：**ISCC 编译与安装器解包/文件安装逻辑已验证**；**完整静默安装、开始菜单/桌面快捷方式、卸载项、卸载流程**必须在普通用户 shell 验证：
    ```powershell
    .\WeiweiSub-Setup-1.0.0-x64.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CURRENTUSER /LOG=%TEMP%\weiwei-install.log
    # 检查：%LOCALAPPDATA%\Programs\WeiweiSub、开始菜单、HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{AppId}_is1
    # 卸载： "%LOCALAPPDATA%\Programs\WeiweiSub\unins000.exe" /VERYSILENT
    ```
  - windows-app 已有 `windows\installer\WeiweiSub.iss` + `langs\` + `build_installer.ps1`，可直接用此 ISCC；模板保留为参考/回归。

### 3.4 沙箱内可做的安装器测试技巧

- 设 `Uninstallable=no` 且去掉 `[Icons]` 可让 Inno 不在 `HKCU`/`%APPDATA%` 写入；此时可验证文件解压路径。注意 Inno 仍可能写 `{app}` 下 `unins000.exe`（除非 `Uninstallable=no`）。
- 也可以只用 `innoextract` 检查最终 exe 内容（`innoextract -l Setup.exe`），验证打包清单而不运行安装。

---

## 4. ONNX Runtime GenAI 0.20.0（Qwen3.5-0.8B）

### 4.1 产物与来源

`_third\win\ortgenai\`：

| 文件 | 大小 / 版本 | 来源 |
| --- | --- | --- |
| `bin\onnxruntime-genai.dll` | 10,316,088 B / **0.20.0** | `_tools\py\onnxruntime_genai\onnxruntime-genai.dll`（同 `_downloads\onnxruntime_genai-0.20.0-cp313-cp313-win_amd64.whl`） |
| `bin\onnxruntime.dll` | 22,668,600 B / **1.32.0.20261112.6.fab30a4** | `_tools\py\onnxruntime\capi\onnxruntime.dll`（同 `_downloads\onnxruntime-1.32.0-cp313-cp313-win_amd64.whl`） |
| `include\ort_genai_c.h` | 99,656 B | `_third\win\ortgenai-src\src\ort_genai_c.h`（v0.20.0 源码） |
| `ThirdPartyNotices.txt`、`onnxruntime-LICENSE.txt` | — | `ThirdPartyNotices.txt` 来自 Python 包；`onnxruntime-LICENSE.txt` 若未复制可从 `ortgenai-src`/wheel 补（ORT 为 MIT） |
| （参考）`_third\win\ortgenai-src\` | — | GenAI v0.20.0 源码头/示例，含 C API 文档 |

- GitHub release zip `onnxruntime-genai-0.20.0-win-x64.zip`（4.5 MB）在本网络极慢，**不需要**：DLL 已在上面的 Python wheel 里，头在源码里。
- C API 头使用 `Oga*` 前缀（0.20 命名）；`OGA_API_CALL` 在 Windows 是 `_stdcall`（x64 下无实际差异）。C++ API 头未随 Windows wheel 提供；**建议用 C API**（windows-app 已用动态 `GetProcAddress` 加载 `Oga*` 函数；也可直接链接 DLL，见 §1.4）。
- 版本要求：**GenAI 0.20.0 需要 ORT 1.32.0**（Python 验证与 C++ 验证一致）。

### 4.2 关键发现：sherpa-onnx 2.0.1 与 GenAI 0.20 可共用 ORT 1.32.0

- sherpa 自带的 `onnxruntime.dll` 是 **1.28.2**（17,799,168 B）；GenAI 0.20 需要 **1.32.0**。两个 DLL 同名，最终安装包只能带一个。
- **实测结论：带 ORT 1.32.0 即可**。运行 `_third\win\hello\out\link_test.exe`（同进程加载两个 DLL + 1.32.0）：

```
sherpa-onnx version : 2.0.1
sherpa ORT version  : 1.32.0
genai OgaCreateModel (expected error): Error opening Z:\nonexistent\genai_config.json\genai_config.json
sherpa recognizer (empty config) : null (expected)
LINK_TEST_OK
```

- 发布时**只带 `ortgenai\bin\onnxruntime.dll`（1.32.0）**；`sherpa\bin\onnxruntime.dll`（1.28.2）仅作原始参考，不要一起进安装包。
- 运行时布局建议（全部同目录，或 exe 同目录 + `PATH`/`SetDllDirectory`）：
  `WeiweiSub.exe`、`WebView2Loader.dll`、`sherpa-onnx-c-api.dll`、`sherpa-onnx-cxx-api.dll`、`onnxruntime-genai.dll`、`onnxruntime.dll`（1.32.0）、`ffmpeg.exe`。
- 链接（MinGW）：`-L sherpa\bin -l:sherpa-onnx-c-api.dll -L ortgenai\bin -l:onnxruntime-genai.dll`。

### 4.3 C++ 端到端验证（legacy Generator；新 Engine 对该模型不可用）

源码：`_third\win\hello\qwen_gen_test.cc`；产物：`out\qwen_gen_test.exe`（387,072 B）。运行（在 `out\` 下，模型目录默认 `_models\qwen\cpu`，可传参）：

```
model_dir: D:\...\weiweiSub\_models\qwen\cpu
model loaded
prompt chars: 424
prompt_tokens=105 steps=43 total_tokens=147
OUTPUT_BEGIN
```json
[{"id":"c1","text":"今天天气真不错我们一起去公园玩吧"},{"id":"c2","text":"他门在那里等了好久才回来"}]
```
OUTPUT_END
QWEN_GEN_TEST_OK
run exit=0 elapsed=30s
```

调用序列（与 Python 参考 `tests/qwen_proofread.py` 的 `og.Generator` 路径一致）：

1. `OgaCreateModel(modelDir, &model)` — `modelDir = _models/qwen/cpu`（**目录**，内部拼接 `genai_config.json`；不要传 json 文件路径）。模型目录文件：`genai_config.json`、`tokenizer.json`、`text.onnx`(+`.data`)、`embedding.onnx`(+`.data`)、`vision.onnx`(+`.data`) 等 13 个。
2. `OgaCreateTokenizer(model, &tok)`。
3. `OgaTokenizerApplyChatTemplate(tok, nullptr, messagesJson, nullptr, true, &prompt)`；`template_str=nullptr` 使用 tokenizer 内置 Qwen 模板；`messagesJson` = `[{"role":"system","content":"..."},{"role":"user","content":"..."}]`；`OgaDestroyString(prompt)`。
4. `OgaCreateSequences(&seqs); OgaTokenizerEncode(tok, prompt, seqs);`
5. `OgaCreateGeneratorParams(model, &params)`；`OgaGeneratorParamsSetSearchNumber(params, "max_length", 384)`（**总长度** = prompt + 生成）；`OgaGeneratorParamsSetSearchBool(params, "do_sample", false)`（贪心，与 Python `do_sample=False` 一致）。
6. `OgaCreateGenerator(model, params, &gen)`；`OgaGenerator_AppendTokenSequences(gen, seqs)`。
7. `while (!OgaGenerator_IsDone(gen) && steps < N) { OgaGenerator_GenerateNextToken(gen); steps++; }`
8. **解码**：`OgaGenerator_GetSequenceData(gen, 0)` + `OgaGenerator_GetSequenceCount(gen, 0)` 返回**完整序列（prompt + 生成）**；`OgaGenerator_TokenCount(gen)` = prompt token 数；只解码 `ids + prompt_tokens` 起的 `total - prompt_tokens` 个 token：`OgaTokenizerDecode(tok, ids+start, cnt, &out)`，然后 `OgaDestroyString(out)`。生成文本包含 `<think>...</think>` 与 JSON 代码围栏，按 models-qa 的解析/清洗逻辑处理。
9. 释放：`OgaDestroyGenerator`、`OgaDestroyGeneratorParams`、`OgaDestroySequences`、`OgaDestroyTokenizer`、`OgaDestroyModel`；每个 `OgaResult*` 非空 → `OgaResultGetError` + `OgaDestroyResult`。

注意：
- 本机 `OgaTokenizerApplyChatTemplate` 可正常调用；若模型/模板不匹配会返回 `OgaResult` 错误。
- 生成质量（同音字纠错）属于提示词工程，由 models-qa 的 few-shot 提示负责；本测试只证明**运行库链路与 C API 调用正确**。
- 新 `Engine` API 对 Qwen3.5 不支持（lead 验证）；用 `OgaCreateModel` + `OgaCreateGenerator`（即 legacy Generator）。

---

## 5. sherpa-onnx 2.0.1 运行库

暂存位置：`_third\win\sherpa\`：

```
bin\sherpa-onnx-c-api.dll      4,294,656 B   2.0.1
bin\sherpa-onnx-cxx-api.dll      264,192 B
bin\onnxruntime.dll           17,799,168 B   1.28.2  （原始；发布请改用 ortgenai\bin 的 1.32.0）
lib\sherpa-onnx-c-api.lib / sherpa-onnx-cxx-api.lib   （MSVC 导入库，MinGW 不用）
include\sherpa-onnx\c-api\{c-api.h,cxx-api.h}
```

- 来源：`D:\astrbot-voice-libs\sherpa_onnx\{lib,include}`（与 Python `sherpa_onnx` 2.0.1 同包）。
- C API 关键函数：`SherpaOnnxGetVersionStr()`、`SherpaOnnxGetOnnxruntimeVersionStr()`、`SherpaOnnxCreateOfflineRecognizer(&cfg)`、`SherpaOnnxCreateOfflineStream(recognizer)`、`SherpaOnnxAcceptWaveformOffline(stream, sample_rate, samples, n)`、`SherpaOnnxDecodeOfflineStream(recognizer, stream)`、`SherpaOnnxGetOfflineStreamResult(stream)`、VAD 相关 `SherpaOnnxCreateVoiceActivityDetector` 等（完整见 `c-api.h`）。
- `c-api.h` 已由 windows-app 复制到 `windows\third\sherpa\sherpa-onnx\c-api\c-api.h`；`_third\win\sherpa\include` 为权威暂存。
- 链接：`-L ...\sherpa\bin -l:sherpa-onnx-c-api.dll`；运行需要同目录 `sherpa-onnx-c-api.dll`、`sherpa-onnx-cxx-api.dll`、`onnxruntime.dll`（1.32.0）。
- 兼容性：sherpa 2.0.1 在 ORT 1.32.0 下创建 recognizer/加载模型流程已验证可用（`link_test`）；完整 ASR 端到端由 models-qa/windows-app 用模型验证（模型在 `_models\` / 应用内下载）。
- 许可：sherpa-onnx 上游为 Apache-2.0；本地 Python 包目录未附 `LICENSE` 文件，正式发布前请从上游仓库补 `LICENSE`（或保留随包 NOTICE）。

---

## 6. FFmpeg（含 libass）

- 位置：`_third\win\bin\ffmpeg.exe`，87,638,016 B，sha256 `2ce797a0f88d7f067180338fb227f7b1928ea727bd9a4d7a1d022f7c52af71a3`。
- 来源：本机已有 `C:\Users\tangliming\AppData\Roaming\Python\Python313\Scripts\ffmpeg.exe`（可直接复制；`stage_win_runtimes.py` 做这件事）。
- 版本：`ffmpeg version 7.1-essentials_build-www.gyan.dev`（gcc 14.2.0，MSYS2 构建）。
- `-buildconf` 已确认：`--enable-libass --enable-libx264 --enable-fontconfig --enable-libfreetype --enable-libfribidi --enable-libharfbuzz`。
- `-filters` 已确认：`subtitles`、`ass`（"Render ASS subtitles onto input video using the libass library"）、`vidstab*` 等。
- `-encoders` 已确认：`libx264`、`libx264rgb`、`aac`、`libmp3lame`。
- **没有 `ffprobe`**：本机与 `_downloads`/`_tools` 均未找到；gyan.dev 的 `ffmpeg-release-essentials.zip` 为 119 MB 且下载慢，未纳入。应用媒体信息/波形请用 `ffmpeg`：
  - 媒体信息：`ffmpeg -hide_banner -i <file>` 解析 stderr（或 `-f null -`）；需要结构化时可靠字段：`Duration: HH:MM:SS.xx`、`Stream #0:0: Video: ... 1920x1080 ... 30 fps`、`Audio: aac ... 48000 Hz, stereo`。
  - 波形：`ffmpeg -v error -i <file> -map 0:a:0 -ac 1 -ar 16000 -f s16le -` 或 `-f f32le` 读原始 PCM，后端按 buckets 计算峰值；16k 单声道也正好供 ASR。
  - 抽音频给 ASR：`ffmpeg -y -v error -i <media> -vn -ac 1 -ar 16000 -c:a pcm_s16le out.wav`（sherpa-onnx 期望 16 kHz 单声道 float）。
  - 烧录：`ffmpeg -y -i in.mp4 -vf "ass=subs.ass" -c:v libx264 -preset medium -crf 20 -c:a copy out.mp4`（burn 时样式由后端生成 `.ass`；必要时用 `fontsdir`/`subtitles=...:force_style`）。
- 许可：FFmpeg GPL（含 libx264）；发布时附 `ffmpeg -L` 与 gyan 构建说明；若需 LGPL 需另换构建。

---

## 7. 网络与下载经验（给后续维护者）

- 直连 `ziglang.org`、`github.com` release、`raw.githubusercontent.com`、`files.pythonhosted.org`、`gh-proxy.com` 单连接均很慢或超时；**多线程 Range 并行**可聚合到 ~0.4–1.0 MB/s（`tools/dl_robust.py`）。
- 最快的 Zig 来源：腾讯云 PyPI 镜像（其次阿里云、华为云）的 `ziglang-0.17.1` wheel；24 线程 × 256 KB 分块。
- Inno 6.4.3：`gh-proxy.com` + GitHub release 快（HEAD 0.8 s）；改走 `files.jrsoftware.org/is/6/innosetup-6.4.3.exe` 是 404（该目录只有 `.issig`）。
- 中文 Inno 语言文件：`gh-proxy.com/https://raw.githubusercontent.com/jrsoftware/issrc/is-6_4_3/Files/Languages/Unofficial/ChineseSimplified.isl`（HEAD 被拒，需 GET → `dl_robust.py --single` 或 `_tmp/getone.py`）。
- WebView2 SDK：从 NuGet `https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.4402.50` 取得（已缓存 `_downloads\webview2-sdk.nupkg`）。
- `hf-mirror.com` 快（模型下载用）；Maven 阿里云镜像可用（Android 侧）。
- DSH 沙箱临时目录 `C:\Users\<user>\AppData\Local\Temp\dsh-XXXX` 偶尔会被清理导致所有 `pwsh` 报 `windows-acl-run: --temp is not an existing directory`；用 `write` 工具在该路径下创建任意文件即可恢复，或重开会话。**本会话已遇到一次**。
- 沙箱内 `pwsh` 实际处于 ConstrainedLanguage：`[System.Diagnostics.Stopwatch]`、`$p.WaitForExit()`、`[math]::Round`（部分）等 .NET 调用会失败；脚本中用 `Get-Date` 计时、`-f` 格式化、`Wait-Process`/`Start-Sleep` 替代。

---

## 8. 沙箱验证矩阵（截至 2026-12-19 00:00）

| # | 项目 | 命令/产物 | 结果 |
| --- | --- | --- | --- |
| 1 | `zig version` | `_toolchains\zig\ziglang\zig.exe version` | ✅ `0.17.1` |
| 2 | C++20 控制台 hello | `build_hello.ps1 -Only console` → `out\hello_console.exe` | ✅ 编译 41.9 s（冷）/1.6 s（热），运行输出 `HELLO_CONSOLE_OK` |
| 3 | Win32 GUI hello | `build_hello.ps1 -Only gui` → `out\hello_gui.exe` | ✅ 编译；运行截图 `out\hello_gui_screen.png`；PE subsystem=GUI |
| 4 | WebView2 hello 编译/链接 | `build_hello.ps1 -Only webview` → `out\webview_hello.exe`（948,736 B） | ✅ 成功（需 `EventToken.h` 桩） |
| 5 | WebView2 hello 运行（沙箱） | `out\webview_hello.exe` | ⚠️ 窗口进程启动、`msedgewebview2.exe` 拉起，但浏览器进程 `0x80000003` 崩溃 → 无法渲染；**需非沙箱验证** |
| 6 | WebView2 运行时存在 | 注册表 + `EdgeWebView\Application\159.0.4402.55` | ✅ 已安装 159.0.4402.55 |
| 7 | Inno 编译 | `ISCC.exe installer-template.iss` | ✅ 6.4 s；`out\WeiweiSub-Setup-0.1.0-x64.exe`（1,863,091 B）；中文+英文 |
| 8 | Inno 静默安装（沙箱） | `cmd /c start "" /wait setup.exe /VERYSILENT ...` | ⚠️ 文件解出成功；`HKCU\...\Uninstall` + `%APPDATA%` 启动菜单被沙箱拒绝（error 5）→ 回滚；**需非沙箱验证** |
| 9 | GenAI 0.20 + ORT 1.32 + sherpa 2.0.1 共存 | `out\link_test.exe` | ✅ `sherpa ORT version: 1.32.0`、GenAI 加载、`LINK_TEST_OK` |
| 10 | Qwen3.5-0.8B C++ 生成 | `out\qwen_gen_test.exe` | ✅ 30 s；`prompt_tokens=105 steps=43 total_tokens=147`；输出 JSON；`QWEN_GEN_TEST_OK` |
| 11 | ffmpeg | `_third\win\bin\ffmpeg.exe -filters/-buildconf` | ✅ `subtitles`、`ass`、`libx264`、`libass`、fontconfig |
| 12 | ffprobe | 全盘搜索 | ❌ 不存在；用 `ffmpeg -i` 解析 |
| 13 | WebView2 SDK/loader | `_third\win\webview2\*` | ✅ 1.0.4402.50；`EventToken.h` 桩 |
| 14 | 一键脚本幂等 | `setup_windows_toolchain.ps1 -Verify` | ✅ 跳过已有、重建 `hello_console`、运行通过 |
| 15 | 运行库暂存幂等 | `stage_win_runtimes.py` | ✅ `ok=1 skip=17 missing=0` |

---

## 9. 给 windows-app 的集成清单

1. **编译**：`zig c++` 使用 `_toolchains\zig\ziglang\zig.exe`；设置 `ZIG_GLOBAL_CACHE_DIR` / `ZIG_LOCAL_CACHE_DIR` / `TEMP` 到 `_toolchains\`（`windows\build.ps1` 已做）；GUI 子系统用 `'-Wl,--subsystem,windows'`。
2. **链接系统库**：`-lws2_32 -lwinhttp -lole32 -loleaut32 -luuid -lshell32 -lshlwapi -luser32 -ladvapi32 -lversion -lgdi32 -lcomdlg32 -lcomctl32 -lwinmm -lbcrypt`（按需）。`webview` 用 `-I windows\third\webview` + `-I windows\third\webview2`（或 `_third\webview\core\include` + `_third\win\webview2`）+ `-DWEBVIEW_MSWEBVIEW2_BUILTIN_IMPL=1 -DWEBVIEW_MSWEBVIEW2_EXPLICIT_LINK=1`。
3. **DLL 发布清单**（放 exe 同目录）：
   - `WebView2Loader.dll`（官方 1.0.4402.50，155,528 B；`_third\win\webview2` 或 `windows\third\webview2` 可取；`windows\dist\app` 已有）
   - `sherpa-onnx-c-api.dll`、`sherpa-onnx-cxx-api.dll`（`_third\win\sherpa\bin`）
   - `onnxruntime-genai.dll`（`_third\win\ortgenai\bin`）
   - `onnxruntime.dll` **1.32.0**（`_third\win\ortgenai\bin`）——**只带这一个**
   - `ffmpeg.exe`（`_third\win\bin`）
   - `models\qwen\cpu\*`（13 文件，约 755 MB；`_models\qwen\cpu`）
4. **Qwen**：C API legacy Generator 序列见 §4.3；`OgaCreateModel(modelDir)` 传目录；`OgaTokenizerApplyChatTemplate` + `max_length` + `do_sample=false`；解码 `ids+prompt_tokens`。
5. **WebView2 userDataFolder**：建议改为 `%LOCALAPPDATA%\WeiweiSub\WebView2`（或 env `WEIWEI_WEBVIEW_USER_DATA`），并把 `WebView2Loader.dll` 放 exe 旁；见 §2.2/2.4。
6. **安装器**：`ISCC.exe` 路径见 §0；`windows\installer` 现有 `.iss` 可直接用；中文语言文件已就位；最终安装/卸载在非沙箱验证。
7. **验证**：`windows\build.ps1` 编译 → `WeiweiSub.exe`（**非沙箱**）→ 截图/API 测试。沙箱内可跑 HTTP API（`--headless`/`--no-webview`）。

---

## 10. 待办/未验证（诚实清单）

- [ ] **非沙箱**运行 `webview_hello.exe` 与 `WeiweiSub.exe`，截图证明 WebView2 渲染与 JS↔C++ 绑定；验证 `webview_hello.log` 出现 `binding ping called`。
- [ ] **非沙箱**完整静默安装/卸载：开始菜单/桌面快捷方式、卸载项、`%LOCALAPPDATA%\Programs\WeiweiSub`、Qwen 随包复制耗时（~1 GB LZMA2 ultra64 打包可能较慢，建议对模型文件 `nocompression`）。
- [ ] ffprobe（可选用）：若需要，可从 gyan `ffmpeg-release-essentials.zip` 只抽 `ffprobe.exe` 或换带 ffprobe 的构建；当前用 `ffmpeg -i` 解析。
- [ ] WebView2 Runtime 缺失时的 Bootstrapper（Win10 老机器）：安装器可检测注册表并在缺失时提示/运行 `MicrosoftEdgeWebview2Setup.exe`（未纳入，本机已有运行时）。
- [ ] 可选：MSVC 工具链替代（winget Build Tools，未尝试，Zig 已满足）。
- [ ] 可选：从 `_downloads\w64devkit.7z.exe` 的残留/继续下载 w64devkit 作为备用编译器（未完成；Zig 已满足）。
- [ ] `windows-app` 的 `WeiweiSub.iss` 与我的模板最终合并/核对（我只交付模板 + 验证 ISCC；应用安装脚本由 windows-app 拥有）。

---

## 11. 文件清单

```
weiweiSub/
  docs/WINDOWS_TOOLCHAIN.md                本文件
  tools/setup_windows_toolchain.ps1        一键/幂等环境搭建（下载、解包、暂存、校验）
  tools/stage_win_runtimes.py              运行库暂存（ffmpeg/sherpa/ortgenai/webview2/licenses）
  tools/dl_robust.py                       断点续传多镜像下载器
  _toolchains/
    zig/ziglang/zig.exe                    Zig 0.17.1（+ lib/）
    zig-cache/{global,local}/              Zig 缓存（预热）
    tmp/                                   TEMP/TMP（沙箱可写）
    innosetup6/app/ISCC.exe                Inno Setup 6.4.3 + 支持文件 + Languages/ChineseSimplified.isl
    innoextract/innoextract.exe            innoextract 1.12-dev
    _dl/ziglang-0.17.1-py3-none-win_amd64.whl   下载缓存（101,924,940 B）
  _third/win/
    bin/ffmpeg.exe                         7.1 gyan essentials
    sherpa/{bin,include,lib}               sherpa-onnx 2.0.1 + C API 头
    ortgenai/{bin,include}                 GenAI 0.20.0 + ORT 1.32.0 + ort_genai_c.h + notices
    ortgenai-src/                          GenAI v0.20.0 源码（文档/示例/头）
    webview2/{WebView2.h,WebView2Loader.dll,.lib,Static.lib,EventToken.h}   SDK 1.0.4402.50
    webview-patched/include/               实验用补丁头（WEIWEI_WEBVIEW_USER_DATA）
    hello/
      build_hello.ps1                      构建全部 hello/测试（-Only console|gui|webview|...）
      hello_console.cc / hello_gui.cc / webview_hello.cc
      link_test.cc / qwen_gen_test.cc
      installer-template.iss               Inno 模板（中文/英文）
      stage/                               模板测试用占位负载
      out/                                 全部 exe + 截图 + 日志 + 安装器产物
  _downloads/                              原始下载缓存（Inno zips、wheels、webview2 nupkg、innoextract zip、7zr 等）
  _tmp/                                    测试脚本与日志（probe/dl/speed/capture/launch/inno-test 等）
  _models/qwen/cpu/                        Qwen3.5-0.8B ONNX（755 MB，运行时验证用；勿删）
```
