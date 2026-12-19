# 更新日志

## v1.1.0 — 2026-12-19

首个公开仓库版本：**Windows 1.1.0** + **Android 1.0.2**。

### Windows 1.1.0

- 新增「设置 → 存储与路径」：模型 / 录音 / 字幕导出 / 烧录视频四类目录可改到其他盘（D 盘等），立即生效。
- 低空间提示（< 8 GiB）：首页横幅、设置页、模型中心、侧边栏提示；推荐可用空间最大的非系统盘（如 `D:\WeiweiSub`）；支持一键「迁移到推荐位置」与逐项迁移。
- 迁移前空间校验（源大小 + 256 MB）；模型/导出/视频迁移旧文件，录音仅新录音生效；同名冲突自动改名 `名称 (2).ext`。
- 模型下载前空间校验（模型大小 + 256 MB）；导出/烧录最低余量校验；不足时给出可操作的中文错误与更改入口。
- 安装向导支持简体中文/英文，安装目录可选；存储设置保存在 `<dataDir>\settings.json`。
- 修复/保持：识别、Qwen 校对、FFmpeg 烧录、五格式导出、模型下载回归 29/29；存储专项 214/214、独立 E2E 45/45。

### Android 1.0.1 / 1.0.2

- **FFmpeg 修复**：补 `smart-exception-java/common 0.2.1`（`FFmpegKitConfig` 初始化失败根因，任何设备都会触发）；FFmpegKit 6.0-2.LTS → 维护版 8.1.7（FFmpeg n8.1.2、16KB 对齐、libass/fontconfig/libopenh264）。
- **烧录**：移除不存在的 `libx264`，改 `libopenh264`（失败回退 `mpeg4`）。
- **ASR/VAD**：修复 sherpa-onnx 将 filesDir 文件模型按 assets 校验；SenseVoice 实测通过。
- **Qwen**：移除会 SIGABRT 的原生 `applyChatTemplate`，改手写 ChatML（含 `<think>` 预填）；模拟器实测 2/2、3/3 修正。
- **导出**：修复 Android 11 `Download` 对字幕 MIME 的限制；1.0.2 进一步修复导出文件名被追加 `.txt`（`名字.srt.txt` → `名字.srt`），并回读 MediaStore 实际文件名。
- **验证**：Android 11 x86_64 模拟器实测 FFprobe / 波形 / ASR / Qwen / 五种导出 / 烧录 / SAF 导入 / 导出后缀；44 项 JVM 单测通过；真机华为鸿蒙（卓易通）确认 FFmpeg/ASR/Qwen 可用。

### 已知限制

- Qwen 0.8B 能力有限（评测 28 条命中 14/28）；不承诺全自动校对。
- Android `libmat.so`（GenAI 0.20）仍为 4KB 页对齐，16KB 页设备上仅 Qwen 可能加载失败。
- 真机触摸选择文件、真实录音、分享/打开、真机下载模型仍建议复测；详见 `docs/ANDROID.md §11`。
- Windows 原生文件夹选择器/WebView2 窗口、完整安装卸载需普通桌面点验；详见 `docs/WINDOWS.md`、`docs/QA_REPORT.md`。
