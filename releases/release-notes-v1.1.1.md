# WeiweiSub v1.1.1 — Android 1.0.3（模型管理 / 图标修复）+ Windows 1.1.0

本 Release 重点修复 Android 模型中心：**文字溢出导致「当前默认/设为默认」被裁切、删除按钮被挤出屏幕**，并把删除改成明确的「删除模型」按钮；Android 图标改用与 Windows 相同的图标。Windows 1.1.0 安装包内容不变，一并提供。

## 下载

| 平台 | 文件 | 大小 | SHA-256 |
| --- | --- | --- | --- |
| Android 7.0+ arm64 | [WeiweiSub-1.0.3.apk](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/WeiweiSub-1.0.3.apk) | 750.3 MiB（786,769,244 B） | `7f698cd13f00acab98182eddb6529d88c4d7482a9b51578844bc7197d7024d8c` |
| Windows 10/11 x64 | [WeiweiSub-Setup-1.1.0.exe](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/WeiweiSub-Setup-1.1.0.exe) | 617.5 MiB（647,483,201 B） | `fa38c36f4879e5d8d0d63a28a8508ea5c904a71140e63835c79b1900eb53d6ff` |

校验文件：[SHA256SUMS.txt](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/SHA256SUMS.txt)

- Android 可直接覆盖 1.0.0/1.0.1/1.0.2，模型/项目保留；旧版 1.0.2 模型中心溢出导致点不到删除按钮，建议升级。
- Windows 安装包与 v1.1.0 相同（存储路径可配置、低空间迁移）；已安装 Windows 1.1.0 的用户无需重装。

## Android 1.0.3 修复内容

1. **模型中心文字/卡片溢出**：模型来源 URL 很长，移动端网格 `1fr` 隐含 `min-width:auto`，把卡片撑宽；`.view` 又横向裁切，导致右侧「当前默认/设为默认」显示不全、删除图标被挤出屏幕。现已修 `minmax(0,1fr)` / `min-width:0`，来源改为真正省略号（`.mc-meta-text`），名称/描述允许换行。
2. **删除模型**：不是没有删除功能，是按钮被溢出遮挡。删除按钮改为带文字的「🗑 删除模型」，移动端独占一行；确认弹窗适配 393px。
3. **删除实测**（Android 11 x86_64 模拟器）：确认后 `POST /api/models/remove -> 200`，`228 MB` 模型目录删除；toast「已删除 SenseVoice Small，释放 228 MB」；卡片回到「下载模型」；默认徽标消失；项目/字幕不受影响（下次使用需重下）。
4. **Android 图标**：由 `windows/resources/app-256.png` 生成 mipmap（48/72/96/144/192）+ 108dp 全幅自适应前景 + `mipmap-anydpi-v26`（背景 `#0B0E14`）；移除旧纯色条矢量图标。系统 App info 显示与 Windows 同款深色波形图标。
5. 版本：`1.0.3` / versionCode 4；44 项 JVM 单测通过；APK 校验 PASS；1.0.1/1.0.2 的 FFmpeg/ASR/Qwen/导出修复全部保留。

## 截图（测试实拍）

### Android 1.0.3

| 模型中心（修复后，无横向溢出） | 删除模型后（回到「下载模型」） |
| --- | --- |
| ![Android 模型中心](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/android-models-fixed.png) | ![Android 删除模型后](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/android-models-deleted.png) |

| Android 新图标（与 Windows 同款） | 删除确认弹窗（demo 390px） |
| --- | --- |
| ![Android 图标](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/android-icon.png) | ![删除确认](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/android-delete-confirm.png) |

| Android 首页（FFmpeg n8.1.2） | Android 导入（SAF → 工作台） |
| --- | --- |
| ![Android 首页](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/android-home.png) | ![Android 导入](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/android-import.png) |

| Android 识别（SenseVoice） | Android AI 校对（Qwen） |
| --- | --- |
| ![Android 识别](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/android-asr.png) | ![Android AI 校对](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/android-ai.png) |

### Windows 1.1.0（同 v1.1.0）

| Windows 首页 | Windows 字幕工作台 |
| --- | --- |
| ![Windows 首页](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-home.png) | ![Windows 字幕工作台](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-studio.png) |

| Windows 存储与路径（v1.1） | Windows 选择位置/迁移 |
| --- | --- |
| ![存储与路径](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-storage.png) | ![选择位置](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-picker.png) |

| Windows 样式 | Windows AI 校对 |
| --- | --- |
| ![样式](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-style.png) | ![AI 校对](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-ai.png) |

| Windows 模型中心 | Windows 导出 |
| --- | --- |
| ![模型中心](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-models.png) | ![导出](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-export.png) |

| Windows 烧录 |
| --- |
| ![烧录](https://github.com/liuweiyuan260/WeiweiSub/releases/download/v1.1.1/windows-burn.png) |

## 说明

- 删除模型会删除本地模型文件，项目与字幕不受影响；删除默认模型后需重新选择/下载。
- 本次修复在 Android 11 x86_64 模拟器 + WebView 实测；用户真机（华为鸿蒙/卓易通）此前已确认 1.0.1 的 FFmpeg/ASR/Qwen 可用，1.0.3 的模型中心排版/删除/图标建议真机再点验一次。
- 旧 1.0.2 因 `.view` 裁切且无横向滚动无法点到删除按钮，请升级 1.0.3。
- 完整文档：[docs/ANDROID.md §11.5](https://github.com/liuweiyuan260/WeiweiSub/blob/main/docs/ANDROID.md)、[docs/QA_REPORT.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/docs/QA_REPORT.md)。
- 许可：本项目 Apache-2.0；第三方见 [THIRD_PARTY_NOTICES.md](https://github.com/liuweiyuan260/WeiweiSub/blob/main/THIRD_PARTY_NOTICES.md)。
