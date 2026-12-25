# 更新日志

## v1.1.3 — 2026-12-25（Windows 1.1.2 + Android 1.0.4）

- Windows 1.1.2：修复预览 `/api/media/preview` 404（H.264 直放；10-bit/HEVC 生成 720p H.264 代理，缓存；实测 16.78s 原片 7.7s）。
- Windows 1.1.2：修复 UAC 后仍无法删除/保存——根因是 UAC helper 提权自测通过即跳过授权；改为强制授权 target+Users、ACE 级校验、`--target-user`、管理员运行也自动修复、`--check-permissions`。
- 本机验收：安装 1.1.2 + UAC → force-grant/FIXED（8/3/8/3）、ACL Users/tangliming M、`WEIWEI_CHECK OK`、用户确认删除/导出正常；预览错误消失。
- Windows 1.1.2：647,503,461 B，SHA-256 `1a6cd3c19c483d9c3a537128098030e004c7d989ce3284fba0081b16f0fbf6f1`。
- Android 1.0.4 不变（与 v1.1.2 相同）。

## v1.1.2 — 2026-12-21（Windows 1.1.1 + Android 1.0.4）

- 10-bit/HDR/HEVC 原片按需生成 H.264 720p 预览代理（缓存/进度/原片不变）；修复 OPPO K3 等旧 WebView 黑屏与 stage 塌陷。
- 烧录：硬件 H.264 编码探测+超时回退、OpenH264 8 线程（基准约 1.6×）、AAC 直拷、完成卡片显示编码模式与耗时。
- 字幕 WYSIWYG：预览/成片统一 1080p 基准、libass 字号补偿 1.45、底框正确、外描边、文字不透明度（默认 100%/可调）、26 色块、实时调节。
- 图标：66dp 安全区纯波形 glyph + 渐变背景；打开目录：修复映射/scoped storage/OEM 无 Activity，失败自动 SAF 选择器。
- Android 1.0.4：786,615,600 B，SHA-256 b50000dd06a7bf2fa57bc518e1191052417febe54dde4c457b85890398ba87bc；50/50 单测。
- Windows 1.1.1：重构建；合入 Android 1.0.4 字幕样式（字号 ×1.45、底框、外描边、文字不透明度、26 色块、1080p 预览基准）；修复存储目录 ACL（`D:\WeiweiSub` 缺 DELETE → 删模型/导出失败、管理员才正常）：安装器默认目录授权 + post-install 一次 UAC 修复 + 应用自愈 + `Fix-Permissions.cmd`；安装包 647,492,044 B（617.5 MiB） / SHA `2f009f22687e71d58634d36aa05c7de0a15aae7ca3d6c7983c0e4b1e72947dc1`。

## v1.1.1 — 2026-12-19（Android 1.0.3）

- 修复模型中心横向溢出：长来源 URL 不再撑宽卡片；来源显示真正省略号；名称/描述自动换行。
- 修复「无法删除模型」：根因是溢出把删除图标挤出屏幕；删除改为带文字「删除模型」按钮（移动端独占一行），并完整实测确认弹窗→删除→本地文件删除→UI 回到未下载。
- Android 图标改为与 Windows 同款：由 windows/resources/app-256.png 生成 mipmap + 108dp 自适应前景 + mipmap-anydpi-v26，移除旧纯色条矢量图标。
- Android 1.0.3：786,769,244 B，SHA-256 7f698cd13f00acab98182eddb6529d88c4d7482a9b51578844bc7197d7024d8c；44/44 JVM 单测。
- Windows 1.1.0 内容不变（本 Release 同时提供同一安装包）。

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
