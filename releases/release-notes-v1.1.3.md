# WeiweiSub v1.1.3 — Windows 1.1.2（预览 404 修复 + UAC 权限修复）+ Android 1.0.4

本 Release 是 v1.1.2 的 Windows 修复版：Android 1.0.4 不变；Windows 升到 **1.1.2**，修掉两个用户实测问题：

1. Windows 打开视频预览时弹出「无法生成兼容预览：接口不存在: /api/media/preview」；
2. 允许 UAC 后仍无法删除模型/保存导出（根因是 UAC helper 未实际授权）。

## 下载（全部为 v1.1.3 资产）

| 平台 | 文件 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| Windows 10/11 x64 | [WeiweiSub-Setup-1.1.2.exe](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/WeiweiSub-Setup-1.1.2.exe) | 647,503,461 B（617.5 MiB） | `1a6cd3c19c483d9c3a537128098030e004c7d989ce3284fba0081b16f0fbf6f1` |
| Android 7.0+ arm64 | [WeiweiSub-1.0.4.apk](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/WeiweiSub-1.0.4.apk) | 750.2 MiB（786,615,600 B） | `b50000dd06a7bf2fa57bc518e1191052417febe54dde4c457b85890398ba87bc` |
| 源码归档 | [WeiweiSub-v1.1.3-source.zip](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/WeiweiSub-v1.1.3-source.zip) | 81,930,191 B（78.1 MiB） | `e9d83146a75f86d3af13e22e8fe64751ea8689ba71668e4f92ba1db8f493f1a3` |

校验文件：[SHA256SUMS.txt](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/SHA256SUMS.txt)

- Windows 可直接覆盖 1.1.0/1.1.1；Android 可直接覆盖 1.0.0–1.0.3；数据/模型/项目保留。
- 旧 Windows 1.1.1 留在 `v1.1.2`；旧 Android 1.0.3 留在 `v1.1.1`。

## Windows 1.1.2 修复

### 1. 预览「接口不存在: /api/media/preview」

**根因**：Android 1.0.4 的共享前端在进入工作台/样式页时**无条件调用** `/api/media/preview`；Android 1.0.4 有这个接口，但 Windows 1.1.1 后端没有。实测 Windows 1.1.1：`POST /api/media/preview` → HTTP 404 `{"error":"接口不存在: /api/media/preview"}`；所以 Windows 每个视频项目都会弹错误遮罩（视频本身可能仍在后面播放），Android 正常。

**修复**：

- `probeMedia` 增加 `videoCodec` / `pixFmt` / `needsPreviewProxy`（忽略 attached-pic mjpeg 流）；
- 新增 Windows `POST /api/media/preview`：
  - H.264 8-bit 4:2:0：直接返回原文件（`needed:false`），不等待；
  - 10-bit / HEVC / HDR：后台生成 1280×720 H.264 8-bit 代理（`libx264 veryfast crf23`、AAC 160k、`+faststart`），缓存到 `cache/previews/pv_<hash>.mp4`（path+size+mtime），`.part` 原子改名；重复打开命中缓存；原片不动，ASR/烧录仍用原片。
- 实测（1.1.2 headless）：H.264 样本立即 `{previewPath:原文件, needed:false}`；Pocket 4P 10-bit HEVC 16.78s 原片 job **7.7s** 完成，代理 **2,806,636 B**，`H.264 High yuv420p 1280×720 1167kbps + AAC 160k`；`/media` HEAD 200、Range 206；再次请求命中缓存。
- Android 1.0.4 前端与后端不变。

### 2. UAC 后仍不能删除模型/保存导出

**复现（本机 1.1.1 实际状态）**：

- `D:\WeiweiSub\{models,recordings,exports,videos}` 的 ACL 仍是 `SYSTEM:F / Administrators:F / Users:(OI)(CI)(RX,W)` —— 只有写，**没有 DELETE/MODIFY**；目录里残留 `.weiwei-write-test-*.tmp`（owner=tangliming），是“能写不能删”的物证；
- 日志 18:07:44（安装器 UAC helper）：4 个目录全打印 `acl repair: OK`，**没有任何 `acl grant` 行**；ACL 未变。
- **根因**：1.1.1 的 `repairStoragePermissions()` 先用**当前进程 token**做“创建+删除”自测；UAC helper 提权后 Administrators 是 Full，自测永远通过 → 跳过 `icacls /grant`。所以 UAC 不是“改坏”，而是**什么都没做**；普通用户仍然只有写。
- 还修了两个隐蔽坑：`icacls` 处理失败也常返回 exit 0；`GetEffectiveRightsFromAclW` 会把用户的 Administrators 组成员算进去而误判 Full。

**修复**：

- `--repair-permissions`（安装器 UAC / `Fix-Permissions.cmd` / 应用自动提权）改为**强制授权**：对四个配置目录执行
  `icacls <dir> /grant <targetUser>:(OI)(CI)M /T /C /Q` 与 `icacls <dir> /grant *S-1-5-32-545:(OI)(CI)M /T /C /Q`（`BUILTIN\Users`，SID 不随语言变化）；
- `--target-user` 由安装器 `{username}`、`Fix-Permissions.cmd` 的 `%USERNAME%`、应用自动提权的当前用户传入；若 UAC 使用另一个管理员账号，Users 组兜底；
- 新增 **ACE 级校验**：只计 target/Users/Authenticated Users/Everyone，**忽略 Administrators/SYSTEM**；目录与每个文件都要求 DELETE（Windows Modify 含 DELETE，不含 FILE_DELETE_CHILD，故不要求后者）；递归检查；失败不再假报 OK；
- 若用户以管理员身份运行应用，启动时也会自动 force-grant 一次，让普通账号/Users 获得 Modify；
- 安装目录提供 `Fix-Permissions.cmd` 一键修复；`--check-permissions` 只读诊断；`--help` 可查。
- **本机实测（安装 1.1.2 并允许 UAC 后）**：
  - 日志：`acl repair: force-grant target=tangliming` ×4 → `FIXED (force-grant) ... checked=8/3/8/3`；
  - ACL：`D:\WeiweiSub\models` 出现 `BUILTIN\Users:(OI)(CI)(M)` 和 `LAPTOP-UISLVST5\tangliming:(OI)(CI)(M)`；
  - `WeiweiSub.exe --check-permissions --target-user tangliming --data-dir "%LOCALAPPDATA%\WeiweiSub"` → `WEIWEI_CHECK OK ...`（四个目录 8/3/8/3 项）；
  - 用户确认：普通运行（非管理员）删除模型、保存/覆盖导出正常。
- 说明：只授权 `settings.json` 里当前生效的四个存储目录（及其内容）；不修改其父目录 `D:\WeiweiSub` 根（该根仍为 Users:RX,W，不影响子目录内删除/写入），也不改安装目录或任意其他文件夹。UAC 仅在安装/修复时一次；之后无需管理员运行。

## Android 1.0.4（与 v1.1.2 相同）

- 10-bit/HDR/HEVC 原片按需生成 H.264 720p 预览代理（缓存、进度、原片不变）；OPPO K3 黑屏修复；
- 烧录：硬件 H.264 编码探测 + 超时回退、OpenH264 8 线程（5s 1080p 基准 23.38s→14.60s，约 1.6×）、AAC 直拷；
- 字幕 WYSIWYG：1080p 预览基准、libass 字号 ×1.45、底框、外描边、文字不透明度（默认 100%/50–100%）、26 色块、实时；
- 66dp 安全区图标；打开目录直接打开 + SAF 选择器兜底。
- 真机仍需确认：OPPO 首次代理耗时、Mate80 2 分钟烧录耗时/编码模式。

## 截图（测试实拍）

### Windows

| 烧录默认 46px（1.1.1 实拍，界面同 1.1.2） | 黑底 42px |
| --- | --- |
| ![Windows 默认](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/windows-v111-burn-default.png) | ![Windows 黑底](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/windows-v111-burn-box.png) |

| 文字不透明度 70% | Windows 字幕工作台 |
| --- | --- |
| ![Windows 70%](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/windows-v111-burn-opacity70.png) | ![Windows 工作台](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/windows-studio.png) |

| Windows 首页 | Windows 存储与路径 |
| --- | --- |
| ![Windows 首页](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/windows-home.png) | ![Windows 存储](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/windows-storage.png) |

### Android 1.0.4

| 预览（默认 46px） | 成片（同一 46px） |
| --- | --- |
| ![预览](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-preview-wysiwyg.png) | ![成片](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-burn-wysiwyg.png) |

| 黑底字幕预览（42px / 0.72） | 黑底字幕成片 |
| --- | --- |
| ![黑底预览](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-preview-box.png) | ![黑底成片](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-burn-box.png) |

| 10-bit 原片兼容预览（进度） | 10-bit 原片烧录成片 |
| --- | --- |
| ![兼容预览](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-proxy-progress.png) | ![原片烧录](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-burn-original10bit.png) |

| 新图标（安全区） | 样式实时调整（72px / 黄字 / 70%） |
| --- | --- |
| ![图标](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-icon.png) | ![实时样式](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-style-realtime.png) |

| 打开目录回退（SAF 选择器） | Android 首页 |
| --- | --- |
| ![打开目录回退](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-picker.png) | ![Android 首页](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-home.png) |

| Android 识别（SenseVoice） | Android AI 校对（Qwen） |
| --- | --- |
| ![Android 识别](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-asr.png) | ![Android AI 校对](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.3/android-ai.png) |

更多截图见仓库 [`docs/screenshots/`](https://github.com/liuweiyuan260/WeiweiSub/tree/main/docs/screenshots)。

## 说明

- Windows 安装末尾需要**一次 UAC**（修复已有存储目录权限）；允许后普通运行即可。若取消，首次启动会再请求一次，或双击安装目录 `Fix-Permissions.cmd`（管理员 PowerShell 也可：`icacls "D:\WeiweiSub" /grant "%USERNAME%:(OI)(CI)M" /T /C`）。
- 本次只改 Windows；Android 1.0.4 与 v1.1.2 相同。
- 10-bit 原片首次预览需生成代理（原片不变）；长原片在旧手机上首次生成可能较久；Windows 代理生成速度较快（16.78s 原片约 7.7s）。
- 许可：Apache-2.0；第三方见 [THIRD_PARTY_NOTICES.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/THIRD_PARTY_NOTICES.md)。
