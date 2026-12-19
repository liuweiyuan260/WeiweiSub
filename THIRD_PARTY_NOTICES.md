# 第三方组件与许可声明

WeiweiSub 自身代码以 Apache License 2.0 发布（见 `LICENSE`）。发布包内包含或依赖以下第三方组件；其版权与许可归各自作者所有。发布包中不包含任何商业签名证书；ASR 模型由应用在首次使用时从上游模型仓库下载，不随本仓库分发。

| 组件 | 用途 | 许可 / 归属 |
| --- | --- | --- |
| sherpa-onnx 2.0.1 / 2.0.4（k2-fsa） | 本地语音识别 / Silero VAD | Apache-2.0；<https://github.com/k2-fsa/sherpa-onnx> |
| ONNX Runtime 1.32.0（Microsoft） | 本地推理运行时 | MIT；<https://github.com/microsoft/onnxruntime> |
| ONNX Runtime GenAI 0.20.0（Microsoft） | Qwen 本地生成 | MIT；<https://github.com/microsoft/onnxruntime-genai> |
| Qwen3.5-0.8B（Alibaba Qwen） | 本地错别字/标点校对（随包内置） | Apache-2.0；<https://github.com/QwenLM/Qwen> |
| Silero VAD（Silero Team） | 语音活动检测（随包内置） | MIT；<https://github.com/snakers4/silero-vad> |
| FFmpeg 7.1（Windows，gyan.dev essentials 构建） | 解码、烧录（libass/libx264）、转码 | GPL v3（该构建启用 GPL 组件）；<https://ffmpeg.org/>、<https://www.gyan.dev/ffmpeg/builds/> |
| FFmpegKit 8.1.7（ffmpegkit-maintained 维护版） | Android 端 FFmpeg 封装 | LGPL v3（FFmpeg 部分）；<https://github.com/ffmpegkit-maintained/ffmpeg> |
| libass | 字幕渲染（ASS/SSA） | ISC；<https://github.com/libass/libass> |
| fontconfig / FreeType | 字体发现与渲染 | MIT / FTL；<https://www.freedesktop.org/wiki/Software/fontconfig/>、<https://freetype.org/> |
| libopenh264（Cisco） | Android 端 H.264 软件编码 | BSD-2-Clause；<https://github.com/cisco/openh264> |
| smart-exception-java / common 0.2.1 | FFmpegKit 运行库依赖 | BSD-3-Clause；<https://github.com/tanersener/smart-exception> |
| webview/webview（vendored，Windows） | 轻量 WebView2 封装 | MIT；<https://github.com/webview/webview> |
| Microsoft Edge WebView2 Runtime | Windows 内嵌浏览器运行时（系统组件，不随包分发） | Microsoft 许可；<https://developer.microsoft.com/microsoft-edge/webview2/> |
| Inno Setup 6.4.3 | Windows 安装包构建工具（安装包内含其运行时） | Inno Setup License；<https://jrsoftware.org/isinfo.php> |
| AndroidX / Kotlin / Coroutines | Android 应用基础库 | Apache-2.0；<https://developer.android.com/jetpack/androidx>、<https://kotlinlang.org/> |
| FFmpeg 解码/编码相关库（Android） | 随 FFmpegKit 8.1.7 分发 | 对应 FFmpeg / 各库许可（LGPL v3；libass ISC；FreeType FTL 等） |

## 合规说明

- **Windows 安装包**内置的 FFmpeg 为 gyan.dev **essentials** 构建（含 GPL 组件，如 libx264），发布包按 GPL v3 要求随附本声明及相应源码获取方式；FFmpeg 源码见 <https://ffmpeg.org/download.html>，构建配置见 gyan.dev。若需纯 LGPL 分发，可改用 LGPL 构建并相应调整烧录编码器。
- **Android APK** 使用维护版 FFmpegKit 8.1.7（LGPL v3；不含 x264，使用 libopenh264 软件编码），其源码与构建说明见 <https://github.com/ffmpegkit-maintained/ffmpeg>；FFmpeg 源码见 <https://ffmpeg.org/>。
- ASR 模型（SenseVoice / Paraformer / Whisper Base）由用户在应用内下载，各自许可见模型上游页面；本仓库不分发模型权重。
- Qwen3.5-0.8B 权重随 Windows 安装包 / Android APK 内置（13 个文件，754,680,410 B），按 Apache-2.0 分发；模型卡与许可见 Qwen 官方仓库。
- 若你基于本仓库再分发安装包，请保留本声明，并自行确认所选用 FFmpeg 构建与模型许可的合规性。
