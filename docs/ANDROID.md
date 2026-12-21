# WeiweiSub Android 客户端（Kotlin / WebView + 本机 HTTP + 原生引擎）

> 范围：`weiweiSub/android/**`、`docs/ANDROID.md`、`deliverables/WeiweiSub-1.0.3.apk`。
> 共享界面来自 `weiweiSub/web/`（构建时打包），模型清单来自 `tools/model_registry.json`，Qwen 模型来自 `_models/qwen/cpu/`，原生 AAR 来自 `_third/android/`。
> 接口契约以 `docs/API.md` 为准，本文只描述 Android 端实现与验证情况。
>
> **v1.0.1（2026-12-19）修复并在 Android 11 模拟器上实测**：FFmpegKit 缺 `smart-exception` 导致 `FFmpegKitConfig` 初始化失败（首页 `FFmpeg unknown`、导入媒体报 `com.arthenica.ffmpegkit.FFmpegKitConfig`）→ 已补 JAR 并升级到维护版 FFmpegKit 8.1.7（16KB 页对齐、FFmpeg n8.1.2、libopenh264）；同时修复 Android 烧录 `libx264` 不存在、Android 11 MediaStore 导出 SRT/VTT 失败、sherpa-onnx 把文件模型当 assets 校验（VAD/ASR 无法加载）、Qwen `applyChatTemplate` 原生崩溃。详见 §11。
>
> **v1.0.2（2026-12-19）修复导出文件名被追加 `.txt`**：1.0.1 为绕过 Android 11 `Download` 限制，把 SRT/VTT/ASS/LRC 的 MediaStore MIME 统一成 `text/plain`，MediaProvider 的 `FileUtils.splitFileName()` 会按 MIME 强制补 `.txt`，实际导出成 `名字.srt.txt`（用户真机反馈）。1.0.2 改为：TXT 仍 `text/plain`，其余字幕用 `application/octet-stream`（无扩展名映射，保留原文件名），并回读 MediaStore 实际 `DISPLAY_NAME` 作为结果路径/文件名。详见 §11.4。
>
> **v1.0.4（2026-12-20/21）10-bit 原片兼容预览、烧录加速、字幕 WYSIWYG、图标安全区与打开目录**：OPPO K3 上 Pocket 4P 10-bit HEVC 原片 WebView videoWidth=0 黑屏 → 新增按需 H.264 720p 预览代理（原片仍用于 ASR/烧录，生成进度可见、可缓存）；烧录优先硬件 H.264 编码、OpenH264 8 线程、AAC 直拷、超时回退、真实耗时显示；字幕预览与成片统一 1080p 基准 + libass 字号补偿 1.45 + 底框/外描边/文字不透明度/26 色块；图标改为 66dp 安全区内纯波形 glyph（不再被遮罩截断）；打开目录修复路径映射、scoped storage、补 SAF 选择器兜底。详见 §11.6。
>
> **v1.0.3（2026-12-19）模型中心溢出/删除模型/图标**：用户真机模型中心卡片被长来源 URL 撑宽，右侧「当前默认/设为默认」被裁切，垃圾桶删除图标被挤出屏幕；已修移动端网格/卡片 min-width、URL 省略号，删除改为带文字的「删除模型」按钮并完整实测删除流程；Android 图标改用 Windows 同款 `app-256.png` 生成的 mipmap + 自适应图标。详见 §11.5。

## 0. 状态摘要（先说实话）

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 工程可构建（debug / release） | ✅ | `assembleDebug`（无 Qwen 壳包）与 `assembleRelease`（含 Qwen）均构建成功；release 已签名（v2，`apksigner verify` 通过） |
| APK 结构（web / registry / VAD / Qwen / 4 套 native / ABI） | ✅ | `WeiweiSub-1.0.2.apk` 786,549,860 B / SHA-256 `d7e6fdd4…`，arm64-v8a only，versionCode 3；用 `unzip`、`aapt dump badging`、`apksigner verify` 校验（`android-release.txt`）；旧 1.0.2 保留回退 |
| JVM 单元测试（cue 切分/对齐/合并、字幕导出、ASS、Qwen 解析校验、HTTP 服务） | ✅ | 44 个测试全绿（0 失败）：`:app:testDebugUnitTest`，见 §8.1 |
| 模拟器 / 真机运行、截图、logcat | ✅ 模拟器实测（2026-12-19，v1.0.1） | 按用户桌面启动 `android-dev/Open-WeiweiSub.cmd`（`CueFlow_API30`，Android 11 x86_64）实测；**真机鸿蒙/卓易通待复测**。详见 §11 |
| Qwen 在设备上的加载与推理 | ✅ 模拟器实测（debug+Qwen） | 2 条字幕均正确修正（标点/错字），45.99 s，`batchFailures=0`；修复了 `applyChatTemplate` 原生崩溃（改手写 ChatML）；真机 arm64 性能待测 |
| ASR 在设备上的识别 | ✅ 模拟器实测 | SenseVoice 3 段、3 条字幕（15.6 s：extract 233ms / VAD 1701ms / ASR 3274ms）；VAD 改文件构造后正常 |
| 字幕烧录出片 | ✅ 模拟器实测 | `libopenh264` 1280×720、16.8 s 视频 6.5 s 出片；libass/fontconfig 正常；MediaStore 写入 `Movies/WeiweiSub` |

> 本文件把“已验证”和“仅实现/静态核对”分开写。任何未执行路径都在 §9 明确列出，不当作已通过。
>
> **v1.0.1（2026-12-19）**：已在 Android 11 x86_64 模拟器实测 FFmpeg/ASR/Qwen/五种导出/烧录/MediaStore（§11），修复了 1.0.0 的 6 个运行时问题；真机鸿蒙、SAF、录音、分享/打开仍待真机点验。

## 1. 产物

| 产物 | 路径 | 大小 / 说明 |
| --- | --- | --- |
| 发布 APK（arm64-v8a，含 Qwen + web） | `deliverables/WeiweiSub-1.0.2.apk` | **786,549,860 B（750.1 MiB）**，SHA-256 `d7e6fdd4f41933edb270e869f96fca3823be7293b6af92818876166e6aab3f9c`；v1.0.2，versionCode 3；含 FFmpegKit 8.1.7 + smart-exception + 1.0.1 全部修复 + 导出文件名修复；旧 `WeiweiSub-1.0.1.apk` 保留供回退（1.0.0 因 FFmpeg 运行时报错不再保留） |
| 构建输出（release） | `android/app/build/outputs/apk/release/app-release.apk` | 同一文件（`build.ps1` 复制到 deliverables） |
| 调试 APK（arm64-v8a + x86_64，无 Qwen 壳包） | `android/app/build/outputs/apk/debug/app-debug.apk` | 约 100 MB；`-PskipQwen=true`；用于快速 FFmpeg/ASR/导出/烧录 API 测试；`/api/health` 如实报告 `qwen.bundled=false` |
| 调试 APK（含 Qwen，模拟器端到端） | `gradle :app:assembleDebug`（不带 `-PskipQwen`） | 约 805 MB；本次模拟器实测 Qwen/ASR/FFmpeg/烧录用；x86_64 + arm64；`/api/health` 报告 `qwen.ready=true` |
| 验证报告 | `deliverables/android-release.txt` | `scripts/verify_apk.py` 输出：资产清单、ABI、`aapt badging`、`apksigner`、测试汇总、哈希 |

> 说明：首轮 release 因 `defaultConfig.ndk.abiFilters` 与 buildType 的 `+=` 叠加，曾同时打入 x86_64（830,533,359 B）。已把 ABI 过滤只放在 buildTypes（release=arm64-v8a，debug=arm64-v8a+x86_64）并重新出包；当前交付为 **arm64-v8a only**。

## 2. 工具链与构建

复用工作区 `android-dev/`：JDK 21、Gradle 8.9、Android SDK（platform 35 / build-tools 34.0.0 + 35.0.0）、共享 Gradle 缓存、`scrcpy/adb`。
工程：Kotlin 2.0.21、AGP 8.7.3、`compileSdk = 35`、`minSdk = 24`、`targetSdk = 35`、`versionCode = 3`、`versionName = 1.0.2`。不使用 Compose/AppCompat（减少依赖与构建风险）；仅 `core-ktx`、`activity-ktx` 及为离线缓存固定的 lifecycle 2.8.7 / coroutines 1.9.0 / collection 1.4.4。

### 2.1 一键脚本

```powershell
cd weiweiSub\android
# 快速壳包（不打包 Qwen，约 100 MB）
powershell -ExecutionPolicy Bypass -File .\scripts\build.ps1 -Variant Debug -SkipQwen -Offline
# 正式发布包（含 Qwen + 当前 web + registry；约 0.9 GB）
powershell -ExecutionPolicy Bypass -File .\scripts\build.ps1 -Variant Release -Offline
# 构建并安装到已连接设备/模拟器（可加 -Port 38766 固定调试端口）
powershell -ExecutionPolicy Bypass -File .\scripts\build.ps1 -Variant Debug -Install -Port 38766
```

> 本机 PowerShell 执行策略禁止直接 `.\scripts\build.ps1`；请用 `powershell -ExecutionPolicy Bypass -File ...`，或按 §2.2 直接调用 Gradle。`-Offline` 依赖共享 Gradle 缓存（本工作区已验证可离线构建）；换机器时去掉 `-Offline`。

### 2.2 直接 Gradle（等价）

```powershell
$dev = 'D:\Documents\deepseek-harness\default-workspace\android-dev'
$env:JAVA_HOME="$dev\jdk-21"; $env:ANDROID_HOME="$dev\sdk"; $env:ANDROID_SDK_ROOT="$dev\sdk"
$env:ANDROID_USER_HOME="$dev\android-home"; $env:ANDROID_AVD_HOME="$dev\avd"
$env:GRADLE_USER_HOME="$dev\gradle-home"; $env:TEMP="$dev\tmp"; $env:TMP="$dev\tmp"
$env:PATH="$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"
cd weiweiSub\android
& "$dev\gradle-8.9\bin\gradle.bat" :app:assembleRelease --offline --console=plain
& "$dev\gradle-8.9\bin\gradle.bat" :app:testDebugUnitTest -PskipQwen=true --offline --console=plain
```

`-PskipQwen=true` 只用于开发壳包；**正式包不得带该参数**（`scripts/build.ps1 -Variant Release` 不带；`syncQwenAssets` 会打印 `Qwen assets <- ...` 并把 `assets/qwen/` 打进 APK）。

### 2.3 构建时资源装配（`app/build.gradle.kts`）

| Task | 来源 | 目标（APK assets） | 备注 |
| --- | --- | --- | --- |
| `syncWebAssets` | `weiweiSub/web/`（不存在时用 `src/main/assets/fallback_web/`） | `assets/web/` | 每次构建重新复制（当前 web 9 个文件：`index.html`、`app.css`、`app.js`、`demo.js`、`assets/*`） |
| `syncModelRegistry` | `weiweiSub/tools/model_registry.json` | `assets/model_registry.json` | 模型下载 URL / 大小 / SHA-256 的唯一来源 |
| `syncQwenAssets` | `weiweiSub/_models/qwen/cpu/` | `assets/qwen/` + `qwen_manifest.json` | 13 个文件（754,680,410 B）；增量复制；`-PskipQwen=true` 时清空不打包 |
| 静态 | `app/src/main/assets/models/silero_vad.onnx` | `assets/models/silero_vad.onnx` | 2,243,022 B，SHA-256 `a4a068cd…5808`，随包内置；首次启动复制到 `filesDir/models/` |

`androidResources.noCompress += ["onnx", "data", "bin"]`：Qwen 权重不压缩存储，安装/解压快；`packaging.jniLibs.useLegacyPackaging = true`：native 库安装时解压到 `nativeLibraryDir`（FFmpegKit / sherpa / ORT 的 `dlopen` 依赖真实文件）。`pickFirsts` 合并重复的 `libc++_shared.so` 与 `libonnxruntime.so`。

### 2.4 签名

- Keystore：`android/keys/weiweisu-release.jks`（自签，RSA 2048，10,000 天，`CN=WeiweiSub`），密码在 `android/keystore.properties`（本地交付配置，勿公开）。
- `signingConfigs.release` 开启 V1+V2 签名；`apksigner verify --print-certs` 结果见 §8.2。
- 注意：工作区另有 `android-dev/keys/cueflow-release.jks`（CueFlow 用），本应用**不复用** CueFlow 密钥。

## 3. 架构

```
┌──────────────────────────── MainActivity (单 Activity，全屏沉浸式) ────────────────────────────┐
│  WebView  ←  http://127.0.0.1:<随机端口>/  ←  assets/web/（共享 UI，构建时复制）                  │
│  无原生控件 UI；隐藏系统栏；处理刘海/IME insets；返回键 = WebView 历史或退出                         │
│  ActivityBridge：SAF 选择器 / 录音与存储权限 / 系统 Intent（打开、分享）                            │
└───────────────────────────────────────┬────────────────────────────────────────────────────────┘
                                        │ HTTP/1.1 + JSON（127.0.0.1，仅回环，16 线程）
┌───────────────────────────────────────▼────────────────────────────────────────────────────────┐
│ AppRouter → StaticFiles | /media (Range) | Api（docs/API.md 全部端点）                             │
│ AppCore：JobManager · ModelManager · Outputs · Recorder · Transcriber · Burner · QwenEngine        │
└───────┬───────────────────┬────────────────────┬─────────────────────┬──────────────────────────┘
        │ FFmpegKit          │ sherpa-onnx 2.0.4  │ ORT GenAI 0.20.0     │ Android 平台
        ▼                    ▼                    ▼                     ▼
  ffmpeg-kit-full      libsherpa-onnx-jni.so  libonnxruntime-genai.so  MediaStore / FileProvider
  (libass/fontconfig)  (静态链接 ORT)          + libonnxruntime.so 1.32  DocumentsContract / AudioRecord
```

### 3.1 目录与源码地图（`android/app/src/main/java/com/weiweisu/app/`）

| 文件 | 职责 |
| --- | --- |
| `WeiweiApp.kt` / `AppCore.kt` | Application 级单例：目录、各管理器、VAD 解压、HTTP 服务启动/关闭、SAF URI 导入、Intent 导入、project 持久化 |
| `MainActivity.kt` | 单 Activity：沉浸式窗口、WebView 配置、`ActivityBridge`（OpenDocument/权限/Intent）、返回键、incoming intent、insets |
| `HttpServer.kt` / `Http.kt` | 回环 HTTP/1.1：请求解析（GET/HEAD/POST/OPTIONS、Content-Length、chunked 请求体、上限 64 MB）、响应、Range（单段）、MIME、JSON 构建器 |
| `Api.kt` | `StaticFiles`（assets 静态资源 + 注入 `__WEIWEI_BOOT__`）、`AppRouter`（`/media`、`/api/*`）、`Api`（全部端点）、健康/模型/任务/媒体/录音/转写/纠错/烧录/导出/文件/系统/project |
| `JobManager.kt` | 任务对象与状态机（queued/running/done/error/cancelled）、进度/阶段/消息、取消钩子、最近 20 个任务 |
| `Models.kt` | `ModelCatalog`（registry 加载 + 内置兜底）、`ModelManager`（状态、下载/续传/校验/取消/删除、进度） |
| `MediaOps.kt` | `Waveform`（FFmpeg 解码 f32le → 峰值）、`Recorder`（AudioRecord 16k 单声道 WAV） |
| `Ffmpeg.kt` | FFmpegKit 封装：版本、字体目录注册、异步任务+统计+取消、FFprobe 媒体信息（`MediaInfo`） |
| `CueBuilder.kt` | 文本→字幕条：切句/切分/硬切、token 时间戳 LCS 对齐或按比例、短条合并、长条切分、阅读速度/最小时长、单调不重叠 |
| `Subtitle.kt` | `StyleSpec`、`Cue`、`Ass`（ASS 生成/字体映射/播放分辨率缩放/转义）、`Exporter`（SRT/VTT/ASS/TXT/LRC） |
| `Transcriber.kt` | 转写管线：FFmpeg 抽 16k f32 → Silero VAD → 三模型离线识别 → CueBuilder |
| `QwenText.kt` | Qwen 提示词（8 few-shot + c1..cN）、JSON 提取/归一化、数字/英文/内容/长度/相似度校验、逐条解析、回退文案 |
| `QwenEngine.kt` | Qwen 模型资产解压与校验、GenAI `Model/Tokenizer/Generator` 加载与生成、批处理→逐条回退→原文、结果拼装 |
| `Burner.kt` | 烧录：ASS 写入 → FFmpeg libx264+libass → 进度 → 写 Movies/WeiweiSub → 结果 |
| `Outputs.kt` | MediaStore 导出/烧录落盘、重名 `(2)`、路径→URI 注册表、`/api/file` 读取、打开/分享 Intent、目录打开（DocumentsContract） |

资源：`AndroidManifest.xml`、`res/values/{strings,colors,themes}.xml`、`res/xml/{file_paths,network_security_config}.xml`、矢量启动图标 `res/drawable/ic_launcher_foreground.xml` + `mipmap-anydpi*/ic_launcher.xml`、`assets/fallback_web/index.html`（web 资源缺失时的深色状态页）。

### 3.2 运行时目录（`filesDir`）

```
filesDir/
  media/        media_<id>.<ext>（SAF 导入副本）、rec_<id>.wav（录音）
  models/       silero_vad.onnx；<modelId>/（sensevoice、paraformer、whisper-base，按需下载）
  qwen/         首次使用时从 assets/qwen 解压的 13 个文件 + .ready 标记
  exports/      导出文本的私有副本（/api/file 可读）
  work/         转写/烧录/波形的临时文件（任务结束清理）
```
公开输出：`Download/WeiweiSub/`（导出）、`Movies/WeiweiSub/`（烧录），经 MediaStore 写入（API 29+）或直接写公共目录（API < 29，需 `WRITE_EXTERNAL_STORAGE` 运行时授权）。

## 4. 依赖栈（全部 vendored 到 `app/libs/`，不走网络仓库解析）

| AAR / JAR | 版本 | 内容 / ABI | 用途 |
| --- | --- | --- | --- |
| `ffmpeg-kit-full-6.0-2.LTS.aar` | 6.0-2.LTS | `libffmpegkit*.so`、`libavcodec/avformat/avfilter/avutil/swscale/swresample`、`libc++_shared.so`；含 libass、fontconfig、freetype、harfbuzz（arm64-v8a / armeabi-v7a / x86 / x86_64） | 抽音频、波形、烧录（libx264 + ass 滤镜）、FFprobe 信息；`FFmpegKitConfig.setFontDirectory(context, "/system/fonts", {})` 注册系统字体 |
| `sherpa-onnx-static-link-onnxruntime-2.0.4.aar` | 2.0.4 | 仅 `libsherpa-onnx-jni.so`（arm64-v8a 26.5 MB、x86_64 29.8 MB 等），**静态链接 ORT**；`classes.jar` 含 `com.k2fsa.sherpa.onnx.*` | Silero VAD（`Vad`）+ 离线识别（`OfflineRecognizer`：SenseVoice/Paraformer/Whisper） |
| `onnxruntime-android-1.32.0.aar` | 1.32.0 | `libonnxruntime.so`（arm64 36.3 MB、x86_64 45.0 MB）+ `libonnxruntime4j_jni.so` + `ai.onnxruntime.*` | GenAI 0.20.0 依赖的 ORT 1.32 运行时（避免与 sherpa 1.13.2 自带的旧 `libonnxruntime.so` 冲突） |
| `onnxruntime-genai-android-0.20.0.aar` | 0.20.0 | `libonnxruntime-genai.so`、`libonnxruntime-genai-jni.so`、`libmat.so`；`ai.onnxruntime.genai.*`（`Model/Tokenizer/Generator/GeneratorParams/Sequences/TokenizerStream`） | Qwen3.5-0.8B 本地校对（legacy `Generator` 路径；AAR 的 `Engine` 不支持 `qwen3_5`） |
| `androidx.core:core-ktx` / `androidx.activity:activity-ktx` | 1.15.0 / 1.10.0 | — | FileProvider、WindowInsets/WindowCompat、ActivityResult（OpenDocument/RequestPermission） |
| `junit:junit` | 4.13.2 | test only | JVM 单元测试 |

**为什么选 sherpa 2.0.4 静态链接版**：`onnxruntime-genai` 需要 ORT 1.32（`libonnxruntime.so`）；CueFlow 的 sherpa 1.13.2 自带旧版 `libonnxruntime.so`（同名 so 先加载者生效会冲突）。静态链接版把 ORT 编进 `libsherpa-onnx-jni.so`，只保留一份 1.32 的 `libonnxruntime.so` 给 GenAI，互不干扰。`android-ai` 的验证结论（`_third/android/sherpa/`、`genai/`、`ort/`）与此一致。

**ABI**：`release` 只含 `arm64-v8a`；`debug` 含 `arm64-v8a + x86_64`（模拟器）。`abiFilters` 在 `buildTypes` 中设置。

**合并冲突**：FFmpegKit 自带 `libc++_shared.so`；`packaging.jniLibs.pickFirsts` 对 `libc++_shared.so`、`libonnxruntime.so` 去重。`useLegacyPackaging=true` 使 4 套 `.so` 在安装时解压到 `nativeLibraryDir`。

## 5. Web UI 集成

- 构建时 `web/` → `assets/web/`；`StaticFiles` 从 APK assets 读取，`/` → `web/index.html`；无扩展名路径回退 `index.html`。
- **启动注入**：服务端在 `index.html` 的 `<head>` 后插入
  `<script>window.__WEIWEI_BOOT__={platform:'android',version:'1.0.0',host:'android'}</script>`。
  web 的 `applyHostHints()` 会加 `body.is-host` 与 `html[data-platform=android]`；`boot()` 进一步根据 `health.platform`（Android 返回 `"android"`）或 `__WEIWEI_BOOT__.platform` 给 `<body>` 加 `platform-android`，从而启用移动端壳：隐藏 `.titlebar`/`.sidebar`/`.win-controls`，显示 `.mobile-bar` 与底部 `.tabbar`（平板/横屏也保持移动端壳）。不定义 `__weiwei.win`，窗口控制按钮在 Android 被 CSS 隐藏；`/api/window/action` 返回 `{ok:true}` 兜底。
- web 资源缺失（例如只打包了壳）时回退到 `assets/fallback_web/index.html`：深色状态页，轮询 `/api/health` 并展示服务地址、版本、ASR/Qwen/FFmpeg 能力与模型目录——仅开发兜底，正式包包含完整 web（当前 9 个文件）。
- WebView 设置：JS、DOM Storage、`mediaPlaybackRequiresUserGesture=false`（媒体预览/录音回放）、`allowFileAccess=false`、`allowContentAccess=false`、`mixedContentMode=COMPATIBILITY`（页面本身是 `http://127.0.0.1`，无混合内容）、`useWideViewPort/loadWithOverviewMode`、禁用缩放与多窗口、UA 追加 ` WeiweiSubAndroid/1.0`；debug 开启 `WebView.setWebContentsDebuggingEnabled(true)`；console 日志转发到 logcat tag `WeiweiSub/Console`。
- 导航：仅允许 `http://127.0.0.1:<port>/` 在 WebView 内；其他 http(s) 链接交给系统浏览器；`onReceivedError` 记录日志。
- 返回键：`OnBackPressedDispatcher` → `webView.canGoBack()` 则 `goBack()`，否则 `finish()`（web 用 hash 路由，历史可回退）。
- 沉浸式：`WindowCompat.setDecorFitsSystemWindows(false)`、透明状态/导航栏、`LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES`、`WindowInsetsControllerCompat.hide(systemBars)` + `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`（焦点恢复/onResume 重新隐藏）；根布局仅按 `displayCutout`（左右上）和 `ime`（下）加 padding，系统栏隐藏时不额外留白；`windowSoftInputMode=adjustResize`。
- incoming intent：`ACTION_VIEW`（`video/*`、`audio/*`）与 `ACTION_SEND`（`video/*`、`audio/*`）→ 后台复制到 `filesDir/media/` → 页面就绪后 `evaluateJavascript` 调用 `window.__weiwei.importMedia(media)`（若 web 提供）并 `dispatchEvent(new CustomEvent('weiweisu:import',{detail:media}))`。**当前 web 版本没有这个钩子**，因此“从文件管理器打开”只会导入到媒体目录，UI 尚不会自动建立项目（见 §9）。

## 6. API 覆盖（对照 `docs/API.md`）

全部端点均在 `Api.kt` 实现；响应统一 `application/json; charset=utf-8`、`{ok:false,error,code}`；任务异步轮询；`/media` 单独二进制流。

| 端点 | 实现要点 | 验证 |
| --- | --- | --- |
| `GET /api/health` | app/version/platform=android/capabilities(asr,qwen,ffmpeg,record,share=true)/ffmpeg{available,version}/qwen{ready,bundled,sizeBytes,extracted}/paths{dataDir,modelsDir,mediaDir,exportsDir=公共 Download/WeiweiSub,videosDir=公共 Movies/WeiweiSub}/defaultModelId/android{port,sdkInt,abis,buildType}；`qwen.ready = 已解压 || 随包可用` | 代码审查 + JVM HTTP 测试（框架层） |
| `GET /api/models` | registry 顺序；每项 `{id,name,subtitle,description,languages,tags,sizeBytes,downloaded,state,progress,default,source}`（`state`：ready/missing/downloading/verifying/error）；`qwen`；`storage{modelsBytes,freeBytes}`；下载中进度取 job.progress | 同上 |
| `POST /api/models/download` | `{id}`；未知 404；已就绪返回已完成 job；下载中幂等返回当前 job；`{ok:true,jobId}` | 同上 |
| `POST /api/models/cancel` | 置取消标志 + 断开 HTTP 连接；保留 `.part` 供续传；状态回 missing；`{ok:true}` | 同上 |
| `POST /api/models/remove` | 取消任务、删 `filesDir/models/<id>`；`{ok:true}` | 同上 |
| `GET /api/job?id=` | 任务对象 `{id,type,state,stage,progress,message,error,result,modelId,createdAt,updatedAt}`；不存在 404 `job_not_found` | 同上 |
| `GET /api/jobs` | 最近 20 个 `{ok:true,jobs:[...]}` | 同上 |
| `POST /api/job/cancel` | 触发 `cancelHook`（FFmpegKit cancel / 下载断开）；worker 在检查点结束为 `cancelled` | 同上 |
| `POST /api/media/pick` | `ActivityBridge.pickMediaUri` → `ACTION_OPEN_DOCUMENT`（`audio/*`+`video/*`，`kind` 可限定 audio/video/image），阻塞等待（超时 10 分钟）；取消返回 HTTP 200 `{ok:false,cancelled:true}`（web `rawFetch` 识别 `cancelled`）；成功：复制到 `filesDir/media/media_<id>.<ext>`、FFprobe 探测、`name` 保留原显示名、`path` 为副本 | 未在设备执行 |
| `POST /api/media/inspect` | FFprobeKit `MediaInformation` → duration/width/height/hasVideo/hasAudio/codec；允许路径限媒体根（见 §7）；不存在 404 | 未在设备执行 |
| `POST /api/media/waveform` | FFmpeg 解码 16k 单声道 f32le；`buckets` 32..2000；每桶取 max|sample| 后按全局峰值归一化到 0..1；`{ok:true,peaks,durationMs}` | 未在设备执行 |
| `POST /api/record/start` | 先经 Activity 申请 `RECORD_AUDIO`（拒绝 → 403 `permission_denied`）；AudioRecord 16k/mono/16bit → `filesDir/media/rec_<id>.wav` | 未在设备执行 |
| `POST /api/record/stop` | 非录音中 → 409；停止、补 WAV 头（时长/大小）、FFprobe；返回 `media`（显示名 `录音_YYYYMMDD_HHMMSS.wav`）；`hasVideo=false,hasAudio=true,kind=audio` | 未在设备执行 |
| `GET /media?path=` | 仅 GET/HEAD；路径限 `filesDir`、`cacheDir`、`externalFilesDir(s)`、公共 `Movies/WeiweiSub`、`Download/WeiweiSub`；支持 `Range: bytes=a-b` / `a-` / `-n`；200/206/416；`Accept-Ranges`、`Content-Range`、`Content-Length`；405 非 GET；`Connection: close` | ✅ JVM 实测（`HttpServerTest`：200/206/416、suffix、open-ended、HEAD、24 并发） |
| `POST /api/transcribe` | 校验 path 存在、模型存在且已下载（缺失 → 400 `model_missing`）；`modelId` 默认 registry default；`language` 默认 auto；`maxChars` 8..40 默认 18；建 `tr_` 任务；阶段 extract→vad→asr→merge→done；取消检查点；`result{cues,language,modelId,durationMs,stats{+extractMs,vadMs,asrMs},config}` | 管线逻辑 JVM 单测；端到端未执行 |
| `POST /api/llm/correct` | `isReady()` 否 → 503 `{ok:false,error:"Qwen 纠错模型不可用"}`；建 `llm_` 任务；prepare（解压 0–12%）→correct→done；`result{corrections:[{id,before,after,changed}],changedCount,level,elapsedMs,batchFailures,lineFallbacks}` | 提示词/校验/解析 JVM 单测；设备推理未执行 |
| `POST /api/burn` | 校验 media 存在、含视频轨（否则 400 `仅支持含视频轨的文件`）、cues 非空；API<29 申请存储权限；建 `burn_` 任务；阶段 prepare→burn→done；`result{outputPath,fileName,sizeBytes,shareUri,localPath,durationMs,width,height}` | ASS/导出 JVM 单测；FFmpeg 执行未验证 |
| `POST /api/export` | 校验格式（srt/vtt/ass/txt/lrc，否则 400）；**同步**生成并写入 MediaStore（API29+）或公共目录（<29）+ 私有副本，立即返回 `{ok:true,jobId}`，job 已完成（state=done, progress=1）；`result{outputPath,fileName,sizeBytes,shareUri,localPath}`；写失败 → 500 + job error | 导出格式 JVM 单测；MediaStore 未验证 |
| `GET /api/file?path=` | 仅允许：`filesDir/exports/` 下文件、已注册的导出公共路径/内容 URI（注册表在 SharedPreferences）；其他 → 403；读不到 → 404；返回 `text/plain; charset=utf-8` | 未在设备执行 |
| `POST /api/system/open` | 文件：路径→内容 URI（注册表优先；MediaStore URI、FileProvider）；目录（`Download/WeiweiSub`、`Movies/WeiweiSub` 及其父目录）：`DocumentsContract` `primary:…` + `MIME_TYPE_DIR` 打开系统文件管理器；无处理应用 → 400 `no_activity` | 未在设备执行 |
| `POST /api/system/share` | 解析 URI → `ACTION_SEND` + `EXTRA_STREAM` + 读权限 + Chooser；无应用/文件不存在 → 400/404 | 未在设备执行 |
| `GET/POST /api/project` | 可选持久化：SharedPreferences `weiweisu_project` 存 `{project:…}`；POST 兼容 `{project:{…}}` 或直接对象；GET `{ok:true,project:…|null}`（当前 web 用 localStorage，不依赖此接口） | 代码审查 |
| `POST /api/quit` | 返回 `{ok:true}`（Android 不强制退出进程） | 代码审查 |
| `POST /api/window/action` | 返回 `{ok:true}`（桌面窗口控制不适用 Android） | 代码审查 |

**任务与取消**：`JobManager` 缓存线程池执行；`POST /api/job/cancel` 置 `cancelRequested` 并调用 `cancelHook`（FFmpeg 会话 `FFmpegKit.cancel(sessionId)`、下载 `HttpURLConnection.disconnect()`）；worker 在抽取、VAD 每 200 窗口、每段 ASR、Qwen 每 token/每批、烧录统计回调处检查；被取消统一落 `state=cancelled`（`error=null`），下载保留 `.part` 以续传。

## 7. 安全边界

- HTTP 只绑定 `127.0.0.1`（`ServerSocket.bind(loopback, …)`），随机端口（可用 `am start --ei port 38766` 固定调试端口）；无对外监听、无 CORS、响应 `Connection: close`。
- 静态资源只从 APK assets 读，拒绝 `..`/`\\`/绝对路径；未知路径不落文件系统。
- `/media` 与 `/api/media/inspect|waveform` 只允许应用私有目录与两个公共输出目录下的真实文件（`canonicalPath` 前缀校验）。
- `/api/file` 仅导出：私有 `filesDir/exports/` 或注册表中的导出公共路径/URI；其他一律 403。
- WebView：`allowFileAccess=false`、`allowContentAccess=false`、禁止多窗口/文件 URL 跨域；仅回环地址留在 WebView 内，其余外链交系统浏览器。
- `networkSecurityConfig`：明文仅允许 `127.0.0.1` / `localhost`；其余默认禁止明文（模型下载走 HTTPS，支持 `hf-mirror.com` → `huggingface.co` 回退）。
- `android:allowBackup="false"`、无第三方统计/上传；模型下载只访问 registry 中的 HF 地址。
- Manifest 权限：`INTERNET`、`ACCESS_NETWORK_STATE`、`RECORD_AUDIO`、`WRITE_EXTERNAL_STORAGE`（`maxSdkVersion=28`）；`MainActivity` 导出（LAUNCHER + VIEW/SEND 媒体），`FileProvider` 不导出（`${applicationId}.fileprovider`）。

## 8. 验证记录

### 8.1 JVM 单元测试（`:app:testDebugUnitTest`）

环境：JDK 21 / Gradle 8.9 / 离线缓存；`android.util.Log` 用 `unitTests.isReturnDefaultValues=true` 桩（仅日志）；无 Android 框架依赖。

| 测试类 | 覆盖 |
| --- | --- |
| `CueBuilderTest` | 句子按标点切分、长句平衡硬切、不切 ASCII 单词；按比例分配字符时间；token 时间戳 LCS 对齐；部分 token 时间戳尾段插值；token 不可用时回退比例；单段单条；两句按句界切分与比例时间；短碎片合并；长条按标点切分；重叠段单调化；不附带默认 speaker |
| `SubtitleExportTest` | SRT（含 1 小时以上时间戳）；VTT（`WEBVTT`、点号毫秒）；TXT 纯文本/时间戳/说话人前缀（默认无 `S1:`）；LRC（`[ti:]`、`[mm:ss.xx]`）；ASS 头/Style/Dialogue、1080p 设计值向竖屏 1920 高缩放（46→81.8）、大括号/反斜杠转义；不支持的格式报错 |
| `QwenTextTest` | 空白规整（CJK↔ASCII 空格、标点空格）；编号/引号清洗但保留 `3.5亿`；数字/英文签名；合法校对通过（标点、错字、APP/60% 示例）；数字/英文/内容删减/过长/空/多行拒绝；`<think>` 截断与去除；逐条解析（含“输出：”前缀、数字被改拒绝）；few-shot 提示词与 strict 变体；逐条提示词 |
| `HttpServerTest` | 真实 socket 起服务 + `HttpURLConnection`：GET 查询解码（UTF-8/`%2B`）、POST JSON 请求体、错误响应 HTTP 状态与 JSON 契约、404、`/media` 全量 200、闭区间 206 切片、开区间/后缀 Range、越界 416、HEAD 仅头、24 并发、非法方法 405、连接关闭 |

结果：**44 / 44 通过，0 失败 0 错误**（`CueBuilderTest` 13、`HttpServerTest` 13、`QwenTextTest` 9、`SubtitleExportTest` 9）。命令：`gradle :app:testDebugUnitTest -PskipQwen=true --offline --console=plain`；汇总见 `deliverables/android-release.txt` 与 `app/build/test-results/testDebugUnitTest/TEST-*.xml`。

> 过程中 `HttpServerTest` 曾有 4 个失败（400/404/405/416 响应 EOF、405 断言失败）。根因不是协议/状态码逻辑，而是测试环境中 Android `org.json` 为桩：`Responses.error()` 与 416 响应体用 `JSONObject` 构造 → 异常发生在“报错路径”里 → 服务器在写响应前关闭连接 → 客户端 EOF。已改为**错误响应不依赖 org.json**（手写 JSON 转义，`Responses.error` / 416 body），成功路径的 JSON 仍用 org.json。修复后 13/13 通过（400/404/416 状态与 `{ok:false,error,code}`、405、Range 206/416、HEAD、24 并发全部覆盖）。

### 8.2 发布 APK 校验（`scripts/verify_apk.py` 实测；完整输出 `deliverables/android-release.txt`）

> **历史记录**：本节数据为 2026-12-18 首次 1.0.0 发布；1.0.1 的 FFmpeg/ASR/Qwen 修复与 1.0.2 的导出文件名修复见 §11，最新 APK 校验（1.0.2，versionCode 3，786,549,860 B / SHA `d7e6fdd4…`）见 `deliverables/android-release.txt`。

```text
apk    : android/app/build/outputs/apk/release/app-release.apk
size   : 784244512 bytes (747.9 MiB)
sha256 : 7cf73c0f915720e1fc5f18e3b8b07aee307527f17ac978066cf40ee8e966b289
deliverable: deliverables/WeiweiSub-1.0.0.apk  (同一文件，sha256 相同)
```

- **包信息**：`package: name='com.weiweisu.app' versionCode='1' versionName='1.0.0'`；`sdkVersion:'24'`；`targetSdkVersion:'35'`；`compileSdkVersion='35'`；`application-label:'WeiweiSub'`；`launchable-activity: com.weiweisu.app.MainActivity`；`native-code: 'arm64-v8a'`。
- **权限**：`INTERNET`、`ACCESS_NETWORK_STATE`、`RECORD_AUDIO`、`WRITE_EXTERNAL_STORAGE (maxSdkVersion=28)`；合并清单另带入 `READ_EXTERNAL_STORAGE (maxSdkVersion=28)`（AndroidX 库）与 `com.weiweisu.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`（androidx.core 内部）。
- **签名**：`apksigner verify --verbose --print-certs` → `Verifies`；`Verified using v2 scheme: true`（v1/v3=false，minSdk 24 下 v2 足够）；`Signer #1 certificate DN: CN=WeiweiSub, OU=WeiweiSub, O=WeiweiSub, L=Local, ST=Local, C=CN`；证书 SHA-256 `f1727361d4d53875f07f5d2c31546ea1d632784e1474c57213945a33272ad476`，SHA-1 `a8053996222e4214f8620ebcae0ea4a705699956`。
- **注入的 web（9 文件，与构建时刻 `weiweiSub/web/` 逐字节一致）**：`index.html` 20,848 B、`app.css` 165,206 B、`app.js` 295,023 B、`demo.js` 13,394 B、`assets/{demo-scene.svg, favicon.svg, grain.png, logo-lockup.svg, logo-mark.svg}`。构建后再次比对：APK 内 9 个文件与 `web/` 当前字节完全相同。
- **模型/清单/VAD**：`assets/model_registry.json` 10,535 B；`assets/models/silero_vad.onnx` 2,243,022 B；`assets/qwen/` **14 文件 = 754,681,162 B**（13 个模型文件 754,680,410 B + `qwen_manifest.json` 752 B）：`chat_template.jinja`、`config.json`、`embedding.onnx`、`embedding.onnx.data`、`genai_config.json`、`model_config.json`、`processor_config.json`、`text.onnx`、`text.onnx.data`、`tokenizer.json`、`tokenizer_config.json`、`vision.onnx`、`vision.onnx.data`。
- **native（arm64-v8a，16 个 .so，合计约 93.7 MB）**：`libavcodec 12.63M`、`libavfilter 4.58M`、`libavformat 4.89M`、`libavutil 0.45M`、`libavdevice 0.04M`、`libswresample 0.20M`、`libswscale 0.27M`、`libc++_shared 0.99M`、`libffmpegkit 0.47M`、`libffmpegkit_abidetect 0.03M`、`libsherpa-onnx-jni 26.53M`、`libonnxruntime 36.31M`、`libonnxruntime4j_jni 0.12M`、`libonnxruntime-genai 6.94M`、`libonnxruntime-genai-jni 0.96M`、`libmat 2.87M`。x86_64 不进入 release（debug 包才带 x86_64）。
- **ASR 模型未随包**：APK 内无 `sensevoice/paraformer/whisper` 模型文件；仅 `silero_vad.onnx` 随包。`assets/web`、`assets/models`、`assets/fallback_web` 之外无多余模型。
- **构建日志**（`android-dev/tmp/wsub-release4.log`）：`syncWebAssets` 9 files、`syncModelRegistry` 10,535 B、`syncQwenAssets` 13 个模型文件 + manifest（~719.7 MiB）、`packageRelease` → `BUILD SUCCESSFUL in 4m 7s`。最终包在 arm64-only 修复（2m18s）之后又包含一次 share/open MIME 去参数修复（`application/x-subrip; charset=utf-8` → `application/x-subrip`，避免 ACTION_SEND/VIEW 匹配不到应用），因此哈希为 `7cf73c0f…b289`；**更早的 830,533,359 B / `5220e944…` 包（含 x86_64）已被取代**。
- 所有构建/验证临时与缓存都在 D:：`TEMP=TMP=android-dev\tmp`、`GRADLE_USER_HOME=android-dev\gradle-home`、构建目录 `weiweiSub/android/app/build`、交付物 `weiweiSub/deliverables`；不写 C:（`scripts/build.ps1` 已固定这些环境变量）。

### 8.3 模拟器 / 真机

> **历史记录（1.0.0 时）**：后续已按用户桌面 `Open-WeiweiSub.cmd` 启动 `CueFlow_API30` 完成实测，见 §11（1.0.1/1.0.2）；本节保留当时的阻塞记录。

- 工作区 AVD：`CueFlow_API30`（API 30, x86_64）、`CueFlow_API35`（API 35, x86_64）。多次尝试（headless/窗口、清理数据、不同内存、API30/35）均卡在 `emulator-5554 offline`；WHPX 启动后 guest 无进展，qemu CPU 空闲。`adb devices` 始终无 `device` 状态。
- 因此本交付**没有** Android 截图、logcat、UI 自动化或端到端 API 证据；`docs/screenshots/ui-*-390.png` 是 web-ui 在浏览器 390×844 下的共享 UI 截图，**不是** Android 截图。
- 自动化辅助脚本（已随工程交付，设备恢复后可直接跑）：`scripts/smoke_api.py`（主机侧 API 冒烟：health/models/export 五种格式/`/api/file`/inspect/transcribe/llm-correct/burn，支持 `--push` 推媒体到 app 外部目录、`--qwen`、`--burn`；输出 `deliverables/android-api-smoke.txt`）、`scripts/verify_apk.py`（本文件 §8.2 的报告生成器）。
- 环境恢复后的验证步骤（约 15 分钟）：
  ```powershell
  adb devices                                   # 期望 emulator-5554 device
  adb install -r weiweiSub\deliverables\WeiweiSub-1.0.4.apk
  adb shell am start -n com.weiweisu.app/com.weiweisu.app.MainActivity
  adb logcat -s WeiweiSub/HTTP WeiweiSub/Main WeiweiSub/ASR WeiweiSub/Qwen WeiweiSub/Burn
  # 固定调试端口 + 主机侧 API 验证（无需 WebView 交互）
  adb shell am force-stop com.weiweisu.app
  adb shell am start -n com.weiweisu.app/com.weiweisu.app.MainActivity --ei port 38766
  adb forward tcp:38766 tcp:38766
  curl http://127.0.0.1:38766/api/health
  curl http://127.0.0.1:38766/api/models
  # 推送测试音频/模型 → 通过 API 跑 transcribe / llm/correct / export / burn 并拉取结果
  adb push tests/audio/zh_full_xiaoxiao.16k.wav /sdcard/Download/   # 再经 UI/SAF 导入，或 push 到 app 私有目录后 inspect
  adb shell run-as com.weiweisu.app ls files/ files/media files/qwen
  adb exec-out screencap -p > docs/screenshots/android-home.png
  ```
  需要重点验证：`assets/qwen` 解压（`files/qwen/.ready`、`logcat WeiweiSub/Qwen`）→ `/api/llm/correct`；SenseVoice 下载/本地模型 → `/api/transcribe`；`/api/burn` 出片并用 `ffmpeg -i` + 抽帧确认中文烧录；`/api/export` 后用 `adb shell ls /sdcard/Download/WeiweiSub`；录音权限与 WAV；SAF 选择器。

## 9. 已知限制与残余风险（诚实清单）

> **v1.0.1 更新**：下列 1–5 项已在 Android 11 x86_64 模拟器上实测（2026-12-19，§11）；以下保留真机/未覆盖部分。

1. **真机未验证**（最大残余风险）：本轮仅在 Android 11 x86_64 模拟器实测（FFmpeg/ASR/Qwen/导出/烧录/MediaStore）；华为鸿蒙/卓易通 arm64 真机、SAF 文件选择器、真实麦克风录音、分享/打开 Intent、真机网络下载、arm64 Qwen 性能/内存仍待真机点验。
2. **Qwen on-device**：模拟器 debug+Qwen 实测通过（2/2 修正，45.99 s，2 GB 内存）；已移除原生 `applyChatTemplate`（GenAI 0.20 Android JNI 会 SIGABRT），改手写 ChatML（含 `<think>` 预填）；`libmat.so`（GenAI 0.20）仍为 4KB 页对齐，16KB 页设备上 Qwen 可能加载失败（FFmpeg/ASR 不受影响）。真机若失败：`/api/health` 的 `qwen.ready` 仍可能为 true（随包可用），实际 `/api/llm/correct` 会以任务 `error` 呈现，回退逻辑不损坏原字幕。
3. **ASR on-device**：SenseVoice 在模拟器实测通过（3 段、3 条，15.6 s）；修复了 `Vad`/`OfflineRecognizer` 误传 `AssetManager` 导致文件模型被当 assets 校验的问题（改 `null` 走 `newFromFile`）。Paraformer/Whisper 使用比例对齐，本轮未实测；SenseVoice 才有 token 时间戳。
4. **烧录**：模拟器 `libopenh264` 实测出片（1,178,920 B、1280×720、16.8 s 视频 6.5 s）；旧 `libx264` 命令已移除（LGPL FFmpegKit 无 x264），失败回退 `mpeg4`。libass 依赖 fontconfig；已注册 `/system/fonts` 并加 `fontsdir=/system/fonts`；`lineHeight` 仍未映射到 ASS；`bgEnabled=true` 的底框效果未真机确认；不同设备字体名可能回退默认字体。
5. **MediaStore / 公共目录**：Android 11 模拟器已验证 `Download/WeiweiSub`（SRT/VTT/TXT/ASS/LRC；`(2)` 去重）与 `Movies/WeiweiSub`（烧录视频）写入；修复了 `Downloads` 拒绝 `application/x-subrip`/`text/vtt`（统一 `text/plain` + 主卷 URI）。`/api/file`、分享/打开、目录打开（DocumentsContract）与 API<29 路径未在设备执行。
6. **录音未验证**：AudioRecord 16k/mono/16bit；模拟器 `-no-audio` 下可能录到静音或初始化失败；权限拒绝时返回 403（非 500）。
7. **SAF 未验证**：`OpenDocument`（`audio/*`+`video/*`）在部分文件管理器上对无 MIME 的文件可能不显示；复制失败/空文件返回 400/500。
8. **incoming Intent 未接通 UI**：`ACTION_VIEW`/`ACTION_SEND` 已导入到媒体目录并尝试调用 `window.__weiwei.importMedia` / 派发 `weiweisu:import`，但当前 `web/app.js` 没有监听；需 web-ui 加钩子后才能“从文件管理器打开即进入项目”。
9. **模型下载**：单连接顺序下载（逐文件 Range 续传，不做分片并行）；下载失败重试仅切换 base URL（不自动重试同一 URL）；`/api/models` 的 `progress` 来自 job；`source` 展示为 registry 首个 base；模型源不可在 UI 配置（走 registry 的 `baseUrls`）。当前网络环境下 `hf-mirror`/`huggingface` 在设备上的可达性未验证。
10. **`/api/export` 同步执行**：按 API 文档“同步完成”实现；大 cues 量仍很快，但 MediaStore 写入失败会直接 500（job 同时标 error）。`/api/file` 依赖 SharedPreferences 注册表；若应用数据被清或注册表丢失，只能读私有 `exports/`（公共路径会 403）。
11. **`/api/project` 简单持久化**：仅单个 `project` JSON（SharedPreferences），非多项目列表；当前 web 用 localStorage，不影响主流程。
12. **`/api/system/open` 目录**：依赖 `com.android.externalstorage.documents`（AOSP Files）；部分 OEM 可能无此 Activity → 400 `no_activity`；文件打开依赖系统有对应查看器（srt/txt 可能没有）。
13. **性能未知**：Qwen 0.8B 在手机上每批（8 条、最多 320 new tokens）可能数十秒到数分钟；ASR 以 4 线程运行，44.5 s 音频在 PC 上 SenseVoice 约 10 s，手机预计更慢；烧录 `medium`+1080p 耗时未测。取消在 FFmpegKit 与下载连接处可及时生效，Qwen 每 token 检查。
14. **构建**：`isMinifyEnabled=false`、`isShrinkResources=false`（避免 R8 误伤 JNI/反射，且大模型场景收益低）；release 只含 arm64-v8a（x86_64 模拟器需 debug 包）；APK 约 0.9 GB，安装需 1.2–1.5 GB 可用空间（APK + 解压模型 + native 库）。
15. **Qwen 精度**：0.8B 按 `tests/REPORT.md` 28 条测试命中 14/28（标点 8/8、错字 4/14）；本实现只做文本修改并展示前/后对照，不承诺全自动纠错；批失败/校验失败会走逐条回退，仍失败保留原文（`batchFailures`/`lineFallbacks` 字段可见）。
16. **v1 无说话人分离**：ASR 结果不写 `speaker`；只有显式 `includeSpeakers=true` 且 cue 带 `speaker` 时，导出/烧录才加 `S1: ` 前缀（默认不加，已单测覆盖）。
17. **`/api/media/pick` 阻塞线程**：等待选择器期间占用 HTTP 线程池 1 个线程（最多 10 分钟超时）；并发 pick 会被串行化（第二次直接返回 cancelled）。
18. **`assets/fallback_web` 与 `assets/models`** 会随正式包一起打包（约 7 KB + 2.2 MB），不影响功能。

## 10. 参考

- `docs/ARCHITECTURE.md`、`docs/API.md`、`docs/MODELS.md`、`tests/REPORT.md`、`tests/asr_pipeline_ref.py`、`tests/qwen_proofread.py`。
- 模型与端口对应：`tools/model_registry.json`（schema 1）；Qwen 13 文件 SHA-256 见 registry 与 `docs/MODELS.md` §2.3/§5.1。
- 原生栈来源：`_third/android/{ffmpeg-kit,genai,ort,sherpa}`（android-ai 验证产物）。
- 共享 UI：`web/`（web-ui）；移动端 390×844 浏览器截图见 `docs/screenshots/ui-*-390.png`（非 Android 截图）。

---

## 11. v1.0.1 修复与 Android 11 模拟器实测（2026-12-19）

> 触发：用户在华为鸿蒙（卓易通）真机安装 1.0.0 后，首页显示 `FFmpeg unknown`，导入媒体报
> `服务器内部错误：导入媒体失败：com.arthenica.ffmpegkit.FFmpegKitConfig`。
> 本轮按 `session-91c15877` 的可用模拟器方法（用户双击 `android-dev/Open-WeiweiSub.cmd` 启动
> **CueFlow_API30 / Android 11 x86_64** 可见窗口；Android Studio 或真机 adb 亦可）在模拟器上完整复现并修复。
> 注意：工具会话里直接起 qemu 仍会卡 `offline`（与 CueFlow 时相同），必须由交互桌面启动；旧的 23:17 无窗口 qemu 还会占 AVD 锁，需先清理。

### 11.1 原因与修复

| # | 现象 / 根因 | 修复 |
| --- | --- | --- |
| 1 | **主因（与鸿蒙无关）**：`ffmpeg-kit-full` AAR 不包含 `com.arthenica.smartexception`；`FFmpegKitConfig` 静态初始化调用 `Exceptions.registerRootPackage` 时抛 `NoClassDefFoundError`（消息即 `com.arthenica.ffmpegkit.FFmpegKitConfig`）。`Ffmpeg.version()` 吞掉异常 → `unknown`；导入时 `FFprobeKit` 再次触发 → 导入失败。**任何 Android 设备都会失败**。 | 加入 `smart-exception-java-0.2.1.jar` + `smart-exception-common-0.2.1.jar`（`app/libs` + Gradle `files(...)`）。`/api/health` 现返回真实 `ffmpeg.available/version/error`，`capabilities.ffmpeg` 同步真实状态。 |
| 2 | 旧 FFmpegKit 6.0-2.LTS 的 `.so` 仅 4KB 页对齐；16KB 页设备（部分 Android 15+/新鸿蒙设备）会在 `dlopen` 失败。 | 换用社区维护的 **FFmpegKit 8.1.7**（`dev.ffmpegkit-maintained:ffmpeg-kit-full:8.1.7`，同 `com.arthenica.ffmpegkit` 包/API；FFmpeg **n8.1.2**，libass/fontconfig + **libopenh264**；arm64/x86_64 原生库均 16KB 对齐）。 |
| 3 | 烧录命令写死 `-c:v libx264`，但 LGPL 版 FFmpegKit 没有 x264 → 烧录必失败。 | 改用内置 `libopenh264`（按 CRF/分辨率/预设换算码率，0.9–12 Mbps）；初始化失败自动回退内置 `mpeg4 -q:v 3`；日志记录实际编码器。 |
| 4 | Android 11 MediaStore 导出 SRT/VTT 报 `Primary directory Download not allowed ... allowed directories are [Music, Movies]`：`Download` 集合拒绝 `application/x-subrip`、`text/vtt`；且旧 `EXTERNAL_CONTENT_URI` 在 API30 落到非主卷。 | 导出改为 `MediaStore.Downloads.getContentUri(VOLUME_EXTERNAL_PRIMARY)`、烧录改为 `Video.Media...PRIMARY`；去重查询同步改主卷。**1.0.1 曾统一用 `text/plain` 写全部字幕 → 被 MediaProvider 追加 `.txt`（`foo.srt.txt`）；1.0.2 改为 TXT=`text/plain`、其余=`application/octet-stream` 并回读实际 DISPLAY_NAME，见 §11.4。** |
| 5 | sherpa-onnx 2.0.4 的 `Vad(app.assets, cfg)` / `OfflineRecognizer(app.assets, cfg)` 会用 **AssetManager 校验绝对文件路径**；下载到 `filesDir/models` 的模型被报 `Silero vad model file ... does not exist`，ASR 无法加载。 | 模型均在 `filesDir`，改为 `Vad(null, cfg)` / `OfflineRecognizer(null, cfg)`，走 `newFromFile` 原生构造。 |
| 6 | Qwen 校正时进程 `SIGABRT`，栈在 `Tokenizer.applyChatTemplate`：Qwen3.5 tokenizer 无可用模板，GenAI 0.20 Android JNI 直接 abort。 | 不再调用原生 `applyChatTemplate`；Android 直接构造 ChatML（含 Windows 已验证的 `<think>\n\n</think>\n\n` 预填），与 Windows `qwen.cpp` 一致；`QwenText.stripThinking` 仍兼容。 |

### 11.2 模拟器实测（Android 11 / API 30 / x86_64 / 4096 页；debug 包含 Qwen）

| 路径 | 结果 |
| --- | --- |
| `/api/health` | `version=1.0.1`，`ffmpeg={available:true, version:"n8.1.2", error:null}`，`capabilities.ffmpeg=true`；debug+Qwen 包 `qwen.ready=true, bundled=true` |
| FFprobe 导入检查 | `sample_zh.mp4`：16,776 ms、1280×720、h264/aac、750,181 B — 通过（1.0.0 在此失败） |
| 波形解码 | `/api/media/waveform` 200 peaks，16,832 ms — 通过（FFmpeg 解码真实音频） |
| ASR（SenseVoice） | 3 段 VAD；`extract=233ms, vad=1701ms, asr=3274ms`，总 15.6 s；3 条字幕均为「开饭时间早上9点至下午5点。」 — 通过（修复前 VAD 报文件不存在） |
| Qwen 校对 | 2 条均 changed：`今天天气很好我们去公园玩吧` → `今天天气很好，我们去公园玩吧。`；`他说这个字写错了因该是正确得` → `他说这个字写错了，应该是正确的。`；45.99 s，`batchFailures=0` — 通过（修复前 SIGABRT） |
| 导出 | `srt/vtt/txt/ass/lrc` 五个格式全部成功写入 `Download/WeiweiSub` — 通过（修复前 srt/vtt 失败） |
| 字幕烧录 | `libopenh264` 1658 kbps；1280×720、16.8 s；输出 1,178,920 B 到 `Movies/WeiweiSub/ws_emu_burn.mp4`；6.5 s 完成；content URI 正常 — 通过（未回退 mpeg4） |
| UI 首页 | 截图 `docs/screenshots/android-v101-home-fixed.png` 显示 `FFmpeg n8.1.2`（不再 unknown）；`android-dev/Open-WeiweiSub.cmd` / `View-WeiweiSub.cmd` 可复跑 |
| UI 导入（SAF 全链路） | 点「导入音视频」→ 系统 DocumentsUI（视频过滤）→ 选 `ws_emu_burn.mp4` → 日志 `WeiweiSub/Core: imported media: ws_emu_burn.mp4 -> .../files/media/media_e375d5f7b4a1.mp4 (1178920 bytes, 16832 ms, 1280x720)` → 进入字幕工作台，显示时长/波形/SenseVoice 已就绪 — 通过；截图 `android-v101-imported.png`（模拟器 DocumentsUI 卡片对坐标点击不敏感，改用方向键+Enter 选择；选择后导入正常） |
| UI 识别 | 点「开始识别」→ VAD 3 段、UI 显示 3 条字幕与波形字幕区间（`开饭时间早上9点至下午5点。`）— 通过；截图 `android-v101-transcribed2.png` |
| UI AI 校对 | 点「AI 校对」→ 3/3 条 changed（`开饭时间…` → `开饭时间为早上9点至下午5点。`），耗时 99.4 s；UI 显示「Qwen 校对结果待查看 · 发现 3 处可改进，尚未应用」— 通过；截图 `android-v101-ai-review.png` |

证据文件：`deliverables/android-1.0.1-test-log.txt`（命令与输出摘要）。

### 11.3 仍未验证 / 注意
- **真机（华为鸿蒙/卓易通）**：本轮结论来自 Android 11 x86_64 模拟器；用户真机 arm64 + 卓易通 需安装 1.0.2 复测（1.0.1 的 FFmpeg/ASR/Qwen 已由用户确认可用，1.0.2 仅修导出文件名）。若仍异常，请提供 `adb logcat` 中 `WeiweiSub`/`FFmpegKit`/`sherpa`/`GenAI` 行与 `/api/health`。
- **16KB 页设备**：FFmpegKit 8.1.7、sherpa、ORT 均已 16KB 对齐；**`libmat.so`（GenAI 0.20.0）仍为 4KB 对齐**，16KB 页设备上 Qwen 可能加载失败（FFmpeg/ASR 不受影响）；4KB 页设备（本模拟器、多数现有手机）正常。如确认目标机为 16KB 页，需要替换/重编 GenAI 的 libmat。
- **未执行**：真实麦克风录音、分享/打开 Intent、真机网络下载模型、arm64 真机 Qwen 速度与内存（模拟器 2 GB 内存：Qwen API 2 条 46 s / UI 3 条 99 s；手机预计更快但 8 GB 内存更稳）；系统文件选择器已通过 UI“导入音视频”走通（模拟器 DocumentsUI 卡片对坐标点击不敏感，用方向键+Enter 选择；真机触摸选择待点验）；其他文件管理器对无 MIME 文件的可见性未测。
- **发布包**：release 仅 arm64-v8a，无法装 x86_64 模拟器；模拟器使用 debug 包（同代码 + Qwen）。release 1.0.2 的大小/SHA-256 见 §1 与 `deliverables/android-release.txt`。
- **回归**：`gradle :app:testDebugUnitTest` 仍 44/44；`QwenText`/`CueBuilder`/HTTP 未受上述改动影响（`burnBitrateKbps` 为新纯函数）。

### 11.4 v1.0.2：导出文件名被追加 `.txt` 的修复（2026-12-19，用户真机反馈）

**用户反馈**：导出页格式显示 `SRT`，但实际文件是 `名字.srt.txt`（"格式显示为 SRT 实际导出格式为点 SRT 点 TXT"）。

**复现（Android 11 模拟器 `ls /sdcard/Download/WeiweiSub/`）**：
```
ws_emu_srt (2).srt.txt   ws_emu_vtt (2).vtt.txt   ws_emu_ass (2).ass.txt
ws_emu_lrc.lrc.txt       ws_emu_txt.txt（TXT 正常）
```
1.0.1 为绕过 `Download` 对字幕 MIME 的限制，把 SRT/VTT/ASS/LRC 的 `MIME_TYPE` 统一写成 `text/plain`；Android MediaProvider 的 `FileUtils.splitFileName()` 规则是：显示名扩展名与 MIME 不匹配时，**按 MIME 强制补默认扩展名**（`text/plain` → `.txt`），于是 `foo.srt` → `foo.srt.txt`。这不是设计，是 1.0.1 适配引入的 bug；TXT 不受影响，MP4 烧录不受影响。

**修复（1.0.2）**：
- `Exporter.mime`：`txt` 保持 `text/plain`；`srt/vtt/ass/lrc` 改用 `application/octet-stream`（MediaStore 接受、MimeTypeMap 无扩展名映射 → 保留请求的文件名）。
- `Outputs.saveExport` / `saveVideo`：插入后**回读 MediaStore 实际 `DISPLAY_NAME`**，用实际名构造 `publicPath` / `fileName` / `Saved`；若与实际不符会打 `MediaStore renamed ...` 警告（修复了 1.0.1 中 App 记录 `foo.srt` 而磁盘是 `foo.srt.txt` 的不一致）。
- `uniqueTextName` 仍按期望名查重，得到 `foo (2).srt`；中文/空格名保留。

**实测（Android 11 x86_64 模拟器，新 debug 1.0.2）**：

| 导出 | API 返回 fileName / outputPath | 磁盘实际文件 |
| --- | --- | --- |
| srt | `fix_srt.srt` | `fix_srt.srt` |
| vtt | `fix_vtt.vtt` | `fix_vtt.vtt` |
| txt | `fix_txt.txt` | `fix_txt.txt` |
| ass | `fix_ass.ass` | `fix_ass.ass` |
| lrc | `fix_lrc.lrc` | `fix_lrc.lrc` |
| 重名 srt | `fix_srt (2).srt` / `fix_srt (3).srt` | 一致 |
| 含空格/中文 `带 空格.srt` | `带 空格.srt` | 一致 |
| 重名 vtt | `fix_vtt (2).vtt` | 一致 |

> 旧版 1.0.0/1.0.1 已导出到 Downloads 的 `*.srt.txt` 文件不会自动改名；可删除后重新导出，或手动去掉 `.txt`。1.0.2 新导出均为正确后缀。TXT 导出始终是 `.txt`；烧录输出仍为 `.mp4`。

### 11.5 v1.0.3：模型中心横向溢出、删除模型与同款图标（2026-12-19，用户真机反馈）

**用户反馈**：模型中心文字溢出（卡片右侧被裁切）、无法删除模型；Android 图标不好看，希望与 Windows 同款。

**根因（已由用户截图确认）**：模型卡「来源」URL 很长（https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yu-...）。移动端 .model-grid { grid-template-columns: 1fr; } 的 1fr 隐含 min-width:auto，卡片/元信息行未设 min-width:0，长 URL 把卡片/网格撑宽；.view 又 overflow-x:hidden 直接裁掉右侧。结果：「当前默认/设为默认」显示不全，删除用的垃圾桶图标在更右边被挤出屏幕——**不是没有删除功能，是按钮被溢出遮挡**。

**修复**：
- 移动端网格 minmax(0, 1fr)；.model-card / .mc-meta / .mc-actions / .storage-card 等 min-width:0；名称/描述/错误文本允许任意换行。
- 来源 URL 改为 .mc-meta-text（block + overflow:hidden; text-overflow:ellipsis; white-space:nowrap），真正出现省略号，不再硬裁切。
- 删除按钮由纯图标改为带文字「删除模型」（danger ghost）；移动端操作区独占一行（已下载 / 当前默认 / 删除模型），完整可见可点；确认弹窗「取消 / 删除模型」适配 393px。
- 删除流程复核：POST /api/models/remove → ModelManager.remove 取消下载、删目录、清状态；UI 清默认偏好并刷新；默认模型删除后回到未下载状态。
- **图标**：android/scripts/gen_icons.py 改为从 windows/resources/app-256.png 生成：mipmap-*/ic_launcher.png（48/72/96/144/192）+ ic_launcher_foreground.png（108dp 全幅自适应前景）+ mipmap-anydpi-v26/ic_launcher.xml（背景 #0B0E14 + 前景）；删除旧的手绘纯色条矢量图标。Android 图标现与 Windows 完全同款（深色圆角 + 渐变波形）。

**Android 11 x86_64 模拟器实测（1.0.3 debug，WebView 调试）**：

| 项 | 结果 |
| --- | --- |
| 横向溢出 | #view scrollWidth=383=clientWidth；document 393=视口 393；无 scrollWidth>clientWidth 元素（修复前卡片撑出屏幕） |
| 删除按钮 | 删除模型 rect x=103..185，完整在视口内；截图 android-v103-models-fixed.png |
| 确认弹窗 | 标题/说明/「取消 / 删除模型」在 393px 内完整显示；截图 _wip-models-mobile-confirm.png（demo 同款） |
| 执行删除（删除默认 SenseVoice） | 日志 POST /api/models/remove -> 200；API 三个模型均 state=missing；files/models/ 仅剩 silero_vad.onnx；toast「已删除 SenseVoice Small，释放 228 MB」；卡片回到「下载模型」；截图 android-v103-models-deleted.png |
| 图标 | APK 内 10 张 launcher PNG + adaptive XML；系统 App info 显示与 Windows 相同波形图标；截图 android-v103-icon-appinfo.png |

**发布包（1.0.3）**：786,769,244 B（750.3 MiB），SHA-256 7f698cd13f00acab98182eddb6529d88c4d7482a9b51578844bc7197d7024d8c；versionCode 4；44/44 JVM 单测、APK 校验 PASS；web app.js 350,070 B / app.css 198,306 B 已入包。
**证据**：deliverables/android-1.0.3-test-log.txt。
**注意**：删除模型会删除本地文件（项目/字幕不受影响，下次需重下）；删除默认模型后需重选/重下；1.0.2 因 .view 裁切且无横向滚动无法点到删除按钮，需升级 1.0.3。真机鸿蒙上模型中心排版/删除与图标建议再点验一次。

### 11.6 v1.0.4：10-bit 原片预览、烧录加速、字幕 WYSIWYG、图标与打开目录（2026-12-20/21）

用户反馈（OPPO K3 Android 11 / ColorOS 11.1 / 骁龙 710；华为 Mate80 / 麒麟 9020；Pocket 4P 10-bit 1080p30 原片）：

1. **10-bit 原片黑屏/无法解码**
   - 复现（原片 DJI_20261220211525_0909_D(1).MP4：HEVC Main10 yuv420p10le 1080p 10.1Mbps，16.78s）：模拟器 WebView 
readyState=4、duration=16.78，但 **videoWidth=0/videoHeight=0**，无 error；旧 stage 依赖 aspect-ratio，在 Chrome 83 上高度塌成 0。
   - 修复：Ffmpeg.probe 增加 pix_fmt/profile/color_transfer/
eedsPreviewProxy；新增 Previewer + POST /api/media/preview，对 10-bit/HDR/HEVC/4:2:2 生成 1280 长边 H.264 8-bit（yuv420p）代理，AAC 直拷、去掉 DJI 数据轨；缓存 mediaDir/<name>.preview.mp4（mtime 失效重建）；后台 job + 进度；原片始终用于波形/ASR/烧录。前端 mediaPlayPath()=previewPath||path，打开工作台/样式页自动触发，stage 显示“正在生成兼容预览… N%”，完成后自动替换并 toast；旧项目通过 videoWidth=0/error 兜底触发。
   - stage 改为 height:0 + padding-top 百分比并按视频宽高比（兼容 Chrome 83 / ColorOS 老 WebView；竖屏自适应）。
   - 实测：原片 vw=0 → 代理 4,863,242 B，H.264 Constrained Baseline yuv420p 1280×720 29.97fps 1993kbps + AAC 317kbps（ffmpeg 抽帧正常）；工作台 videoWidth=1280/720、stage 353×199，进度 0%→14%→完成；缓存后秒开。模拟器 WebView 连 H.264 直接播放的画面也无法被 screencap 捕获，故视频画面需真机确认；代理已用 ffmpeg/ffprobe 验证。
   - 截图：docs/screenshots/android-v104-proxy-progress.png、android-v104-preview-original.png。

2. **烧录太慢（Mate80 2min 原片约 2min）**
   - 根因：OpenH264 实际单线程；AAC 被重新编码；无硬件编码；盲目硬件解码（FFmpegKit mediacodec 解码器需 surface，始终 Both surface and native_window are NULL）；旧硬件探测 -f null - 误判。
   - 修复：Ffmpeg.hwH264EncoderAvailable() 一次性探测 h264_mediacodec（写真实 0.5s MP4 校验 >1KB；模拟器/无硬件编码器直接跳过）；烧录顺序 **硬件 h264_mediacodec（若探测通过，超时 max(20s,min(90s,1.5×时长))）→ OpenH264 8 线程 → mpeg4**，每次尝试有超时保护；AAC 源 -c:a copy；显式 -map 0:v:0 -map 0:a:0、-map_metadata -1 -sn -dn；结果写入 burnMs/encoder/encoderLabel/hardwareEncode/speedX/decode/threads，烧录完成卡片显示编码模式与耗时/倍速。
   - 受控基准（模拟器 4 核，5s 1080p + libass + OpenH264）：默认 23.38s → -threads 8 **14.60s（约 1.6×）**；-threads 4 18.21s、-threads 12 14.95s。
   - 说明：FFmpegKit 的硬件 **解码** 不可用（surface NULL），加速来自硬件 **编码**（真机可用时）+ 8 线程软件编码 + 音频直拷。模拟器无真实硬件编码器，实测耗时噪声大（12s H.264 19–42s、16.8s 原片约 58s），不代表 Mate80；Mate80 2 分钟实测需安装 1.0.4 后确认（完成卡片会显示编码模式/耗时）。

3. **字幕字号无效 / 描边在内部一团黑 / 透明度 / 配色 / WYSIWYG**
   - 根因：手机预览 
ef=760 vs 烧录 1080（预览大 42%）；libass 字号仅约 CSS 的 0.69×（导出再小 31%）；底框模式颜色放错位置（BorderStyle=3 应把底框色放 OutlineColour，旧代码放 BackColour 且 Outline=0 → 无底框/看似透明）；预览 -webkit-text-stroke 居中描边且旧 WebView 不支持 paint-order → 字内黑边；无独立文字不透明度；色块少。
   - 修复：预览统一 
ef=1080（fontPx=fontSize×stageH/1080，marginV/outline/shadow 同步）；ASS 字号 × LIBASS_FONT_SCALE=1.45；底框 borderStyle=3、OutlineColour=bgColor+alpha(1-bgOpacity)、Outline=0.14×设计字号、Shadow=0；预览改用 20 向 text-shadow 环模拟向外描边 + ASS 同向阴影；新增 textOpacity（默认 1.0=100%，滑块 50–100%，ASS PrimaryColour alpha、预览 rgba、独立于 bgOpacity）；色块扩至 26（文字 16、描边 10、底框 10）+ 5 预设；字号/不透明度/颜色等实时更新预览与摘要并自动保存。
   - WYSIWYG 实测（stage 353.27×198.72 vs 成片 1920×1080）：
     - 字号 46：预览 font 8.48px、文字宽 125.11/353.27=**0.3544**；成片 f46_new 680/1920=**0.3542**；
     - 黑底 42：预览文字宽 114.13/353.27=**0.3231**；成片 box42_new 621/1920=**0.3234**；
     - 描边 4：预览环半径 0.74px（×1080/199≈4.0px）↔ 成片 Outline=4px；
     - 字号 46→72：预览 8.48→13.27px，摘要/数值即时更新；切 #FFE45C + 70%：预览 
gba(255,228,92,0.7)；
     - 文字不透明度 70% 成片：文字半透、外描边仍不透明；默认 100% 完全不透明。
   - 截图：android-v104-preview-wysiwyg.png / android-v104-burn-wysiwyg.png、android-v104-preview-box.png / android-v104-burn-box.png、android-v104-style-ui.png、android-v104-style-realtime.png、android-v104-burn-original10bit.png。

4. **图标被截断；打开目录失败/目录创建失败**
   - 图标：旧 adaptive 把整张圆角方形图标铺满 108dp → 遮罩截断。新 gen_icons.py 从 windows/resources/app-256.png 提取纯波形 glyph：adaptive = 108dp 渐变背景 + glyph 居中，外接圆 64dp（<66dp 安全区，约 45.7×44.8dp）；legacy = 44dp 圆角卡片 + glyph（48dp 画布留 2dp 透明边）；删除旧矢量条。App info 截图 android-v104-icon.png 确认完整不截断；aapt dump resources 确认 background/foreground adaptive 资源。
   - 打开目录：旧 directoryDocId 把任意路径映射为 Download；API29+ mkdirs 公共目录失败；OEM 文件管理器可能无目录 Activity；ContentResolver 预查询 ExternalStorageProvider 会 Permission Denial。修复：只映射 Download/WeiweiSub、Movies/WeiweiSub 及父目录；scoped storage 不再 mkdirs 公共目录，目标不存在则回退父目录；直接 ACTION_VIEW 目录 URI，失败/无 Activity 回退 ACTION_OPEN_DOCUMENT（SAF 选择器）并用 EXTRA_INITIAL_URI 定位输出目录；均失败时错误信息给出保存路径；文件不存在与无应用打开分开报错。
   - 实测：直接打开 0.4s → {mode:directory} → FilesActivity；mode:picker → {mode:picker} → PickActivity 定位 primary:Movies/WeiweiSub（截图 android-v104-picker-fallback.png）。模拟器 UI 线程卡顿（>8s）时曾同时触发直接+回退；正常/真机状态直接打开成功。

5. **模拟器自动启动**
   - 实测 session-91c 配方（-no-window、端口 5556、adb 5038、swiftshader_indirect、no-snapshot、父 PowerShell 存活）：本 DSH 工具会话为 Windows Session 2（非交互桌面），qemu 仍退出/emulator-5556 not found。session-91c 的记录表明其 PowerShell 运行在 Desktop 交互会话；另有“模拟器一旦启动就一直开着”的因素。当前环境仍需用户桌面双击 Open-WeiweiSub.cmd 一次；之后可用 adb reboot/install 自行测试，无需再点；进程被关后本会话无法拉起。

**发布包（1.0.4）**：786,615,600 B（750.2 MiB），SHA-256 b50000dd06a7bf2fa57bc518e1191052417febe54dde4c457b85890398ba87bc；versionCode 5；50/50 JVM 单测（新增 StyleAssTest 6 项）、APK 校验 PASS；web 含预览代理/实时样式/透明度/色块；自适应+legacy 图标；deliverables/android-1.0.4-test-log.txt。
**说明**：Windows 1.1.0 安装包本次未重建（仅 Android 发版）；windows/src/burn.cpp 已同步 libass 字号补偿/文字不透明度/底框参数，供后续 Windows 构建。

