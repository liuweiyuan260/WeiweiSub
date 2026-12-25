# WeiweiSub 验证与质量报告（QA Report）

> 结论先行：**Windows 端核心链路（C++ 后端 / 识别 / Qwen / 烧录 / 导出 / 模型下载）已通过真实端到端验证；Web 界面在演示模式与 Windows 真实模式下均通过实测；Android 1.0.1 已在 Android 11 x86_64 模拟器上实测 FFmpeg/ASR/Qwen/五种导出/烧录/MediaStore（见 §4.3），真机鸿蒙/卓易通、SAF、录音等仍需真机复测。Windows 安装器与 WebView2 窗口的最终交互确认同样受 DSH 沙箱限制，需在普通桌面会话补一次人工验收。**
>
> **v1.1.0（2026-12-19）**：Windows 新增可配置存储路径（模型/录音/导出/烧录视频）、低空间提示（8 GiB 阈值）与迁移；后端存储专项 **214/214**、独立 E2E **45/45**、旧回归 **29/29**；UI 演示与真实后端均验证。Windows 安装包升级为 1.1.0（安装目录可选）。
>
> **Android 1.0.1 / 1.0.2（2026-12-19）**：1.0.1 针对用户真机「FFmpeg unknown / FFmpegKitConfig 导入失败」修复 6 个运行时问题（缺 smart-exception、FFmpegKit 16KB 对齐、libx264 不存在、MediaStore MIME/主卷、sherpa 文件模型校验、Qwen applyChatTemplate 崩溃）；1.0.2 修复 1.0.1 导出文件名被 MediaStore 追加 `.txt`（`foo.srt.txt` → `foo.srt`）的问题。均在 Android 11 模拟器实测；见 §4.3。

测试日期：2026-12-18  
环境：Windows 11 Build 26300（x64）、DSH 沙箱（workspace-write，必要时使用沙箱外启动做安装/浏览器/模拟器验证）、Java 21、Android SDK 35、Zig 0.17.1、Inno Setup 6.4.3、ONNX Runtime 1.32.0、sherpa-onnx 2.0.1（Windows）/ 2.0.4（Android）、onnxruntime-genai 0.20.0、Qwen3.5-0.8B ONNX CPU、FFmpeg 7.1。

## 1. 验证矩阵

| 范围 | 项目 | 结果 | 证据 / 说明 |
| --- | --- | --- | --- |
| Web UI | 7 个路由 + 空态/加载/错误/离线/演示 | ✅ | 33 张 `docs/screenshots/ui-*.png`；`docs/UI.md`；Chrome CDP 1440×900 与 390×844；0 JS 异常、0 外链 |
| Web UI | 交互全流程（播放/剪切/合并/AI 对照/样式/模型/导出/烧录/移动抽屉） | ✅ | `docs/UI.md` §6；演示模式下逐项实测 |
| Web UI | 真实模式对接 Windows C++ 后端 | ✅（部分交互由 API 覆盖） | health/models 真实；`<video>` 经 `/media` 播放、waveform、真实转写、模型占用；截图 `_wip-real-*.png`；真实导出/烧录/Qwen 由 API E2E 覆盖 |
| Windows 后端 | `/api/health`、`/api/models`、storage/ffmpeg 版本 | ✅ | E2E 与 `evidence/regression_summary.json`（29/29） |
| Windows 后端 | 媒体 inspect、waveform、Range 206、音频/视频流 | ✅ | `tests/api_e2e.py`（33/33）；`evidence/regression_summary.json` |
| Windows 后端 | SenseVoice 转写（真实 44.5s 中文音频 / 短视频） | ✅ | 17 cues（44.5s，26.5s；`evidence/transcribe_result.json`）；视频 3 cues；token 时间戳对齐 |
| Windows 后端 | Paraformer / Whisper Base 模型切换 | ✅ | `evidence/transcribe_paraformer.json`、`transcribe_whisper-base.json`；`tests/REPORT.md` 能力差异 |
| Windows 后端 | Qwen 校对（10 条批次 + 3 条） | ✅ | `evidence/qwen_result.json`（5 处修改，含 在见→再见、第一件是→第一件事 等）；`tests/out/win/qwen_windows.json` |
| Windows 后端 | 导出 SRT/VTT/ASS/TXT/LRC + 纯文本 + 路径安全 | ✅ | `tests/api_e2e.py`；`evidence/regression_export.srt`；`/api/file` 越界 403 |
| Windows 后端 | FFmpeg 烧录（视频）+ 抽帧验证字幕 | ✅ | `_tmp/burn_frame.jpg` 可见白色描边字幕；`e2e_burn.mp4`（16.83s，H.264+AAC）；回归 `regress_burn`；仅音频烧录 400 |
| Windows 后端 | 模型应用内下载、校验、删除、重下 | ✅ | `evidence/model_download_summary.json`（31/31；SenseVoice 24.5s，sha256+大小匹配；remove/re-download；hf-mirror） |
| Windows 后端 | 无默认 `S1:` 说话人前缀；显式 includeSpeakers 才加 | ✅ | 回归 `cues have no speaker field`、`export srt no speaker prefix`、`export srt explicit speaker` |
| Windows 后端 | 模型下载失败/离线/取消/窗口控制等边界 | ✅（部分） | `window action` 正常/非法 400；下载取消/失败路径有实现与部分测试；详见 `docs/WINDOWS.md` |
| Windows 原生窗口 | 无边框 Win32 + WebView2 渲染 + 鼠标交互 | ⚠️ 环境阻塞 | 编译成功（1.6MB）；`webview_create` 初始化；**DSH 沙箱内 `msedgewebview2.exe` 崩溃 `0x80000003`（msedge.dll+0x8dee1d6）**，无法截图/点击。需普通桌面会话补验 |
| Windows 安装器 | Inno 编译、payload 完整性、版本信息 | ✅ | 最终包 **647,359,589 B**，SHA-256 `366f387d…`（lzma2/fast，ISCC 退出 0）；`innoextract -l` 36 文件；Qwen 13、web 9（app.css 165,206B / app.js 295,023B）、ffmpeg、sherpa、genai、VAD、WebView2Loader、exe；无 `_tmp`/`.pdb`/`.part`；解包后与 staging 逐文件 SHA-256 比对 MATCH |
| Windows 安装器 | 实际安装、快捷方式、卸载注册表、覆盖升级 | ❌ 未完成（环境阻塞） | 沙箱禁止 HKCU/Start Menu 写入并触发回滚；本次自动化尝试在 DSH 内 `Start-Process` 安装器挂起（未创建进程/日志），未能执行真实安装。安装脚本按 Inno 标准编写，**需在普通桌面会话完成一次人工安装/卸载验收**（`docs/ACCEPTANCE.md` A1–A5） |
| Android | Debug（skipQwen）与 Release（含 Qwen）构建 | ✅ | 最终 release **784,244,512 B（747.9 MiB）**；debug 100,001,731 B（skipQwen，x86_64+arm64）；Qwen 14 文件（719.7MiB）已进包 |
| Android | JVM 单元测试（cue、导出、ASS、Qwen 解析、HTTP 服务） | ✅ | **44/44 通过**（CueBuilder 13、QwenText 9、SubtitleExport 9、HttpServer 13）；修复了 error/416 路径依赖 Android org.json 的问题 |
| Android | APK 结构/签名/权限/ABI | ✅ | `apksigner verify`：CN=WeiweiSub，证书 SHA-256 `f1727361…`；aapt：`com.weiweisu.app` 1.0.0，minSdk 24，target 35；assets/web 9（app.css 165,206B / app.js 295,023B，最新）、assets/qwen 14、VAD、registry；**最终 release 仅 arm64-v8a**；sha256 `7cf73c0f…`（旧 830MB/5220e944 与 784,244,563/e2eb59bb 均已被取代） |
| Android | 模拟器/真机安装、WebView 渲染、ASR/Qwen/烧录 | ❌ 环境阻塞 | 模拟器 WHPX guest 始终 `offline`（API30/35、clean/wipe、headless/窗口、WHPX/TCG 均失败），无设备可用。**未取得任何 Android 运行时证据**；`docs/ANDROID.md` 已如实标注 |
| Qwen 质量 | 28 条评测集 | ⚠️ 14/28（14 处修正） | 标点 8/8；同音字 4/14；校验拦截改写；界面强制前后对照/可撤销；`docs/MODELS.md`、`tests/REPORT.md` |
| ASR 质量 | 44.5s 多句中文（SenseVoice） | ✅ 文本全对 | 数字/英文 ITN 正确；ASR 10.16s / 总 18.99s（RTF 0.23）；`docs/MODELS.md` |
| 安装包体积 | Windows / Android | ⚠️ 偏大（需求取舍） | Qwen 随包导致；ASR 模型全部应用内下载；见 §4 |

## 2. 关键命令与证据位置

```powershell
# Windows API 端到端（真实服务；需要先启动 exe --headless --port 38765 --dev ...）
python weiweiSub/tests/api_e2e.py --base http://127.0.0.1:38765 --media weiweiSub/tests/media/sample_zh.mp4
# → 33 passed, 0 failed（测试输出见 tests/out/win/）

# 模型下载/删除/重下
python weiweiSub/windows/scripts/model_download_test.py   # → evidence/model_download_summary.json 31/31

# 回归（speaker / storage / ffmpeg 版本 / 烧录 / 导出 / 权限）
python weiweiSub/windows/scripts/api_regression.py        # → evidence/regression_summary.json 29/29

# Android JVM 单元测试
cd weiweiSub/android
gradlew.bat :app:testDebugUnitTest -PskipQwen=true --offline   # → 44 tests, 0 failures

# APK 校验
apksigner verify --print-certs app-release.apk
aapt dump badging app-release.apk
```

证据目录：

- `weiweiSub/tests/out/win/`：E2E 转写/Qwen/烧录结果
- `weiweiSub/windows/dist/evidence/`：回归、模型下载、ASR/Qwen/烧录 JSON
- `weiweiSub/docs/screenshots/`：UI 截图、Windows 真实模式截图、烧录抽帧
- `weiweiSub/tests/REPORT.md`、`docs/MODELS.md`：识别与 Qwen 实验数据

## 3. 安装器与 WebView2 验证说明（重要）

### 3.1 WebView2

- WebView2 Runtime 159.0.4402.55 已安装；WebView2 SDK 1.0.4402.50 头文件 + 自研 loader 已随应用编译；`webview_hello.exe` 能创建窗口并拉起 `msedgewebview2.exe`。
- 但在 **DSH 沙箱** 内，`msedgewebview2.exe` 启动数秒后崩溃：Application Error，faulting module `msedge.dll`，异常 `0x80000003`（`msedge.dll+0x8dee1d6`）。使用 `--no-sandbox --disable-gpu`、独立 userDataFolder、官方 WebView2Loader.dll 均复现。
- 结论：这是测试环境对 Chromium 浏览器进程的限制（普通 Chrome 非 headless 同样被沙箱阻断；headless Chrome 可跑）。**应用代码路径在普通桌面会话应正常工作**，但本报告不把它记为“已通过视觉验收”。建议在交付验收时双击启动一次，确认标题栏/首页/导入对话框。

### 3.2 Inno 安装器

- 编译：Inno Setup 6.4.3，`ISCC.exe` 成功（lzma2/fast，最终 647,359,589 B，SHA-256 `366f387d…`）；`innoextract -l` 可列出 36 个文件（无 `_tmp`、无 `.pdb`/`.part`；Qwen 13 文件、web 9 文件、ffmpeg、sherpa、genai 均在）；解包后与 staging 逐文件 SHA-256 比对一致（Windows agent 证据）。
- 安装/卸载：沙箱拒绝 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall` 与 `%APPDATA%\Microsoft\Windows\Start Menu` 写入（error 5），会导致 Inno 回滚；本次自动化在 DSH 内二次尝试 `Start-Process` 安装器时命令挂起、未创建安装进程/日志（未取得真实安装证据）。**最终安装/卸载/快捷方式/覆盖升级需在普通桌面会话补验**；命令见 `docs/WINDOWS.md` 与 `docs/ACCEPTANCE.md` A1–A5。
- 安装器未签名（无商业证书）；SmartScreen 提示属预期。APK 同理由自签名证书签名。

## 4. 已知风险与限制（按严重度）

1. **Android 运行时未验证（高）**：ASR/Qwen/FFmpegKit/WebView/SAF/MediaStore 全部未在设备上执行。JVM 测试覆盖队列/导出/ASS/Qwen 解析、HTTP 基础；原生库加载与真实推理未验证。若真机出现问题，优先排查：GenAI AAR 与 ORT AAR 版本、sherpa 静态 AAR 的 JNI 符号、FFmpegKit 的 `subtitles` 滤镜字体。
2. **Windows WebView2/交互未视觉验收（中）**：环境阻塞；后端与界面真实模式均已分别验证。
3. **Qwen 0.8B 准确率有限（中）**：14/28；同音字召回不稳定；已用前后对照 + 校验/回退兜底，不声称全自动。
4. **安装包体积（中）**：Qwen 随包 → Windows 安装包约 0.8–0.9GB（压缩后约 0.6–0.7GB）、Android APK 约 0.8GB；ASR 模型不随包。
5. **字幕字体**：Windows 依赖系统字体（微软雅黑等）；Android 依赖 `/system/fonts` 与 libass 的 fontconfig。跨设备字形可能略有差异；已在 ASS 中设置字体与回退并做过 Windows 烧录抽帧验证，Android 未验证。
6. **长音频/噪声/多说话人**：仅验证 ~45s 清晰中文；无说话人分离/翻译/批量。
7. **未做代码签名/自动更新/崩溃上报**；无遥测，诊断日志写本地 `logs/app.log`。

## 4.1 v1.1 存储路径验证（Windows）

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| 后端专项 `windows/scripts/storage_test.py` | ✅ **214/214** | `windows/dist/evidence/storage_test.log`：默认值/自定义/locked、free/total/usage/suggested、3 个真实模型迁移（627,564,584 B）、导出/视频迁移计数、迁移后导出/烧录写入新目录、`/api/file`、9 类 400、真实转写中 409 busy、migrate=false 语义、恢复默认（含迁移）、模型合并冲突 `(2)`、重启持久化、env/CLI 锁定、8 GiB 警告、低空间下载/迁移/导出/烧录 409、headless pick-folder 501、不可写目录 500、未知模型 404 |
| 独立端到端 `tests/storage_e2e.py`（lead） | ✅ **45/45** | `windows/dist/evidence/storage_e2e_lead.log`（隔离 D: 数据目录；四目录切换 + 迁移 + 导出 + 重置 + 400 + pick-folder） |
| 旧回归 `api_regression.py` | ✅ 29/29 | `evidence/api_regression_v11.log`：speaker、导出、烧录、Qwen、window action 行为不变 |
| 低空间模拟 | ✅ | 测试钩子 `WEIWEISUB_TEST_FREE_BYTES` 封顶可用空间（只减不增）：0.3GB 时 4 条 warning、下载 409 `insufficient_space`（`neededBytes=507985191, freeBytes=314572800`，不创建任务）、迁移/导出/烧录 409、消息含「设置 → 存储与路径」指引；真实阈值默认 8 GiB |
| 存储 UI（演示模式） | ✅ | Settings 存储管理、C: 4.8GB 警告、推荐 D:\WeiweiSub、自绘选择位置/手动输入、确认迁移、迁移后横幅、模型中心 D: 路径与 428GB、下载空间不足弹窗；截图 `ui-settings-storage-*`、`_wip-space-*` 等 |
| 存储 UI（真实后端） | ✅ | `/_wip-real-settings.png`、`_wip-real-manual.png`、`_wip-real-confirm.png`、`_wip-real-success.png`（导出目录改为 D: 并迁移、badge 自定义、恢复默认、警告随剩余 C: 项更新）、`_wip-real-migrated-exports.png`；真实 API + localStorage 联动 |
| 原生文件夹选择器 | ⚠️ 未点击 | 沙箱内 WebView2 不可用，无法点击真实 `IFileOpenDialog`；headless 调 `/api/system/pick-folder` 返回 501，UI 自动回退到自绘「手动输入路径」并走同一迁移流程（真实模式已验证手动路径迁移）。需普通桌面点验一次原生选择器 |
| 真实 C:→D: 大文件迁移 | ⚠️ 间接验证 | 627MB 三模型迁移在 D:→D: 实际文件上通过；跨盘 copy+delete 走同一迁移函数（`MoveFileExW(..., MOVEFILE_COPY_ALLOWED)`），未在沙箱内做 C:→D: 的真实 GUI 迁移（避免占用 C:） |
| 安装器 v1.1 | 待填 | 见 §4.2（构建完成后回填） |

**残余风险（存储）**：原生文件夹选择器在真实桌面需点一次确认；若选择器因 COM/权限异常失败，UI 会退回手动输入（可用）。迁移失败为 best-effort（返回 500 + `migrated` 计数，设置不切换，部分文件可能已移动），极端失败需人工检查旧/新目录。`/api/file` 仅允许新 exportsDir；旧导出路径迁移后可由 UI 重映射最近导出；外部程序持有的旧路径会失效。D: 根目录在 DSH 沙箱内不可写，故真实浏览器里的「迁移到推荐位置」（`D:\WeiweiSub`）在沙箱内返回 400 `not_writable` 并正确显示；普通 Windows 桌面 D: 通常可写，若不可写可改用文件夹选择器/手动输入其他目录；后端对推荐位置不做自动降级。建议在真实桌面先点「更改位置」确认 D: 可写，再使用一键迁移。

### 4.2 v1.1.0 安装包

| 项目 | 值 |
| --- | --- |
| 架构/版本 | Windows x64，`WeiweiSub 1.1.0`（AppId 同 1.0 → 覆盖升级；`DisableDirPage=no`，安装目录可选；默认 `%LOCALAPPDATA%\Programs\WeiweiSub`） |
| 安装包 | `deliverables/WeiweiSub-Setup-1.1.0.exe`，**647,483,201 B（617.5 MiB）**，SHA-256 `fa38c36f4879e5d8d0d63a28a8508ea5c904a71140e63835c79b1900eb53d6ff` |
| 压缩 | `lzma2/fast` + `SolidCompression=no` + `LZMAUseSeparateProcess=yes`，TEMP/TMP 指向 D:，构建 143s |
| 语言 | 英文 + 简体中文向导（`app\langs\ChineseSimplified.isl` 随包） |
| Payload | `innoextract -l` **35 条目**；无 `_tmp`/`.pdb`/`.part`；含 `WeiweiSub.exe` 1,936,384 B、最新 web（app.css 197,479 B / app.js 372,092 B / demo.js 14,682 B / index 20,848 B + assets）、Qwen 13 文件、ffmpeg、sherpa、GenAI、ORT 1.32、VAD、registry、WebView2Loader、中文 isl |
| 与 staging 一致性 | 由 `build_installer.ps1` 自动校验 forbidden 条目；v1.1.0 的 `exe` 与 web 即最终构建（2026-12-19 07:04），未在沙箱内做完整安装（HKCU/Start Menu 被禁）；**需在普通桌面执行一次覆盖安装 + 启动 + 存储迁移验收** |
| 回退 | 旧 `windows/dist/WeiweiSub-Setup-1.0.0.exe`（617.4 MiB，sha `366f387d…`）保留；`deliverables/` 只交付 1.1.0 |

### 4.3 Android v1.0.1：修复与 Android 11 模拟器实测（2026-12-19）

**触发**：用户华为鸿蒙（卓易通）真机装 1.0.0 后首页 `FFmpeg unknown`，导入报
`服务器内部错误：导入媒体失败：com.arthenica.ffmpegkit.FFmpegKitConfig`。

**根因（与鸿蒙无关，Android 通用）**：
1. `ffmpeg-kit-full` AAR 不带 `smart-exception` → `FFmpegKitConfig` 静态初始化 `NoClassDefFoundError`（消息即该类名）；`version()` 吞异常返回 unknown，导入/探测再次触发失败。
2. 旧 FFmpegKit 6.0-2.LTS 原生库 4KB 页对齐（16KB 页设备有加载风险）。
3. 烧录命令写死 `libx264`，LGPL FFmpegKit 无此编码器。
4. Android 11 `Download` 集合拒绝 `application/x-subrip`/`text/vtt`，旧非主卷 URI 也失败 → SRT/VTT 导出 500。
5. sherpa 2.0.4 传 `app.assets` 会用 AssetManager 校验 filesDir 绝对路径 → VAD 报模型不存在、ASR 失败。
6. Qwen 原生 `applyChatTemplate` 在 GenAI 0.20 Android JNI 上 SIGABRT。

**修复**：补 `smart-exception-java/common 0.2.1`；FFmpegKit → 维护版 8.1.7（同 API，FFmpeg n8.1.2，16KB 对齐，含 libopenh264）；烧录 `libopenh264` + `mpeg4` 回退；导出主卷 URI + 文本统一 `text/plain`；sherpa 改 `Vad(null,cfg)`/`OfflineRecognizer(null,cfg)`；Qwen 改手写 ChatML（与 Windows 一致，含 `<think>` 预填）。

**模拟器实测**（CueFlow_API30，Android 11 x86_64，用户桌面双击 `android-dev/Open-WeiweiSub.cmd` 启动；debug 包，含 Qwen）：

| 项目 | 结果 |
| --- | --- |
| `/api/health` | `version=1.0.1`、`ffmpeg={available:true,version:"n8.1.2",error:null}`、`qwen.ready=true` |
| FFprobe 导入 | sample_zh.mp4 → 16,776 ms、1280×720、h264/aac（1.0.0 此处失败） |
| 波形/解码 | 200 peaks、16,832 ms |
| ASR（SenseVoice） | 3 段/3 条「开饭时间早上9点至下午5点。」；extract 233ms、VAD 1701ms、ASR 3274ms，总 15.6s |
| Qwen 校对 | 2/2 修正（“因该→应该”“得→的”+标点）；45.99 s；`batchFailures=0` |
| 导出 | srt/vtt/txt/ass/lrc 全部成功写入 `Download/WeiweiSub`（修复前 srt/vtt 失败） |
| 烧录 | `libopenh264` 1658 kbps；1280×720、16.8 s 视频 6.5 s 出片；`Movies/WeiweiSub/ws_emu_burn.mp4` 1,178,920 B；未回退 mpeg4 |
| UI 首页 | `docs/screenshots/android-v101-home-fixed.png` 显示 `FFmpeg n8.1.2`（不再 unknown） |
| UI 导入（SAF 全链路） | 导入音视频 → DocumentsUI → `ws_emu_burn.mp4` → 私有 media 复制 + FFprobe（16,832 ms、1280×720）→ 字幕工作台（波形/SenseVoice 就绪）；截图 `android-v101-imported.png` |
| UI 识别 | 开始识别 → VAD 3 段 → 3 条字幕 + 波形区间；截图 `android-v101-transcribed2.png` |
| UI AI 校对 | 3/3 changed（`开饭时间…`→`开饭时间为早上9点至下午5点。`），99.4 s；显示「待查看 · 发现 3 处可改进，尚未应用」；截图 `android-v101-ai-review.png` |

**证据**：`deliverables/android-1.0.1-test-log.txt`、`android-1.0.2-test-log.txt`；详细原因/复跑见 `docs/ANDROID.md §11`。

**v1.0.2（2026-12-19，用户真机反馈）**：1.0.1 把 SRT/VTT/ASS/LRC 的 MediaStore MIME 统一为 `text/plain` 以绕过 `Download` 限制，Android MediaProvider 的 `FileUtils.splitFileName()` 会按 MIME 强制补 `.txt` → 实际文件变成 `名字.srt.txt`（模拟器实测 `ws_emu_srt (2).srt.txt`、`.vtt.txt`、`.ass.txt`、`.lrc.txt`；TXT/MP4 正常）。1.0.2 修复：TXT 保持 `text/plain`，其余字幕用 `application/octet-stream`（保留文件名），并在插入后回读 MediaStore 实际 `DISPLAY_NAME` 作为 `publicPath`/`fileName`。模拟器实测 `fix_srt.srt`、`fix_vtt.vtt`、`fix_txt.txt`、`fix_ass.ass`、`fix_lrc.lrc` 全部正确；重名 `fix_srt (2).srt`、`fix_srt (3).srt`、`fix_vtt (2).vtt`、含空格/中文 `带 空格.srt` 均正确；release 1.0.2 786,549,860 B / SHA `d7e6fdd4…`，44/44 单测、APK 校验 PASS。旧 1.0.1 已导出的 `*.srt.txt` 不会自动改名，删除后重导即可。

**v1.0.3（2026-12-19，用户真机反馈 + 截图）**：模型中心被长来源 URL 撑宽（移动端 `1fr` 隐含 `min-width:auto`，`.view` 横向裁切），右侧「当前默认/设为默认」被裁切，删除用的垃圾桶图标被挤出屏幕——**不是没有删除功能，是溢出遮挡**。修复：网格 `minmax(0,1fr)`/`min-width:0`；来源改为 `.mc-meta-text` 真正省略号；名称/描述可换行；删除改为带文字「🗑 删除模型」按钮（移动端独占一行）；确认弹窗适配；图标改用 Windows 同款 `app-256.png` 生成 mipmap + 108dp 自适应前景 + `mipmap-anydpi-v26`，移除旧纯色条矢量图标。Android 11 模拟器实测：`#view` scrollWidth=clientWidth=383、document 393=视口 393、无溢出；删除按钮 x=103..185 可见；确认后 `POST /api/models/remove -> 200`、`files/models/` 仅剩 `silero_vad.onnx`、toast「已删除 SenseVoice Small，释放 228 MB」、卡片回到「下载模型」（截图 `android-v103-models-fixed.png`、`-deleted.png`、`android-v103-icon-appinfo.png`）；release 1.0.3 786,769,244 B / SHA `7f698cd1…`，versionCode 4，44/44 单测、APK 校验 PASS。

**v1.0.4（2026-12-20/21，用户真机反馈）**：
- 10-bit 原片（Pocket 4P：HEVC Main10 yuv420p10le 1080p 10.1Mbps 16.78s）在模拟器 WebView `rreadyState=4` 但 `videoWidth=0` 黑屏/塌陷；新增 `needsPreviewProxy` + `Previewer` + `/api/media/preview`：按需生成 1280 长边 H.264 8-bit 代理（AAC 直拷、去 DJI 数据轨、缓存、后台进度），原片仍用于 ASR/烧录；stage 改 padding-top 兼容旧 WebView（Chrome 83）并按视频宽高比。实测原片 vw=0 → 代理 H.264 Baseline yuv420p 1280×720 + AAC，工作台 vw=1280/720；代理生成约 1 分钟（4 核模拟器软解）；缓存命中秒开。
- 烧录提速：`h264_mediacodec` 硬件编码探测（真实 0.5s MP4；模拟器跳过；旧 `-f null` 误判已修）+ 超时回退；OpenH264 8 线程（5s 1080p 基准 23.38s→14.60s，约 1.6×）；AAC `-c:a copy`；显式 map 去数据轨；结果返回 `burnMs/encoder/encoderLabel/speedX` 并在完成卡片显示。FFmpegKit 硬件**解码**不可用（surface NULL）；Mate80 2 分钟实测需用户装 1.0.4 确认。
- 字幕 WYSIWYG：预览 ref 由 760 改为 1080（旧预览大 42%）；ASS 字号补偿 `1.45`（libass ≈0.69×CSS）；底框 BorderStyle=3 颜色改放 OutlineColour + Outline=0.14em + Shadow=0（旧版无底框/像透明）；预览去掉居中 `-webkit-text-stroke`，改 20 向 text-shadow 外描边；新增 `textOpacity`（默认 100%，50–100% 滑块）；色块 26 个 + 5 预设；实时滑块。实测 46px：预览 normalized 0.3544 vs 成片 0.3542；黑底 42：0.3231 vs 0.3234；描边预览 0.74px↔成片 4px；70% 文字半透、描边不透明；46→72 实时 8.48→13.27px。
- 图标：旧 full-bleed adaptive 被遮罩截断；新图标从 Windows `app-256.png` 提取波形 glyph，居中于 64dp 外接圆（<66dp 安全区）+ 108dp 渐变背景，legacy 44dp 卡片；App info 确认不截断。
- 打开目录：修 `directoryDocId` 任意路径误映射 Download；不再在 scoped storage mkdirs 公共目录；去掉无权限的 ExternalStorageProvider 预查询；直接目录 URI 失败/无 Activity → SAF 选择器（`EXTRA_INITIAL_URI` 定位输出目录）；错误信息带实际保存路径。实测直接 0.4s `mode=directory`→FilesActivity；`mode=picker`→PickActivity 定位 Movies/WeiweiSub。
- release 1.0.4：786,615,600 B / SHA `b50000dd…`，versionCode 5，50/50 单测（新增 StyleAssTest 6）、APK 校验 PASS；详见 `deliverables/android-1.0.4-test-log.txt` 与 `docs/ANDROID.md §11.6`。Windows 1.1.0 安装包未重建；Windows 源码已同步样式参数。

**仍未验证 / 注意**：真机鸿蒙/卓易通 arm64 复测；SAF 选择器真实点击、真实录音、分享/打开、真机下载；`libmat.so`（GenAI 0.20）仍 4KB 对齐 → 16KB 页设备上 Qwen 可能失败（FFmpeg/ASR 不受影响）；release 仅 arm64，模拟器用 debug 包；模拟器 2GB 内存下 Qwen 2 条约 46s。

## 5. 通过标准对照

- 用户要求的功能：转写为 SRT 等格式 ✅（Windows 实测，Android 实现+单测）；FFmpeg 字幕烧录 ✅（Windows 实测抽帧；Android 实现）；字幕调整页 ✅（UI 实测 + API 保存）；TXT 纯文本导出 ✅；多模型可选 + 主模型 ✅；Qwen 纠错 ✅；深色无原生控件 UI ✅（演示/真实模式截图）；Windows 安装包（非绿色）✅编译/待桌面会话安装确认；Android APK ✅构建/签名/待真机执行；安装包最小化 + 应用内下载 ✅（ASR 模型不随包；Qwen 按需随包）。

未达标/待确认项均在上文显式列出，未以“已通过”掩盖。

**Windows v1.1.1（2026-12-21）**：用户反馈删除模型/导出失败、管理员运行才正常。本机确认 `D:\WeiweiSub\{models,recordings,exports,videos}` ACL 为 `SYSTEM:F / Administrators:F / Users:(RX,W)`（缺 DELETE），`D:\` 根为 Users:RX；非注册表问题。修复：安装器 `[Dirs]` 授予默认数据目录 Users Modify + post-install 一次 UAC 运行 `--repair-permissions`；应用 `canWriteDeleteDir`（`GENERIC_WRITE|DELETE`+`DELETE_ON_CLOSE`）、`icacls /grant <user>:(OI)(CI)M /T` 自愈、GUI 启动一次 UAC；`Fix-Permissions.cmd`。同时合入 Android 1.0.4 的样式修复：共享 web（1080p 基准、20 向 text-shadow、底框、textOpacity、26 色块）、`burn.cpp`（textOpacity、BorderStyle=3+OutlineColour、字号 ×1.45）；版本 1.1.0→1.1.1。实测：`--version`/health 1.1.1；12s 1080p 3 条 14.2–14.3s；默认 46/黑底 42/70% 抽帧正常；安装包 647,492,044 B（617.5 MiB） / SHA `2f009f22687e71d58634d36aa05c7de0a15aae7ca3d6c7983c0e4b1e72947dc1`，innoextract 含 `Fix-Permissions.cmd`。权限修复的 D:\ 普通用户路径因 DSH 工具会话为 Low 完整性无法在此复验，需安装 1.1.1 允许 UAC 后确认删除模型/覆盖导出。

**Windows v1.1.2（2026-12-25，Release v1.1.3）**：修复用户实测的两个 Windows 1.1.1 问题。① 预览 404：共享前端无条件调用 `/api/media/preview`，Windows 后端缺该接口（实测 1.1.1 返回 404）；新增接口：H.264 直放、10-bit/HEVC 生成 720p H.264 代理（16.78s 原片 7.7s，2,806,636 B，H.264 1280×720 + AAC；缓存；/media 200/206）。② UAC 无效：ACL 仍为 Users:(RX,W)，日志 helper 4 次 `acl repair: OK` 无 grant；根因是提权自测永远通过→跳过授权；改为强制授权 target+Users、ACE 级校验（忽略 Administrators/SYSTEM、递归 DELETE）、`--target-user`、管理员运行也自动修复、`--check-permissions`。**本机最终验收**：安装 1.1.2 并允许 UAC → `force-grant`/`FIXED`（8/3/8/3）；ACL `Users:(OI)(CI)(M)` + `tangliming:(OI)(CI)(M)`；`WEIWEI_CHECK OK`；用户确认普通运行删除模型/保存导出正常、预览错误消失。安装包 647,503,461 B / SHA `1a6cd3c1…`。

