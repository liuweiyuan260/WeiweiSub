# WeiweiSub 本机 API 契约（v1）

所有接口由 Windows C++ 宿主与 Android Kotlin 宿主分别实现，共享 Web UI 只依赖此契约。
基础地址：`http://127.0.0.1:<port>`（端口随机，启动后由宿主注入/导航）。
除 `/media` 外，响应均为 `application/json; charset=utf-8`。
失败约定：HTTP 4xx/5xx，响应体 `{ "ok": false, "error": "中文可读错误", "code": "optional_code" }`。

## 0. 通用

- 时间戳：**毫秒整数**。
- 字幕条 cue：`{ "id": "c1", "start": 1230, "end": 3560, "text": "大家好。", "speaker": "S1" }`；`speaker` 可省略。
- 样式 style：

```json
{
  "font": "sans", "fontSize": 46, "bold": true,
  "textColor": "#FFFFFF", "outlineColor": "#000000", "outlineWidth": 3,
  "shadow": 1,
  "bgEnabled": false, "bgColor": "#000000", "bgOpacity": 0.55,
  "position": "bottom", "marginV": 56, "align": "center",
  "maxWidth": 84, "lineHeight": 1.25
}
```
`font`: `sans|serif|round|mono`；`position`: `bottom|top|center`；`align`: `left|center|right`；`marginV` 为 1080p 画布像素；`maxWidth` 为画面宽度百分比。

- 任务 job：

```json
{
  "id": "tr_ab12cd", "type": "transcribe", "state": "running",
  "stage": "asr", "progress": 0.42, "message": "正在识别 12/34 段",
  "error": null, "result": null, "modelId": "sensevoice",
  "createdAt": 1766000000000, "updatedAt": 1766000000000
}
```
`state`: `queued|running|done|error|cancelled`。`progress` 0..1。`result` 在 `done` 时非空。

## 1. 状态与模型

### GET `/api/health`
```json
{
  "ok": true, "app": "WeiweiSub", "version": "1.0.0", "platform": "windows",
  "capabilities": { "asr": true, "qwen": true, "ffmpeg": true, "record": true, "share": false },
  "ffmpeg": { "available": true, "version": "7.1" },
  "qwen": { "ready": true, "name": "Qwen3.5-0.8B", "bundled": true, "sizeBytes": 792000000 },
  "paths": { "dataDir": "...", "modelsDir": "...", "mediaDir": "...", "exportsDir": "...", "videosDir": "..." },
  "defaultModelId": "sensevoice"
}
```
Android 的 `capabilities.share=true`；Windows `share=false`。`record` 视实现为 true/false，界面据此隐藏录音入口。

### GET `/api/models`
```json
{
  "ok": true,
  "models": [
    {
      "id": "sensevoice", "name": "SenseVoice Small", "subtitle": "主模型 · 中英日韩粤",
      "description": "多语种识别，速度快，适合大多数视频。",
      "languages": ["zh", "en", "ja", "ko", "yue"], "tags": ["主模型", "推荐"],
      "sizeBytes": 237000000, "downloaded": false,
      "state": "missing", "progress": 0, "default": true,
      "source": "https://hf-mirror.com/csukuangfj/..."
    }
  ],
  "qwen": { "ready": true, "name": "Qwen3.5-0.8B", "bundled": true, "sizeBytes": 792000000, "description": "本地错别字与标点修正" },
  "storage": { "modelsBytes": 0, "freeBytes": 123456789012 }
}
```
`state`: `ready|missing|downloading|verifying|error`。`downloaded=true` 时 `state=ready`。

### POST `/api/models/download` `{ "id": "sensevoice" }`
返回 `{ "ok": true, "jobId": "dl_..." }`。重复请求幂等；返回当前任务。
### POST `/api/models/cancel` `{ "id": "sensevoice" }`
取消下载任务。`{ "ok": true }`。
### POST `/api/models/remove` `{ "id": "sensevoice" }`
删除已下载模型文件；`{ "ok": true }`。

## 2. 任务

### GET `/api/job?id=<jobId>`
返回 job 对象（见上）。
### GET `/api/jobs`
`{ "ok": true, "jobs": [job...] }`（最近 20 个）。
### POST `/api/job/cancel` `{ "id": "<jobId>" }`
请求取消；`{ "ok": true }`。

`result` 结构：

- transcribe：
```json
{ "cues": [cue...], "language": "zh", "modelId": "sensevoice",
  "durationMs": 182340, "stats": { "speechMs": 120000, "segments": 12, "elapsedMs": 18300 } }
```
- correct：
```json
{ "corrections": [ { "id": "c1", "before": "你好世界", "after": "你好，世界", "changed": true } ],
  "changedCount": 3 }
```
- burn：
```json
{ "outputPath": "D:\\Users\\me\\Videos\\WeiweiSub\\demo_sub.mp4", "fileName": "demo_sub.mp4", "sizeBytes": 12345678, "shareUri": null }
```
- export：
```json
{ "outputPath": "...", "fileName": "demo.srt", "sizeBytes": 2048, "shareUri": null }
```
- download：
```json
{ "modelId": "sensevoice", "sizeBytes": 237000000 }
```

## 3. 媒体

### POST `/api/media/pick`
`{ "kind": "media" }`。打开系统文件选择器。取消返回 `{ "ok": false, "cancelled": true }`。
成功：
```json
{
  "ok": true,
  "media": {
    "path": "/abs/path/file.mp4", "name": "file.mp4", "kind": "video",
    "sizeBytes": 12345678, "durationMs": 182340, "width": 1920, "height": 1080,
    "hasVideo": true, "hasAudio": true, "ext": "mp4"
  }
}
```
`kind`: `video|audio|image`（v1 仅音视频）。安卓端复制到应用私有目录，返回副本路径。

### POST `/api/media/inspect` `{ "path": "..." }`
返回 `{ "ok": true, "media": {...} }`；文件不存在返回 404。

### POST `/api/media/waveform` `{ "path": "...", "buckets": 600 }`
返回 `{ "ok": true, "peaks": [0.0, 0.12, ...], "durationMs": 182340 }`；`peaks` 为 0..1，长度 ≤ buckets。

### POST `/api/record/start` `{}`
开始录音。成功 `{ "ok": true }`；不支持时 501。
### POST `/api/record/stop` `{}`
结束录音。返回 `{ "ok": true, "media": { ...同 media... } }`（16k 单声道 WAV，已落盘）。

### GET `/media?path=<urlencoded absolute path>`（二进制）
流式返回媒体文件，支持 `Range: bytes=start-end`，响应 200/206、`Content-Type`、`Accept-Ranges: bytes`、`Content-Length`、`Content-Range`。用于 `<video>`/`<audio>` 预览。

## 4. 转写 / 纠错 / 烧录 / 导出

### POST `/api/transcribe`
```json
{ "path": "/abs/file.mp4", "modelId": "sensevoice", "language": "auto", "maxChars": 18 }
```
`language`: `auto|zh|en|ja|ko|yue`；模型不支持时按 auto 处理。返回 `{ "ok": true, "jobId": "tr_..." }`。
阶段建议：`extract` → `vad` → `asr` → `merge` → `done`；`progress` 单调递增；`result` 见上。

### POST `/api/llm/correct`
```json
{ "cues": [ { "id": "c1", "text": "..." } ], "level": "standard" }
```
返回 `{ "ok": true, "jobId": "llm_..." }`。只处理文本，不修改时间；保持 cues 数量/ID 对应。`level`: `standard`（只改明显错别字/标点）| `strict`（更积极，但仍不改变原意）。阶段：`prepare` → `correct` → `done`。Qwen 不可用时 503 `{ok:false,error:"Qwen 纠错模型不可用"}`。

### POST `/api/burn`
```json
{ "media": "/abs/file.mp4", "cues": [cue...], "style": { ... }, "crf": 20, "preset": "medium", "outputName": "file_字幕版" }
```
返回 `{ "ok": true, "jobId": "burn_..." }`。输出到平台默认视频目录（Windows: `%USERPROFILE%\Videos\WeiweiSub`；Android: `Movies/WeiweiSub`，通过 MediaStore），文件名若已存在自动追加 `(2)`。`preset`: `ultrafast|fast|medium|slow`；`crf` 16..28。阶段：`prepare` → `burn`（progress 基于 FFmpeg 时间）→ `done`。没有视频轨的音频文件：烧录应报错 400 "仅支持含视频轨的文件"；界面在音频时禁用烧录。
### POST `/api/export`
```json
{ "format": "srt", "cues": [cue...], "style": { ... }, "title": "demo",
  "includeTimestamps": false, "includeSpeakers": false, "outputName": "demo" }
```
`format`: `srt|vtt|ass|txt|lrc`。返回 `{ "ok": true, "jobId": "exp_..." }`；完成后 `result` 含 outputPath。输出目录：Windows `%USERPROFILE%\Documents\WeiweiSub`；Android `Download/WeiweiSub`（或 Downloads）。`txt`：默认纯文本逐行拼接；`includeTimestamps=true` 时行首加 `[mm:ss] `；`includeSpeakers=true` 时行首加 `S1: `。`srt/vtt` 按标准；`ass` 使用样式对象；`lrc` 用 `[mm:ss.xx]`。
导出在任务中**同步完成**（很快），但仍返回 jobId 以统一轮询。

### GET `/api/file?path=<urlencoded>`
返回文本内容（UTF-8，`text/plain; charset=utf-8`）。仅允许读取 `exportsDir` 内的文件；否则 403。

### POST `/api/system/open` `{ "path": "..." }`
打开文件或文件夹（Windows Explorer / Android Intent）。`{ "ok": true }`。
### POST `/api/system/share` `{ "path": "..." }`
系统分享（Android）；Windows 返回 501 或打开所在文件夹。`{ "ok": true }`。
### POST `/api/quit` `{}`
退出应用（Windows）；Android 可不实现返回 `{ok:true}`。

## 5. 前端错误与状态约定

- 所有 `fetch` 封装需处理非 2xx 与 `{ok:false}`，显示 toast/错误卡片。
- 长任务轮询间隔 400ms；页面切走仍可恢复（按 jobId 重新轮询）。
- 模型下载中若用户点"开始识别"，提示先下载；下载完成自动继续。
- 模型缺失时首页/转写页展示引导；不得静默失败。
- `/media` 地址使用 `encodeURIComponent(path)` 拼接。
- 预览使用 `<video controls>` 或自定义播放条加载 `/media?path=...`。隐藏浏览器原生控件外观（自定义播放条），或至少在深色界面内协调；最终验收以自绘控件为准。

## 7. 存储路径设置（v1.1，Windows；Android 只读）

> 目标：C 盘空间不足时，把大体积数据（模型、录音、导出、烧录视频）放到其他磁盘；安装目录与应用配置目录保持固定且体积很小。
> `health.capabilities.customPaths`：Windows = `true`；Android = `false`（路径由系统 MediaStore / 应用私有目录管理，UI 只展示）。

### 可配置项与默认值（Windows）

| 键 | 默认值 | 内容 | 是否可改 |
| --- | --- | --- | --- |
| `modelsDir` | `<dataDir>\models` | ASR 模型（约 600MB+） | ✅ 立即生效，可迁移 |
| `mediaDir` | `<dataDir>\media` | 录音 WAV | ✅ 立即生效（新录音；旧录音不迁移） |
| `exportsDir` | `%USERPROFILE%\Documents\WeiweiSub` | SRT/VTT/ASS/TXT/LRC | ✅ 立即生效，可迁移 |
| `videosDir` | `%USERPROFILE%\Videos\WeiweiSub` | 烧录 MP4 | ✅ 立即生效，可迁移 |
| `dataDir` | `%LOCALAPPDATA%\WeiweiSub` | 配置 `settings.json`、日志、WebView2 profile、缓存（小） | ❌ 固定（保证升级/卸载安全） |
| 安装目录 | 安装时选择（默认 `%LOCALAPPDATA%\Programs\WeiweiSub`） | exe、web、FFmpeg、sherpa/ORT、内置 Qwen | 安装时可选 |

- 设置持久化：`<dataDir>\settings.json`（UTF-8，原子写入）；升级安装保留。`--data-dir` 测试覆盖时，设置文件位于该目录，不污染真实用户配置。
- 路径必须为绝对路径；会规范化（解析 `..`、去掉末尾 `\`）；目录不存在会自动创建；不可写/是文件/位于安装目录内/与其他存储目录重叠时会返回 400。
- 迁移采用“先校验全部、再移动”；跨盘移动为复制后删除。目标盘空间不足会返回 409。迁移后若旧目录为空会保留空目录；旧目录中的额外文件（未知文件）也会随条目迁移。
- 更改路径时若存在运行中的任务/下载，返回 409 `busy`；请等待完成或取消后重试。

### GET `/api/settings`
```json
{
  "ok": true,
  "storage": {
    "dataDir": "C:\\Users\\me\\AppData\\Local\\WeiweiSub",
    "dataDirDefault": "C:\\Users\\me\\AppData\\Local\\WeiweiSub",
    "modelsDir": "D:\\WeiweiSub\\models",
    "modelsDirDefault": "C:\\Users\\me\\AppData\\Local\\WeiweiSub\\models",
    "modelsDirCustom": true,
    "mediaDir": "...", "mediaDirDefault": "...", "mediaDirCustom": false,
    "exportsDir": "...", "exportsDirDefault": "...", "exportsDirCustom": false,
    "videosDir": "...", "videosDirDefault": "...", "videosDirCustom": false,
    "locked": { "modelsDir": false, "mediaDir": false, "exportsDir": false, "videosDir": false },
    "freeBytes": { "dataDir": 4980000000, "modelsDir": 190000000000, "mediaDir": 190000000000, "exportsDir": 190000000000, "videosDir": 190000000000 },
    "totalBytes": { "dataDir": 86000000000, "modelsDir": 410000000000, "mediaDir": 410000000000, "exportsDir": 410000000000, "videosDir": 410000000000 },
    "usageBytes": { "models": 627564584, "media": 0, "exports": 2048, "videos": 860078 },
    "lowSpaceThresholdBytes": 8589934592,
    "warnings": [
      { "code": "low_space", "target": "modelsDir", "path": "C:\\...", "freeBytes": 5000000000,
        "message": "模型目录所在磁盘（C:）可用空间仅 4.7 GB，建议改到其他磁盘或在设置中迁移。" }
    ],
    "suggested": {
      "root": "D:\\WeiweiSub",
      "modelsDir": "D:\\WeiweiSub\\models",
      "mediaDir": "D:\\WeiweiSub\\recordings",
      "exportsDir": "D:\\WeiweiSub\\exports",
      "videosDir": "D:\\WeiweiSub\\videos"
    },
    "canMigrate": true
  },
  "defaults": { "modelsDir": "...", "mediaDir": "...", "exportsDir": "...", "videosDir": "..." }
}
```
- `warnings` 仅包含当前磁盘可用空间 < `lowSpaceThresholdBytes`（**8 GiB**，低空间提示阈值）的目标；按目标去重。`suggested.root` 为可用空间最大的非系统固定盘（无则同系统盘）下的 `WeiweiSub`；无 D 盘时可能为空/为系统盘路径。Android 不实现本接口；UI 用 `health.paths` 只读展示。
- 低空间阈值 8 GiB 仅用于**提示与推荐迁移**，不阻止用户选择小盘；真正阻止操作的只有模型下载前校验（需要模型大小 + 256MB）与迁移前校验（需要源大小 + 余量）。
- `locked` 表示该项被环境变量/启动参数锁定（测试用），真实用户均为 false。

### POST `/api/settings/storage`
只提交需要修改的键；空字符串 = 恢复该键默认值；未提交 = 不变。
```json
{
  "modelsDir": "D:\\WeiweiSub\\models",
  "exportsDir": "D:\\WeiweiSub\\exports",
  "videosDir": "D:\\WeiweiSub\\videos",
  "mediaDir": "D:\\WeiweiSub\\recordings",
  "migrate": { "models": true, "exports": true, "videos": true }
}
```
- 成功：`{ "ok": true, "storage": { ...同 GET... }, "migrated": { "models": 3, "exports": 4, "videos": 2, "movedBytes": 123456789 }, "message": "存储位置已更新" }`。
- 失败：400 参数/路径非法；409 `busy`（有运行中任务/下载）、`insufficient_space`（迁移空间不足，`details` 含 needed/free）；500 `migrate_failed`（附 error；部分文件可能已移动，设置不切换）。
- 迁移计数：models 为移动的模型条目数；exports/videos 为移动文件数。`migrate` 缺省为 `false`。`models` 迁移要求无下载任务；`exports/videos` 迁移要求无运行中任务（防止正在写入）。
- 迁移后当前默认模型、已下载状态、`/api/models`、`/api/health` 的路径与空间信息立即更新；后续 `/api/export`、`/api/burn`、模型下载写入新目录。
- 对 `mediaDir` 不提供迁移（旧录音留在原处；新录音写入新目录）。

### POST `/api/system/pick-folder`
```json
{ "title": "选择模型存储位置", "startPath": "D:\\WeiweiSub" }
```
打开原生文件夹选择器（Windows `IFileOpenDialog` / `SHBrowseForFolder`）。成功：`{ "ok": true, "path": "D:\\WeiweiSub\\models" }`；取消：`{ "ok": false, "cancelled": true }`。Android 可返回 501。
- 阻塞至用户选择/取消（与 `/api/media/pick` 相同）；同一时间只允许一个选择器；取消/关闭窗口返回 cancelled。
- 仅用于 Windows 真实桌面；无头模式返回 `{ "ok": false, "error": "当前为无界面模式，无法打开文件夹选择器" }`（501）。

### 模型下载与磁盘检查（Windows）
- `POST /api/models/download` 会先检查 `modelsDir` 所在磁盘可用空间：需要 `模型总大小 + 256MB` 余量；不足返回 409：
  `{ "ok": false, "error": "模型目录所在磁盘（C:）可用空间不足：需要约 0.5 GB，可用 0.2 GB。请到「设置 → 存储与路径」更改模型位置后重试。", "code": "insufficient_space", "details": {"neededBytes":..., "freeBytes":...} }`。
- `GET /api/models` 的 `storage` 增加 `modelsDir`、`totalBytes`、`lowSpace`、`warning`（`freeBytes` 改为反映 `modelsDir` 所在磁盘；原实现误用 `dataDir`）。
- `/api/settings` 的 `warnings` 与 `/api/models` 的 `lowSpace/warning` 是 UI 提示的主要来源。

## 8. 平台差异摘要

| 能力 | Windows | Android |
| --- | --- | --- |
| 文件选择 | IFileOpenDialog | ACTION_OPEN_DOCUMENT 复制到私有目录 |
| 输出保存 | Documents/Videos 默认目录 | MediaStore Downloads/Movies |
| 打开/分享 | ShellExecute / 无分享 | Intent VIEW / ACTION_SEND |
| 录音 | waveIn/ffmpeg dshow（可后置） | AudioRecord（需 RECORD_AUDIO 授权） |
| 模型下载 | 本机 HTTP 下载 + 校验 | 同左 |
| Qwen | 随安装包，ORT GenAI C API | 随 APK，ORT GenAI Android AAR |
| FFmpeg | ffmpeg.exe 子进程 | FFmpegKit |
