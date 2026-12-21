# WeiweiSub v1.1.2 — Windows 1.1.1（目录权限修复 + 样式对齐）+ Android 1.0.4（10-bit 原片预览 / 烧录提速 / 字幕 WYSIWYG / 图标 / 打开目录）

本 Release 同时更新两端：

- **Windows 1.1.1**：重构建，合入与 Android 1.0.4 相同的字幕样式修复（字号补偿、底框、外描边、文字不透明度、26 色块、预览基准），并修复用户反馈的「保存/删除模型、导出文件失败，管理员运行才正常」——根因是存储目录的 NTFS 权限（不是注册表），现在安装时与首次运行时会一次性授予当前用户 Modify，此后不需要管理员运行。
- **Android 1.0.4**：Pocket 4P 10-bit 原片在 OPPO K3 黑屏 → 按需 H.264 兼容预览；Mate80 烧录慢 → 硬件编码优先 + OpenH264 8 线程 + AAC 直拷；字幕 WYSIWYG/描边/透明度/26 色块；安全区新图标；打开目录直接打开 + SAF 兜底。

## 下载（全部为 v1.1.2 资产）

| 平台 | 文件 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| Windows 10/11 x64 | [WeiweiSub-Setup-1.1.1.exe](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/WeiweiSub-Setup-1.1.1.exe) | 647,492,044 B（617.5 MiB）（2f009f22…） | `2f009f22687e71d58634d36aa05c7de0a15aae7ca3d6c7983c0e4b1e72947dc1` |
| Android 7.0+ arm64 | [WeiweiSub-1.0.4.apk](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/WeiweiSub-1.0.4.apk) | 750.2 MiB（786,615,600 B） | `b50000dd06a7bf2fa57bc518e1191052417febe54dde4c457b85890398ba87bc` |
| 源码归档 | [WeiweiSub-v1.1.2-source.zip](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/WeiweiSub-v1.1.2-source.zip) | 81,922,630 B（78.1 MiB） | `116be5ef270860dc63a86387bce3f2b87f774ff7e1085771014ca50c4f73f183` |

校验文件：[SHA256SUMS.txt](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/SHA256SUMS.txt)

- Android 可直接覆盖 1.0.0–1.0.3，模型/项目保留；旧 1.0.3 在 `v1.1.1`。
- Windows 可直接覆盖 1.1.0；旧 1.1.0 仍在 `v1.1.1`。
- 本次只有 v1.1.2 是最新；首页下载表已全部指向 v1.1.2。

## Windows 1.1.1 修复

### 1. 保存/删除模型、导出文件失败（管理员运行才正常）

**根因（已在本机复现）**：你的存储目录指向 `D:\WeiweiSub\{models,recordings,exports,videos}`，该文件夹 ACL 为
`SYSTEM:F / Administrators:F / Users:(RX,W)`——普通用户能写，但**没有删除权限（缺 DELETE/MODIFY）**。
模型的下载/删除、导出文件的替换/清理需要删除/改名，所以普通运行报失败；管理员（Full Control）就正常。
`D:\` 根目录对普通用户只有 `RX`，所以任何由管理员/提升进程创建的文件夹都会继承这种“只写不可删”的 ACL。
**注册表不能改变 NTFS 权限**（没有这种开关），正确做法是给目录授予当前用户 Modify。

**修复（安装时 + 首次运行 + 一键工具）**：

- **安装器**：新增 `[Dirs]` 为默认数据目录（`%LOCALAPPDATA%\WeiweiSub\...`）授予 Users Modify；安装结束自动以一次 UAC 运行 `WeiweiSub.exe --repair-permissions --elevated --data-dir ...`，修复 `settings.json` 中已有的自定义目录（如 `D:\WeiweiSub`）。
- **应用自愈**：启动与每次更改/迁移存储位置后，检查 4 个目录能否「创建+删除」临时文件；不能则自动 `icacls /grant <当前用户>:(OI)(CI)M /T` 并复测。纯 GUI 启动若仍不足，自动弹出**一次** UAC 修复（`--repair-permissions`），成功后后续运行不再需要管理员。
- **一键工具**：安装目录内新增 `Fix-Permissions.cmd`（也在本次 Release 附件/本地 deliverables 中），双击后一次 UAC 即可修复当前配置的目录。
- **新建/迁移的目录**：创建后立即校验并授予当前用户 Modify，避免再次继承“只写不可删”。
- 说明：不需要、也不建议长期“以管理员身份运行”；安装时/首次运行那一次 UAC 是授权目录权限，之后普通运行即可删除模型、覆盖导出、迁移文件。

**验证**：本机 `D:\WeiweiSub` ACL 已确认缺 DELETE（`Users:(RX,W)`）；新代码的 `canWriteDeleteDir` 用 `GENERIC_WRITE|DELETE + DELETE_ON_CLOSE` 实测创建+删除，失败即触发授权；`--repair-permissions` 已在可写测试目录验证成功路径，并会在安装器 UAC 步骤/`Fix-Permissions.cmd` 中修复真实目录（DSH 工具会话是 Low 完整性，无法代替普通用户验证 D:\ 写入；安装后请点一次删除模型确认）。

### 2. 字幕样式对齐 Android 1.0.4

- 共享 `web/` 已更新（与 Android 1.0.4 相同）：预览统一 1080p 基准、20 向 text-shadow 外描边、底框 CSS、textOpacity 滑块、26 色块、实时样式、stage padding-top。
- `burn.cpp` 新增 `textOpacity`、底框 `BorderStyle=3 + OutlineColour + 0.14em padding`、`Shadow=0`、libass 字号补偿 **×1.45**（旧 Windows 成片比预览小约 31%）。
- 版本号 1.1.0 → **1.1.1**（`--version`、boot、安装器、健康检查、卸载项）。
- 实测（headless）：`--version` 1.1.1；`/api/health` version 1.1.1；12s 1080p 烧录 3 条均 14.2–14.3s；默认 46px / 黑底 42px / 文字不透明度 70% 成片抽帧正常（底框可见、文字半透、外描边不透明）。
- 截图：`windows-v111-burn-default.png`、`windows-v111-burn-box.png`、`windows-v111-burn-opacity70.png`（Release 资产）。
- 说明：Windows 预览像素级对齐本次未单独截屏量测（无 GUI 交互验证）；burn 侧已实测；Android 1.0.4 有 preview↔burn 像素级 0.3544/0.3542 对齐数据。

## Android 1.0.4 修复（同 v1.1.2 前一版说明）

### 3. 10-bit / HDR / HEVC 原片预览（OPPO K3 黑屏）

- 原片 WebView `readyState=4` 但 `videoWidth=0`；新增 `/api/media/preview` 按需生成 H.264 8-bit 720p 代理（AAC 直拷、去 DJI 数据轨、缓存、后台进度），原片仍用于 ASR/烧录；stage 改 padding-top 兼容老 WebView 与竖屏。
- 实测：代理 H.264 Constrained Baseline yuv420p 1280×720 + AAC；工作台 `videoWidth=1280/720`；4 核模拟器软解首次约 1 分钟，缓存后秒开。

### 4. 烧录提速

- `-threads 8`（5s 1080p 基准 23.38s → 14.60s，约 1.6×）；硬件 `h264_mediacodec` 编码探测（真实 0.5s MP4；模拟器跳过）+ 超时回退；AAC `-c:a copy`；去 DJI 数据轨；完成卡片显示编码模式/耗时/倍速。
- FFmpegKit 硬件解码不可用（surface NULL）；Mate80 2 分钟实测需真机确认。

### 5. 字幕 WYSIWYG / 描边 / 透明度 / 配色

- 预览统一 1080p；ASS 字号 ×1.45；底框修复；20 向 text-shadow 外描边；`textOpacity` 默认 100%、50–100% 可调；26 色块；实时。
- 实测：46px 预览/成片 normalized 文字宽 0.3544/0.3542；黑底 42：0.3231/0.3234；描边 4px↔预览 0.74px；46→72 实时 8.48→13.27px。

### 6. 图标与打开目录

- 图标：66dp 安全区纯波形 glyph + 108dp 渐变背景；App info 确认不截断。
- 打开目录：修复路径误映射/scoped storage/OEM 无 Activity；直接打开失败自动 SAF 选择器定位输出目录；实测 `mode=directory` 0.4s、`mode=picker` 正确。

## 截图（测试实拍）

### Windows 1.1.1

| 烧录默认 46px | 黑底 42px（底框/无阴影） |
| --- | --- |
| ![Windows 默认](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-v111-burn-default.png) | ![Windows 黑底](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-v111-burn-box.png) |

| 文字不透明度 70%（外描边不透明） |
| --- |
| ![Windows 70%](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-v111-burn-opacity70.png) |

### Android 1.0.4

| 预览（默认 46px） | 成片（同一 46px） |
| --- | --- |
| ![预览](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-preview-wysiwyg.png) | ![成片](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-burn-wysiwyg.png) |

| 黑底字幕预览（42px / 0.72） | 黑底字幕成片 |
| --- | --- |
| ![黑底预览](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-preview-box.png) | ![黑底成片](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-burn-box.png) |

| 10-bit 原片兼容预览（进度） | 10-bit 原片烧录成片 |
| --- | --- |
| ![兼容预览](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-proxy-progress.png) | ![原片烧录](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-burn-original10bit.png) |

| 新图标（安全区） | 样式实时调整（72px / 黄字 / 70%） |
| --- | --- |
| ![图标](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-icon.png) | ![实时样式](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-style-realtime.png) |

| 打开目录回退（SAF 选择器） |
| --- |
| ![打开目录回退](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-picker.png) |

| Android 首页（FFmpeg n8.1.2） | Android 导入（SAF → 工作台） |
| --- | --- |
| ![Android 首页](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-home.png) | ![Android 导入](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-import.png) |

| Android 识别（SenseVoice） | Android AI 校对（Qwen） |
| --- | --- |
| ![Android 识别](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-asr.png) | ![Android AI 校对](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/android-ai.png) |

### Windows 界面（1.1.0 实拍，1.1.1 界面相同）

| Windows 首页 | Windows 字幕工作台 |
| --- | --- |
| ![Windows 首页](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-home.png) | ![Windows 字幕工作台](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-studio.png) |

| Windows 存储与路径（v1.1） | Windows 选择位置/迁移 |
| --- | --- |
| ![存储与路径](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-storage.png) | ![选择位置](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-picker.png) |

| Windows 样式 | Windows AI 校对 |
| --- | --- |
| ![样式](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-style.png) | ![AI 校对](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-ai.png) |

| Windows 模型中心 | Windows 导出 |
| --- | --- |
| ![模型中心](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-models.png) | ![导出](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-export.png) |

| Windows 烧录 |
| --- |
| ![烧录](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/windows-burn.png) |

## 说明

- Windows 安装时会出现一次 UAC（用于修复已有存储目录权限与写入默认目录 ACL）；**之后无需管理员运行**。如果取消 UAC，安装仍完成，首次启动会再请求一次；也可双击安装目录里的 `Fix-Permissions.cmd`（或在管理员 CMD 运行 `WeiweiSub.exe --repair-permissions`）。
- Android 10-bit 原片首次打开需生成兼容代理（原片不变）；长原片在旧手机上首次生成可能较久，会显示进度。
- 模拟器无真实硬件编码器且其 WebView 视频画面无法截屏；OPPO K3 代理耗时、Mate80 2 分钟烧录耗时/编码模式需真机确认（完成卡片会显示）。
- 本 Release 同时包含最新 Android 与 Windows；首页 README 下载表/链接均为 v1.1.2。
- 许可：Apache-2.0；第三方见 [THIRD_PARTY_NOTICES.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/THIRD_PARTY_NOTICES.md)。
