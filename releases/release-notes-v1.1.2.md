# WeiweiSub v1.1.2 — Android 1.0.4（10-bit 原片预览 / 烧录提速 / 字幕 WYSIWYG / 图标与打开目录）+ Windows 1.1.0

本 Release 集中修复 Android 1.0.3 的用户反馈：Pocket 4P 10-bit 原片在 OPPO K3 上黑屏、Mate80 烧录慢、字幕字号/描边/透明度/配色与预览不一致、图标被截断、打开目录失败。Windows 1.1.0 安装包内容不变，一并提供。

## 下载

| 平台 | 文件 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| Android 7.0+ arm64 | [WeiweiSub-1.0.4.apk](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/WeiweiSub-1.0.4.apk) | 750.2 MiB（786,615,600 B） | `b50000dd06a7bf2fa57bc518e1191052417febe54dde4c457b85890398ba87bc` |
| Windows 10/11 x64 | [WeiweiSub-Setup-1.1.0.exe](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/WeiweiSub-Setup-1.1.0.exe) | 617.5 MiB（647,483,201 B） | `fa38c36f4879e5d8d0d63a28a8508ea5c904a71140e63835c79b1900eb53d6ff` |

校验文件：[SHA256SUMS.txt](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.2/SHA256SUMS.txt)

- Android 可直接覆盖 1.0.0–1.0.3，模型/项目保留。
- Windows 安装包与 v1.1.0 相同；本次只发 Android，Windows 1.1.0 用户无需重装。
- 旧 1.0.3 回退包：`WeiweiSub-1.0.3.apk`（本仓库本地 deliverables 保留；本 Release 不重复上传）。

## Android 1.0.4 修复内容

### 1. 10-bit / HDR / HEVC 原片预览（OPPO K3 黑屏）

- **根因**：WebView/MediaCodec 对 HEVC Main10/10-bit 支持因机型而异；Pocket 4P 原片在 WebView 中 `readyState=4`、`duration=16.78s`，但 **`videoWidth=0`/`videoHeight=0`**（无 error）；旧 stage 依赖 `aspect-ratio`，在 Chrome 83 上高度为 0。
- **修复**：`/api/media/preview` 按需生成 H.264 8-bit 720p 预览代理（AAC 直拷、去 DJI 数据轨、缓存、后台进度），原片仍用于 ASR/烧录；工作台显示“正在生成兼容预览… N%”，完成后自动切换；旧项目通过 `videoWidth=0`/error 自动触发。stage 改 `height:0 + padding-top` 并按视频宽高比，兼容老 WebView 与竖屏。
- **实测**：16.8s 原片 → 代理 `4,863,242 B`，H.264 Constrained Baseline yuv420p 1280×720 1993kbps + AAC 317kbps；工作台 `videoWidth=1280/720`；4 核模拟器软解首次约 1 分钟，缓存后秒开（OPPO K3 首次耗时取决于软解速度，会显示进度）。

### 2. 烧录提速

- OpenH264 默认实际单线程 → **`-threads 8`**（5s 1080p 基准 23.38s → **14.60s，约 1.6×**）；
- 新增硬件 H.264 编码 `h264_mediacodec` 探测（真实 0.5s MP4 校验；模拟器/无硬件编码器跳过；修正旧 `-f null` 误判）与超时回退；真机探测通过时编码走硬件；
- AAC 源 `-c:a copy`（DJI 音频原样保留）；显式 `-map 0:v:0 -map 0:a:0` 去掉 DJI 数据轨；关闭元数据；
- 烧录完成卡片显示“硬件编码（MediaCodec）”/“软件编码（OpenH264 8 线程）”与真实耗时/倍速，便于确认。
- 说明：FFmpegKit 的硬件 **解码** 不可用（surface NULL），解码仍为软件 HEVC；Mate80 2 分钟实测需真机确认（预计 1.0.3 的 2 分钟可明显下降；若硬件编码可用则更低）。模拟器无真实硬件编码器，耗时噪声大，不作为真机承诺。

### 3. 字幕 WYSIWYG / 描边 / 透明度 / 配色

- **预览不再比成片大 42%**：预览统一 1080p 基准（旧手机用 760 参考）。
- **成片不再比预览小 31%**：libass 字号 ≈ CSS 的 0.69×，ASS 字号统一 × `1.45` 补偿。
- **底框**：修正 `BorderStyle=3`（颜色放 OutlineColour、Outline=0.14em、Shadow=0）；黑底字幕正常显示，不再“像半透明/找不到”。
- **描边**：成片沿字向外；预览移除居中 `-webkit-text-stroke`（旧 WebView 不支持 paint-order → 字内黑边），改为 20 向 text-shadow 外描边环。
- **文字不透明度**：默认 100% 完全不透明；新增 50–100% 可调滑块，与底框不透明度独立。
- **选色**：文字 16 色、描边 10 色、底框 10 色（26 色块）+ 5 风格预设。
- **实时**：字号/不透明度/颜色/描边/位置即时更新预览、数值与摘要；烧录/ASS 导出共用同一份样式。
- **验证**：46px 预览/成片 normalized 文字宽 0.3544/0.3542；黑底 42 为 0.3231/0.3234；描边 4px↔预览 0.74px（×1080/199≈4px）；46→72 实时 8.48→13.27px；70% 文字半透、外描边不透明。

### 4. 图标与打开目录

- **图标**：旧 adaptive 把整张圆角图标铺满 108dp，被 ColorOS/HarmonyOS 遮罩截断；改为从 Windows `app-256.png` 提取纯波形 glyph，居中于 64dp 外接圆（<66dp 安全区，约 45.7×44.8dp）+ 108dp 渐变背景；legacy 为 44dp 圆角卡片 + glyph。App info 截图确认完整。
- **打开目录**：修复 `directoryDocId` 任意路径误映射成 Download；不再在 scoped storage 上 `mkdirs` 公共目录；直接目录 URI（交给系统文件管理器）失败/无 Activity 时自动回退 SAF 文件选择器并定位到 `Movies/WeiweiSub` 或 `Download/WeiweiSub`；错误信息给出实际保存路径。
- **实测**：直接打开 0.4s `mode=directory` → FilesActivity；回退 `mode=picker` → PickActivity 定位 `primary:Movies/WeiweiSub`。

## 截图（测试实拍）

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

### Windows 1.1.0（同 v1.1.0）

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

- 删除模型会删除本地模型文件，项目/字幕不受影响（1.0.3 起）。
- 10-bit 原片首次打开需生成兼容代理（原片不变；仅用于预览）；ASR/烧录仍用原片。长原片在旧手机上首次生成可能较久，会显示进度。
- 模拟器无真实硬件编码器且其 WebView 视频画面无法截屏；视频播放、10-bit 代理耗时（OPPO K3）、2 分钟烧录耗时/编码模式（Mate80）需真机确认。烧录完成卡片会显示编码模式与耗时，便于反馈。
- 本 Release 仅 Android 发版；Windows 1.1.0 安装包不变，Windows 源码已同步样式参数。
- 许可：Apache-2.0；第三方见 [THIRD_PARTY_NOTICES.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/THIRD_PARTY_NOTICES.md)。
