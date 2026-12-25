# WeiweiSub 字幕工作台

> 一个本机离线运行、深色定制的跨平台字幕工作台：**Windows 桌面应用** + **Android 应用**。
> 从「导入 / 录音 → 本地识别 → 字幕编辑 → 样式调整 → Qwen 校对 → FFmpeg 烧录 → 多格式导出」全链路在本机完成；不上传音视频、不需要账号，只有首次下载 ASR 模型时联网。

- 仓库：<https://github.com/liuweiyuan260/WeiweiSub>
- 最新发布：<https://github.com/liuweiyuan260/WeiweiSub/releases/latest>
- 当前版本：**Windows 1.1.2** / **Android 1.0.4**（同属 Release `v1.1.3`）

## 下载

| 平台 | 安装包 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| Windows 10/11 x64 | [WeiweiSub-Setup-1.1.2.exe](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/WeiweiSub-Setup-1.1.2.exe) | 647,503,461 B（617.5 MiB） | `1a6cd3c19c483d9c3a537128098030e004c7d989ce3284fba0081b16f0fbf6f1` |
| Android 7.0+ arm64 | [WeiweiSub-1.0.4.apk](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/WeiweiSub-1.0.4.apk) | 750.2 MiB（786,615,600 B） | `b50000dd06a7bf2fa57bc518e1191052417febe54dde4c457b85890398ba87bc` |
| 源码归档 | [WeiweiSub-v1.1.3-source.zip](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/WeiweiSub-v1.1.3-source.zip) | 81,930,191 B（78.1 MiB） | `e9d83146a75f86d3af13e22e8fe64751ea8689ba71668e4f92ba1db8f493f1a3` |

> 校验文件：[SHA256SUMS.txt](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/SHA256SUMS.txt)。Windows 安装包/Android APK 均为自签名；Windows SmartScreen 提示「未知发布者」时选「更多信息 → 仍要运行」，Android 首次安装需允许「未知来源应用」。

## 截图

以下均为实际测试时截取的界面（Windows 为共享 UI + 真实后端，Android 为 Android 11 模拟器实测）。

| Windows 首页 | Windows 字幕工作台 |
| --- | --- |
| ![Windows 首页](docs/screenshots/ui-home-1440.png) | ![Windows 字幕工作台](docs/screenshots/ui-studio-transcribed-1440.png) |

| Windows 存储与路径（v1.1） | Windows 选择位置/迁移 |
| --- | --- |
| ![存储与路径](docs/screenshots/ui-settings-storage-1440.png) | ![选择位置](docs/screenshots/ui-storage-picker-1440.png) |

| Windows 样式 | Windows AI 校对结果 |
| --- | --- |
| ![样式](docs/screenshots/ui-style-1440.png) | ![AI 校对](docs/screenshots/ui-studio-ai-applied-1440.png) |

| Windows 模型中心 | Windows 导出 |
| --- | --- |
| ![模型中心](docs/screenshots/ui-models-1440.png) | ![导出](docs/screenshots/ui-export-1440.png) |

| Windows 烧录 | Windows 真实后端存储页 |
| --- | --- |
| ![烧录](docs/screenshots/ui-burn-1440.png) | ![真实存储页](docs/screenshots/win-v11-storage-settings.png) |

| Android 首页（FFmpeg n8.1.2） | Android 导入（SAF → 工作台） |
| --- | --- |
| ![Android 首页](docs/screenshots/android-v101-home-fixed.png) | ![Android 导入](docs/screenshots/android-v101-imported.png) |

| Android 识别（SenseVoice） | Android AI 校对（Qwen） |
| --- | --- |
| ![Android 识别](docs/screenshots/android-v101-transcribed2.png) | ![Android AI 校对](docs/screenshots/android-v101-ai-review.png) |

| Windows 烧录默认 46px（1.1.1 实拍，1.1.2 同 UI） | Windows 烧录黑底 42px |
| --- | --- |
| ![Windows 默认](docs/screenshots/windows-v111-burn-default.png) | ![Windows 黑底](docs/screenshots/windows-v111-burn-box.png) |

| Windows 文字不透明度 70% |
| --- |
| ![Windows 70%](docs/screenshots/windows-v111-burn-opacity70.png) |

更多截图见 [`docs/screenshots/`](docs/screenshots/)。

## 功能

- **本地识别**：sherpa-onnx + ONNX Runtime；应用内下载模型：
  - SenseVoice Small int8（约 226 MB，推荐主模型；逐字时间戳 + ITN，中/英/日/韩/粤）
  - Paraformer 中文 int8（约 216 MB；无标点/无 ITN/无时间戳，适合纯中文口播）
  - Whisper Base int8（约 153 MB；多语种，中文可能输出繁体）
  - Silero VAD 随包内置；模型下载支持进度、取消、断点续传与 SHA-256 校验。
- **Qwen3.5-0.8B 本地校对**：随安装包/APK 内置，无需应用内下载；逐条修正错别字与标点，展示前/后对照，默认不静默改写，可校验、回退、撤销。
- **字幕编辑与样式**：逐句编辑、时间轴/波形、字号/字体/描边/底框/位置/行高/对齐，实时预览；ASS 导出与烧录共用样式。
- **FFmpeg 烧录**：Windows 内置 FFmpeg 7.1（libass/libx264）；Android 使用 FFmpegKit 8.1.7（FFmpeg n8.1.2、libass/fontconfig、libopenh264，16KB 页对齐），支持进度与取消。
- **多格式导出**：SRT / VTT / ASS / TXT / LRC；TXT 可选时间戳/说话人；Android 导出到 `Download/WeiweiSub`，烧录到 `Movies/WeiweiSub`。
- **深色自绘界面**：Windows 为 C++20 Win32 无边框窗口 + 内嵌 WebView2（独立桌面应用，不是浏览器）；Android 为 Kotlin WebView 壳 + 本机 HTTP 服务；两端共享同一套自绘 web UI（无 CDN/外链/第三方前端库）。
- **Windows v1.1 存储路径可配置**：模型、录音、导出、烧录视频目录可改到 D 盘等；< 8 GiB 低空间提示与一键迁移；模型下载/导出/烧录/迁移前空间校验。详见 [docs/WINDOWS.md](docs/WINDOWS.md)。
- **Windows 1.1.2**：修复 Windows 预览 `/api/media/preview` 404（H.264 直放 + 10-bit/HEVC 自动 720p H.264 代理）；修复 UAC 后仍无法删除/保存（强制授权 target+Users + ACE 级校验，本机已验证）；字幕样式与 Android 1.0.4 对齐；安装时一次 UAC，之后无需管理员运行。
- **Android 1.0.4**：10-bit/HDR/HEVC 原片按需兼容预览、烧录提速、字幕 WYSIWYG/底框/外描边/文字不透明度/26 色块、安全区图标、打开目录修复；含 1.0.1–1.0.3 的 FFmpeg/ASR/Qwen/导出/模型管理修复。

## 版本更新

### Windows 1.1.0（2026-12-19）

针对 C 盘空间不足，新增 **设置 → 存储与路径**：

- 模型、录音、字幕导出、烧录视频四类大体积目录可改到其他盘；默认仍在 C 盘用户目录。
- 任一目录所在盘 < 8 GiB 时，首页/设置/模型中心/侧边栏提示，并推荐可用空间最大的非系统盘（如 `D:\WeiweiSub`）；可一键「迁移到推荐位置」或逐项更改/迁移。
- 迁移前校验目标盘（源大小 + 256 MB），不足则拒绝；模型/导出/视频迁移旧文件，录音仅新录音生效；同名冲突自动改名。
- 模型下载前检查目标盘（模型大小 + 256 MB）；导出/烧录前检查最低余量；不足时给出可操作的中文错误与更改入口。
- 安装向导支持简体中文/英文，安装目录可选（`DisableDirPage=no`）；内置 Qwen 与安装目录固定，C 盘紧张时可安装到 D 盘或卸载后重装到 D 盘（用户数据保留）。
- 细节与验证：[docs/WINDOWS.md](docs/WINDOWS.md)、[docs/QA_REPORT.md](docs/QA_REPORT.md)（存储专项 214/214、独立 E2E 45/45、旧回归 29/29）。

### Windows 1.1.2（2026-12-25）

用户反馈两个 Windows 1.1.1 问题，均已复现并修复：

- **预览“接口不存在: /api/media/preview”**：共享前端进入工作台/样式页会无条件调用 `/api/media/preview`；Android 1.0.4 有这个接口，Windows 1.1.1 没有 → 实测 Windows 1.1.1 返回 HTTP 404，预览被错误遮罩压暗（视频可能仍在后面播放）。1.1.2 新增 Windows 接口：H.264 8-bit 直接返回原文件；10-bit/HEVC/HDR 生成 1280×720 H.264 代理（libx264 crf23/AAC 160k，`cache/previews` 缓存，原片不动）。实测 16.78s 10-bit 原片代理 **7.7s** 完成（2,806,636 B，H.264 1280×720 + AAC）；重复打开命中缓存；`/media` HEAD 200/Range 206。
- **允许 UAC 后仍不能删除模型/保存**：本机 ACL 为 `Users:(OI)(CI)(RX,W)`（无 DELETE），残留 `.weiwei-write-test-*.tmp` 证明能写不能删；日志显示 UAC helper 4 次 `acl repair: OK`、**没有 acl grant**，ACL 未变。根因：helper 以自己的提权令牌做“创建+删除”自测（Administrators Full 永远通过）→ 跳过授权；另修 `icacls` 失败仍 exit 0 和 `GetEffectiveRightsFromAclW` 把 Administrators 组算进去的误判。现改为：`--repair-permissions` 强制对四个配置目录执行 `icacls /grant <target>:(OI)(CI)M /T` + `*S-1-5-32-545:(OI)(CI)M /T`（target 由安装器 `{username}`/Fix-Permissions/自动提权传入）；ACE 级校验（忽略 Administrators/SYSTEM，递归要求 DELETE）；管理员运行应用也自动补授权；`--check-permissions` 只读诊断。
- **本机最终验收**：安装 1.1.2 + 允许 UAC → 日志 `force-grant` ×4 → `FIXED (force-grant)`（8/3/8/3 项）；ACL 出现 `Users:(OI)(CI)(M)` 与 `tangliming:(OI)(CI)(M)`；`--check-permissions` → `WEIWEI_CHECK OK`；用户确认普通运行删除模型/保存导出正常、预览错误消失。
- 安装末尾一次 UAC 用于授权（只改 settings.json 当前四个存储目录及其内容，不改父目录根）；若取消，首次启动再请求或运行安装目录 `Fix-Permissions.cmd`；之后无需管理员。
- 构建：`WeiweiSub-Setup-1.1.2.exe` 647,503,461 B / SHA `1a6cd3c1…`；详见 `deliverables/windows-1.1.2-test-log.txt`（仓库内 `docs/WINDOWS.md §13`）。

### Windows 1.1.1（2026-12-21，历史）

用户反馈：Windows 端保存/删除模型、导出文件失败，管理员运行才正常；另需把 Android 1.0.4 的字幕样式修复同步进 Windows 安装包。

- **目录权限根因**：存储目录指向 `D:\WeiweiSub\{models,recordings,exports,videos}`，该文件夹 ACL 为 `SYSTEM:F / Administrators:F / Users:(RX,W)`——普通用户能写但**没有删除权限**；删模型/替换导出需要删除/改名，所以失败，管理员（Full）就正常。`D:\` 根对普通用户只有 `RX`，管理员/提升进程创建的目录会继承这种“只写不可删”ACL。**注册表不能授予 NTFS 权限**，正确做法是给目录授予当前用户 Modify。
- **修复**：① 安装器为 `%LOCALAPPDATA%\WeiweiSub\...` 默认数据目录授予 Users Modify，并在安装结束用一次 UAC 运行 `WeiweiSub.exe --repair-permissions` 修复 `settings.json` 中已有自定义目录（如 `D:\WeiweiSub`）；② 应用在启动/更改迁移存储位置后自动检查“创建+删除”临时文件，失败则 `icacls /grant <当前用户>:(OI)(CI)M /T` 复测；纯 GUI 启动仍不足时自动弹一次 UAC 修复；③ 安装目录提供 `Fix-Permissions.cmd` 一键修复；新建/迁移目录立即校验授权。之后**无需管理员运行**。
- **样式对齐 Android 1.0.4**：共享 `web/` 更新（1080p 预览基准、20 向 text-shadow 外描边、底框、textOpacity、26 色块、实时）；`burn.cpp` 增加 `textOpacity`、底框 `BorderStyle=3 + OutlineColour`、字号 ×1.45 补偿；版本 1.1.0→1.1.1。
- **实测**：`--version` 1.1.1；headless `/api/health` 1.1.1；12s 1080p 烧录 3 条 14.2–14.3s；默认 46px/黑底 42px/文字不透明度 70% 成片抽帧正常。截图：`windows-v111-burn-default.png`、`windows-v111-burn-box.png`、`windows-v111-burn-opacity70.png`。
- 说明：安装时会出现一次 UAC 用于授权目录；之后普通运行。若取消 UAC，首次启动会再请求一次，或运行 `Fix-Permissions.cmd`。旧 1.1.0 仍在 `v1.1.1`。

### Android 1.0.4（2026-12-20/21）

用户真机反馈（OPPO K3 / ColorOS 11.1 / 骁龙 710；华为 Mate80；Pocket 4P 10-bit 1080p30 原片）：

- **10-bit 原片黑屏**：原片在 WebView 中 
readyState=4 但 videoWidth=0；新增按需 H.264 720p 预览代理（/api/media/preview，缓存、后台进度、AAC 直拷、去 DJI 数据轨），原片仍用于 ASR/烧录；stage 改 padding-top 兼容老 WebView 并按视频宽高比。实测代理 H.264 Constrained Baseline yuv420p 1280×720 + AAC，工作台 videoWidth=1280。
- **烧录提速**：OpenH264 -threads 8（5s 1080p 基准 23.38s→14.60s，约 1.6×）+ 硬件 h264_mediacodec 编码探测/超时回退（模拟器跳过；旧 -f null 误判已修）+ AAC 直拷；完成卡片显示编码模式与真实耗时/倍速。FFmpegKit 硬件解码不可用（surface NULL）；Mate80 2 分钟实测需真机确认。
- **字幕 WYSIWYG**：预览统一 1080p 基准（旧手机预览大 42%）；ASS 字号补偿 1.45（libass≈0.69×CSS，旧成片小 31%）；底框 BorderStyle=3 颜色改放 OutlineColour（旧版无底框，像透明）；预览改 20 向 text-shadow 外描边（旧 -webkit-text-stroke 向字内描黑）；textOpacity 默认 100% 且 50–100% 可调；色块 26 个；实时滑块。实测 46px：预览/成片 normalized 文字宽 0.3544/0.3542；黑底 42：0.3231/0.3234。
- **图标**：改为 66dp 安全区内纯波形 glyph + 108dp 渐变背景（旧 full-bleed 被遮罩截断）；legacy 44dp 卡片。App info 截图确认完整。
- **打开目录**：修任意路径误映射 Download、scoped storage 下 mkdirs、OEM 无目录 Activity；直接打开失败自动回退 SAF 选择器并定位输出目录；错误信息带保存路径。实测直接 mode=directory（0.4s）与回退 mode=picker。
- 测试：50/50 JVM（新增 StyleAssTest 6）、APK 校验 PASS；release **786,615,600 B / SHA b50000dd…**，versionCode 5。详见 [docs/ANDROID.md §11.6](docs/ANDROID.md)、deliverables/android-1.0.4-test-log.txt。
- 注：Windows 已升级为 **1.1.2**（Release v1.1.3），含同样的字号补偿/文字不透明度/底框/26 色块，以及预览 404 与 UAC 权限修复（见上）。

### Android 1.0.3（2026-12-19）

用户真机反馈模型中心文字溢出、无法删除模型、图标不好看：

- **根因**：模型卡片的长来源 URL 撑宽移动端网格（1fr 隐含 min-width:auto），.view 横向裁切 → 右侧「当前默认/设为默认」显示不全，垃圾桶删除图标被挤出屏幕。**不是没有删除功能，是按钮被溢出遮挡。**
- **修复**：网格/卡片/元信息 min-width:0；来源 URL 改为 .mc-meta-text 真正省略号；名称/描述任意换行；删除改为带文字「🗑 删除模型」按钮；移动端操作区独占一行；确认弹窗适配 393px。
- **删除实测**（Android 11 模拟器）：确认后 POST /api/models/remove -> 200；files/models/ 仅剩 silero_vad.onnx；toast「已删除 SenseVoice Small，释放 228 MB」；卡片回到「下载模型」；默认模型删除后徽标消失（项目/字幕不受影响，下次需重下）。
- **图标**：gen_icons.py 改为从 windows/resources/app-256.png 生成 mipmap（48–192px）+ 108dp 全幅自适应前景 + mipmap-anydpi-v26（背景 #0B0E14），删除旧纯色条矢量图标；系统 App info 截图确认与 Windows 同款。
- 模拟器实测：#view 横向 scrollWidth=clientWidth=383、document 393=视口 393，无溢出；删除按钮 x=103..185 完整可见；44 项 JVM 单测通过；release **786,769,244 B / SHA 7f698cd1…**，versionCode 4。
- 截图：docs/screenshots/android-v103-models-fixed.png、android-v103-models-deleted.png、android-v103-icon-appinfo.png。

### Android 1.0.2（2026-12-19）

1.0.1 修复（用户真机反馈「FFmpeg unknown / 导入媒体失败：com.arthenica.ffmpegkit.FFmpegKitConfig」）：

- 补 `smart-exception-java/common 0.2.1`（AAR 不自带，`FFmpegKitConfig` 初始化失败的根因；与鸿蒙无关，任何 Android 设备都会中）；
- FFmpegKit 6.0-2.LTS → 维护版 **8.1.7**（同 API，FFmpeg n8.1.2，16KB 页对齐，含 libopenh264）；
- 烧录移除不存在的 `libx264`，改 `libopenh264`（失败回退 `mpeg4`）；
- 修复 sherpa-onnx 把文件模型当 assets 校验导致的 VAD/ASR 加载失败；
- 修复 Qwen 原生 `applyChatTemplate` 崩溃（改手写 ChatML，与 Windows 一致）；
- 修复 Android 11 MediaStore 导出 SRT/VTT 失败。

1.0.2 修复：

- 导出文件名被系统追加 `.txt`（`名字.srt.txt` → `名字.srt`）：1.0.1 为绕过 `Download` 限制把字幕 MIME 写成 `text/plain`，被 MediaProvider 强制补 `.txt`；现改为 TXT 保持 `text/plain`，SRT/VTT/ASS/LRC 用 `application/octet-stream` 保留原后缀，并回读 MediaStore 实际文件名。
- 实测（Android 11 x86_64 模拟器）：FFprobe/波形/SenseVoice ASR（3 段 3 条）、Qwen 校对（2/2、3/3）、五种导出（`.srt/.vtt/.txt/.ass/.lrc`）、libopenh264+libass 烧录、SAF 导入 UI、重名 `(2)` 与中文/空格名全部通过；44 项 JVM 单测通过。

> 旧 1.0.0/1.0.1 已导出的 `*.srt.txt` 不会自动改名，删除后重新导出即可。详见 [docs/ANDROID.md §11](docs/ANDROID.md)。

## 安装与使用

### Windows

1. 关闭正在运行的旧版，运行 `WeiweiSub-Setup-1.1.2.exe`；安装目录页可选 `D:\Programs\WeiweiSub`（默认 `%LOCALAPPDATA%\Programs\WeiweiSub`）。安装末尾会请求**一次 UAC** 用于修复已有存储目录权限（如 `D:\WeiweiSub`）；允许后即可，之后**无需管理员运行**（若取消，首次启动会再请求一次，或运行安装目录里的 `Fix-Permissions.cmd`）。
2. 安装末尾会弹出一次 UAC（用于修复已有存储目录权限，如 `D:\WeiweiSub`）；请允许。之后启动 WeiweiSub（独立桌面窗口），**无需管理员运行**。若取消了 UAC，首次启动会再请求一次，或双击安装目录里的 `Fix-Permissions.cmd`。
3. C 盘空间不足时：**设置 → 存储与路径** → 「迁移到推荐位置」或逐项「更改位置」；新目录会自动授予当前用户修改/删除权限。
4. 进入 **模型中心** 下载至少一个识别模型（推荐 SenseVoice，约 226 MB）；Qwen 已内置。
5. 首页导入音视频/录音 → 识别 → 编辑 → AI 校对 → 样式 → 烧录 → 导出。
6. 卸载：设置 → 应用 → WeiweiSub 或安装目录 `unins000.exe`；用户数据、模型、设置与作品保留。

### Android

1. 安装 `WeiweiSub-1.0.4.apk`（Android 7.0+，arm64，推荐 8 GB+ 内存）；可覆盖 1.0.0–1.0.3，模型与项目保留。
2. 模型中心下载识别模型；Qwen 已内置；设置页只读展示路径（模型在应用私有目录，导出/视频在 `Download/WeiweiSub`、`Movies/WeiweiSub`）。
3. 导入（系统文件选择器复制到私有目录）/录音 → 识别 → 编辑/AI 校对/样式/烧录/导出。
4. 导出/烧录文件在系统 Downloads/WeiweiSub、Movies/WeiweiSub，可在结果页打开/分享。

## 从源码构建

仓库包含两端源码、共享 `web/`、Android 依赖 AAR（`android/app/libs/`，约 135 MB）和文档；**不包含** Qwen 模型（755 MB）、ASR 模型（约 600 MB）、Windows 运行时二进制（FFmpeg/sherpa/ORT/Qwen）与工具链（Zig/Inno Setup）；这些在 [docs/WINDOWS_TOOLCHAIN.md](docs/WINDOWS_TOOLCHAIN.md)、[docs/ANDROID.md](docs/ANDROID.md) 中有获取与构建说明。

- **Android**：JDK 21 + Android SDK 35 + Gradle 8.9。把 Qwen 13 文件放到项目根的 `_models/qwen/cpu/`（Android 构建脚本会同步到 APK assets；勿提交到 git），然后：
  ```powershell
  cd android
  gradle :app:testDebugUnitTest -PskipQwen=true --offline
  gradle :app:assembleRelease --offline   # 需 android/keystore.properties + 自备 keystore
  ```
  debug 包（含 x86_64，可用模拟器）用 `gradle :app:assembleDebug -PskipQwen=true`。
- **Windows**：C++20 + `zig c++`（MinGW-w64 目标）+ vendored WebView2 + Inno Setup 6.4.3；`_third/win/` 放 FFmpeg 7.1、sherpa-onnx 2.0.1、ONNX Runtime 1.32、GenAI 0.20、Qwen，`_models/qwen/cpu/` 放 Qwen；详见 [docs/WINDOWS.md](docs/WINDOWS.md) 与 [docs/WINDOWS_TOOLCHAIN.md](docs/WINDOWS_TOOLCHAIN.md)。
- 本仓库不包含发布签名私钥与密码（`android/keys/`、`keystore.properties` 已被忽略）；`android/keystore.properties.example` 为模板。

## 模型与隐私

- 所有识别、校对、烧录均在本机完成；应用不上传音视频、不需要账号。
- Qwen3.5-0.8B（Apache-2.0）随包内置；ASR 模型不随包，首次使用需从模型源下载（默认 hf-mirror，失败回退 huggingface；支持校验/续传）。
- Qwen 0.8B 纠错能力有限（评测 28 条命中 14/28：标点 8/8、同音字 4/14），界面提供前后对照、校验、回退、撤销，不要当作全自动校对。
- ASR 模型差异：SenseVoice 带逐字时间戳/ITN；Paraformer 无标点/无 ITN/无时间戳；Whisper Base 中文可能繁体。
- 模型清单与 SHA-256：[tools/model_registry.json](tools/model_registry.json)、[docs/MODELS.md](docs/MODELS.md)。

## 已知限制

- v1 不做说话人分离、翻译、批量队列、DaVinci/Premiere 集成、云同步/自动更新。
- Android 真机：1.0.1 的 FFmpeg/ASR/Qwen 已由用户在华为鸿蒙（卓易通）确认可用；1.0.2 导出、1.0.3 模型中心/删除、1.0.4 预览/烧录/字幕/图标/打开目录在 Android 11 x86_64 模拟器验证；真机上的 1.0.4 10-bit 代理耗时（OPPO K3）、2 分钟烧录耗时/编码模式（Mate80）、图标、打开目录、触摸选择文件、真实录音、分享/打开仍建议复测。
- Windows 真机：1.1.2 的 UAC 权限修复已在用户机验证（force-grant/FIXED、ACL Users+用户 M、`WEIWEI_CHECK OK`、用户确认删除/导出正常）；Windows 预览代理接口已实测（H.264 直放/10-bit 7.7s）；Windows 预览像素级对齐未单独量测（烧录侧已验证）。
- Android `libmat.so`（onnxruntime-genai 0.20）仍为 4KB 页对齐；16KB 页设备上仅 Qwen 可能加载失败（FFmpeg/ASR 已 16KB 对齐）。
- 原生文件夹选择器（Windows `IFileOpenDialog`）、WebView2 窗口交互、完整安装/卸载需在普通桌面点验；Windows 1.0 已由用户真实运行，1.1 沿用同一安装/窗口工程并新增存储页。
- Windows 安装包/Android APK 未使用商业代码签名；无自动更新。
- 更多细节与验收项：[docs/QA_REPORT.md](docs/QA_REPORT.md)、[docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。

## 仓库结构

```text
weiweiSub/
├─ windows/        C++20 Win32/WebView2 宿主、存储/API/烧录/Qwen 实现、Inno Setup 安装脚本
├─ android/        Kotlin 工程（WebView 壳、本机 HTTP、sherpa/FFmpegKit/GenAI JNI）
├─ web/            两端共享的自绘界面（无外部依赖）
├─ docs/           架构、API、模型、UI、平台实现、验收、QA 与测试截图
├─ tests/          识别/校对/存储/字幕切分测试与参考实现、样本音频
├─ tools/          model_registry.json 与辅助脚本
└─ README.md / LICENSE / THIRD_PARTY_NOTICES.md
```

详细文档：[架构](docs/ARCHITECTURE.md) · [API 契约](docs/API.md) · [模型](docs/MODELS.md) · [UI](docs/UI.md) · [Windows](docs/WINDOWS.md) · [Android](docs/ANDROID.md) · [QA 报告](docs/QA_REPORT.md) · [验收](docs/ACCEPTANCE.md)。

## 许可

本项目代码以 **Apache License 2.0** 发布，见 [LICENSE](LICENSE)；第三方组件（sherpa-onnx、ONNX Runtime / GenAI、Qwen3.5-0.8B、FFmpeg / FFmpegKit、libass、fontconfig、libopenh264、smart-exception、webview/webview、Inno Setup 等）的许可与归属见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
