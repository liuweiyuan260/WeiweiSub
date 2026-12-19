# WeiweiSub 架构与交付说明

> 跨平台本地字幕工作台：Windows（C++ / WebView2）与 Android（Kotlin / WebView）。
> 一套共享的深色 Web 界面 + 两端原生能力（sherpa-onnx + ONNX Runtime + ONNX Runtime GenAI + FFmpeg）。

## 1. 产品范围

竞品基线：AutoSubs（`tmoroney/auto-subs`）的 standalone 工作流与字幕编辑体验。

必须实现：

1. 导入音视频文件（Windows 文件对话框 / Android SAF），读取媒体信息与波形。
2. 录音转写（可选：录音后进入同一转写管线）。
3. 本地字幕识别（sherpa-onnx + ONNX Runtime），默认主模型 SenseVoice，另提供 Paraformer、Whisper 供选择；模型在应用内按需下载。
4. Qwen3.5-0.8B（用户口径 "Qwen3 0.8B"）本地错别字/标点修正，随安装包内置（唯一纠错模型，不再应用内下载）。
5. 字幕工作台：字幕列表、文本编辑、时间微调、拆分/合并/新增/删除、播放定位、波形与视频预览、实时样式预览、撤销/重做。
6. 字幕样式页：字体、字号、粗细、颜色、描边、阴影、底框、位置、边距、对齐、行宽；实时预览；生成 ASS。
7. FFmpeg 烧录字幕：ASS 样式烧录进视频，进度与结果展示。
8. 导出：SRT、VTT、ASS、TXT（纯文本）、LRC；可选带时间戳/说话人。
9. 模型中心：模型下载/删除/进度/占用空间；模型源可用且可配置。
10. 安装包：Windows 安装向导（非绿色版）；Android APK；Qwen 随包，ASR 模型应用内下载。

明确不做：云端账号、云端转写、翻译、说话人分离（v1 不承诺）、DaVinci/Adobe 集成。

## 2. 总体架构

```
┌────────────────────────────── 共享 Web UI (web/) ──────────────────────────────┐
│  深色定制界面：首页 / 转写 / 字幕 / 样式 / 烧录 / 导出 / 模型 / 设置          │
│  无系统原生控件；标题栏、按钮、下拉、滑块、开关、对话框均为自绘组件            │
└───────────────┬───────────────────────────────────────────────────────────────┘
                │  HTTP + JSON  (127.0.0.1:<随机端口>)
      ┌─────────┴──────────┐
      │ Windows 原生宿主    │                         │ Android 原生宿主
      │ C++20 + WebView2   │                         │ Kotlin + WebView
      │ Win32 自绘标题栏    │                         │ 全屏沉浸式
      └─────────┬──────────┘                         └─────────┬──────────┘
   ┌────────────┼─────────────┐                    ┌────────────┼─────────────┐
   │ FFmpeg CLI │ sherpa-onnx │ ORT GenAI          │ FFmpegKit  │ sherpa-onnx │ ORT GenAI
   │ 烧录/转码   │ VAD+离线ASR  │ Qwen3.5-0.8B       │ 烧录/转码   │ VAD+离线ASR  │ Qwen3.5-0.8B
   └────────────┴─────────────┘                    └────────────┴─────────────┘
```

设计原则：

- **界面与能力解耦**：全部业务能力通过本机 HTTP JSON API 暴露；WebView 只加载 `http://127.0.0.1:<port>/`。
- **同一份前端**：`web/` 是唯一 UI 源码；构建时复制进 Windows 资源目录 / Android assets。
- **零外部网络依赖**：转写、纠错、烧录全部本地；网络只用于模型下载。
- **安装包最小化**：ASR 模型不随包；Qwen 按需求随包。运行时/FFmpeg/字体等小于必要体积。
- **本地优先**：项目与媒体不离开设备；不接第三方分析。

## 3. 目录

```
weiweiSub/
  web/                共享 UI（index.html / app.css / app.js / assets）
  windows/            C++ 源码、Win32 宿主、资源、构建与安装脚本
  android/            Kotlin 工程（WebView 宿主 + 本机 HTTP + 原生引擎）
  tools/              fetch.py、模型清单、构建脚本
  models/             开发期模型缓存（不进入源码交付）
  tests/              测试音频、接口回归脚本
  deliverables/       最终安装包、校验和、说明
  docs/               架构、API、构建、验收
```

## 4. 本机 HTTP API 约定

- 绑定 `127.0.0.1` 随机端口；只监听回环；启动后 WebView 导航到 `http://127.0.0.1:<port>/`。
- 请求/响应 `application/json; charset=utf-8`；媒体流 `GET /media?path=...` 支持 Range。
- 长任务（转写、纠错、烧录、下载）一律异步：`POST -> {jobId}`，轮询 `GET /api/job?id=<jobId>`。
- 所有路径为各自平台的本地绝对路径；安卓端使用应用私有目录中的副本。
- 错误统一：HTTP 4xx/5xx + `{ "ok": false, "error": "人类可读信息", "code": "..." }`。
- 静态资源：`GET /`、`/app.css` 等；禁止路径穿越。

### 4.1 接口清单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 版本、平台、能力、路径、Qwen 状态、FFmpeg 状态 |
| GET | `/api/models` | 模型列表与状态（含 Qwen 内置信息） |
| POST | `/api/models/download` | `{id}` 开始下载 |
| POST | `/api/models/cancel` | `{id}` 取消下载 |
| POST | `/api/models/remove` | `{id}` 删除已下载模型 |
| GET | `/api/job?id=` | 任务状态/进度/结果 |
| POST | `/api/media/pick` | 打开原生文件选择器并返回媒体信息 |
| POST | `/api/media/inspect` | `{path}` 读取媒体信息 |
| POST | `/api/media/waveform` | `{path, buckets}` 返回峰值数组 |
| POST | `/api/record/start` | 开始麦克风录音（若平台支持） |
| POST | `/api/record/stop` | 结束录音并返回媒体信息 |
| POST | `/api/transcribe` | `{path, modelId, language, maxChars}` 开始转写 |
| POST | `/api/llm/correct` | `{cues, level}` 开始 Qwen 校对 |
| POST | `/api/burn` | `{media, cues, style, crf, preset, outputName}` 烧录 |
| POST | `/api/export` | `{format, cues, style, title, includeTimestamps, includeSpeakers, outputName}` 导出 |
| GET | `/api/file?path=` | 读取导出文件内容（用于预览/复制） |
| POST | `/api/system/open` | `{path}` 打开文件或文件夹 |
| POST | `/api/system/share` | `{path}` 系统分享（Android） |
| GET | `/api/project` / POST `/api/project` | 最近项目持久化（可选，UI 同时使用 localStorage） |
| POST | `/api/quit` | 退出应用（Windows 可选） |

### 4.2 任务对象

```json
{
  "id": "tr_...",
  "type": "transcribe",
  "state": "running",
  "stage": "extract|vad|asr|merge|correct|burn|export|download|done|error|cancelled",
  "progress": 0.42,
  "message": "正在识别 12/34 段",
  "error": null,
  "result": null,
  "createdAt": 1766000000000,
  "updatedAt": 1766000000000
}
```

### 4.3 转写结果

```json
{
  "cues": [
    {"id":"c1","start":1230,"end":3560,"text":"大家好，欢迎来到本期节目。","speaker":"S1"}
  ],
  "language": "zh",
  "modelId": "sensevoice",
  "durationMs": 182340,
  "stats": {"speechMs": 120000, "segments": 12, "elapsedMs": 18300}
}
```

时间单位统一为**毫秒**（整数）。

### 4.4 样式对象

```json
{
  "font": "sans",
  "fontSize": 46,
  "bold": true,
  "textColor": "#FFFFFF",
  "outlineColor": "#000000",
  "outlineWidth": 3,
  "shadow": 1,
  "bgEnabled": false,
  "bgColor": "#000000",
  "bgOpacity": 0.55,
  "position": "bottom",
  "marginV": 56,
  "align": "center",
  "maxWidth": 84,
  "lineHeight": 1.25
}
```

- 字号基于 1080p 画布（ASS PlayResY=1080）；后端按视频实际分辨率等比换算，或在 ASS 中直接使用 PlayResX/Y 适配。
- `font`: `sans` / `serif` / `round` / `mono`；两端映射到实际系统字体并保证 libass 可找到。

### 4.5 模型注册表

| id | 名称 | 语言 | 体积 | 文件 | 来源 |
| --- | --- | --- | --- | --- | --- |
| `sensevoice` | SenseVoice Small（主模型） | 中/英/日/韩/粤 | ~226 MB | model.int8.onnx, tokens.txt | csukuangfj HF |
| `paraformer` | Paraformer 中文 | 中/英 | ~217 MB | model.int8.onnx, tokens.txt | csukuangfj HF |
| `whisper-base` | Whisper Base | 多语种 | ~153 MB | base-encoder.int8.onnx, base-decoder.int8.onnx, base-tokens.txt | csukuangfj HF |

内置：Silero VAD（~2 MB）、Qwen3.5-0.8B ONNX（~755 MB，CPU GenAI 格式）。
模型下载源可配置（默认 `https://hf-mirror.com`，失败回退 `https://huggingface.co`），带尺寸/哈希校验与断点重试。

## 5. 字幕识别管线

1. FFmpeg 抽取 16 kHz 单声道 PCM（WAV/原始 float32）。
2. Silero VAD（sherpa-onnx）检测语音段，段长上限 ~14s，最小静音 ~0.3s。
3. 对每个语音段调用所选离线识别模型（sherpa-onnx），语言参数按选择传入。
4. 段文本按标点与最大字数切分为字幕条；若模型给出 token 时间戳，用其对齐，否则在段内按字符数比例分配。
5. 合并过短片段、限制 CPS（每字/秒）与最长显示时长；保持时间单调、不重叠。
6. 可选：Qwen 校对（按批提交，逐条返回修改前后对照；只应用文本修改，不改时间）。
7. 前端可继续编辑；样式与时间修改实时保存到本地草稿。

## 6. Qwen 校对

- 模型：`Qwen3.5-0.8B` ONNX Runtime GenAI CPU（捆绑，唯一选项）。
- 输入：字幕条文本（按批，例如每批 10–16 条，带编号），要求只修正错别字、同音字、标点与明显口误，不改变意思、不增删内容；输出严格 JSON 数组。
- 生成：贪心/低温；限制输出 token；去除 `<think>` 段；解析失败时回退"逐条"模式或原样保留。
- 性能：Windows x64 上 Qwen3.5-0.8B CPU 约数 token/s；按批并行预填充；界面显示进度与取消。
- 平台：Windows 用 `onnxruntime-genai` C API；Android 用 GenAI Android AAR + JNI/Java API（若 AAR 不可用则降级为：Qwen 模型随包但提示"当前设备暂不支持"，不作为验收通过项）。

## 7. 平台实现

### Windows（`windows/`）
- C++20；Zig/MinGW 或 MSVC 工具链；`webview/webview`（单头/头文件库）嵌入 WebView2。
- 自建 Win32 无边框窗口 + 自绘标题栏（最小化/最大化/关闭/拖动）；DPI 感知。
- 本机 HTTP 服务：Winsock2 + 线程池；静态资源从安装目录 `web/` 读取；`/media` 支持 Range。
- 子进程：`ffmpeg.exe`（随包）；ASR 通过 `sherpa-onnx-c-api.dll`（随包，同 Python 2.0.1 包 DLL）；Qwen 通过 `onnxruntime-genai.dll` + `onnxruntime.dll`（随包）。
- 安装包：Inno Setup（或等价安装器），安装到 `%LOCALAPPDATA%\Programs\WeiweiSub` 或 `Program Files`，创建开始菜单/桌面快捷方式、卸载项；非绿色版。
- 媒体/输出路径使用原生文件对话框（IFileOpenDialog/IFileSaveDialog）。

### Android（`android/`）
- Kotlin，minSdk 24，targetSdk 35，arm64-v8a 发布；debug 加 x86_64 供模拟器。
- 单 Activity + WebView（无原生控件 UI；系统状态栏隐藏/沉浸式）；本地 `ServerSocket` HTTP 服务。
- 文件：SAF 选择并复制到 `files/media/`；输出写入 `Downloads/WeiweiSub`（MediaStore）并通过分享/打开。
- ASR：sherpa-onnx Android JNI + 模型按需下载；VAD + 离线识别。
- Qwen：ONNX Runtime GenAI Android AAR 随包；Qwen 模型放 assets 或首次启动从 APK 解压到私有目录（随包，不联网下载）。
- FFmpeg：ffmpeg-kit-full AAR（内置 libass），烧录/转码/提取音频。
- 构建：复用工作区 `android-dev` 的 JDK 21 / Gradle 8.9 / SDK / 签名；产出 release APK。

## 8. 安装包策略

- Windows：安装包内置 Qwen（~755 MB）+ FFmpeg + 运行时；ASR 模型首次使用时应用内下载。约 1.0–1.2 GB。
- Android：APK 内置 Qwen + FFmpeg + 运行时；ASR 模型应用内下载。约 800 MB–1 GB。
- 说明：Qwen 随包是按用户"不必进应用后再下载"的要求；若后续更看重首装体积，可切换为"Qwen 首次启动下载"开关（构建开关）。

## 9. 验收

见 `docs/ACCEPTANCE.md`；构建与测试命令见 `docs/BUILD.md`。
