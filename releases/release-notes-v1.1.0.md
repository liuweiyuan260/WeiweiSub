# WeiweiSub v1.1.0 — Windows 1.1.0 / Android 1.0.2

本机离线的跨平台字幕工作台：sherpa-onnx 本地识别、Qwen3.5-0.8B 本地校对、FFmpeg 字幕烧录、SRT/VTT/ASS/TXT/LRC 导出；Windows 为 C++20 独立桌面窗口（内嵌 WebView2），Android 为 Kotlin WebView + 本机 HTTP 应用。

## 下载

| 平台 | 文件 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| Windows 10/11 x64 | [WeiweiSub-Setup-1.1.0.exe](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.0/WeiweiSub-Setup-1.1.0.exe) | 617.5 MiB | `fa38c36f4879e5d8d0d63a28a8508ea5c904a71140e63835c79b1900eb53d6ff` |
| Android 7.0+ arm64 | [WeiweiSub-1.0.2.apk](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.0/WeiweiSub-1.0.2.apk) | 750.1 MiB | `d7e6fdd4f41933edb270e869f96fca3823be7293b6af92818876166e6aab3f9c` |

校验文件：[SHA256SUMS.txt](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.0/SHA256SUMS.txt)

- Windows 安装包：中文/英文向导；安装目录可选（C 盘紧张可选 `D:\Programs\WeiweiSub`）；内置 Qwen3.5-0.8B 与 FFmpeg；ASR 模型在应用内下载。
- Android APK：arm64-v8a；内置 Qwen 与 FFmpegKit 8.1.7；ASR 模型在应用内下载；可直接覆盖 1.0.0/1.0.1，保留模型与项目。
- 两端均自签名：Windows SmartScreen 选「更多信息 → 仍要运行」；Android 允许「未知来源应用」。

## 截图（测试实拍）

| Windows 首页 | Windows 字幕工作台 |
| --- | --- |
| ![Windows 首页](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-home-1440.png) | ![Windows 字幕工作台](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-studio-transcribed-1440.png) |

| Windows 存储与路径（新） | Windows 迁移/选择位置（新） |
| --- | --- |
| ![存储与路径](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-settings-storage-1440.png) | ![选择位置](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-storage-picker-1440.png) |

| Windows 样式 | Windows AI 校对 |
| --- | --- |
| ![样式](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-style-1440.png) | ![AI 校对](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-studio-ai-applied-1440.png) |

| Windows 模型中心 | Windows 导出 |
| --- | --- |
| ![模型中心](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-models-1440.png) | ![导出](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-export-1440.png) |

| Windows 烧录 | Android 首页（FFmpeg n8.1.2） |
| --- | --- |
| ![烧录](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/ui-burn-1440.png) | ![Android 首页](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/android-v101-home-fixed.png) |

| Android 导入（SAF → 工作台） | Android 识别（SenseVoice） |
| --- | --- |
| ![Android 导入](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/android-v101-imported.png) | ![Android 识别](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/android-v101-transcribed2.png) |

| Android AI 校对（Qwen） |
| --- |
| ![Android AI 校对](https://raw.githubusercontent.com/liuweiyuan260/WeiweiSub/v1.1.0/docs/screenshots/android-v101-ai-review.png) |

## Windows 1.1.0 重点：C 盘空间不足怎么办

- **设置 → 存储与路径**：模型 / 录音 / 字幕导出 / 烧录视频四类目录可改到 D 盘等，立即生效。
- 目录所在盘 **< 8 GiB** 时提示并推荐位置（如 `D:\WeiweiSub`）；支持「迁移到推荐位置」或逐项「更改位置」；迁移前校验目标盘（源大小 + 256 MB），不足会拒绝。
- 模型下载前校验（模型大小 + 256 MB）；导出/烧录前最低余量校验；不足时弹窗可直接跳转更改。
- 应用配置/日志（`%LOCALAPPDATA%\WeiweiSub`，体积小）与安装目录/内置 Qwen（约 1 GB）固定；安装向导可选安装目录，C 盘紧张建议装到 D 盘；移动安装目录可卸载后重装（用户数据保留）。
- 验证：存储专项 **214/214**、独立 E2E **45/45**、旧功能回归 **29/29**（真实三模型迁移 627 MB、迁移后导出/烧录、重启持久化、忙碌 409、空间不足 409、非法路径 400、恢复默认等）。

## Android 1.0.2 重点：FFmpeg / ASR / Qwen / 导出修复

1.0.0 在华为鸿蒙（卓易通）真机出现 `FFmpeg unknown`、导入报 `com.arthenica.ffmpegkit.FFmpegKitConfig`。根因不是鸿蒙，而是 AAR 缺 `smart-exception`：

- 补 `smart-exception-java/common 0.2.1`；FFmpegKit 升级到维护版 **8.1.7**（FFmpeg n8.1.2、16KB 页对齐、libass/fontconfig/libopenh264）。
- 烧录改 `libopenh264`（失败回退 `mpeg4`）；修复 sherpa 文件模型校验；Qwen 改手写 ChatML（避开原生 `applyChatTemplate` SIGABRT）。
- 修复 Android 11 导出 SRT/VTT 被拒；**1.0.2** 修复导出文件名被追加 `.txt`（`名字.srt.txt` → `名字.srt`），TXT 保持 `.txt`，重名/中文/空格正常。
- 模拟器实测：FFprobe 16,776 ms / 1280×720、波形 200 peaks、SenseVoice 3 段 3 条（15.6 s）、Qwen 2/2 与 3/3 修正、五种格式导出、libopenh264 烧录（1280×720、16.8 s 视频约 6.5 s 出片）、SAF 导入 UI；44 项 JVM 单测通过。
- 已知：旧版导出的 `*.srt.txt` 不会自动改名（删除后重导）；`libmat.so`（GenAI 0.20）仍 4KB 对齐，16KB 页设备上仅 Qwen 可能失败；真机触摸选择/录音/分享建议复测。

## 验证与文档

- [README](https://github.com/liuweiyuan260/WeiweiSub/blob/main/README.md)
- [docs/QA_REPORT.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/docs/QA_REPORT.md) · [docs/ACCEPTANCE.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/docs/ACCEPTANCE.md)
- [docs/WINDOWS.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/docs/WINDOWS.md) · [docs/ANDROID.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/docs/ANDROID.md)
- [docs/MODELS.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/docs/MODELS.md) · [docs/UI.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/docs/UI.md)

## 已知限制

- Qwen 0.8B 校对能力有限（评测 28 条命中 14/28；标点 8/8、同音字 4/14），默认不静默改写，请配合前后对照使用。
- v1 不做说话人分离、翻译、批量队列、DaVinci/Premiere 集成、云同步/自动更新。
- Windows 原生文件夹选择器/WebView2 窗口与完整安装卸载、Android 真实录音/触摸选择/分享/真机下载模型仍建议在普通真机环境点验；详见 docs。
- 模型与工具链不随源码仓库分发；从源码构建见 docs/WINDOWS_TOOLCHAIN.md 与 docs/ANDROID.md。

## 许可

本项目代码 Apache-2.0；第三方组件（FFmpeg/FFmpegKit、sherpa-onnx、ONNX Runtime/GenAI、Qwen、libass、libopenh264、webview 等）许可见 [THIRD_PARTY_NOTICES.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/THIRD_PARTY_NOTICES.md)。
