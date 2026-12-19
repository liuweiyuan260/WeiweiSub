# WeiweiSub 模型与 AI 管线（已验证参考实现）

> 状态：2026-12-18 在本机（Windows x64，Python 3.13，sherpa-onnx 2.0.1，onnxruntime-genai 0.20.0）实测。
> 参考实现：`tests/asr_pipeline_ref.py`（ASR）、`tests/qwen_proofread.py`（Qwen 校对）、`tests/fetch_resume.py`（断点续传）。
> 测试证据、原始命令输出与切片样本：`tests/REPORT.md`；原始结果 JSON：`tests/out/`。
> 模型清单：`tools/model_registry.json`（副本 `models/model_registry.json`）。

## 1. 模型总表

| id | 名称 | 文件 | 合计字节 | 时间戳 | 标点 | 数字规整(ITN) | 语言 | 来源 | 许可 | 分发 |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- |
| `sensevoice`（默认） | SenseVoice Small | `model.int8.onnx` 239,233,841 + `tokens.txt` 315,894 | 239,549,735 | **逐字 token 时间戳**（实测可靠） | 有（含句末标点） | `use_itn=True` 生效 | 中/英/日/韩/粤，`language="auto"` 自动判别 | `csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17` | FunASR Model License 1.1 | 应用内下载 |
| `paraformer` | Paraformer 中文 | `model.int8.onnx` 227,330,205 + `tokens.txt` 75,354 | 227,405,559 | **无**（`timestamps=[]`，按字符比例） | 无 | 无（输出“二零二五/十二亿/百分之六十”） | 中/英（无语言开关） | `csukuangfj/sherpa-onnx-paraformer-zh-2024-03-09` | Apache-2.0 | 应用内下载 |
| `whisper-base` | Whisper Base | `base-encoder.int8.onnx` 29,120,534 + `base-decoder.int8.onnx` 130,672,026 + `base-tokens.txt` 816,730 | 160,609,290 | **无**（decoder 无 cross-attention） | 无（用空格分词） | 部分 | 约 99 语种；`zh` 或 `""`(=auto) | `csukuangfj/sherpa-onnx-whisper-base` | Apache-2.0 | 应用内下载 |
| `silero_vad.onnx` | Silero VAD | 单个文件 2,243,022 | 2,243,022 | — | — | — | 语音检测 | `onnx-community/silero-vad`（`onnx/model.onnx`，sha256 相同） | MIT | **随包内置** |
| `qwen3.5-0.8b` | Qwen3.5-0.8B ONNX（CPU，GenAI 格式） | 13 个文件（见 §5.1） | 754,680,410 | — | — | — | 中文校对 | `Prince-1/Qwen3.5-0.8B-Onnx` 的 `cpu/` 子目录 | Apache-2.0 | **随包内置，不下载** |

体积汇总（`registry.totals`）：ASR 三模型 627,564,584 B；VAD 2,243,022 B；Qwen 754,680,410 B；**全部 1,384,488,016 B**；随包内置 756,923,432 B；按需下载 627,564,584 B。

许可说明：
- SenseVoice 上游 `FunAudioLLM/SenseVoiceSmall` 标注 `license: other`（FunASR Model License 1.1，见 `modelscope/FunASR/MODEL_LICENSE`），不是纯 Apache-2.0；`csukuangfj` 转换仓库未声明许可。若需严格合规请阅读 FunASR MODEL_LICENSE。
- Whisper：HF `openai/whisper-base` 元数据为 `apache-2.0`（上游 GitHub `openai/whisper` 仓库为 MIT）；转换仓库未声明。
- Paraformer：上游 `funasr/paraformer-zh` 元数据 `apache-2.0`。
- Qwen：仓库元数据 `apache-2.0`。Silero VAD：`onnx-community/silero-vad` 元数据 `mit`。

## 2. 下载与校验

### 2.1 URL 规则

`url = baseUrl + "/" + file.repoPath`，`baseUrls = ["https://hf-mirror.com", "https://huggingface.co"]`（按顺序回退）。
`repoPath` 形如 `csukuangfj/sherpa-onnx-paraformer-zh-2024-03-09/resolve/main/model.int8.onnx`。
例：`https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/model.int8.onnx`。

- 直连 `huggingface.co` 在本机超时；`hf-mirror.com` 可用但带宽不稳（实测 0.2–1.1 MB/s，并行 8–16 线程有效）。
- 大文件用 Range 并行 + 断点续传：`tools/fetch.py`（无断点续传，被杀后从头开始）与 `tests/fetch_resume.py`（复用 `.part` 已写入块，建议后端下载器采用同等能力）。
- `tools/fetch.py` 的已知坑：当文件大小 > `--chunk`（默认 512 KB）且服务端忽略 Range 返回整文件时，会报 `short read`。`base-tokens.txt`（816,730 B）需 `--chunk 1048576`。`tests/fetch_resume.py` 无此问题。
- 校验：下载完成后必须比对 `sizeBytes` 与 `sha256`；不一致则删除重下。Qwen 13 个文件已全部校验通过（7 个 LFS 文件与 HF LFS oid 一致，6 个小文件为本地实测 sha256）。

### 2.2 安装布局（建议；后端可自定）

```
<modelsDir>/sensevoice/{model.int8.onnx,tokens.txt}
<modelsDir>/paraformer/{model.int8.onnx,tokens.txt}
<modelsDir>/whisper-base/{base-encoder.int8.onnx,base-decoder.int8.onnx,base-tokens.txt}
<modelsDir>/vad/silero_vad.onnx          # 随包拷贝，无需下载
<qwenDir>/                               # 随包；内容 = 仓库 cpu/ 的 13 个文件
```
注册表中 `installDir` 为建议值；`files[].name` 为模型目录内的相对文件名。
VAD 与本地 `D:\astrbot-voice-libs\sensevoice\silero_vad.onnx` 逐字节一致（2,243,022 B，sha256 `a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808`）；Android 工程 `assets/models/silero_vad.onnx` 也是同一副本。注意：这与 GitHub release 的旧版 `silero_vad.onnx`（643,854 B）**不是**同一个文件，不要混用。

### 2.3 Qwen 文件（13 个，合计 754,680,410 B）

`chat_template.jinja`, `config.json`, `embedding.onnx`, `embedding.onnx.data`, `genai_config.json`, `model_config.json`, `processor_config.json`, `text.onnx`, `text.onnx.data`, `tokenizer.json`, `tokenizer_config.json`, `vision.onnx`, `vision.onnx.data`。
- `genai_config.json`: `model.type="qwen3_5"`，decoder `text.onnx`，embedding `embedding.onnx`，vision `vision.onnx`，`search.do_sample=false`。
- 这是 Qwen3.5-VL 的 ONNX 导出；纯文本校对也用同一目录，**13 个文件需齐全**（vision 文件是否可裁掉未验证，不要裁）。
- 实测加载器：`onnxruntime-genai 0.20.0`。`og.Engine(model)` 报 `model type is not supported for decoding. Expected a decoder-only model.`，必须走**旧版 `og.Generator`**（见 §5.2）。
- 本机开发期目录：`_models/qwen/cpu/`；产品安装到应用数据目录下的 `models/qwen/`（后端自定）。

### 2.4 注册表结构（`tools/model_registry.json`）

```json
{
  "schema": 1,
  "baseUrls": ["https://hf-mirror.com", "https://huggingface.co"],
  "defaultModelId": "sensevoice",
  "vad": {"name": "silero_vad.onnx", "repoPath": "onnx-community/silero-vad/resolve/main/onnx/model.onnx",
          "sizeBytes": 2243022, "sha256": "a4a068...5808", "bundled": true, "license": "MIT", "...": "..."},
  "models": [
    {"id": "sensevoice", "name": "SenseVoice Small", "subtitle": "主模型 · 中英日韩粤",
     "description": "...", "languages": ["zh","en","ja","ko","yue"], "tags": ["主模型","推荐"],
     "sizeBytes": 239549735, "default": true, "license": "FunASR Model License 1.1",
     "repo": "csukuangfj/...", "revision": "2365bae...", "installDir": "models/sensevoice",
     "capabilities": {"tokenTimestamps": true, "itn": true, "languageAuto": true, "punctuation": true},
     "files": [{"name": "model.int8.onnx", "repoPath": "csukuangfj/.../resolve/main/model.int8.onnx",
                "sizeBytes": 239233841, "sha256": "c71f0ce..."}]}
  ],
  "qwen": {"name": "Qwen3.5-0.8B", "modelId": "qwen3.5-0.8b", "sizeBytes": 754680410,
           "license": "Apache-2.0", "bundled": true, "localDir": "_models/qwen/cpu",
           "installDir": "models/qwen", "files": [{"name": "config.json", "...": "..."}],
           "notes": "bundled with installer; no in-app download"},
  "totals": {"asrModelsBytes": 627564584, "vadBytes": 2243022, "qwenBytes": 754680410,
             "bundledBytes": 756923432, "downloadOnDemandBytes": 627564584, "allBytes": 1384488016},
  "notes": {"urlPattern": "...", "installPaths": "...", "checksums": "..."}
}
```
字段约定：`capabilities.tokenTimestamps` 是实测值（仅 SenseVoice 为 true）；`files[].repoPath` 不含 host；`files[].sha256` 全量提供（大文件 = HF LFS oid，小文件 = 下载后实测）。UI 的 `GET /api/models` 可映射 `id/name/subtitle/description/languages/tags/sizeBytes/default/license`，并按文件是否就绪计算 `downloaded/state`。

## 3. ASR 参考管线（`tests/asr_pipeline_ref.py`）

### 3.1 实测可用的配置

```python
import sherpa_onnx

# --- SenseVoice（推荐默认）---
rec = sherpa_onnx.OfflineRecognizer.from_sense_voice(
    model="models/sensevoice/model.int8.onnx", tokens="models/sensevoice/tokens.txt",
    num_threads=4, sample_rate=16000, feature_dim=80,
    decoding_method="greedy_search", provider="cpu",
    language="auto",      # "auto" | "zh" | "en" | "ja" | "ko" | "yue"
    use_itn=True)         # 数字/标点规整：2025年、12亿、60%

# --- Paraformer（中文/英文）---
rec = sherpa_onnx.OfflineRecognizer.from_paraformer(
    paraformer="models/paraformer/model.int8.onnx", tokens="models/paraformer/tokens.txt",
    num_threads=4, sample_rate=16000, feature_dim=80,
    decoding_method="greedy_search", provider="cpu")   # 无 language/use_itn 参数

# --- Whisper base ---
rec = sherpa_onnx.OfflineRecognizer.from_whisper(
    encoder="models/whisper-base/base-encoder.int8.onnx",
    decoder="models/whisper-base/base-decoder.int8.onnx",
    tokens="models/whisper-base/base-tokens.txt",
    language="zh",        # 或 "" = 自动检测；"auto" 不是合法 whisper 语言码
    task="transcribe", num_threads=4, decoding_method="greedy_search",
    provider="cpu", tail_paddings=-1,
    enable_token_timestamps=False, enable_segment_timestamps=False)
```

VAD（Silero，sherpa-onnx `VoiceActivityDetector`）：

```python
cfg = sherpa_onnx.VadModelConfig()
cfg.silero_vad.model = "silero_vad.onnx"
cfg.silero_vad.threshold = 0.5
cfg.silero_vad.min_silence_duration = 0.3     # 最小静音 0.3 s
cfg.silero_vad.min_speech_duration = 0.25
cfg.silero_vad.max_speech_duration = 14.0     # 段长上限 ~14 s
cfg.silero_vad.window_size = 512
cfg.sample_rate = 16000
cfg.num_threads = 1
cfg.provider = "cpu"
vad = sherpa_onnx.VoiceActivityDetector(cfg, buffer_size_in_seconds=60)
# sherpa-onnx 2.0.1：accept_waveform 只收 samples（采样率在 config 里）；1.x 是 (sample_rate, samples)
for i in range(0, len(samples), 512):
    vad.accept_waveform(samples[i:i+512])      # 最后一块补零到 512
vad.flush()
while not vad.empty():
    seg = vad.front          # seg.start = 起始采样点；seg.samples = float32
    start_sample, data = int(seg.start), seg.samples
    vad.pop()
```

> **C API 注意**：Python 2.0.1 的 `accept_waveform(samples)` 只传采样；C API `SherpaOnnxVoiceActivityDetectorAcceptWaveform(vad, samples, n)` 同样不传采样率（以 `c-api.h` 为准）。`VadModelConfig` 里必须设置 `sample_rate=16000`。

音频提取：`ffmpeg -y -hide_banner -loglevel error -i <in> -vn -ac 1 -ar 16000 -c:a pcm_s16le audio16k.wav`。
（本机 ffmpeg 7.1；Windows 正式版可随包 ffmpeg.exe。测试时 ffmpeg 路径默认 `C:\Users\tangliming\AppData\Roaming\Python\Python313\Scripts\ffmpeg.exe`，可用 `--ffmpeg`/`FFMPEG` 覆盖。）

### 3.2 分段与时间戳对齐

- **VAD 段**：`seg.start` 为采样点；`seg_end_sample = seg.start + len(seg.samples)`；秒 = /16000。44.5 s 测试音频得到 9 段、语音合计 39,558 ms；最长的段 8.0 s（未触发 14 s 上限）。
- **SenseVoice** 返回 `tokens`（逐字）与 `timestamps`（逐字，**相对该段起点、秒**）。对齐时 `abs = seg_start + ts`；若某模型返回绝对时间（max > 段长+1s）则自动不偏移（目前未遇到）。每字时长 = 本 token 时间到下个 token 时间（末字到段尾）；多字 token 内部均分。`tokens` 与 `text` 可能因 ITN 不一致，用 `difflib.SequenceMatcher` 对齐（匹配率 < 0.6 则退回比例分配）。
- **Paraformer**：2.0.1 实测 `tokens` 逐字返回，但 `timestamps=[]`（无时间戳）→ 按字符比例分配。
- **Whisper**：`enable_token_timestamps=True` 会警告 `decoder model does not have cross-attention outputs`；且 2.0.1 Python 绑定读取 `result.tokens` 会抛 `UnicodeDecodeError`。因此**不要读 Whisper 的 tokens/timestamps**（参考实现已 try/except 兜底）；按字符比例分配。
- 比例分配：`char_time[j] = seg_start + (seg_end - seg_start) * j / N`（N = 归一化后字符数）。

### 3.3 文本 → 字幕切分

伪代码（与 `tests/asr_pipeline_ref.py` 一一对应）：

```
split_text(text, max_chars=18):
  text = collapse_ws(text)
  sentences = split_after(。[！？!?…], 句末标点后的引号/括号跟随前句)
  for s in sentences:
      atoms = split_after(s, [，,、；;：:。！？!?…])   # 标点跟随前文
      buf = ""
      for atom in atoms:
          if len(atom) > max_chars:
              flush(buf); cues += hard_split(atom, max_chars)
          elif len(buf) + len(atom) <= max_chars:
              buf += atom
          else:
              flush(buf); buf = atom
      flush(buf)
  # 去掉每个 cue 末尾的软标点（，、；：），保留句末标点（。！？…）
  return cues

hard_split(atom, max_chars):
  parts = ceil(len(atom) / max_chars); target = ceil(len(atom) / parts)   # 均衡切
  cut = target（尽量不切开连续 ASCII 字母/数字/百分数，如 "2025"、"AI"、"60%"、"2.5"）
  把紧跟的右引号/右括号并入左侧；尾部若只剩 1–2 字则并回上一段
```

定位与时间：

```
for seg in vad_segments:
    seg_text = normalize(asr[seg].text)
    ct = char_times(seg_text, tokens, timestamps, seg.start, seg.end)   # 见 3.2
    cues_text = split_text(seg_text, max_chars)
    spans = 依次 find(cue_text, seg_text, from=prev_end)                # 软标点被去掉时自然跳过
    for i, span in enumerate(spans):
        start = ct[span.start]
        end   = ct[spans[i+1].start] if i+1 < len(spans) else seg.end
        char_times_of_cue = ct[span.start:span.end]
```

合并/切分/时长修正（顺序固定）：

```
merge:  i=0
  while i+1 < len(cues):
    a,b = cues[i], cues[i+1]
    if (visible(a)<4 or visible(b)<4)                       # 短碎片
       and gap = b.start - a.end <= 250 ms
       and len(a.text+b.text) <= max_chars
       and b.end - a.start <= 6500 ms:
         a.text += b.text; a.end = b.end; delete b
    else i += 1

split_long:
  for c in cues:
    if c.end - c.start > 6500 ms and len(c.text) >= 6:
       cut = 30%..70% 区间内第一个标点之后（否则中点）
       t_split = c.char_times[cut]（无则按比例）
       拆成 [start, t_split] 与 [t_split, end] 两条

enforce_timing (改为毫秒整数, 单调不重叠):
  starts = [...], ends = [...]
  for i, c:                     # 阅读速度/最小时长：CPS<=9, min 650 ms
     want = max(650ms, visible(c)/9.0 s)
     if ends[i]-starts[i] < want: ends[i] = min(max(ends[i], starts[i]+want), next_start)
  prev_end = 0
  for i, c:
     s = max(round(starts[i]*1000), prev_end)
     e = max(round(ends[i]*1000), s + 80)
     emit {start:s, end:e, text:c.text}; prev_end = e
```

输出与 API `docs/API.md` 的 transcribe result 对齐（`cues[{id,start,end,text}]` 这里只输出 `start/end/text`，后端补 `id`/`speaker`）。`--max-chars` 对应请求的 `maxChars`（默认 18；建议 14–20）。

### 3.4 实测效果（44.496 s 中文测试音频，见 `tests/REPORT.md`）

| 模型 | VAD 段 | 字幕条数 | VAD | ASR | 合计（含模型加载） | RTF(ASR) | 时间戳来源 | 识别质量 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| SenseVoice (use_itn=True, auto) | 9 | 15 | 1.93 s | 10.16 s | 18.99 s | 0.23 | **逐字 token 时间戳** | 文本全对（含 2025年/12亿/60%/AI/3分钟）；漏 2 个逗号（“统计”后、“AI助手”后）；标点完整 |
| Paraformer | 9 | 15 | 2.16 s | 12.33 s | 24.98 s | 0.28 | 比例（无 token 时间戳） | 文本全对，但无标点、无 ITN（“二零二五年/十二亿/百分之六十”，“AI”变“ai”） |
| Whisper base (zh) | 9 | 16 | 1.17 s | 24.47 s | 28.87 s | 0.55 | 比例（无 token 时间戳） | 繁体为主且多处错字：“12億步/受防者/與音来收索/會議計樣”，无标点（空格分词） |

- 模型加载（一次性）：SenseVoice ≈ 6.2–6.7 s、Paraformer ≈ 10.3 s、Whisper ≈ 2.4–3.1 s（由总计−提取−VAD−ASR 推算，含 cue 构建；受负载影响）。应用应复用 recognizer，不要每段/每文件重新加载。
- 推荐：**默认 SenseVoice**（中英日韩粤 + 标点 + 逐字时间戳，速度最快）；Paraformer 仅作中文备选（需要后端自行补标点/ITN）；Whisper base 中文质量差且慢，只适合非中英语种备选。

### 3.5 分段/对齐已知坑

- **VAD 时间戳是段相对**：不加重偏移会把所有 cue 压到开头（本次调试中实际发生过；已在 `build_char_times` 修复并注释）。
- Paraformer 输出中英混排时 “ai” 小写且数字为中文数字；若需要数字/标点，建议默认 SenseVoice，或后端加轻量后处理（不改变原意前提下）。
- Whisper 中文输出以繁体为主（base int8）；不要用于简体字幕默认路径。
- 硬切可能切开中文词（如“智能/手机”），因为未做分词；`maxChars=18` 时实测 15 条/44.5 s。若需词边界，可在 `hard_split` 里加 jieba/词典，但 C++/Kotlin 端不建议引入重依赖。
- 句末无标点时整段会按硬切均衡切分（Paraformer/Whisper 常见）；建议 Paraformer 路径先补标点或改用 SenseVoice。
- VAD 段尾含少量静音（约 0.2–0.4 s），末条 cue 的 `end` 取段尾，可能比最后字音略长；如要更紧，可 `end = min(seg_end, last_char_time + 0.45s)`（未默认启用，避免截断尾音）。

### 3.6 C API 字段对照（读 `c-api.h` 核对；Windows 后端直接抄）

头文件：`D:\astrbot-voice-libs\sherpa_onnx\include\sherpa-onnx\c-api\c-api.h`（sherpa-onnx 2.0.1）。
以下为静态核对结果（**未在 C++ 中编译运行**；Python 参考实现已实测语义一致）。

- **VAD**
  - `SherpaOnnxSileroVadModelConfig { const char *model; float threshold; float min_silence_duration; float min_speech_duration; int32_t window_size; float max_speech_duration; }`
  - `SherpaOnnxVadModelConfig { SherpaOnnxSileroVadModelConfig silero_vad; int32_t sample_rate; int32_t num_threads; const char *provider; int32_t debug; }` → `sample_rate=16000`。
  - `SherpaOnnxCreateVoiceActivityDetector(&config, 60.0f)`（buffer 秒）；`...AcceptWaveform(p, samples, n)` **无 sample_rate 参数**，每次传 512 个 float；`...Flush(p)`；`...Empty(p)`；`Seg = ...Front(p)`；`...Pop(p)`；`SherpaOnnxDestroySpeechSegment(seg)`；`SherpaOnnxDestroyVoiceActivityDetector(vad)`。
  - `SherpaOnnxSpeechSegment { int64_t start; float *samples; int32_t n; }` → 段起点采样点（64 位）；`end = start + n`。注意 `start` 在同一个 detector 生命周期内单调递增（跨文件复用 detector 时要 reset：`SherpaOnnxVoiceActivityDetectorReset`）。
- **离线识别**
  - `SherpaOnnxOfflineRecognizerConfig { SherpaOnnxFeatureConfig feat_config; SherpaOnnxOfflineModelConfig model_config; SherpaOnnxOfflineLMConfig lm_config; const char *decoding_method; int32_t max_active_paths; ... }`
  - `feat_config.sample_rate=16000; feat_config.feature_dim=80;`
  - `model_config.tokens = tokens.txt`；`model_config.num_threads=4`；`model_config.provider="cpu"`；`model_config.model_type` 留空（由 `sense_voice.model` / `paraformer.model` / `whisper.*` 推断）。
  - SenseVoice：`model_config.sense_voice.model = "model.int8.onnx"; model_config.sense_voice.language = "auto"; model_config.sense_voice.use_itn = 1;`
  - Paraformer：`model_config.paraformer.model = "model.int8.onnx"`（无 language / use_itn）。
  - Whisper：`model_config.whisper.encoder = "base-encoder.int8.onnx"; .decoder = "base-decoder.int8.onnx"; .language = "zh"`（`""` 或 `NULL` 自动检测）；`.task = "transcribe"`；`.tail_paddings = -1`；`.enable_token_timestamps = 0`；`.enable_segment_timestamps = 0`。
  - `decoding_method = "greedy_search"`；`SherpaOnnxCreateOfflineRecognizer(&config)`。
  - 流：`SherpaOnnxCreateOfflineStream(recognizer)`；`SherpaOnnxAcceptWaveformOffline(stream, 16000, samples, n)`（注意这里**有** sample_rate 参数）；`SherpaOnnxDecodeOfflineStream(recognizer, stream)`；`const SherpaOnnxOfflineRecognizerResult *r = SherpaOnnxGetOfflineStreamResult(stream)`；用完 `SherpaOnnxDestroyOfflineRecognizerResult(r)`、`SherpaOnnxDestroyOfflineStream(stream)`。`print(r->json)` 可拿到完整 JSON。
  - `SherpaOnnxOfflineRecognizerResult`：`text`；`tokens`（`'\0'` 分隔的连续块）+ `tokens_arr`（count 个指针）；`count`；`timestamps`（`float*`，**可为 NULL**，为 NULL 时无 token 时间戳；非 NULL 时与 `tokens_arr` 平行，单位秒、**段相对**）；`lang`/`emotion`/`event`；`json`；以及 segment_* 字段。
  - **判空**：Paraformer/Whisper 的 `timestamps` 为 NULL（对应 Python 的 `[]`）→ 必须走比例对齐；`count` 为 0 时不要解引用。Whisper 不要依赖 `tokens`（Python 2.0.1 读它抛 `UnicodeDecodeError`；C 层即使能读也不要用）。
  - 语言/结果字段：SenseVoice `lang` 为 `<|zh|>` 形式（去掉 `<|`/`|>` 得到 `zh`）；Paraformer `lang` 为空；Whisper `lang` 为 `zh`。语言自动检测仅在 SenseVoice/Whisper 有效。

## 4. 额外模型下载（Paraformer / Whisper）

- 下载源与 sha256 见注册表；实测文件大小/哈希全部匹配（`tests/REPORT.md` §3）。
- 断点续传：`tests/fetch_resume.py <url> <out> --sha256 <hex> --threads 16`；`fetch.py` 中断后从头开始。
- 曾遇到 `fetch.py` 对 `base-tokens.txt`（816,730 B > 默认 512 KB chunk）报 `short read`：改用 `--chunk 1048576` 或 `fetch_resume.py`。
- 下载完成后 `models/` 布局与注册表 `installDir` 一致；`models/sensevoice/` 为本地副本（校验与注册表一致），`models/vad/silero_vad.onnx` 为内置 VAD 副本。

## 5. Qwen3.5-0.8B 字幕校对

### 5.1 运行时

- `onnxruntime-genai 0.20.0` + `onnxruntime 1.32.0`（Python 包位于 `_tools/py`；Windows 上 `PYTHONPATH=weiweiSub\_tools\py`）。
- **必须用旧版 `og.Generator`**；`og.Engine(model)` 对该 `qwen3_5` 模型报 `model type is not supported for decoding. Expected a decoder-only model.`。
- 模型目录：`_models/qwen/cpu`（13 文件）。`og.Model(dir)` 成功加载；CPU 加载耗时 6.4–19.4 s（受负载影响；空载约 6–8 s，首次 I/O 后更快）。
- 解码：`params.set_search_options(max_length=len(ids)+max_new, do_sample=False, temperature=0.0)`；实测贪心即可，低采样（0.2）无收益（A/B 见 `tests/out/qwen_prompt_ab.json`，两者 0/8；规则提示词本身才是瓶颈）。
- **thinking**：`chat_template.jinja` 默认（未传 `enable_thinking=true`）在 assistant 前缀输出 `<think>\n\n</think>\n\n`（空思考块），实测生成结果**不含** `<think>`；`apply_chat_template` 不提供 `enable_thinking` 参数，默认即为关闭。若改用其它模板/显式开启 thinking，输出可能含 `<think>...</think>`；解析器一律先剥离 `<think>...</think>`（未闭合的 `<think>` 视为截断 → 该批判失败回退）。
- `apply_chat_template` 用法：`tokenizer.apply_chat_template(messages=json.dumps(messages, ensure_ascii=False), add_generation_prompt=True)`（注意 `messages` 是 JSON 字符串，不是 list）。

### 5.2 提示词（最终版，实测 14/28；v1 规则版仅 1/28）

**关键结论：0.8B 模型对“只给规则”几乎不执行（v1：28 条只对 1 条/8 条 A/B 全 0）；加入 8 条 few-shot 示例后，标点补全与部分错字修正才稳定生效。** 示例 id 用 `e1..e8`，目标 id 用 `c1..cN`（每批重新编号），避免与示例冲突。

System（standard；strict 在末尾追加一句，见代码 `SYSTEM_STRICT`）：

```
你是中文字幕编辑。请把每条字幕改写成规范、通顺的中文：补全标点（，。？），修正错别字、同音字误用和明显口误；
不要改变原意，不要增删信息，不要改动数字、百分比和英文词，不要改变语气，不要合并或拆分条目；
没有错误就原样返回。只输出严格 JSON，不要解释，不要 Markdown：
{"corrections":[{"id":"c1","text":"修改后的字幕"},...]}
条目数量、id、顺序必须与输入完全一致。
```

User（`tests/out/qwen_prompt_final.txt` 为完整原文）：

```
示例输入：
[e1] 今天天气真不错我们一起去公园完吧
[e2] 他唱的非常好听
[e3] 我们明天在讨论这个问题
[e4] 同学门都到了
[e5] 这个方案已经做废了
[e6] 另外有60%的受访者表示他们更愿意用语音来搜索信息
[e7] 这个APP的界面很简洁不过功能还不够完善
[e8] 这份报告需要你在明天下午三点前提交。
示例输出：
{"corrections": [{"id": "e1", "text": "今天天气真不错，我们一起去公园玩吧。"}, {"id": "e2", "text": "他唱得非常好听。"}, {"id": "e3", "text": "我们明天再讨论这个问题。"}, {"id": "e4", "text": "同学们都到了。"}, {"id": "e5", "text": "这个方案已经作废了。"}, {"id": "e6", "text": "另外，有60%的受访者表示，他们更愿意用语音来搜索信息。"}, {"id": "e7", "text": "这个APP的界面很简洁，不过功能还不够完善。"}, {"id": "e8", "text": "这份报告需要你在明天下午三点前提交。"}]}

请按示例修改下面 {n} 条字幕，只输出 JSON：
[c1] ...
```

每批把输入 id 重新编号为 `c1..cN`（结果按位置映射回原 id）；示例里的 `e1..e8` 与目标 id 不冲突。
批量：**建议 8 条/批**（基准：8 条输入 ≈ 510–564 prompt tokens，输出 ≈ 94–188 tokens；实测 14/28）。12 条/批同为 14/28（更快，160.6 s）；16 条/批 13/28 且出现 110 s 长批；不建议 16。strict 模式 13/28（多改坏 c2），默认 standard。

### 5.3 输出格式与解析/校验算法

标准输出：`{"corrections":[{"id":"c1","text":"..."}]}`；解析器同时容忍（按优先级）：
1. 外层对象 key：`corrections|items|results|cues|data|output`，或单值数组，或 `{id: text}` 映射；
2. 裸数组：`[{"id","text"}]`、`["...","..."]`、`{"after"|"corrected"|"fixed"|"correction"|"t"|"text"}`、`{"before","after"}`；
3. 编号前缀：`1. `、`2、`、`c3. `、`[c4] `（注意不吞 `3.5亿` 这类小数）；首尾引号；Markdown ```json 围栏；`<think>...</think>`、未闭合 `<think>` 截断、孤立 `</think>`；
4. id 处理：与输入 id 集合一致 → 按 id 重排；模型把批次重编为 `c1..cN`/`1..N`/`e1..eN` → 按位置映射；否则判失败；
5. 数量必须等于输入条数，否则整批失败 → 逐条回退。

逐条校验（`validate_item`；不通过则该条走逐条回退，仍不通过则保留原文）：
- 非空、单行；
- 数字/百分比序列**完全一致**（`\d+(?:[.,]\d+)?%?`，按序）；英文词序列一致（小写比较）；
- 长度：`len(after) <= len(before) + max(6, 0.6*len(before))` 且 `>= len(before) - max(3, 0.35*len(before))`；
- 内容保留：去掉标点空白后的内容字符数减少 ≤ 2；内容相似度（`SequenceMatcher`）≥ 0.75（≤6 字）/0.82（7–8 字）/0.85（≥9 字）；
- 输出再做空白规整：删除 CJK↔ASCII 间被模型插入的空格（“2025 年”→“2025年”、“AI 助手”→“AI助手”、“60% 的”→“60%的”），保留 ASCII↔ASCII 空格，去掉中文标点前后的空格。

回退链：
1. **批失败**（JSON 解析/数量/id 不匹配）→ 对批内每条执行**逐条模式**：few-shot 4 例 + `输入：…\n输出：`，`stop_on_newline=True`、`max_new_tokens=64`，取首行（去“修正后：”前缀/引号/编号），再过同一套校验；
2. 逐条也失败 → 保留原文字（`source="original"`）；
3. 单条校验失败（批内某些条）→ 仅该条走逐条回退；
4. 任何情况下 cue 数量/id/顺序不变；`changed` 由 `after != before` 计算。

回退实测：批内被校验拦截 2 条（c9：模型把“非常快”改写为“很快”；c19：删掉“不要迟到”），逐条回退挽救 c9 为正确结果、c19 仅补句号；c11 批内改写被拦、逐条仍改写 → 保留原文。**逐条模式有幻觉风险**（曾见“我可以帮你完成这个任务。”），被内容校验拦截；若后端更保守，可关闭逐条回退（`--no-fallback`），仅保留批结果/原文。

### 5.4 实测准确率与耗时（28 条测试集，`tests/qwen_cues.json`，8 条/批，贪心）

| 版本 | 提示词 | 批大小 | 精确命中 | 说明 |
| --- | --- | ---: | ---: | --- |
| v1 | 纯规则（system+user，无示例） | 12 | **1/28** | 基本原样照抄，仅加空格；对照项 c23 命中 |
| A/B | 规则/编号数组/逐条（8 条子集） | 8/4/1 | **0/8** | `tests/out/qwen_prompt_ab.json`；贪心与低采样均 0/8 |
| v2（当前，standard） | 8 例 few-shot + c1..cN 编号 | 8 | **14/28** | 标点 8/12；错别字/同音字 4/14；对照 2/2；总 392.9 s（含 3 次逐条回退；修复回退后 12 批为 160.6 s） |
| v2 strict | 同 v2 + 可改更隐蔽语病/同音字 | 8 | **13/28** | 多改坏了 c2（“聊一聊”→“聊聊”），回退 3 次；**不推荐** |
| v2 standard | 同上 | 12 | **14/28** | 160.6 s（推理 77.8 s），回退 1（c5 批内漏数字；“输出：”前缀缺陷已修） |
| v2 standard | 同上 | 16 | **13/28** | 265.1 s（推理 156.3 s），回退 1（c19 删“不要迟到”）；c11 命中但 c9/c26 漏 |

> 批大小结论：8 与 12 命中相同（14/28），12 更快（少一批、回退少）但单批输出更长、单条/批失败影响更大；16 批命中下降且出现 110 s 长批。**推荐默认 8 条/批**，可配置到 12；不建议 16。

v2（8 条/批）分类型：
- 标点补全：`c1,c2,c3,c4,c6,c7,c8,c26` 命中（8/8）；`c5` 漏“AI助手”后逗号；`c19` 漏“参加”后逗号；`c28` 漏“第二”后逗号；`c18` 把“？”写成“。”；`c14` 同样“。”。
- 错别字/同音字：`c9`（的→得，经逐条回退命中）、`c15`（以经→已经）、`c20`（便易→便宜）、`c27`（其是是→尤其是）命中；`c12` 修对“完善”但漏“在做→再做”；`c10` 改写为“检查一下”（内容改动，校验未拦下，记为 miss）；`c25` 把“在见”改成“见”（miss，内容改动）；`c13/c14/c16/c17/c21/c22` 未修正（门/们、做/作、象/像、因/应、的/得）；`c11` 保留原文。
- 对照 `c23`、`c24` 原样不变（2/2），数字/英文保持。
- 结论：**0.8B 模型适合“补标点 + 修明显错字/少数字词”，不能可靠修正 在/再、做/作、门/们、象/像、因/应 等高频同音字；偶尔会做小改写（如“非常快”→“很快”、“在检查一遍”→“检查一下”）或漏字，必须靠校验 + 逐条回退 + UI 前后对照兜底。**

耗时（本机 CPU，4–8 线程；受并发影响大）：
- 加载 6.4–19.4 s（空载 ~7–8 s）。
- 8 条/批：批推理 19–52 s（典型 ~20–35 s；`tests/out/qwen_standard_b8.json` 4 批：35.8/19.1/52.1/31.7 s，共 593 输出 token，约 3–8 tok/s；prompt 510–564 tok/批）。
- 逐条回退：每次 0.7–1.5 s（`stop_on_newline` + 64 token 上限；修复前贪心循环可耗 20–40 s/条）。
- 建议：8 条/批；`max_new_tokens≈320`（8 条输出实测 ≤188 token）；进度按批上报；可取消（生成循环可中断）；整片 100 条 ≈ 13 批 × 25 s ≈ 5.5 分钟（本机），Android 上预计更慢，建议 6–8 条/批并在 UI 明确提示耗时。
- 批量大小：8 与 12 均 14/28，16 为 13/28 且出现 110 s 长批；推荐 8（移动端 6–8）。

### 5.5 Android / C++ 移植提示

- Windows C++：直接 `onnxruntime-genai` C API（`OgaModel`/`OgaTokenizer`/`OgaGeneratorParams`/`OgaGenerator`，对应 legacy Generator；不要用 Engine C API 路径）。
- Android：使用 android-ai 验证的 GenAI 0.20.0 AAR（Java `OrtGenAI`/`Generator` legacy API）；提示词与解析/POST 校验逻辑与 Python 参考实现一致；`apply_chat_template` 若 Java 侧不可用，可直接按 `chat_template.jinja` 拼 Qwen 模板（system → user → `<|im_start|>assistant\n<think>\n\n</think>\n\n`）或内置等价模板并用同样的 prompt 文本；输出解析只依赖模型返回的 JSON 文本。
- `max_length`：Qwen context 262144，设置 `len(prompt)+max_new` 即可；`max_new_tokens` 8 条建议 320，逐条 64。
- 不要开启 thinking；若模板默认开启，剥离 `<think>` 后仍有答案才使用，否则回退。

## 6. 复现命令

```powershell
$py = "D:\Program Files\Python313\python.exe"
$root = "D:\Documents\deepseek-harness\default-workspace\weiweiSub"
Set-Location $root
# 1) ASR 参考管线（SenseVoice）
& $py tests\asr_pipeline_ref.py tests\audio\zh_full_xiaoxiao.16k.wav --model sensevoice --language auto --use-itn --max-chars 18 --out tests\out\zh_full_sensevoice.json --srt tests\out\zh_full_sensevoice.srt
# Paraformer / Whisper
& $py tests\asr_pipeline_ref.py tests\audio\zh_full_xiaoxiao.16k.wav --model paraformer --max-chars 18 --out tests\out\zh_full_paraformer.json --srt tests\out\zh_full_paraformer.srt
& $py tests\asr_pipeline_ref.py tests\audio\zh_full_xiaoxiao.16k.wav --model whisper-base --language zh --max-chars 18 --out tests\out\zh_full_whisper.json --srt tests\out\zh_full_whisper.srt
# 2) Qwen 解析器自测（不需要模型）
& $py tests\qwen_proofread.py --self-test
# 3) Qwen 校对（PYTHONPATH 指向解包的 GenAI 运行时）
$env:PYTHONPATH = "$root\_tools\py"
& $py tests\qwen_proofread.py --cues tests\qwen_cues.json --batch-size 8 --level standard --out tests\out\qwen_standard_b8.json --eval
# 4) 校验注册表文件大小/sha256
& $py tests\verify_registry.py
```
（`tests/verify_registry.py` 为模型/注册表校验脚本，见 report。）

## 7. 已知问题与注意事项

1. **sherpa-onnx 2.0.1 Python VAD API 变更**：`accept_waveform(samples)`（不传采样率）；`VadModelConfig.sample_rate` 必填。C++ C API 以 `c-api.h` 为准（同样不含采样率参数）。
2. **时间戳相对段起点**：SenseVoice 必须 `+ seg_start`；仅 SenseVoice 有 token 时间戳，Paraformer/Whisper 走比例分配。
3. **Whisper tokens 读取异常**：2.0.1 对 `result.tokens` 抛 `UnicodeDecodeError`；对 Whisper 不要访问 tokens/timestamps；`enable_token_timestamps` 需带 cross-attention 的 decoder，本 int8 模型不支持。
4. **Whisper 中文质量**：base int8 输出繁体且有错字（12億步/受防者/與音来收索），不适合作为中文默认。
5. **Paraformer 无标点/无 ITN**：输出“二零二五年/十二亿/百分之六十/ai”；需要后端补标点或直接用 SenseVoice。
6. **凭据/许可**：SenseVoice 为 FunASR Model License 1.1（上游）；转换仓库无 license 声明；需要合规确认时以官方仓库为准。
7. **网络**：直连 huggingface.co 超时；GitHub release 慢；镜像 0.2–1.1 MB/s，且大文件下载可能被中断，务必支持断点续传与 sha256 校验。
8. **测试环境沙箱**：Python `tempfile.mkdtemp()` 创建的目录里 ffmpeg 写入会被拒绝（DSH 沙箱限制），参考实现改用工作区内 `os.makedirs` 临时目录；正式应用用自己的数据目录不受影响。
9. **Qwen**：`og.Engine` 不支持 `qwen3_5`；用 legacy `Generator`；`output` 可能带 “1. ” 编号/数组而非对象、批次 id 被重编为 c1..cN、CJK 与数字/英文间插入空格；解析器均已处理。
10. **Qwen 质量限制**：见 §5.4；不要宣称“自动纠错全部同音字”。UI 必须展示修改前后对照（API 的 `before/after/changed`），默认只应用文本修改，不改时间。
11. **Android 旧模型**：`android/app/src/main/assets/speech/model.int8.onnx`（26 MB）是 CueFlow 旧模型，不是本注册表任何模型；不要当作 SenseVoice/默认模型使用。
12. **加载耗时**：三个 ASR 模型首次加载 2.4–10.3 s、Qwen 6–19 s；后端应缓存实例并在 `/api/health` 暴露就绪状态。
