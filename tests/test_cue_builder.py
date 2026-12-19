#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Unit checks for the cue split/align/merge logic (no model / no audio needed).

Run: python tests/test_cue_builder.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from asr_pipeline_ref import (  # noqa: E402
    DEFAULTS, build_char_times, build_segment_cues, enforce_timing,
    merge_short_cues, split_long_cues, split_text, visible_len,
)

fails = 0


def check(name, cond, detail=""):
    global fails
    print(("PASS" if cond else "FAIL"), name, detail)
    if not cond:
        fails += 1


O = dict(DEFAULTS)
O.update({"max_chars": 18, "min_chars": 2, "merge_gap_ms": 250, "max_dur_ms": 6500,
          "min_dur_ms": 650, "max_cps": 9.0})

# 1. single short sentence
r = split_text("大家好欢迎收听本期节目", 18)
check("short sentence stays one cue", r == ["大家好欢迎收听本期节目"], r)
# 2. sentence boundary on 。, comma kept inside sentence
r = split_text("大家好，欢迎收听本期节目。", 18)
check("comma stays inside sentence", r == ["大家好，欢迎收听本期节目。"], r)
r = split_text("大家好。欢迎收听本期节目。", 18)
check("split at sentence end", r == ["大家好。", "欢迎收听本期节目。"], r)
# 3. long sentence hard-split <= max_chars, balanced
t = "根据最新的统计2025年全球智能手机的出货量已经超过了12亿部。"
r = split_text(t, 18)
check("long sentence split <=18", all(len(x) <= 18 for x in r) and "".join(r) == t, r)
check("long sentence balanced (>=12 chars each)", min(len(x) for x in r) >= 12, [len(x) for x in r])
# 4. never split inside numbers / ASCII words
for text, maxc, tokens in [("我们公司2025年的营收达到了12亿元", 12, ("2025", "12")),
                           ("我常用的AI助手可以帮我在3分钟内整理好一份会议纪要", 12, ("AI", "3分钟"))]:
    parts = split_text(text, maxc)
    ok = all(any(tok in q for q in parts) for tok in tokens)
    check(f"ascii/digits intact ({maxc})", ok and "".join(parts) == text, parts)
# 5. soft punctuation is the preferred split point; trailing soft punct stripped
r = split_text("首先，你要注意光线，尽量让脸朝着窗户。", 18)
check("soft punct split + strip", r == ["首先，你要注意光线", "尽量让脸朝着窗户。"], r)
r = split_text("第二，手要稳，可以借助三脚架或者把手机靠在墙上。", 18)
check("soft punct split 2", r == ["第二，手要稳", "可以借助三脚架或者把手机靠在墙上。"], r)
# 6. synthetic token alignment: timestamps are relative to the segment
char_times, mode = build_char_times("你好世界", ["你", "好", "世", "界"],
                                    [0.1, 0.5, 1.0, 1.5], 10.0, 12.0)
check("relative token timestamps shifted by seg start",
      mode == "tokens" and abs(char_times[0] - 10.1) < 1e-6 and abs(char_times[2] - 11.0) < 1e-6,
      [(round(t, 3)) for t in char_times])
O2 = dict(O)
O2["max_chars"] = 18
O2["min_chars"] = 2
# two sentences -> two cues; second cue starts at the "世" token time
cues, info = build_segment_cues("你好。世界。", ["你", "好", "。", "世", "界", "。"],
                                [0.1, 0.5, 0.7, 1.0, 1.5, 1.7], 10.0, 12.0, O2)
check("cue times from token alignment",
      [(c["text"], round(c["start"], 2), round(c["end"], 2)) for c in cues] ==
      [("你好。", 10.1, 11.0), ("世界。", 11.0, 12.0)], cues)
# 7. no timestamps -> proportional distribution
ct, mode = build_char_times("你好世界", [], [], 10.0, 12.0)
check("proportional fallback", mode == "proportional" and abs(ct[0] - 10.0) < 1e-6 and abs(ct[2] - 11.0) < 1e-6,
      [(round(t, 3)) for t in ct])
# 8. merge short cues (gap <= 250ms, short, fits)
O3 = dict(O)
O3["min_chars"] = 3
cs = [{"text": "好的", "char_times": [], "start": 1.0, "end": 1.3, "seg": 0},
      {"text": "我们开始", "char_times": [], "start": 1.4, "end": 2.2, "seg": 0},
      {"text": "这是一个完整的句子。", "char_times": [], "start": 2.3, "end": 4.0, "seg": 0}]
m = merge_short_cues([dict(c) for c in cs], O3)
check("merge short cues", [x["text"] for x in m] == ["好的我们开始", "这是一个完整的句子。"], [x["text"] for x in m])
# 9. enforce monotonic / non-overlap / min duration
cs = [{"text": "第一条", "char_times": [], "start": 0.0, "end": 0.2, "seg": 0},
      {"text": "第二条", "char_times": [], "start": 0.15, "end": 0.5, "seg": 0},
      {"text": "第三条", "char_times": [], "start": 0.5, "end": 1.2, "seg": 0}]
e = enforce_timing(cs, O, audio_end=2.0)
ok = all(e[i]["end"] <= e[i + 1]["start"] for i in range(len(e) - 1)) and \
     all(x["end"] - x["start"] >= 80 for x in e) and \
     all(e[i]["start"] <= e[i + 1]["start"] for i in range(len(e) - 1))
check("monotonic non-overlap min80ms", ok, e)
# 10. long cue split at punctuation
cs = [{"text": "第一句话很长，第二句话也不短。", "char_times": [], "start": 0.0, "end": 8.0, "seg": 0}]
s = split_long_cues(cs, O)
check("long cue split", len(s) == 2 and s[0]["text"].endswith("，") is False and
      s[0]["text"] + s[1]["text"] == "第一句话很长第二句话也不短。", [(x["text"], round(x["start"], 1), round(x["end"], 1)) for x in s])
# 11. visible_len ignores punctuation / spaces (counts CJK + alnum chars)
check("visible_len", visible_len("大家好，欢迎！") == 5 and visible_len("AI 助手 3 分钟。") == 7,
      (visible_len("大家好，欢迎！"), visible_len("AI 助手 3 分钟。")))

print("RESULT:", "PASS" if fails == 0 else f"FAIL ({fails})")
sys.exit(0 if fails == 0 else 1)
