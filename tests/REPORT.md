# WeiweiSub 模型与 AI 管线测试报告

> 执行：`models-qa`（2026-12-18 21:35–23:10，Asia/Shanghai）。
> 机器：Windows 10.0.26300（x64），AMD64 8 逻辑核，纯 CPU，无 GPU。
> 环境：Python 3.13.17（`D:\Program Files\Python313\python.exe`）、`sherpa_onnx` 2.0.1、`onnxruntime-genai` 0.20.0 + `onnxruntime` 1.32.0（解包于 `weiweiSub/_tools/py`）、`edge-tts` 7.3.1、FFmpeg 7.1（`C:\Users\tangliming\AppData\Roaming\Python\Python313\Scripts\ffmpeg.exe`）。
> 结果文件：`tests/out/`（JSON/SRT/日志）；脚本：`tests/asr_pipeline_ref.py`、`tests/qwen_proofread.py`、`tests/qwen_prompt_ab.py`、`tests/test_cue_builder.py`、`tests/gen_audio.py`、`tests/fetch_resume.py`、`tests/verify_registry.py`。

## 0. 结论速览

| 项目 | 结论 | 验证状态 |
| --- | --- | --- |
| 测试音频 | 44.50 s 中文长音频（7 句，含 2025/12亿/60%/AI/3分钟）+ 6.17 s 短音频 + 40.2 s 男声备份，edge-tts 生成成功 | ✅ 实测 |
| SenseVoice | 中文文本全对（ITN 生效），9 段 → 15 条字幕，ASR 10.16 s（RTF 0.23），**逐字时间戳可靠** | ✅ 实测 |
| Paraformer | 文本全对但无标点/无 ITN；**无 token 时间戳**（`timestamps=[]`）→ 比例对齐；ASR 12.33 s | ✅ 实测 |
| Whisper base | 中文输出繁体+多处错字（“12億步/受防者/與音来收索”），无标点、无时间戳；ASR 24.47 s；`result.tokens` 读取抛异常 | ✅ 实测（不推荐中文） |
| VAD | `silero_vad.onnx` 2,243,022 B，sha256 `a4a068cd…5808`，与本地副本/Android assets 一致；`hf` 同文件 `onnx-community/silero-vad` | ✅ 实测 |
| 模型下载 | SenseVoice 本地副本校验通过；Paraformer 2 文件、Whisper 3 文件全部 sha256 匹配；Qwen 13 文件 754,680,410 B 全部匹配 | ✅ `verify_registry.py` PASS |
| 注册表 | `tools/model_registry.json`（含 `models/` 副本）schema 1，体积合计 1,384,488,016 B | ✅ 校验通过 |
| Qwen 运行时 | `og.Engine` 不支持 `qwen3_5`；legacy `og.Generator` 可用；默认模板不输出 `<think>` | ✅ 实测 |
| Qwen 提示词 | 规则版 1/28 → 8 例 few-shot 版 **14/28**（8 条/批）；12 条/批 14/28；16 条/批 13/28；strict 13/28（不推荐） | ✅ 实测（28 条测试集） |
| Qwen 局限 | 能补标点/修部分错字；**不能可靠修 在/再、做/作、门/们、象/像、因/应**；偶有小改写（“非常快”→“很快”）或漏字，校验可拦截大部分 | ✅ 如实记录 |
| C API | 仅阅读 `c-api.h` 核对签名/字段（未编译运行 C++）；Python 行为与 C API 字段语义一致 | ⚠️ 未运行 C++ |
| Android | 未在 Android 上运行；仅复用 registry 与算法 | ⚠️ 未验证 |

---

## 1. 测试音频

脚本 `tests/gen_audio.py`（edge-tts 7.3.1 → mp3 → ffmpeg 16 kHz 单声道 s16le wav）：

| 文件 | 时长 | 大小 | 说明 |
| --- | ---: | ---: | --- |
| `zh_full_xiaoxiao.16k.wav` | **44.50 s** | 1,423,950 B | 主测试音频（`zh-CN-XiaoxiaoNeural`, rate -4%） |
| `zh_full_xiaoxiao.mp3` | 44.50 s | 266,976 B | 原始 mp3 |
| `zh_short_xiaoxiao.16k.wav` | **6.17 s** | 197,454 B | 短音频（2 句） |
| `zh_short_xiaoxiao.mp3` | 6.17 s | 37,008 B | 原始 mp3 |
| `zh_full_yunxi.16k.wav` | 40.20 s | 1,286,478 B | 男声备份（未用于基准） |
| `zh_full_yunxi.mp3` | 40.20 s | 241,200 B | 原始 mp3 |

长音频文本（7 句，含数字/百分数/英文词）：

> 大家好，欢迎收听本期节目。今天我们来聊一聊人工智能如何改变我们的日常生活。根据最新的统计，2025 年全球智能手机的出货量已经超过了 12 亿部。很多人每天早上做的第一件事，就是打开手机查看消息。比如我常用的 AI 助手，可以帮我在 3 分钟内整理好一份会议纪要。当然，技术并不是万能的，我们仍然需要保持独立思考。另外，有 60% 的受访者表示，他们更愿意用语音来搜索信息。希望今天的分享能对你有所帮助，我们下期再见。

短音频：`大家好，欢迎来到本期节目。今天我们来聊一聊人工智能。`

说明：`tests/gen_audio.py` 与生成现有文件时所用代码一致；为避免覆盖证据文件，本次未重新执行（edge-tts 需外网）。另有 `_probe.mp3`（探测用，可删）。

---

## 2. 模型文件与校验

`python tests/verify_registry.py` → **RESULT: PASS**（输出摘要）：

```
PASS vad/silero_vad.onnx (2243022 B, a4a068cd6cf1ea83…)
PASS OK sensevoice/model.int8.onnx (239233841 B, c71f0ce00bec95b0…)
PASS OK sensevoice/tokens.txt (315894 B, f449eb28dc567533…)
PASS OK paraformer/model.int8.onnx (227330205 B, 90bc03034ae1bef9…)
PASS OK paraformer/tokens.txt (75354 B, 6c0e3b35cece2598…)
PASS OK whisper-base/base-encoder.int8.onnx (29120534 B, 0b8fb1304b610997…)
PASS OK whisper-base/base-decoder.int8.onnx (130672026 B, 9759d217388a01b3…)
PASS OK whisper-base/base-tokens.txt (816730 B, b34b360dbb493e78…)
PASS qwen/* 13 files (754680410 B total; all sha256 matched incl. 7 HF LFS oids)
qwen: 13 files, 754680410 B
asr: 7 files, 627564584 B; totals.allBytes=1384488016
RESULT: PASS
```

- 哈希来源：大文件 = HF tree API 的 LFS `oid`（sha256）；`tokens.txt`/`base-tokens.txt` 等非 LFS 小文件 = 下载后本地实测 sha256；Qwen 13 个文件全部本地实测，其中 7 个 LFS 文件与 HF LFS oid 复核一致。
- SenseVoice 本地 `D:\astrbot-voice-libs\sensevoice\` 的 `model.int8.onnx`/`tokens.txt` 已复制到 `models/sensevoice/` 并校验一致；`silero_vad.onnx` 复制到 `models/vad/silero_vad.onnx`。
- **VAD 溯源**：本地 2,243,022 B 文件与 `onnx-community/silero-vad` 的 `onnx/model.onnx` sha256 完全一致（`a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808`；HF LFS oid 同）。GitHub release 的 `silero_vad.onnx` 为 643,854 B（旧版），**不是**同一文件；Android assets 与本地副本同大小同 sha256。
- 下载过程（如实记录）：
  - 首次并行下载 Paraformer（112 MB 后）与 Whisper（encoder 6.5 MB 后）因会话中断被终止；`tools/fetch.py` 不能续传（`.part` 被重启覆盖）。
  - 新增 `tests/fetch_resume.py`：复用 `.part` 中已写入的非零 512 KB 块，仅补缺失块；全量 sha256 校验，失败自动清空重下一次。用它完成剩余下载（Whisper encoder 29,120,534 B、decoder 130,672,026 B 均一次 sha 通过；Paraformer 一次 sha 通过）。
  - `tools/fetch.py` 对 `base-tokens.txt`（816,730 B > 512 KB chunk）报 `short read 816730 != 524288`（服务端忽略 Range 返回整文件）→ 改用 `--chunk 1048576`。`fetch_resume.py` 不受影响。
  - 镜像速度实测 0.2–1.1 MB/s，并行 16 线程约 0.4–0.7 MB/s（受同时下载/CPU 负载影响）。
  - 首次 Qwen 下载缺 8 个文件（含 `embedding.onnx.data` 仅剩 `.part`），后台任务补齐后 13 文件齐全；曾遗留 `genai_config.json.part`，已由 lead 清理；`verify_registry.py` 现全部通过。

---

## 3. ASR 参考管线验证（`tests/asr_pipeline_ref.py`）

### 3.1 命令

```powershell
$py = "D:\Program Files\Python313\python.exe"; $root = "D:\Documents\deepseek-harness\default-workspace\weiweiSub"
Set-Location $root
& $py tests\asr_pipeline_ref.py tests\audio\zh_full_xiaoxiao.16k.wav --model sensevoice --language auto --use-itn --max-chars 18 --out tests\out\zh_full_sensevoice.json --srt tests\out\zh_full_sensevoice.srt
& $py tests\asr_pipeline_ref.py tests\audio\zh_full_xiaoxiao.16k.wav --model paraformer --language auto --max-chars 18 --out tests\out\zh_full_paraformer.json --srt tests\out\zh_full_paraformer.srt
& $py tests\asr_pipeline_ref.py tests\audio\zh_full_xiaoxiao.16k.wav --model whisper-base --language zh --max-chars 18 --out tests\out\zh_full_whisper.json --srt tests\out\zh_full_whisper.srt
# 短音频与 whisper auto 同样各跑一遍：zh_short_sensevoice / zh_short_paraformer / zh_short_whisper / zh_short_whisper_auto
```

配置见 `docs/MODELS.md` §3.1（SenseVoice `language="auto"`, `use_itn=True`；Paraformer 无 language/ITN；Whisper `language="zh"` 或 `""`；VAD `0.5/0.3/0.25/14.0/512`）。

### 3.2 时间/统计

| 运行 | 音频 | 段 | 字幕 | extract | VAD | ASR | 总计 | 对齐方式 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `zh_full_sensevoice` | 44.496 s | 9 | 15 | 198 ms | 1931 ms | 10160 ms | 18994 ms | tokens ×9 段 |
| `zh_short_sensevoice` | 6.168 s | 2 | 2 | 289 ms | 192 ms | 1751 ms | 8448 ms | tokens ×2 |
| `zh_full_paraformer` | 44.496 s | 9 | 15 | 166 ms | 2155 ms | 12333 ms | 24975 ms | proportional ×9 |
| `zh_short_paraformer` | 6.168 s | 2 | 2 | 231 ms | 249 ms | 2973 ms | 13641 ms | proportional ×2 |
| `zh_full_whisper` | 44.496 s | 9 | 16 | 120 ms | 1174 ms | 24469 ms | 28867 ms | proportional ×9 |
| `zh_short_whisper` | 6.168 s | 2 | 2 | 104 ms | 102 ms | 2520 ms | 5134 ms | proportional ×2 |
| `zh_short_whisper_auto` | 6.168 s | 2 | 2 | 177 ms | 215 ms | 3726 ms | 8222 ms | proportional ×2 |

总计包含一次性模型加载与 cue 构建（`总 − extract − VAD − ASR`：SenseVoice ≈ 6.2–6.7 s，Paraformer ≈ 10.2–10.3 s，Whisper ≈ 2.4–3.1 s；受负载影响）。语音合计 `speechMs=39558`，VAD 段无 >14 s 截断。Whisper auto 在短音频上自动判为 `zh`（与 `language="zh"` 结果一致，但 ASR 更慢：3.73 s vs 2.52 s）。

### 3.3 SenseVoice 输出（完整 SRT，`tests/out/zh_full_sensevoice.srt`）

```
1   00:00:00,278 --> 00:00:02,804  大家好，欢迎收听本期节目。
2   00:00:03,450 --> 00:00:05,970  今天我们来聊一聊人工智能
3   00:00:05,970 --> 00:00:08,084  如何改变我们的日常生活。
4   00:00:08,698 --> 00:00:13,138  根据最新的统计2025年全球智能手机的出
5   00:00:13,138 --> 00:00:15,316  货量已经超过了12亿部。
6   00:00:15,994 --> 00:00:18,214  很多人每天早上做的第一件
7   00:00:18,214 --> 00:00:20,916  事就是打开手机查看消息。
8   00:00:21,498 --> 00:00:25,698  比如我常用的AI助手可以帮我在3分钟内整
9   00:00:25,698 --> 00:00:27,220  理好一份会议纪要。
10  00:00:27,894 --> 00:00:30,354  当然，技术并不是万能的
11  00:00:30,354 --> 00:00:32,596  我们仍然需要保持独立思考。
12  00:00:33,210 --> 00:00:36,212  另外，有60%的受访者表示。
13  00:00:36,602 --> 00:00:39,188  他们更愿意用语音来搜索信息。
14  00:00:39,862 --> 00:00:42,742  希望今天的分享能对你有所帮助
15  00:00:42,742 --> 00:00:43,988  我们下期再见。
```

- 与源文本比对：**全部字符正确**（含 `2025年`、`12亿`、`60%`、`AI`、`3分钟` 的 ITN）；ASR 本身漏了 2 个逗号（“统计”后、“AI助手”后），其余标点由 SenseVoice 给出。切分产生的断点（如“出/货量”、“第一件/事”、“整/理好”）是 `maxChars=18` 硬切，非识别错误。
- 时间戳验证：段 0 `start=0.158 s`，首 token 相对时间 `0.12 s` → cue 起点 `0.278 s`；段 0 结束 2.804 s；段 1 `start=3.390 s`，cue 起点 `3.450 s`（+0.06 s）；cue 之间的分割点来自 token 时间（如“人工智能”末字后 5.970 s）。与音频听感一致（首句 ~0.3–2.8 s）。**关键坑：token 时间戳是段相对，必须加段起点**（未加时全部 cue 被压到开头，已修复）。
- 短音频（6.17 s）：`大家好，欢迎来到本期节目。`（278–2740 ms）、`今天我们来聊一聊人工智能。`（3354–5684 ms），2 段 2 条，ASR 1.75 s。

### 3.4 Paraformer 输出（`tests/out/zh_full_paraformer.srt`）

```
1   00:00:00,158 --> 00:00:02,804  大家好欢迎收听本期节目
2   00:00:03,390 --> 00:00:05,839  今天我们来聊一聊人工智能
3   00:00:05,839 --> 00:00:08,084  如何改变我们的日常生活
4   00:00:08,638 --> 00:00:12,085  根据最新的统计二零二五年全球智能
5   00:00:12,085 --> 00:00:15,316  手机的出货量已经超过了十二亿部
...
16  00:00:41,865 --> 00:00:43,988  有所帮助我们下期再见
```
- 文本内容正确，但：**无标点**、无 ITN（“二零二五年/十二亿/百分之六十”，“AI”识别为小写“ai”）；无句末标点导致整段被硬切均衡（如“智能/手机”、“万能的我/们”）。
- `tokens` 为逐字（11–23 个/段），但 `timestamps=[]` → 全部走比例分配（`alignMode=proportional`）。因此 Paraformer 的时间戳只是段内线性估算，**不是模型给出的真实逐字时间**；不要宣传其“时间戳准”。
- 短音频：`大家好欢迎来到本期节目`、`今天我们来聊一聊人工智能`，2 段 2 条，ASR 2.97 s。

### 3.5 Whisper base 输出（`tests/out/zh_full_whisper.srt` 节选）

```
1   00:00:00,158 --> 00:00:02,804  大家好 歡迎收聽本期節目
2   00:00:03,390 --> 00:00:05,150  今天我們來聊一聊
3   00:00:05,150 --> 00:00:08,084  人工智能如何改變我們的日常生活
...
8   00:00:12,888 --> 00:00:15,316  出貨量已經超過了12億步
...
11  00:00:24,329 --> 00:00:27,220  在三分鐘內整理好一份會議計樣
12  00:00:27,774 --> 00:00:30,185  當然技術並不是萬能的我
13  00:00:30,185 --> 00:00:32,596  們仍然需要保持獨立思考
...
15  00:00:36,542 --> 00:00:39,188  他们更愿意用与音来收索信息
```
- 繁体为主 + 明显错字（“12億步”应为“12亿部”、“受防者”应为“受访者”、“與音来收索”应为“语音来搜索”、“會議計樣”应为“会议纪要”）；无标点（空格分词）；无 token 时间戳。
- `enable_token_timestamps=True` 警告 `decoder model does not have cross-attention outputs`；`result.tokens` 读取抛 `UnicodeDecodeError`（已 try/except 兜底）。→ 必须关闭 token timestamps 且不要访问 tokens/timestamps。
- 短音频 zh：`大家好 歡迎來到本期節目`、`今天我們來聊一聊人工智能`；auto 结果相同、更慢。

### 3.6 cue 算法单元测试（`tests/test_cue_builder.py`，无需模型/音频）

**RESULT: PASS**（13 项），覆盖：
- 句内逗号保留、句末 `。` 切句、长句均衡硬切 ≤18 字（`根据最新的统计2025年全球智能` / `手机的出货量已经超过了12亿部。`，16+16）；
- 不切开 `2025`/`12`/`AI`/`3分钟`（`我们公司2025年的` / `营收达到了12亿元`；`我常用的AI助手可` / `以帮我在3分钟内整` / `理好一份会议纪要`）；
- 软标点优先切分并去掉句尾逗号（`首先，你要注意光线` / `尽量让脸朝着窗户。`；`第二，手要稳` / `可以借助三脚架或者把手机靠在墙上。`）；
- 合成 token 对齐：`你好。世界。` + 相对时间戳 `[0.1,0.5,0.7,1.0,1.5,1.7]` + 段 `10–12 s` → `你好。` 10.1–11.0、`世界。` 11.0–12.0，`alignMode=tokens`；
- 无时间戳 → 比例分配 `10.0, 10.5, 11.0, 11.5`；
- 短 cue 合并（`好的`+`我们开始` → `好的我们开始`，间隔 100 ms）；长 cue 在逗号处切分（`第一句话很长`/`第二句话也不短。`，3.7 s）；
- 时间单调、不重叠、最短 80 ms；`visible_len` 忽略标点空白。

### 3.7 ASR 结论

- **默认选 SenseVoice**：唯一同时具备“中英日韩粤 + 标点 + ITN + 真实逐字时间戳 + 最快（RTF 0.23）”的模型；本次 44.5 s 文本 100% 正确。
- Paraformer 仅建议作为中文备选：需要后端补标点/数字规整，且**没有真实逐字时间戳**（比例对齐在长句内可能有 ±0.5 s 级误差）。
- Whisper base 中文不可用作默认：繁体 + 错字 + 慢（RTF 0.55）+ 无时间戳；可作为其他语种兜底（语言自动检测实测可用）。
- 时间戳可靠性：**SenseVoice 可靠**（逐字、段相对、需加段起点；分割点与语音一致）；Paraformer/Whisper **无 token 时间戳**，仅比例估算。

---

## 4. Qwen3.5-0.8B 校对实验

模型目录 `_models/qwen/cpu`（13 文件，754,680,410 B），`PYTHONPATH=weiweiSub/_tools/py`，legacy `og.Generator`，贪心（`do_sample=False, temperature=0.0`）。

### 4.1 解析器/校验自测（`python tests/qwen_proofread.py --self-test`）→ **SELF-TEST PASS**

覆盖：标准对象；`<think>` + Markdown 围栏 + `"1. "` 编号的字符串数组；id 乱序重排；`after` 字段；数量不符 → `invalid:count`；未闭合 `<think>` → `invalid:parse`；数字/英文被改 → 逐条校验拒绝；`c1..cN` 重编号 → 位置映射；内容守卫（删“不要迟到”→ `content removed`；幻觉“我可以帮你完成这个任务。”→ 拒绝；改写“我门今天…”→ 拒绝；合法“的→得/在→再”通过）；逐条回退前缀/引号/`<think>`/空输出/超长拒绝。

### 4.2 提示词演进（关键发现）

| 版本 | 提示词 | 子集/批量 | 命中 | 证据 |
| --- | --- | --- | ---: | --- |
| v1 | 纯规则 system+user（无示例） | 28 条 / 12 批 | **1/28**（仅对照 c23） | `tests/out/qwen_v1_ruleprompt_b12.json` |
| A/B | 规则/编号数组/系统对象/逐条/低采样 | 8 条（c1,c9,c10,c11,c12,c16,c20,c25） | **0/8** 全部变体 | `tests/out/qwen_prompt_ab.json` |
| v2 | 8 例 few-shot + 每批 `c1..cN` 重编号 | 28 条 / 8 批 | **14/28** | `tests/out/qwen_standard_b8.json` |
| v2 | 同上 | 28 条 / 12 批 | **14/28** | `tests/out/qwen_standard_b12.json` |
| v2 | 同上 | 28 条 / 16 批 | **13/28** | `tests/out/qwen_standard_b16.json` |
| v2 strict | 同 v2 + 可修正更隐蔽语病/同音字 | 28 条 / 8 批 | **13/28** | `tests/out/qwen_strict_b8.json` |

- A/B 细节（8 条同音字/标点子集）：A 编号数组 0/8（输出 140 tok，32.3 s）；B 系统+对象 8 条 0/8（276 tok，61.1 s）；B 4 条 0/4（137 tok，37.2 s）；B 低采样 0/8（276 tok，54.0 s）；D 逐条纯文本 0/8（100 tok，56.6 s）→ **规则提示词下模型基本只做空格/照抄**，与采样方式无关。
- v1 失败模式：把 “2025年”→“2025 年”、“AI助手”→“AI 助手”，不补标点、不改错字；批次 3（4 条）甚至退化重复输出 “第二手” 至 512 token（贪心循环）。
- v2 成功原因：few-shot 示例 + 每批重编号 `c1..cN` + 解析器容忍 c1..cN/编号/数组/空格；**提示词本身是主要变量**，不是采样。
- 逐条回退旧实现（160 token 上限、无换行停止）曾因贪心循环耗 20–40 s/条；已改为 `stop_on_newline=True` + 64 token 上限（实测 0.7–1.5 s/条，见 `_tmp/qwen_fewshot.py` G 组）。

### 4.3 v2 正确率拆解（8 条/批，28 条测试集）

命中 14/28：`c1,c2,c3,c4,c6,c7,c8,c9,c15,c20,c23,c24,c26,c27`。

| 类型 | 用例 | 结果 |
| --- | --- | --- |
| 标点补全 | c1,c2,c3,c4,c6,c7,c8,c26 | **8/8 命中**（补逗号+句号） |
| 标点（含英文/问号/并列） | c5,c18,c19,c28 | 未全中：c5 漏“AI助手”后逗号；c18 把“？”写成“。”；c19 漏“参加”后逗号；c28 漏“第二”后逗号；c14 同“。” |
| 同音字/错字 | c9（的→得） | 命中（批内把“非常快”改成“很快”被校验拦截 → 逐条回退命中） |
| | c15（以经→已经） | 命中 |
| | c20（便易→便宜） | 命中 |
| | c27（其是是→尤其是） | 命中 |
| | c12（完尚→完善；在做→再做） | 部分：修对“完善”，漏“再做” |
| | c10（在检查→再检查） | 批内改成“检查一下”（内容改动，校验未拦下，判 miss）；12 批内未改（安全 miss） |
| | c11（我门→我们） | 8 批回退保留原文；12 批改成“今天我们要…”（漏“们”、改内容，miss）；16 批**命中**“我们今天要讨论的是如何提高工作效率。” |
| | c13（他门→他们） | 未修正 |
| | c14（你门→你们 + ？） | 未修正（仅“。”） |
| | c16（留做→留作） | 未修正（部分批次改成“照片做纪念”，丢“留”） |
| | c17（象→像） | 未修正 |
| | c21（因该→应该） | 未修正 |
| | c22（写的→写得） | 未修正 |
| | c25（在见→再见） | 未正确修正（8/12 批改成“下期见”，丢“在”；16 批保留原文） |
| 对照 | c23、c24 | **2/2 原样不变**（数字 3/15%/2.5 保留） |

**结论**：0.8B 模型对“补标点 + 少数字词错字（以经/便易/其是是/完尚/的得）”有效；对 **在/再、做/作、门/们、象/像、因/应、的/得** 的召回不稳定（约 4/14 错字类命中），且会把“？”写成“。”、漏逗号；偶尔做小改写/漏字（“非常快→很快”“检查一遍→检查一下”“在见→见”），校验能拦截部分但不是全部。必须保留 before/after 对照让用户确认，不能作为“全自动纠错”宣传。

### 4.4 耗时与批大小（本机 CPU，受并发影响）

| 批次 | 批次数 | prompt tok | out tok | 批推理耗时 | 总耗时（含加载/回退） | 命中 |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| 8 条/批 | 4 | 2175 | 593 | 35.8 / 19.1 / 52.1 / 31.7 s | 392.9 s | 14/28 |
| 12 条/批 | 3 | 1745 | 629 | 30.4 / 38.5 / 8.9 s | 160.6 s | 14/28 |
| 16 条/批 | 2 | 1311 | 593 | 45.7 / 110.6 s | 265.1 s | 13/28 |

- 单批解码约 3–8 tok/s（负载波动大；空载 9 条 few-shot 实测 37 s / 312 tok ≈ 8.4 tok/s；短文本 lead 实测 0.7 s）。输出 token 约 0.5–0.6× prompt 量级。
- 8 条/批总耗时高的原因：3 次逐条回退（旧实现 20–40 s/条）+ 并发负载；修复回退后 12 条/批为 160.6 s。**推荐 8 条/批**（稳、回退代价小、输出短）；12 条/批在本次准确率相同且更快，但 16 条/批出现 110 s 长批与 13/28；移动端建议 6–8 条/批。`max_new_tokens`：8 条用 320（实测 ≤188），逐条 64。
- 模型加载：6.3–19.4 s（空载 ~7–8 s；12 批 19.4 s 时系统并发较重）；应用应常驻加载。
- 回退实测（8 条/批）：3 次（c9 批内“非常快→很快”被拦 → 逐条正确；c19 批内删“不要迟到”被拦 → 逐条仅补句号；c11 批内/逐条均改写 → 保留原文）。12 条/批 1 次（c5 批内数字被改/漏 → 逐条输出带“输出：”前缀，暴露 `parse_line` 前缀缺陷，已修复为去除“输出：”前缀；该次 c5 判 miss，不影响 14/28 命中数）。16 条/批 1 次（c19 删“不要迟到”被拦 → 逐条仅补句号）。

### 4.5 strict 模式

`--level strict` 仅把 system 提示词追加“可修正更隐蔽的同音字误用、语病和明显口误；仍不得改写风格/增删内容/改数字英文”，其余（示例、解析、校验、回退、批大小）完全一致。

结果（`tests/out/qwen_strict_b8.json`）：**13/28**（standard 14/28）；4 批 38.6/61.1/46.0/30.8 s，回退 3 次（c9 逐条命中、c11 回退原文、c19 仅补句号）；prompt 546–600 tok/批、输出 110–213 tok。
- 差异：strict 把 `c2` 的“聊一聊”改成“聊聊”（内容改动，校验未拦住），又漏掉 `c10`/`c11` 的修正；`c1` 仍命中、`c9/c15/c20/c23/c24/c26/c27` 命中，整体比 standard 少 1 条。
- 结论：**默认 standard；strict 仅作为用户主动选项**，且需提示“可能改变措辞”。strict 运行总耗时 483 s（含 3 次旧式回退/并发负载），不作为性能基准。

### 4.6 建议的后端接入

1. `POST /api/llm/correct`：`cues` 只带 `id/text`，按 8 条切批；`level` 映射 standard/strict 提示词；进度按批上报；可取消（生成循环可中断）。
2. 每批返回 `before/after/changed`；**只改文本，不改时间**；`changed=false` 表示原样。
3. 解析失败/数量不符 → 逐条回退；单条校验失败 → 仅该条回退；再失败 → 保留原文并 `note` 记录原因（可隐藏）。
4. Qwen 不可用（模型/运行时缺失）→ HTTP 503 `{ok:false,error:"Qwen 纠错模型不可用"}`（按 API 约定）；前端禁用按钮并说明。
5. UI 展示“修改前 → 修改后”，允许逐条接受/拒绝；默认不自动覆盖用户已编辑文本。
6. 若产品要求更高准确率：建议后续换更大模型（如 1.5B–3B）或加规则词典（在/再、做/作、门/们、象/像、因/应、的/地/得）+ 标点规则；不要仅靠 0.8B。

---

## 5. 验证状态（诚实声明）

**已验证（Windows CPU，Python 参考实现）**
- 三模型下载、大小与 sha256（全部匹配）；注册表文件与体积合计；VAD 文件溯源与校验。
- SenseVoice/Paraformer/Whisper 端到端（44.5 s + 6.2 s 音频）：VAD、切分、对齐、合并、时长、SRT 输出；时间/文本差异如实记录。
- cue 切分/合并/对齐单元测试 13 项 PASS；Qwen 解析/校验自测 PASS。
- Qwen 提示词 A/B、v1→v2 对比、28 条测试集准确率、批大小/延迟、回退链、thinking 行为。

**已验证（C API 静态核对，未编译运行）**
- `c-api.h`（`D:\astrbot-voice-libs\sherpa_onnx\include\sherpa-onnx\c-api\c-api.h`）：
  - `SherpaOnnxVoiceActivityDetectorAcceptWaveform(const SherpaOnnxVoiceActivityDetector *p, const float *samples, int32_t n)` —— **无 sample_rate 参数**；`SherpaOnnxVadModelConfig.sample_rate` 必填。
  - `SherpaOnnxSpeechSegment { int64_t start; float *samples; int32_t n; }`；`SherpaOnnxVoiceActivityDetector{Front,Pop,Flush,Empty}` 对应 Python `front/pop/flush/empty`。
  - `SherpaOnnxOfflineRecognizerConfig`: `feat_config.{sample_rate,feature_dim}`、`model_config.sense_voice.{model,language,use_itn}`、`model_config.paraformer.model`、`model_config.whisper.{encoder,decoder,language,task,tail_paddings,enable_token_timestamps,enable_segment_timestamps}`、`model_config.tokens`、`num_threads`、`decoding_method`、`provider`。
  - `SherpaOnnxOfflineRecognizerResult`: `text`、`tokens`/`tokens_arr`、`count`、`timestamps`（**可为 NULL**，parallel to tokens）、`lang`、`json`。→ 与实测一致：SenseVoice 非 NULL；Paraformer/Whisper 为 NULL（必须判空再用；否则可能崩溃/读到垃圾）。`timestamps` 语义为秒、段相对（与 Python 实测一致；C++ 端需按同样规则 + seg_start）。
  - 离线流：`SherpaOnnxAcceptWaveformOffline(stream, sample_rate, samples, n)`（此处**有** sample_rate 参数）；或 `SherpaOnnxOfflineStreamSetOption(stream,"language",...)` 覆盖语言。
  - 未在 C++ 中实际编译调用；windows-app 应以其 `c-api.h` 自行核对并做最小冒烟测试。

**未验证**
- Android 上的 sherpa-onnx GenAI/ORT 运行（仅 Android 侧同事验证；本报告的 Qwen 数据为 Windows CPU）。
- C++/Kotlin 端代码；`windows/`、`android/`、`web/` 未改动。
- 更大音频（>2 min）与多说话人/噪声场景；`maxChars` 其他取值（14/16/20）的观感；严格模式与 16 条/批不推荐。
- Qwen 的 vision 文件是否可裁剪（未尝试；保留 13 文件）。
- `silero_vad.onnx` 与不同版本模型（旧 643 KB / v4 / v5 release）的兼容性（只用本地 2.24 MB 版本验证）。

---

## 6. 产物清单

| 路径 | 说明 |
| --- | --- |
| `tests/audio/zh_full_xiaoxiao.16k.wav` 等 | 测试音频（见 §1） |
| `tests/gen_audio.py` | edge-tts 生成脚本 |
| `tests/asr_pipeline_ref.py` | ASR 参考管线（extract→VAD→ASR→cue） |
| `tests/test_cue_builder.py` | cue 算法单元测试（PASS） |
| `tests/qwen_proofread.py` | Qwen 校对（提示词/解析/校验/回退/评测） |
| `tests/qwen_cues.json` | 28 条测试集（含 expected、类型） |
| `tests/qwen_prompt_ab.py` | 规则提示词 A/B 实验 |
| `tests/fetch_resume.py` | 断点续传下载器 |
| `tests/verify_registry.py` | 注册表/文件 sha256 校验（PASS） |
| `tests/out/` | 全部结果：ASR 的 JSON+SRT（`zh_{full,short}_{sensevoice,paraformer,whisper}*.{json,srt}`）；Qwen 的 `qwen_standard_b{8,12,16}.json`、`qwen_strict_b8.json`、`qwen_v1_ruleprompt_b12.json`、`qwen_prompt_ab.json`、`qwen_prompt_final.txt`（最终提示词原文） |
| `tools/model_registry.json`、`models/model_registry.json` | 模型注册表 |
| `docs/MODELS.md` | 模型与管线文档（含伪代码、提示词、C API 注意） |
| `_manifests/qwen-cpu-verified.json` | Qwen 13 文件实测 sha256 |
| `_experiments/qwen_*.py` | lead 的早期验证脚本（保留） |

## 7. 复现

见 `docs/MODELS.md` §6；注意：Qwen 需 `PYTHONPATH=weiweiSub\_tools\py`；`tests/asr_pipeline_ref.py` 默认 ffmpeg 路径可 `--ffmpeg` 覆盖；工作区沙箱下临时目录用 `weiweiSub/_tmp`，不要用 `%TEMP%`（ffmpeg 写入会被拒绝）。
