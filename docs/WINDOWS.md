# WeiweiSub Windows 客户端（C++20 / Win32 / WebView2）实现与验证

> 版本 **1.1.2** · 2026-12-25（v1.1.2：预览 /api/media/preview 修复 + UAC 权限修复；v1.1.1：样式对齐；v1.1：存储路径可配置）· 范围：`weiweiSub/windows/**`、`docs/WINDOWS.md`、`docs/screenshots/win-*`
> 共享 Web UI（`weiweiSub/web/**`，由 web-ui 交付）原样打进安装包，C++ 宿主通过 `http://127.0.0.1:<随机端口>/` 提供本机 API 与静态资源，并用 WebView2 内嵌显示（无浏览器、无地址栏）。

---

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| Windows 安装包 | `windows/dist/WeiweiSub-Setup-1.1.2.exe`（并复制到 `deliverables/`） | Inno Setup 6.4.3；中/英向导、安装目录可选；内置 Qwen3.5-0.8B、FFmpeg、sherpa-onnx、ORT/GenAI 运行时；ASR 模型应用内下载；v1.1 存储路径可配置。旧 `WeiweiSub-Setup-1.0.0.exe` 留在 `windows/dist/` 供回退 |
| 安装包校验 | `windows/dist/WeiweiSub-Setup-1.1.2.sha256` | SHA-256 `1a6cd3c1…`（647,503,461 B） |
| 可运行程序（staging，即安装后布局） | `windows/dist/app/` | `WeiweiSub.exe`（1,936,384 B）、`WebView2Loader.dll`、`web/`、`resources/` |
| 源码 | `windows/src/` | 9 个 C++20 翻译单元（含 v1.1 `storage.cpp`）+ 头文件（见 §2） |
| 构建脚本 | `windows/build.ps1`、`windows/installer/build_installer.ps1`、`windows/scripts/make_icon.py` | 编译 + staging + 安装包 |
| 第三方头文件（vendored） | `windows/third/` | `webview`（webview/webview + 补丁）、`webview2/WebView2.h` + `EventToken.h` shim、`sherpa/sherpa-onnx/c-api/c-api.h` |
| 安装脚本 | `windows/installer/WeiweiSub.iss` | 按用户安装到 `%LOCALAPPDATA%\Programs\WeiweiSub` |
| 测试脚本 | `windows/scripts/api_regression.py`、`model_download_test.py`、`storage_test.py`、`ui_probe.py`、`get_inno_lang.py`；`tests/storage_e2e.py` | 可复跑的回归/下载/存储/窗口/截图工具（存储测试均只写 D:） |
| 证据 | `windows/dist/evidence/*` | 回归 JSON、转写/Qwen/烧录结果、`storage_test.log`、`storage_e2e_lead.log`、`installer_payload_list.txt` |
| 截图 | `docs/screenshots/win-*.png`、`win-v11-storage-*.png` | 见 §7 / §5.9 |

构建环境：Zig 0.17.1（`_toolchains/zig/ziglang/zig.exe`，自带 MinGW-w64 头文件/CRT/libc++）、Inno Setup 6.4.3（`_toolchains/innosetup6/app/ISCC.exe`）、innoextract（`_toolchains/innoextract/innoextract.exe`）。工具链细节见 `docs/WINDOWS_TOOLCHAIN.md`。

> **最终安装包**：`WeiweiSub-Setup-1.0.0.exe` = **647,359,589 B（617.4 MiB）**，SHA-256 `366f387d074478e80489eed13c2367eb67612246322050d5c7e87ed77967e629`（`lzma2/fast`，构建 406s，2026-12-18 23:57；`deliverables/` 与 `windows/dist/` 各一份）。
> 校验：`innoextract -l` → 36 个文件（Qwen 13 / web 9（app.css 161KiB=165,206B、app.js 288KiB=295,023B、index 20.4KiB=20,848B）/ ffmpeg / sherpa+GenAI+ORT / VAD / exe / WebView2Loader；**无 `_tmp`、`.pdb`、`.part`**）；`innoextract -e` 解包后与 `windows/dist/app` 逐文件 SHA-256 一致（WeiweiSub.exe、app.css、app.js、index.html、ffmpeg.exe、text.onnx.data、sherpa-onnx-c-api.dll 全部 MATCH）。
> 兜底：若压缩包异常，可用无压缩版 `_tmp/backup_setup_store.exe`（909,013,611 B，sha256 `73a755f3d2825a1652c07d0c293aa4b3c72581fffcd124a6aedd278f88e5a51e`，innoextract 校验通过）。

---

## 2. 架构

```
WeiweiSub.exe (Win32 GUI, 无边框窗口)
 ├─ main.cpp        WinMain / 窗口过程 / DWM / 拖动缩放 / WebView2 (webview/webview) / JS 绑定 / 生命周期
 ├─ app.cpp         App 单例：路径发现、Job 管理、静态资源、/media (Range)、初始化
 ├─ api.cpp         /api/* 路由与参数校验（docs/API.md v1 + /api/window/action 等）
 ├─ models.cpp      模型注册表、状态、WinHTTP 下载 (镜像回退/Range/SHA-256/取消)、删除
 ├─ asr.cpp         FFmpeg 抽音频 → Silero VAD → sherpa-onnx 离线识别 → 切分/对齐/合并（动态加载 C API）
 ├─ qwen.cpp        onnxruntime-genai 旧版 Generator C API（动态加载）→ 提示词 / 解析 / 校验 / 兜底
 ├─ burn.cpp        ASS 生成（libass 烧录）+ SRT/VTT/ASS/TXT/LRC 导出
 ├─ media.cpp       ffmpeg -i 探测、波形峰值、GetOpenFileName 选择器、waveIn 录音
 ├─ http.hpp        Winsock2 本机 HTTP/1.1（127.0.0.1，每连接一线程，支持 206/流式）
 ├─ proc.hpp        CreateProcessW + 管道流式读取 + 取消/超时（ffmpeg 子进程）
 ├─ json.hpp        零依赖 JSON 解析/序列化（UTF-8、\u 转义、保留插入顺序）
 └─ util.hpp        UTF-8/UTF-16、路径/文件、URL、时间、日志、SHA 等基础件
```

设计要点：

- **所有能力走本机 HTTP**：WebView2 只加载 `http://127.0.0.1:<port>/`，前端与 Android 共用同一份 `web/`。
- **不依赖 MSVC 导入库**：sherpa-onnx 与 onnxruntime-genai 均在运行时 `LoadLibraryExW(LOAD_WITH_ALTERED_SEARCH_PATH)` + `GetProcAddress` 动态加载；仅在缺失时给出清晰错误（如 `503` 或任务错误），不会启动失败。
- **单一 ORT**：`sherpa-onnx 2.0.1` 与 `onnxruntime-genai 0.20.0` 共用 **ORT 1.32.0**（同一 `onnxruntime.dll`）。实测二者在同一进程内先后工作（ASR 后 Qwen、Qwen 后 ASR 均可）。**不可**把 sherpa 自带的 ORT 1.28.2 一起放进进程（会因同名 DLL 先加载而导致 GenAI `error 1114`）。
- **无边框窗口**：`WS_POPUP | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_CLIPCHILDREN` + `WM_NCCALCSIZE` 返回 0；`WM_NCHITTEST` 在四边 6px（按 DPI 缩放）返回 `HTLEFT/HTTOP...` 实现原生缩放；WebView2 子窗口四周内缩 6px，让窗口边缘可命中缩放（见 §3）。
- **子进程**：FFmpeg 以 `CreateProcessW` 启动，stdout/stderr 管道由线程流式读取；取消时 `TerminateProcess`；烧录的 `-progress pipe:1` 用于进度。
- **任务模型**：`POST` 立即返回 `jobId`，后台线程执行；`GET /api/job?id=` 轮询；`POST /api/job/cancel` 置取消标志；导出为同步完成但仍包成 job。取消/退出时终止 ffmpeg 子进程并保留 `.part` 续传数据。

### 数据与资源路径（默认值，真实用户）

| 用途 | 路径 |
| --- | --- |
| 数据目录 | `%LOCALAPPDATA%\WeiweiSub`（`models/`、`media/`、`cache/`、`logs/`、`webview2/`、`project.json`、`server.url`） |
| ASR 模型 | `%LOCALAPPDATA%\WeiweiSub\models\<id>\`（`sensevoice` / `paraformer` / `whisper-base`） |
| 导出 | `%USERPROFILE%\Documents\WeiweiSub` |
| 烧录输出 | `%USERPROFILE%\Videos\WeiweiSub`（重名自动 ` (2)`） |
| 录音 | `%LOCALAPPDATA%\WeiweiSub\media\rec-YYYYMMDD-HHMMSS.wav` |
| 内置 Qwen | `<安装目录>\resources\models\qwen\cpu\`（13 文件，754,680,410 B） |
| VAD | `<安装目录>\resources\models\silero_vad.onnx`（2,243,022 B，bundled） |
| FFmpeg | `<安装目录>\resources\ffmpeg.exe`（7.1，含 libass/libx264/aac） |
| sherpa | `<安装目录>\resources\sherpa\{sherpa-onnx-c-api.dll, onnxruntime.dll, onnxruntime_providers_shared.dll}` |
| GenAI | `<安装目录>\resources\genai\{onnxruntime-genai.dll, onnxruntime.dll, onnxruntime_providers_shared.dll}` |
| WebView2 profile | `%LOCALAPPDATA%\WeiweiSub\webview2`（通过补丁 `WEIWEISUB_WEBVIEW_DATA` 从 Roaming 移出，避免 `%APPDATA%` 受限时崩溃） |
| Web 资源 | `<安装目录>\web\`（`index.html/app.css/app.js/demo.js/assets/`） |

开发/测试可用 `--data-dir`、`--web-dir` 以及环境变量 `WEIWEISUB_EXPORTS_DIR`、`WEIWEISUB_VIDEOS_DIR`、`WEIWEISUB_MODEL_REGISTRY`、`WEIWEISUB_WEBVIEW_DATA` 覆盖（仅用于测试；默认值面向真实用户）。

---

## 3. 窗口与 WebView2

- 自绘标题栏完全在共享前端 `web/index.html` 中（`.titlebar`，42px，`-webkit-app-region: drag` 仅作普通浏览器降级）。
- 宿主在文档创建前注入：
  - `window.__WEIWEI_BOOT__ = {platform:'windows', app:'WeiweiSub', version:'1.0.0', titlebar:true, frameless:true, windowControls:true, host:'win32-webview2'}`（同时挂 `__WEIWEI_HOST__`）；
  - `window.__weiwei = {isDesktop:true, platform:'windows', version, win(action)}`。
- `window.__weiwei.win(action)` → `window.weiweiWin(action)`（WebView2 binding）→ 主线程 `PostMessage(WM_APP+1)`；
  若 binding 不存在则回退 `POST /api/window/action {action}`（同一处理路径）。
  动作：`minimize`、`maximize`/`toggleMaximize`、`restore`、`close`、`drag`。
  `drag`：`ReleaseCapture()` + `SendMessage(WM_NCLBUTTONDOWN, HTCAPTION)`（原生拖动，含 Win11 贴靠/最大化拖动）。
- 帧与视觉：`WS_POPUP` 无系统标题栏/菜单/边框；DWM `DWMWA_USE_IMMERSIVE_DARK_MODE`、Win11 圆角（`DWMWA_WINDOW_CORNER_PREFERENCE=ROUND`）与细边框色 `#1C212E`；窗口背景 `#0B0D12`；`WEBVIEW2_DEFAULT_BACKGROUND_COLOR=FF0B0D12` 避免白闪；图标 `resources/app.ico`（由品牌 SVG 生成的多尺寸 ICO）+ 任务栏 AppUserModel 图标。
- 尺寸：初始 1360×860 逻辑像素（受工作区 92% 限制）、最小 1024×680（DPI 缩放）；启动居中；`WM_GETMINMAXINFO` 将最大化限制到工作区（不遮任务栏）；`WM_DPICHANGED` 跟随；`GetDpiForSystem/GetDpiForWindow` 动态解析（Per-Monitor V2，`SetProcessDpiAwarenessContext(-4)`）。
- 单实例：`Local\WeiweiSub.SingleInstance` 互斥量；二次启动会激活已有窗口（`--port`/`--multi`/`--headless` 时禁用，便于测试）。
- 退出：`/api/quit`、标题栏关闭、Alt+F4、任务栏关闭 → `WM_APP_QUIT`：置所有运行中任务取消（让 ffmpeg 子进程退出）→ 等待 ≤350ms → `DestroyWindow` → 消息循环退出 → 取消等待（≤2.5s）→ 关闭 HTTP → 销毁 WebView2。被取消的下载保留 `.part`；被取消的烧录删除半成品输出。
- 无 WebView2 运行时：`webview_create` 失败 → 记录日志 + 原生错误提示框（不会静默退回浏览器）。

> **沙箱内 WebView2 限制（重要，见 §8）**：DSH 代理沙箱的受限令牌使 `msedgewebview2.exe` 在启动约 3s 后于 `msedge.dll+0x8dee1d6` 触发 `0x80000003`（Chromium CHECK），与 `--no-sandbox --disable-gpu`、官方 `WebView2Loader.dll`、工作区 user-data 目录均无关；`windows-toolchain` 的 WebView2 hello-world 也复现同一崩溃并独立确认。因此**本沙箱内无法得到 WebView2 的真正渲染截图**；窗口创建、无边框、DWM、WebView2 初始化/挂载代码路径已编译并由独立 hello-world 对照，真实渲染验证需在普通桌面（非沙箱）运行。

---

## 4. 构建

前置：`_toolchains/zig/ziglang/zig.exe`、`_toolchains/innosetup6/app/ISCC.exe`、`_third/win/` 运行时（见 `docs/WINDOWS_TOOLCHAIN.md`）。

```powershell
cd weiweiSub
# 1) 编译 + staging（web/、resources/、运行时 DLL、Qwen、VAD、ffmpeg、WebView2Loader）
powershell -NoProfile -ExecutionPolicy Bypass -File windows\build.ps1
# 仅编译不 staging（快速迭代）
powershell -NoProfile -ExecutionPolicy Bypass -File windows\build.ps1 -NoStage
# 2) 安装包（约 2 分钟 lzma2/fast；构建时把 TEMP/TMP 放到 D: 以免 C: 压力）
$env:TEMP='D:\Documents\deepseek-harness\default-workspace\weiweiSub\_tmp\iscc-tmp'; $env:TMP=$env:TEMP
powershell -NoProfile -ExecutionPolicy Bypass -File windows\installer\build_installer.ps1
```

`build.ps1` 做的事：定位 Zig → 设置 `ZIG_GLOBAL_CACHE_DIR/ZIG_LOCAL_CACHE_DIR/TEMP` 到 `_toolchains/`（沙箱下默认缓存/临时目录被拒）→ `zig c++ -std=c++20 -O2 -DUNICODE ... -Wl,--subsystem,windows` 编译 8 个源文件并链接（`ws2_32 winhttp bcrypt ole32 shell32 shlwapi user32 gdi32 advapi32 version dwmapi comdlg32 winmm oleaut32 uuid comctl32 userenv`）→ 清掉 staging 根部的 `_tmp/ logs/ *.pdb *.log` 旧物 → 复制 `web/`、`app.ico`、`model_registry.json`、`ffmpeg.exe`、`silero_vad.onnx`、sherpa/GenAI/ORT 1.32、Qwen 13 文件（硬链接/复制）→ `WebView2Loader.dll`。

耗时参考：冷缓存首次构建约 13 分钟（Zig 编译 libc++ 缓存）；改头文件后的全量重编约 2–3.5 分钟；仅改 `.cpp` 约 40–110 秒；增量无改动约 5 秒。安装包：`lzma2/fast` 约 7.6 分钟（首个 620MB 构建，C: 临时目录曾导致一次截断，故文档与脚本建议 `TEMP` 放 D:）；`Compression=none` 约 2 分钟（866.9MB 兜底包）。

编译选项要点：`-DWEBVIEW_MSWEBVIEW2_BUILTIN_IMPL=1 -DWEBVIEW_MSWEBVIEW2_EXPLICIT_LINK=1`（内置动态加载器；存在 `WebView2Loader.dll` 时优先使用官方 loader）；`-I windows/third`（webview/webview 拷贝）、`-I windows/third/webview2`（`WebView2.h` + `EventToken.h` shim；MinGW 的 SDK 头缺 `EventToken.h`）、`-I windows/third/sherpa`（`sherpa-onnx/c-api/c-api.h`）。`-Wl,--subsystem,windows` 指定 GUI 子系统（`-mwindows` 在 Zig 下被忽略）。

Webview 补丁（`windows/third/webview/.../win32_edge.hh`）：`embed()` 的 user-data 目录从 `%APPDATA%\<exe>` 改为读取 `WEIWEISUB_WEBVIEW_DATA`，否则 `%LOCALAPPDATA%\WeiweiSub\WebView2`。

---

## 5. 功能实现与验证

以下均通过**真实 C++ 宿主**的 HTTP API 验证（脚本：`windows/scripts/api_regression.py`、`model_download_test.py`；证据：`windows/dist/evidence/`）。

### 5.1 健康检查 / 模型清单（`GET /api/health`、`/api/models`）

- `capabilities`: `asr`（sherpa DLL + VAD 存在）、`qwen`（Qwen 文件 + GenAI 运行时）、`ffmpeg`（可执行且 `-version` 成功）、`record`（`waveInGetNumDevs()>0`）、`share:false`。
- `ffmpeg.version` 为清洗后的 `7.1`（完整构建标签不再暴露；`ffmpeg.path` 可查）。
- `qwen`: `{ready, name:"Qwen3.5-0.8B", bundled:true, sizeBytes:754680410, description}`；缺失时附 `error`。
- `models`: 注册表 `tools/model_registry.json`（3 模型、每文件 size+sha256、`baseUrls` 镜像）→ `id/name/subtitle/description/languages/tags/sizeBytes/downloaded/state/progress/default/source`；`storage.modelsBytes` 为**实际已就绪模型目录占用**（含 dev 回退）+ 进行中的 `.part`，`freeBytes` 取数据盘可用空间。
- 产品运行时（无 `--dev`）：只有 `%LOCALAPPDATA%\WeiweiSub\models\<id>` 算已下载，全新安装正确显示 `missing`（实测 3/3 missing）。`--dev` 才启用仓库 `models/` 与 `D:\astrbot-voice-libs\sensevoice` 回退（开发/测试用）。

### 5.2 媒体（inspect / waveform / pick / record / `/media`）

- `POST /api/media/inspect`：`ffmpeg -hide_banner -i` 解析 `Duration:`、`Video:`、`Audio:`、`Stream #`；识别 `attached pic` 为纯音频；返回 `path,name,kind,sizeBytes,durationMs,width,height,hasVideo,hasAudio,ext`。实测：`sample_zh.mp4` → 1280×720、16,780ms、hasVideo/hasAudio；`zh_full_xiaoxiao.16k.wav` → 44,500ms、audio。
- `POST /api/media/waveform`：`ffmpeg -ac 1 -ar 16000 -f s16le` 流式读取，20ms 分块取峰值 → 聚合到 `buckets`（16..4000）、按峰值归一化 + 轻平方根整形；返回 `{peaks, durationMs}`。实测 120 peaks（min 0 / max 1）。
- `GET /media?path=`：`Accept-Ranges: bytes`、`Content-Range`、200/206；`Range: bytes=0-1023` → 206 + 1024B；越界 416；`Range: bytes=start-` / 后缀范围支持；只读常规文件（不列目录）。
- `POST /api/media/pick`：`GetOpenFileNameW`（媒体/视频/音频/所有文件过滤器，owner=宿主窗口）；取消返回 `{ok:false,cancelled:true}`。自动化环境无法交互点击，故未做自动化验证；API 路径与错误处理已实现。
- 录音（`/api/record/start|stop`）：winmm `waveIn`（16k 单声道 16-bit，8×100ms 缓冲 + 25ms 轮询回收线程，`CALLBACK_NULL`），停止时写 WAV → `media/rec-*.wav`。**沙箱内**：start 返回 ok，但 2.5s 后无采样（该会话无可用麦克风输入）→ stop 返回 `没有录到音频数据（未检测到可用的麦克风输入）`；有真实麦克风的桌面应正常（未在真机麦克风上完成端到端验证，见 §8）。

### 5.3 ASR（`POST /api/transcribe`）

管线严格按 `tests/asr_pipeline_ref.py`（models-qa 验证的参考实现）移植：

1. `ffmpeg -i <media> -vn -ac 1 -ar 16000 -f s16le pipe:1` → s16 流式收集（提取阶段 `extract`）。
2. Silero VAD：`threshold=0.5, min_silence=0.3, min_speech=0.25, max_speech=14.0, window=512, sample_rate=16000, buffer=60s`；512 采样分块送入，`Flush` 后取段（`vad` 阶段，进度按采样推进）。
3. 离线识别（`sherpa-onnx-c-api`，`num_threads=4, provider=cpu, greedy_search`）：
   - `sensevoice`：`sense_voice.{model,int8,language(auto|zh|en|ja|ko|yue),use_itn=1}` + `tokens.txt`；**逐字 token + 相对段时间戳**（秒，相对段起点 → 加段起点）。
   - `paraformer`：`paraformer.model` + `tokens.txt`；无时间戳（models-qa 实测）→ **按字符比例**分配。
   - `whisper-base`：`whisper.{encoder,decoder,language(""=auto),task=transcribe,tail_paddings=-1,enable_token_timestamps=0}` + `base-tokens.txt`；无时间戳 → 按比例。
4. 字幕切分/对齐/合并（C++ 移植，按码点处理）：句末标点切句（`。！？!?…`，含收尾引号/括号）→ 软标点（`，,、；;：:`）优先切分 → 超 `maxChars` 均衡硬切（不拆 ASCII 单词/数字）→ 去掉句尾软标点；`build_char_times` 用 token 时间戳（段起点偏移检测：若 max(timestamp) ≤ 段长+1s 则视为相对；贪心对齐 token 字符与文本，匹配率 <60% 回退比例）；按 cue 区间取起止时间；合并过短（可见字 <4 且 gap ≤250ms、合并长度 ≤maxChars、时长 ≤6.5s）；超 6.5s 在标点/中点切分；时间修正：CPS ≤9、最短 650ms、最小 80ms、单调不重叠（`merge` 阶段）。
5. 结果：`{cues:[{id,start,end,text, speaker?}], language, modelId, durationMs, stats{speechMs,segments,elapsedMs,extractMs,vadMs,asrMs}, config{maxChars,language,useItn,vad,align}, segments[]}`。
   - **v1 不做说话人分离：ASR cues 不写 `speaker`**（修复了早期默认 `S1` 导致烧录/导出出现 "S1:" 前缀的问题）；仅当调用方显式 `includeSpeakers:true` 且 cue 自带 `speaker` 时才输出前缀。
   - 语言：取首段 `lang`（去 `<|`/`|>`），空则回退请求值；Whisper auto 时由模型检测（实测返回 `zh`）。
   - 取消：extract 阶段终止 ffmpeg；VAD/ASR 在块/段间检查；取消后 job 状态 `cancelled`。
   - 错误：模型缺失（400 `model_missing`）、无音频（400 `no_audio`）、运行时缺失（503）、媒体损坏（400）。

实测（`windows/dist/evidence/`）：

| 输入 | 模型 | 结果 | 备注 |
| --- | --- | --- | --- |
| `tests/audio/zh_full_xiaoxiao.16k.wav`（44.5s，含 9 个语音段） | sensevoice / auto | 17 cues，token 时间戳对齐，26.5s（其中 ASR 23.4s；机器高负载） | 文本 100% 正确（"2025年/12亿/60%/AI"）；`transcribe_result.json` |
| `tests/audio/zh_short_xiaoxiao.16k.wav`（5.6s） | sensevoice / auto | 2 cues，"大家好，欢迎来到本期节目。"/"今天我们来聊一聊人工智能。" | 7.4–13.9s |
| `tests/media/sample_zh.mp4`（16.8s，1280×720） | sensevoice / auto | 3 cues（"开饭时间早上9点至下午5点。"等），无 speaker | 回归脚本；`regression_transcribe.json` |
| 同上 | paraformer | 2 cues，无标点（"大家好欢迎来到本期节目。"），**按比例**时间 | 11.7s；`transcribe_paraformer.json` |
| 同上 | whisper-base | 2 cues，繁体（"大家好 歡迎來到本期節目。"），**按比例**时间，lang=zh | 9.7s；`transcribe_whisper-base.json` |

### 5.4 Qwen 纠错（`POST /api/llm/correct`）

- 运行时：`onnxruntime-genai 0.20.0` 旧版 **Generator** C API（`OgaCreateModel(modelDir)` → `OgaCreateTokenizer` → `OgaCreateSequences`/`OgaTokenizerEncode` → `OgaCreateGeneratorParams` + `max_length`（总长，= prompt 字节估计上界 + maxNew + 16）+ `do_sample=false` + `temperature=0` → `OgaCreateGenerator` → `OgaGenerator_AppendTokenSequences` → `GenerateNextToken`/`GetNextTokens` + `OgaCreateTokenizerStream` 增量解码；`OgaTokenizerGetEosTokenIds` 取 EOS）。仅 GREEDY；`<think>` 段（若出现）剥除；模型在进程内缓存（首次加载 16–40s，视负载），纠错任务串行执行避免并发占用内存。
- 提示词（`qwen.cpp`）：中文系统提示 + **4 个少样本示例**（在见→再见、完→玩、第一件是→第一件事、人工只能→人工智能），要求只输出 JSON 字符串数组、长度等于输入条数；批大小 **8**，`maxNew = 64 + 32×cnt`；输入按 `1. 文本` 编号。
- 单条输入走**专用单句提示**（"只输出修正后的文本"），更稳更快（实测 ~4–7s/条）。
- 解析（`parseBatchResponse`）：剥 `<think>`/代码围栏 → 提取首个 JSON 数组/对象 → 支持字符串数组、对象数组（`id`/`index` + `text/after/corrected/value/result`）、`{"corrections":[...]}` 等键；按 id 映射（全部命中）或按顺序（数量相等）；每条去编号前缀/包裹引号；**失败再尝试编号行解析**（`1. 文本`、`[1. 文本, ...]` 等非 JSON 输出）；仍失败 → **逐条兜底**（单句提示，每批最多 cnt 次）；全部失败才 `error`。
- 校验：`normalizeCjkSpaces`（去掉模型在中文与数字/英文间插入的空格："2025 年"→"2025年"、"AI 助手"→"AI助手"、"60% 的"→"60%的"）；`correctionPlausible`（删减 >4 字或增加 >10 字/超 2 倍则丢弃该条，保留原文）；数量/ID 对齐；空结果保留原文。`changed = (after != before)`。
- 结果：`{corrections:[{id,before,after,changed}], changedCount, level, model}`；Qwen 不可用 → `503 {ok:false,error:"Qwen 纠错模型不可用",code:"qwen_unavailable",detail}`。
- 实测（机器高负载，C++ 与 Python 对照一致；Python 159 tok/60s，C++ 136 tok/72s；后续负载降低时 8 条 28.6s）：
  - 单条："我们明天在继续讨论吧。" → "我们明天继续讨论吧。" ✓
  - 8 条批量：人工只能→人工智能 ✓；第一件是就是→第一件事就是 ✓；下期在见→下期再见 ✓；"2025 年"空格清洗 ✓；数量/ID 保持 ✓；8 条批量 28.6s，changed=3–5（视模型抽样/负载）。
  - 模型能力边界（与 models-qa 一致）：在/再、做/作、门/们、象/像、因/应等不能稳定修正；偶尔轻度改写（"并不是万能的"→"并非万能"、"整理好"→"整理"）；提示词已用示例与校验约束，且界面展示修改前后对照。**不保证每条都改对**。

### 5.5 烧录（`POST /api/burn`）

- 前置校验：素材存在、ffmpeg 可用、cues 非空、`probeMedia.hasVideo`；纯音频 → `400 {ok:false,error:"仅支持含视频轨的文件",code:"no_video"}`（实测）。
- ASS：`PlayResY=1080`，`PlayResX=round(1080×W/H)`（按实际视频宽高比）；字体映射 `sans→Microsoft YaHei / serif→SimSun / round→YouYuan / mono→Consolas`；字号/描边/阴影/边距直接使用 1080p 画布单位；对齐 `bottom/top/center × left/center/right → \an1..9`；`maxWidth` → `MarginL=MarginR=PlayResX×(100−maxWidth)/200`（尊重行宽约束）；`bgEnabled` → `BorderStyle=3`，`OutlineColour=bgColor`、alpha=`1−bgOpacity`、`Outline=4`、`Shadow=style.shadow`；非背景 → `BorderStyle=1`、`OutlineColour=outlineColor`、`Outline=outlineWidth`；`BackColour=&H8C000000`（阴影 55% 黑）；`Bold=-1/0`；`WrapStyle=0`、`ScaledBorderAndShadow=yes`；文本去 `{}`、换行→`\N`；`Title` 取输出名。`lineHeight` 在 ASS 中无对应属性（不使用；前端预览保留行高）。
- FFmpeg（cwd=缓存目录，ASS 用纯 ASCII 文件名避免滤镜转义问题）：
  `-hide_banner -loglevel error -nostats -y -progress pipe:1 -i <media> -vf ass=burn_<job>.ass -map 0:v:0 -map 0:a:0? -sn -dn -c:v libx264 -preset <p> -crf <16..28> -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart <out>`
- 进度：解析 `-progress` 的 `out_time_us/out_time_ms` / 视频时长 → `stage=burn`，0.05→0.95，约 250ms 节流；取消 → 终止 ffmpeg + 删除半成品 + `cancelled`；失败 → 删除半成品 + 错误（含 ffmpeg stderr 尾部）。
- 输出：`videosDir` 下 `outputName`（缺省 `<素材名>_字幕版`），重名 ` (2)`；结果 `{outputPath,fileName,sizeBytes,shareUri:null}`。
- 实测：`sample_zh.mp4`（1280×720，16.8s）→ `regress_burn (2).mp4`（937,619 B，H.264 High 1280×720 + AAC 16k mono；`regression_burn.json`）；测试片 `sample_720p.mp4`（6s testsrc2）→ 2.49MB。**逐帧验证**：`docs/screenshots/win-burn-frame.png`（`regress_burn` 1.0s）显示白色黑边字幕 "开饭时间早上9点至下午5点。" 居中底部，**无 "S1:" 前缀**；`_tmp/test_media/burn_frame_1.png`（测试片 2.6s）显示 "S1: 今天我们聊一聊…"（旧版带说话人样式的对照，仅说明 libass 排版/描边渲染正常）。

### 5.6 导出（`POST /api/export`、`GET /api/file`）

- 格式与前端 `buildExportText/buildAss` 语义对齐：SRT（`HH:MM:SS,mmm`）、VTT（`WEBVTT` + `NOTE <title>`）、ASS（`buildAss`，PlayRes 1920×1080）、TXT（`[mm:ss] ` 当 `includeTimestamps`，`S1: ` 当 `includeSpeakers` 且 cue 有 speaker）、LRC（`[ti:title]` + `[mm:ss.xx]`）。
- 输出 `%USERPROFILE%\Documents\WeiweiSub\<outputName>.<fmt>`（缺省标题；重名 ` (2)`），UTF-8 无 BOM、LF；同步完成仍返回 `jobId`；`result={outputPath,fileName,sizeBytes,shareUri:null}`。
- `GET /api/file?path=`：仅 `exportsDir` 内（`GetFullPathNameW` + 大小写不敏感前缀）→ 200 `text/plain; charset=utf-8`；目录外 → `403`（实测 `docs/API.md` → 403）；不存在 404。
- 实测：5 种格式全部生成并可读回；`includeSpeakers:false` 的 ASR 字幕无 "S1:"；`includeSpeakers:true` + 带 `speaker:"S2"` 的 cue → `S2: 你好。`（`regression_export.srt`）。
- 文件名/中文 UTF-8 正常（`regression_burn`、`demo_字幕.srt` 等）。

### 5.7 模型下载（`/api/models/download|cancel|remove`）

- 注册表：`tools/model_registry.json`（`baseUrls=[hf-mirror, huggingface]`；每文件 `repoPath,sizeBytes,sha256`；URL=`baseUrl + "/" + repoPath`）。内置回退定义在注册表缺失时可用。
- 下载器：WinHTTP `GET`（会话重定向策略 ALWAYS、`Accept:*/*`、断点续传 `Range: bytes=<已有>-`、`WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY`，环回走 NO_PROXY；10s 解析/20s 连接/30s 发送/120s 接收超时；`WINHTTP_OPTION_CLIENT_CERT_CONTEXT=NULL` 显式不发送客户端证书）→ 写 `<modelsDir>/<id>.part/<file>`；状态机 `downloading → verifying → done`，经 `.part` → 校验（size + SHA-256，BCrypt）→ `MoveFileEx` 到 `<modelsDir>/<id>/` → 删除 `.part`；每 URL 2 次尝试、镜像按顺序回退、失败保留 `.part` 续传；取消在 64KB 块间生效；`remove` 删除模型目录（下载中拒绝 409）；重复请求幂等（下载中返回同一 jobId；已就绪返回 `alreadyDownloaded:true` 的内联 job）；进度按已下载字节/总量映射 2%–88%，校验 90%，完成 100%。
- 结果：`{modelId,sizeBytes}`；`/api/models` 的 `state/progress` 实时反映 `downloading/verifying/error`；`storage.modelsBytes` 含 `.part`。
- **验证**：
  1. **本地 HTTP 镜像端到端（31/31 通过）**：把 `models/` 下真实文件以 `http://127.0.0.1:8899` 提供，注册表 `baseUrls=[http://127.0.0.1:8898(不可用), http://127.0.0.1:8899]`（`WEIWEISUB_MODEL_REGISTRY` 覆盖）。实测：初始 missing → 镜像回退到 8899 → 24.5s 下载 239,549,735 B → SHA-256 与注册表一致 → ready；幂等重下；删除（missing，目录删除）；取消（13% 时，保留 31,432,704 B `.part`）→ 续传（Range，22.9s）→ size/SHA 一致 → ready。`evidence/model_download_summary.json`。
  2. **沙箱内 HTTPS 不可用（环境限制）**：DSH 沙箱的受限令牌使 Schannel 无法获取凭据 → WinHTTP 对任何 HTTPS（hf-mirror、huggingface、api.nuget.org）均 `error 12185`（`ERROR_WINHTTP_CLIENT_CERT_NO_PRIVATE_KEY`），`curl.exe`（Schannel）同因 `SEC_E_NO_CREDENTIALS` 失败；Python/OpenSSL 不受影响（models-qa 已用 Python 从 hf-mirror 下载并校验全部文件）。已尝试：显式不发送客户端证书、TLS1.2、HTTP/1.1、NO_PROXY、官方 WebView2Loader 无关；均无效——属沙箱 PKI 限制。正常桌面用户不受此限（WinHTTP HTTPS 走系统 Schannel）。
  3. 因此 **真实 hf-mirror HTTPS 下载未能在本沙箱内完成**；URL/文件大小/SHA-256 由 models-qa 的 Python 校验与本地镜像测试共同覆盖；建议用户在普通桌面首次使用时验证一次真实下载（预期 10–60s @ 239MB）。

### 5.8 系统集成

- `POST /api/system/open`：`ShellExecuteW("open")` 打开文件/文件夹；不存在 404。
- `POST /api/system/share`：Windows 下打开所在文件夹（`explorer /select,`）；`capabilities.share=false`。
- `POST /api/quit`：先响应再退出（`WM_APP_QUIT` 延迟处理）。
- `GET/POST /api/project`：`<dataDir>/project.json` 持久化（可选接口）。
- `GET /api/jobs`：最近 20 个任务（新→旧）；`POST /api/job/cancel`。

### 5.9 存储与路径设置（v1.1，`storage.cpp`，契约见 `docs/API.md §7`）

**目标**：C 盘空间不足时把大体积数据（ASR 模型、录音、导出、烧录视频）放到其他磁盘；`dataDir`（`%LOCALAPPDATA%\WeiweiSub`，仅配置/日志/profile/缓存）与安装目录（含内置 Qwen/运行时/FFmpeg，约 1GB）保持固定。Windows `health.capabilities.customPaths=true`。

**设置持久化**：`<dataDir>\settings.json`（UTF-8，`{modelsDir,mediaDir,exportsDir,videosDir}`，空字符串=默认值；写临时文件后 `MoveFileExW(MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)` 原子替换）。启动顺序：`dataDir`（`--data-dir`/`WEIWEISUB_DATA_DIR` > `%LOCALAPPDATA%\WeiweiSub`，规范化为绝对路径）→ 读 settings.json → 环境/CLI 覆盖（优先于文件，`locked=true` 且**不回写** `settings.json`）→ 有效目录。覆盖项：`WEIWEISUB_MODELS_DIR/MEDIA_DIR/EXPORTS_DIR/VIDEOS_DIR` 或 `--models-dir/--media-dir/--exports-dir/--videos-dir`。默认值：`modelsDir=dataDir\models`、`mediaDir=dataDir\media`、`exportsDir=%USERPROFILE%\Documents\WeiweiSub`、`videosDir=%USERPROFILE%\Videos\WeiweiSub`；`dataDirDefault=%LOCALAPPDATA%\WeiweiSub`。目录按需创建（下载/导出/烧录/录音前），启动时不创建输出目录，C 盘满/只读不会阻塞启动。

**`GET /api/settings`**：返回 `{ok:true, storage:{dataDir, dataDirDefault, modelsDir/modelsDirDefault/modelsDirCustom, mediaDir…, exportsDir…, videosDir…, locked:{modelsDir,mediaDir,exportsDir,videosDir}, freeBytes:{dataDir,modelsDir,mediaDir,exportsDir,videosDir}, totalBytes:{同 5 项}, usageBytes:{models,media,exports,videos}, lowSpaceThresholdBytes:8589934592, warnings:[{code:"low_space",target,path,freeBytes,message}], suggested:{root,modelsDir,mediaDir,exportsDir,videosDir}, canMigrate}, defaults:{modelsDir,mediaDir,exportsDir,videosDir}}`。
- `freeBytes` 为各目录**所在卷**可用字节（目录不存在时向上找最近存在祖先；`GetDiskFreeSpaceExW`）；`totalBytes` 为卷总容量；`usageBytes` 为各目录实际占用（递归文件字节；`models` 为 `modelsDir` 内字节，不统计 `--dev` 仓库回退）。
- `warnings`：仅 `modelsDir/mediaDir/exportsDir/videosDir` 中所在盘可用 < **8 GiB（8,589,934,592，已按 lead 调整）** 的目标，每目标一条；`dataDir` 不参与（固定不可改）；`code:"low_space"`，消息如 `模型目录所在磁盘（C:）可用空间仅 7.3 GB，下载/迁移大模型前建议改到其他磁盘。`；`exportsDir/videosDir/mediaDir` 为 `…建议改到其他磁盘。`。
- `suggested.root`：`GetLogicalDriveStringsW` + `DRIVE_FIXED` 中可用空间最大的**非系统盘** + `\WeiweiSub`（无则系统盘）；`suggested.{modelsDir,mediaDir,exportsDir,videosDir}` = `root\models`、`root\recordings`、`root\exports`、`root\videos`。
- `canMigrate = !busy`（无 Running/Queued 任务、无 downloading/verifying 下载）。
- `locked`: 环境/CLI 覆盖的项为 true（真实用户全 false）。

**`POST /api/settings/storage`**：部分更新；未提交=不变；`""`=恢复默认；`migrate:{models,exports,videos}` 缺省 false；`mediaDir` 不迁移（`migrate.media` 忽略）。成功 `{ok:true, storage:<与 GET 相同的完整 storage 对象>, migrated:{models,exports,videos,movedBytes}, message:"存储位置已更新"}`；无变化时 `message:"存储位置未变化"`。相同值的提交是 no-op（不校验/不迁移/不报错），因此前端可一次性提交全部 4 个推荐目录。
- 校验（400，`{ok:false,error,code}`）：`bad_path`（相对路径/磁盘根目录/非法）；`locked`（提交值与当前不同且被覆盖锁定）；`is_file`；`inside_install`（目标位于安装目录内/等于）；`inside_data`（目标等于 dataDir 或是其上级）；`not_writable`（自定义目录无法创建/写探针失败）；`overlap`（最终 4 目录任意两两相同或包含）；`migrate_overlap`（新目录与自身旧目录或与其它项正在迁出的旧目录重叠，防止边迁边写）。**恢复默认（`""`/等于默认值）时对默认目录宽松**：默认路径暂不可写只记日志不报 400（避免 C 盘满时无法“恢复默认”；目录用到时再创建/报错）。
- 忙碌：任何路径变化或迁移请求时若有运行中/排队任务或下载 → **409 `busy`**（`{ok:false,error:"当前有任务正在运行，请等待完成或取消后再更改存储位置",code:"busy"}`）。
- 迁移：`models` = 移动 `oldModelsDir` 下**所有顶层条目**（模型目录、`.part`、未知文件）；目标已有同名目录则**合并**（逐文件，同名 `名称 (2).ext`）；同名文件/目录冲突用 `名称 (2)`；整目录同卷优先 `MoveFileExW` 重命名，跨卷/合并逐文件 `MoveFileExW` 或 `CopyFileW`+`DeleteFileW`。`exports`/`videos` = 递归移动全部文件（保留相对路径、冲突 `名称 (2).ext`、未知文件一并移动、旧空目录保留）。`models` 计数=顶层条目数，`exports/videos` 计数=文件数；`movedBytes`=实际移动字节。旧目录保留为空目录（不删除）。`migrate=false` 时旧文件留在原处；`/api/models` 只看当前 `modelsDir`（旧模型显示 missing，UI 会提示）；`/api/file` 只允许当前 `exportsDir`（旧目录 403）。
- 空间预检：仅对 `migrate=true` 且目录实际变化的项；每项所需 = 源目录字节 + **256MB 余量**，按目标盘累加；目标盘可用不足 → **409 `insufficient_space`**，`{ok:false,error:"目标磁盘（D:）可用空间不足：迁移需要约 X GB，可用 Y GB。请先释放空间或选择其他磁盘。",code:"insufficient_space",details:{neededBytes,freeBytes,target}}`。校验全部通过后才开始移动。
- 失败语义：移动中出错 → **500 `migrate_failed`**（`{ok:false,error:"迁移失败：…（部分文件可能已移动，存储设置未更改）",code:"migrate_failed",details:{migrated:{...},movedBytes}}`），内存/文件设置不切换；已移动的部分文件保持在新位置（文档说明；重试/人工整理）。跨卷“复制成功但删源失败”也按失败返回。
- 成功后：更新内存目录、`settings.json`（仅非锁定项写入；等于默认值写 `""`）→ `loadModels(app)` 重载注册表（`defaultModelId` 保持有效，如 `sensevoice`；下载状态按新目录解析）→ 响应；`/api/health`、`/api/models`、后续导出/烧录/下载/录音立即使用新目录。保存设置失败 → 回滚内存并 500 `save_failed`。

**`POST /api/system/pick-folder`**（`{title?,startPath?}`）：HTTP 线程 `CoInitializeEx(COINIT_APARTMENTTHREADED)` + `IFileOpenDialog`（`FOS_PICKFOLDERS|FOS_FORCEFILESYSTEM|FOS_PATHMUSTEXIST|FOS_NOCHANGEDIR`），`startPath` 存在时 `SetFolder/SetDefaultFolder`（`SHCreateItemFromParsingName`），owner=宿主窗口，`GetDisplayName(SIGDN_FILESYSPATH)`。成功 `{ok:true,path}`（已规范化，去掉末尾 `\`）；取消 → HTTP 200 `{ok:false,cancelled:true}`；无头/无窗口 → **501 `{ok:false,error:"当前为无界面模式，无法打开文件夹选择器",code:"headless"}`**；并发第二个 → **409 `{ok:false,error:"文件夹选择器已打开，请先完成当前选择",code:"picker_busy"}`**。所选文件夹即最终目录（不自动追加 `\models`）。

**下载/导出/烧录预检**：
- `POST /api/models/download` 在“已就绪/下载中”判断之后：确保 `modelsDir` 可写（失败 500 `models_dir_unwritable`，提示到设置改位置）→ 校验可用空间 ≥ 模型总大小 + 256MB；不足 409 `{ok:false,error:"模型目录所在磁盘（X:）可用空间不足：需要约 N GB，可用 M GB。请到「设置 → 存储与路径」更改模型位置后重试。",code:"insufficient_space",details:{neededBytes,freeBytes}}`（不创建任务）。
- 导出/烧录前：确保目录可写（失败 500 `dir_unwritable`）且可用空间 ≥ 100MB，否则 409 `insufficient_space`（`details:{neededBytes:104857600, freeBytes, target}`；消息 `导出目录/视频目录所在磁盘（X:）可用空间不足（可用 …，至少需要 0.1 GB）…`）。
- `/api/models.storage`：保留 `modelsBytes`，改为 `{modelsBytes, freeBytes, totalBytes, modelsDir, lowSpace, warning}`；`freeBytes/totalBytes` 取 `modelsDir` 所在卷（修正 1.0 用 `dataDir` 的问题）；`lowSpace = free < 8GiB`；`warning` 为与 settings 同结构的 warning 对象或 `null`。
- `/api/health`：`capabilities.customPaths=true`；`paths.{dataDir,modelsDir,mediaDir,exportsDir,videosDir,...}` 实时反映当前目录。

**测试钩子（仅测试；真实用户不设置）**：`WEIWEISUB_MODELS_DIR/MEDIA_DIR/EXPORTS_DIR/VIDEOS_DIR` 或 `--models-dir` 等（锁定）；`WEIWEISUB_LOW_SPACE_THRESHOLD_BYTES`（改警告阈值，默认 8GiB）；`WEIWEISUB_TEST_FREE_BYTES`（仅把报告可用空间**封顶**到该值，用于确定性低空间测试：下载/迁移/导出/烧录预检与 warnings 都会用到，绝不虚增）；测试用 `USERPROFILE=<D:目录>` 让默认 Documents/Videos 落在测试盘，避免写 C:。`--data-dir` 规范化绝对路径。

**实测（`windows/scripts/storage_test.py`：214/214；`tests/storage_e2e.py`：45/45）**：
- 默认/形状：字段齐全、`dataDirDefault`、自定义标记、`locked`、free/total 5 项、`usageBytes`（3 模型 627,564,584B；种子 exports/videos/media 精确）、`suggested.root="D:\WeiweiSub"`、`canMigrate`、8GiB 阈值、D: 无警告。
- 迁移：3 个真实模型目录（含 SenseVoice 239MB）→ 新目录，`migrated.models=3, exports=2, videos=1, movedBytes` 精确；旧目录清空保留；`usageBytes` 重算；`/api/models` 立即可用；`mediaDir` 旧录音保留、新目录空；`/api/health` 路径更新。
- 写新目录：`/api/export` 输出到新 `exportsDir`、`/api/file` 可读；`/api/burn`（sample_zh.mp4，ultrafast）输出到新 `videosDir` 且文件存在。
- 400：相对路径、`D:\` 根、相同/嵌套重叠、安装目录内、dataDir 本身、dataDir 上级、与迁出旧目录重叠、同名文件；拒绝后设置不变。409：转录任务运行中改目录/迁移均 `busy`；`canMigrate` true→false→true。
- `migrate=false`：旧 exports 文件保留、新目录空、`/api/file` 旧目录 403、新导出写新目录；改 modelsDir 后 `/api/models` 3 个均 missing、旧模型文件仍在、改回后 ready。
- 恢复默认 + 迁移：models 3 / exports 1 / videos 2、`movedBytes` 精确、默认目录文件到位、custom 全 false、`/api/models` ready。
- 冲突/合并：模型目录合并（`conflict.txt` 保留目标、源重命名 `conflict (2).txt`）；导出同名 → `exports3_file (2).srt`；迁移后模型仍 ready。
- 持久化：`settings.json` 原始字段（`mediaDir:""`）；重启后 custom 目录/模型/导出/`/api/file` 保持；`mediaDir` 未写回正确。
- 锁定：`WEIWEISUB_MODELS_DIR/EXPORTS_DIR` → `locked=true`、生效、`exportsDirCustom=true`；改锁定项 400 `locked`；其它项仍可改；锁定值不写入 settings.json。
- 低空间：阈值覆盖 1TB → 4 条 warning（每个目标一条，含 `（D:）` 与提示文案）；`/api/models.lowSpace=true` + warning 与 settings 一致。`WEIWEISUB_TEST_FREE_BYTES=300MB`：warnings 4 条、models lowSpace、下载 409 精确消息 + `details{neededBytes:507985191,freeBytes:314572800}` 且不建任务、迁移 409（`neededBytes=373293056`，源 100MB+256MB）设置不变；`=50MB`：导出/烧录 409（`target` exportsDir/videosDir、`neededBytes:104857600`）。
- 无头 pick-folder → 501 `headless`；不可写 `modelsDir` → 下载 500 `models_dir_unwritable`（中文提示）；未知模型仍 404；无头 `--data-dir` 下导入/回归保持 29/29。
- 证据：`windows/dist/evidence/storage_test.log`、`storage_e2e_lead.log`、`api_regression_v11.log`（legacy 29/29）。

---

## 6. 安装包（v1.1.2）

- 工具：Inno Setup 6.4.3（ISCC.exe），脚本 windows/installer/WeiweiSub.iss，输出 windows/dist/WeiweiSub-Setup-1.1.2.exe（#define MyAppVersion "1.1.2"，DisableDirPage=no 安装目录页始终显示）。
- 安装到用户所选目录（默认 {localappdata}\\Programs\\WeiweiSub，**按用户，无需管理员**，PrivilegesRequired=lowest）；AppId 固定 GUID（1.0→1.1 覆盖升级，保留 %LOCALAPPDATA%\\WeiweiSub 与用户目录数据）；MinVersion=10.0.17763、ArchitecturesAllowed=x64compatible；AppMutex=Local\\WeiweiSub.SingleInstance + CloseApplications=yes；RestartApplications=no。
- 向导：WizardStyle=modern，**英文 + 简体中文**（windows/installer/langs/ChineseSimplified.isl 随包 → app\langs\）；启动时检查 WebView2 Runtime 注册表项，缺失给中文提示但不阻止安装。
- 开始菜单：WeiweiSub、卸载 WeiweiSub；可选桌面快捷方式（默认不勾选）；图标 
esources/app.ico。[Files] 为 dist\app\*，Excludes: "_tmp\*,*.pdb,*.log,*.part"；[UninstallDelete] 清理 web/ resources/ langs/；[UninstallRun] 先 taskkill /IM WeiweiSub.exe /F；卸载保留 %LOCALAPPDATA%\\WeiweiSub（settings.json、模型、日志、WebView2 profile）与自定义输出目录/Documents/Videos 作品。
- 安装后布局 = windows/dist/app/：WeiweiSub.exe（1,936,384 B，v1.1.1）、WebView2Loader.dll、web/（9 文件：app.css **199,054 B**、app.js **380,630 B**、demo.js 14,682 B、index.html 20,848 B、assets 5 文件）、
esources/{app.ico, ffmpeg.exe, model_registry.json, models/silero_vad.onnx, models/qwen/cpu/*(13), sherpa/*, genai/*}。**不含 ASR 模型**；Qwen 随包 754,680,410 B。
- 校验：innoextract -l → **35 条目**；含 app\langs\ChineseSimplified.isl；无 _tmp/.pdb/.part；Qwen 13 文件（text.onnx.data 514 MiB 等）、sherpa/GenAI/ORT、ffmpeg 83.6 MiB、web 9 文件、silero_vad、app.ico。build_installer.ps1 自动检查 forbidden 条目并失败即中止。
- 体积：**647,483,201 B（617.5 MiB）**，SHA-256 fa38c36f4879e5d8d0d63a28a8508ea5c904a71140e63835c79b1900eb53d6ff，构建 143s（TEMP/TMP 指向 D:）。旧 1.0.0 安装包保留在 windows/dist/WeiweiSub-Setup-1.0.0.exe（sha 366f387d…），不进入 deliverables。
- 安装/卸载验证：
  - DSH 沙箱禁止 HKCU 卸载键与 %APPDATA% 开始菜单写入 → Inno 自动回滚（错误 5），无法在沙箱内完成带快捷方式的真实安装；Start-Process 安装器在本沙箱进一步表现为挂起，因此本轮未取得安装截图。**1.0.0 已由用户在真实 Windows 上安装并跑通**；1.1.0 沿用同一 Inno 工程（仅版本、安装目录页、中文语言、payload 更新），需在普通桌面执行一次覆盖安装确认。
  - 安装目录布局已通过 innoextract -e 展开 + --headless 运行验证（1.0 验证；1.1 的 staging 同布局）；存储迁移/导出/烧录/下载均在 v1.1 exe 上以真实数据验证（见 §5.9 与 evidence/storage_test.log）。
  - 待桌面点验：覆盖安装（中/英文向导、安装目录选 D:）、开始菜单/卸载项、原生文件夹选择器、WebView2 窗口、真实 hf-mirror HTTPS 下载、真实麦克风；步骤见 docs/ACCEPTANCE.md。

---

## 7. 测试与证据

可复跑命令（需先启动实例；测试输出目录建议在 D:）：

```powershell
# 开发/联调实例（SenseVoice 用 D: 回退，ASR 模型从仓库 models/ 读取）
$env:WEIWEISUB_EXPORTS_DIR="$pwd\_tmp\windata\exports"; $env:WEIWEISUB_VIDEOS_DIR="$pwd\_tmp\windata\videos"
.\windows\dist\app\WeiweiSub.exe --headless --port 38765 --dev --data-dir _tmp\windata

# 全新安装语义实例（模型仅来自 data-dir/models；配合本地镜像注册表）
$env:WEIWEISUB_MODEL_REGISTRY="$pwd\_tmp\mirror\model_registry.json"
.\windows\dist\app\WeiweiSub.exe --headless --port 38768 --data-dir _tmp\dl_data
python _tmp\make_local_mirror.py; python -m http.server 8899 --bind 127.0.0.1 --directory _tmp\mirror

python windows\scripts\api_regression.py            # 29 项：health/models/inspect/waveform/Range/transcribe/export/burn/Qwen/窗口
python windows\scripts\model_download_test.py http://127.0.0.1:38768 sensevoice  # 31 项：下载/校验/幂等/删除/取消续传
```

结果（均针对最终 `WeiweiSub.exe` 1,692,672 B，编译于 2026-12-18 23:44）：

| 项 | 结果 | 证据 |
| --- | --- | --- |
| API 回归（开发实例） | **29/29 通过** | `evidence/regression_summary.json`；`regression_transcribe.json`、`regression_export.srt`、`regression_burn.json`、`regression_qwen.json` |
| API 回归（安装目录布局 + 全新数据目录 + 应用内下载后） | **通过**：下载 31/31 + 回归 29/29（Qwen 8 条 55.3s，changed=3；目标修正全部命中） | `evidence/install_layout_model_download.log`、`install_layout_api_regression.log`、`model_download_summary.json`、`regression_*.json` |
| 模型下载（本地 HTTP 镜像；真实文件+真实 SHA） | **31/31 通过** | `evidence/model_download_summary.json` |
| ASR SenseVoice 44.5s / 短句 / 视频 / Paraformer / Whisper | 通过（17 / 2 / 3 / 2 / 2 cues） | `evidence/transcribe_*.json`、`regression_transcribe.json` |
| Qwen 单条与 8 条批量 | 通过（3 处目标修正全部命中；空格清洗；28.6s/批） | `evidence/regression_qwen.json` |
| 烧录 + 帧验证（无说话人前缀） | 通过（937,619 B 720p H.264/AAC；帧见截图） | `evidence/regression_burn.json`、`docs/screenshots/win-burn-frame.png` |
| 导出 5 格式 + `/api/file` + 403 | 通过 | `regression_export.srt`、`_tmp/windata/exports/*` |
| 安装包 payload（最终 617.4 MiB） | 通过（36 文件；Qwen 13、web 最新、无 `_tmp`/pdb；解包与 staging 逐文件 SHA-256 一致） | `evidence/installer_payload_list.txt` |
| 安装/卸载 | 沙箱：解压成功、注册表写入被拒并回滚；非沙箱由 lead 验证 | `_tmp/install2.log` |
| WebView2 渲染 | **沙箱内无法验证**（Chromium 崩溃，见 §3/§8）；代码路径/编译/对照 hello 已验证 | `docs/screenshots/win-native-frameless.png`、`_probe5.png`、`_tmp` CrashDumps 记录 |

截图（`docs/screenshots/`）：
- `win-host-home.png`、`win-host-models.png`：**真实 C++ 宿主**（`http://127.0.0.1:38765/`）提供的共享 Web UI，在 Chrome 中渲染（因沙箱内 WebView2 无法启动，使用浏览器展示同一 URL/同一服务；UI 数据来自真实 API：FFmpeg 7.1、3/3 模型、598MB、Qwen 内置）。
- `win-burn-frame.png`：烧录成片抽帧（libass 字幕渲染，无 S1 前缀）。
- `win-native-frameless.png`：沙箱内原生无边框窗口（WebView2 崩溃导致内容区黑；用于记录窗口层）。`_probe5.png` 为同窗口早期截图。
- 参考：`docs/screenshots/lead-win-real-home.png`（lead 在非沙箱 Chrome 中查看真实宿主）。

---

## 8. 已知限制与未验证项

1. **WebView2 在 DSH 沙箱内崩溃（环境限制，非应用缺陷）**：`msedgewebview2.exe 159.0.4402.55` 启动约 3s 后崩溃（`msedge.dll+0x8dee1d6`，`0x80000003`，CrashDumps 多个）。已排除：user-data 路径（工作区可写、EBWebView 已生成）、`--no-sandbox --disable-gpu --disable-gpu-sandbox --disable-dev-shm-usage`、官方 `WebView2Loader.dll`、HTTP/1.1、TLS1.2 等；`windows-toolchain` 的独立 hello-world 复现相同崩溃并确认（见 `docs/WINDOWS_TOOLCHAIN.md`）。**需在普通桌面运行一次 `WeiweiSub.exe` 验证真实 WebView2 渲染/标题栏/窗口控制**（预期：WebView2 创建后加载 `http://127.0.0.1:<port>/`，`webview_create` 日志之后出现 `webview bound/init script added/navigated`；标题栏最小化/最大化/关闭/拖动可用）。
   - 回归影响：`window.__weiwei.win` JS 绑定路径未在真实 WebView2 中点击验证；HTTP `/api/window/action` 路径已在窗口实例上验证（最小化/恢复/最大化/关闭逻辑）；拖拽为 `WM_NCLBUTTONDOWN` 标准实现，待非沙箱点验。
2. **HTTPS 下载在沙箱内不可用**（WinHTTP 12185 / Schannel `SEC_E_NO_CREDENTIALS`）；下载逻辑已用本地 HTTP 镜像完整验证。需在普通桌面验证一次 hf-mirror 真实下载（URL/大小/SHA 已由 models-qa 验证）。
3. **录音**：驱动/线程实现已替换为轮询式（更稳），但本测试会话无麦克风输入（waveIn 设备存在但无采样）→ 端到端未验证；`capabilities.record` 按设备存在返回 true（若希望隐藏录音入口可改为 false 或加设置项）。建议真实麦克风点验。
4. **Qwen 纠错准确率**：0.8B 模型对在/再、做/作、门/们、象/像、因/应等不可靠；偶有轻度改写；已用 4-shot 提示 + 前后对照 + 内容增减校验 + 单条兜底降低风险，但不承诺 100% 修正。首次加载在低配/高负载机器上 16–40s；8 条批量约 30–90s（CPU 负载相关）。
5. **模型下载体积**：SenseVoice 239.5MB / Paraformer 227.4MB / Whisper 160.6MB；未做并行分片（按文件顺序、单连接、Range 续传）；镜像回退在超时/错误时按 URL 顺序（每个 2 次）进行。
6. **录音/选文件对话框**：`GetOpenFileNameW` 为阻塞式原生对话框（由 HTTP 连接线程调用，owner=主窗口）；不阻塞主界面；自动化未点验。
7. **`lineHeight` 不写入 ASS**（ASS 无行距属性；仅前端预览生效）；`maxWidth` 在后端 ASS 中通过左右安全边距实现（与前端客户端预览的固定 60px 边距略有差异，导出的 ASS 以服务端为准）。
8. **单实例**：`--port` 显式指定时禁用单实例（便于调试/并行测试）；正常启动启用。
9. **安装向导语言**：当前英文（`ChineseSimplified.isl` 在构建环境无法从 GitHub/jsDelivr 下载；可手动放入 `windows/installer/langs/` 后重跑 `build_installer.ps1`）。应用内 UI 为中文。
10. **C: 盘空间**：构建时请按 §4 将 `TEMP/TMP` 指向 D:；`Compression=none` 兜底包与最终压缩包均在 D:。安装时的临时解压由 Inno 使用系统临时目录（普通用户 C: 通常充足；安装包约 620–650MB）。
11. **安装包安装/卸载/快捷方式**：沙箱内 HKCU 写入被拒（code 5），由 lead 在非沙箱验证；安装目录布局与首次运行已用 innoextract + 安装目录 exe 验证。
12. **录制/媒体路径**：`/media?path=` 允许任意本地常规文件（与本机 API 契约一致；仅监听 127.0.0.1，且有 CORS 无跨域头）；`/api/file` 严格限制在 exports 目录。
13. **未做的项**：v1 不做说话人分离/翻译/云端；不做托盘图标；不做自动更新；EXE 本身未嵌资源图标（快捷方式/任务栏用 `app.ico`；`WeiweiSub.exe` 资源图标可通过 `zig rc` + `.rc` 后续补充）。
14. **`GET /api/health` 额外字段**：`host{titlebar,windowControls,frameless,platform}`、`asr{runtime,vadModel}`、`paths.{webDir,logsDir}` 等为契约扩展，前端忽略即可。

---

## 9. 非沙箱验收清单（建议由用户/lead 执行）

```powershell
# 1) 安装（按用户，无需管理员）
deliverables\WeiweiSub-Setup-1.0.0.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /LOG=D:\weiwei-install.log
# 或双击向导；安装到 %LOCALAPPDATA%\Programs\WeiweiSub，创建开始菜单/可选桌面快捷方式/卸载项
# 2) 启动：开始菜单 WeiweiSub（或 %LOCALAPPDATA%\Programs\WeiweiSub\WeiweiSub.exe）
#    预期：深色无边框窗口 + 自绘标题栏；最小化/最大化/关闭/拖动可用；窗口圆角/阴影；无地址栏/无系统菜单
# 3) 模型中心：下载 SenseVoice（约 239MB，源 hf-mirror，失败回退 huggingface.co；显示进度/可取消/可续传）
# 4) 导入 tests\media\sample_zh.mp4（或自备素材）→ 转写 → 校对 → 样式/烧录/导出；检查 Documents\WeiweiSub 与 Videos\WeiweiSub 输出
# 5) 录音：若有麦克风，开始录音 3s → 停止 → 自动进入转写
# 6) 卸载：设置 → 应用 → WeiweiSub；或 unins000.exe；确认程序目录移除，用户数据（%LOCALAPPDATA%\WeiweiSub、Documents/Videos 输出）保留
# 7) 排查：日志 %LOCALAPPDATA%\WeiweiSub\logs\app.log；WebView2 问题见其中 "creating webview ... webview_create -> ..."
```

若 WebView2 启动失败（罕见，未装 WebView2 Runtime 的 Win10），安装向导会提示；手动安装 Microsoft Edge WebView2 Runtime 后重试。

---

## 10. 交付检查表

- [x] `windows/src/*` C++20 源码（8 TU）+ 构建/安装/测试脚本
- [x] 原生 Win32 无边框窗口（WS_POPUP + NCHITTEST 缩放 + DWM 圆角/暗色 + 自绘 HTML 标题栏 + 图标 + 单实例 + 优雅退出）
- [x] WebView2 内嵌（webview/webview + 官方 WebView2.h + 内置/官方 loader；`window.__weiwei.win` + `/api/window/action`）— **渲染待非沙箱点验**
- [x] 本机 HTTP：静态、`/media` Range、全部 `docs/API.md` 接口 + `/api/window/action` 等扩展
- [x] 媒体：inspect、waveform、pick、record（实现；录音待真机）、`/media`
- [x] ASR：SenseVoice（token 时间戳）+ Paraformer/Whisper（比例）；VAD；切分/合并/对齐；取消/错误
- [x] Qwen：GenAI 旧版 Generator C API 真推理；提示词/解析/校验/单条兜底；前后对照；503
- [x] 烧录：ASS（字体/描边/阴影/底框/位置/对齐/行宽）+ libass + 进度/取消；帧验证
- [x] 导出：SRT/VTT/ASS/TXT/LRC + 去重 + 说话人/时间戳可选 + `/api/file` 限制
- [x] 模型管理：注册表、WinHTTP 下载（镜像/Range/SHA-256/取消/删除/幂等/进度）— HTTPS 待非沙箱点验
- [x] 安装包：Inno Setup（按用户、开始菜单/桌面/卸载/AppMutex/WebView2 检查；Qwen 随包；ASR 不随包；无 `_tmp`/pdb）
- [x] 证据/文档：`docs/WINDOWS.md`、`windows/dist/evidence/*`、`docs/screenshots/win-*`、`deliverables/`
- [ ] 非沙箱：WebView2 渲染/窗口交互、真实 hf-mirror 下载、完整安装/卸载/快捷方式、真实麦克风录音（见 §9）

## 12. v1.1.1：存储目录权限修复 + 字幕样式对齐（2026-12-21）

### 12.1 用户反馈与根因
- Windows 端保存/删除模型、导出文件失败，以管理员身份运行正常。
- 本机复现：`settings.json` 指向 `D:\WeiweiSub\{models,recordings,exports,videos}`，ACL 为
  `SYSTEM:F / Administrators:F / Users:(RX,W)`；普通用户可写但**无 DELETE/MODIFY**，删模型/替换导出失败；
  `D:\` 根对普通用户仅 `RX`，提升进程创建的目录会继承该 ACL。**注册表不能授予 NTFS 权限**。

### 12.2 修复
- 安装器：`[Dirs]` 为 `%LOCALAPPDATA%\WeiweiSub\...` 授予 Users Modify；`CurStepChanged(ssPostInstall)`
  用 `ShellExec('runas', ...)` 运行 `WeiweiSub.exe --repair-permissions --elevated --data-dir ...`（一次 UAC）。
- 应用：`storage.cpp` 新增 `canWriteDeleteDir`（`GENERIC_WRITE|DELETE` + `DELETE_ON_CLOSE` 真实创建/删除测试）、
  `grantUserModify`（`icacls /grant <user>:(OI)(CI)M /T`）、`repairStoragePermissions`、`storageNeedsRepair`；
  `initStorage` 与存储更新/迁移后自动修复；GUI 启动仍不足则 `ShellExecuteExW(runas)` 弹一次 UAC。
- CLI：`--repair-permissions`；安装目录/交付物 `Fix-Permissions.cmd` 一键 UAC 修复。
- 新建/迁移目录立即校验授权；之后无需管理员运行。
- 样式：共享 `web/` 与 Android 1.0.4 一致；`burn.cpp` 增加 `textOpacity`、底框 `BorderStyle=3 + OutlineColour`、
  `Shadow=0`、字号 ×1.45 补偿；版本 1.1.0→1.1.1。

### 12.3 验证
- `--version` 1.1.1；headless `/api/health` version 1.1.1；12s 1080p 3 条烧录 14.2–14.3s；
  默认 46px / 黑底 42px / 文字不透明度 70% 抽帧正常（底框、半透文字、外描边）。截图 `windows-v111-burn-*.png`。
- 安装包：647,492,044 B（617.5 MiB），SHA-256 `2f009f22687e71d58634d36aa05c7de0a15aae7ca3d6c7983c0e4b1e72947dc1`；innoextract 含 `Fix-Permissions.cmd`；`InstallLocation` 升级为 1.1.1。
- 权限修复：D:\WeiweiSub ACL 已确认缺 DELETE；`--repair-permissions` 在可写目录成功路径验证；
  DSH 工具会话为 Low 完整性，无法代替普通用户验证 D:\ 写入，需安装 1.1.1 允许 UAC 后实测删除模型/覆盖导出。

## 13. v1.1.2：预览 404 修复 + UAC 权限修复（2026-12-25，Release v1.1.3）

### 13.1 预览 `/api/media/preview` 404
- 复现：运行中的 1.1.1（127.0.0.1:2263）`POST /api/media/preview` → 404「接口不存在」；
  共享前端 afterStudioRender/renderStylePage 无条件调用；Android 1.0.4 有接口而 Windows 无。
- 修复：`media.cpp` probeMedia 增加 videoCodec/pixFmt/needsPreviewProxy；`api.cpp` 新增
  `POST /api/media/preview`：H.264 8-bit 直返原文件；10-bit/HEVC/HDR 生成 1280×720 H.264 代理
  （libx264 veryfast crf23 + AAC 160k，`cache/previews/pv_<fnv>.mp4`，.part 原子改名，缓存按
  path+size+mtime）；原片不动。
- 验证：H.264 样本立即 `needed:false`；Pocket 4P 10-bit 16.78s → job 7.7s，代理 2,806,636 B，
  H.264 High 1280×720 1167kbps + AAC 48k 160k；/media HEAD 200、Range 206；重复命中缓存。

### 13.2 UAC 后仍无法删除/保存
- 复现：ACL `Users:(OI)(CI)(RX,W)` 无 DELETE；残留 `.weiwei-write-test-*.tmp`（owner=tangliming）；
  日志 18:07:44 UAC helper 4 次 `acl repair: OK`、无 grant；ACL 未变。根因：提权 helper 自测
  （Administrators Full）永远通过 → 跳过授权；另修 icacls 失败仍 exit 0 与
  GetEffectiveRightsFromAclW 误算 Administrators 组。
- 修复：forceGrant 总是对四个配置目录 `icacls /grant <target>:(OI)(CI)M /T` +
  `*S-1-5-32-545:(OI)(CI)M /T`；`--target-user` 由安装器 `{username}` / Fix-Permissions /
  自动提权传入；ACE 级 verifyUserCanModify（只计 target/Users/Authenticated Users/Everyone，
  忽略 Administrators/SYSTEM，递归要求 DELETE，不误判 icacls 退出码）；管理员运行应用也自动
  force-grant；`--check-permissions` 只读诊断；`Fix-Permissions.cmd` 更新。
- 本机最终验收：安装 1.1.2 + 允许 UAC → `force-grant`/`FIXED (force-grant)` ×4（8/3/8/3）；
  `D:\WeiweiSub\models` ACL 出现 `Users:(OI)(CI)(M)` 与 `tangliming:(OI)(CI)(M)`；
  `--check-permissions` → `WEIWEI_CHECK OK`；用户确认普通运行删除模型/保存导出正常。
- 范围：只改 settings.json 当前四个存储目录及内容，不改父目录根/安装目录/任意其他目录；一次 UAC。

### 13.3 构建
- `WeiweiSub-Setup-1.1.2.exe` 647,503,461 B / SHA-256 `1a6cd3c19c483d9c3a537128098030e004c7d989ce3284fba0081b16f0fbf6f1`；
  innoextract 40 entries，含 Fix-Permissions.cmd；WeiweiSub.exe 1,986,048 B；版本 1.1.2。
- Android 1.0.4 不变；Release v1.1.3 同时包含。

