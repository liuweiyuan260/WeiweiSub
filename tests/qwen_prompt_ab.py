#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A/B experiment for the Qwen3.5-0.8B proofreading prompt (evidence for docs/MODELS.md).

Loads the model once, runs several prompt/format variants on the same 8 cues,
and reports exact-match accuracy, output tokens, latency and fallbacks.

Run:
  set PYTHONPATH=weiweiSub\\_tools\\py
  python tests/qwen_prompt_ab.py --out tests/out/qwen_prompt_ab.json
"""
import argparse
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from qwen_proofread import (  # noqa: E402
    QwenEngine, normalize_spacing, validate_item, parse_line, evaluate,
    proofread_cues,
)

CUES = [
    {"id": "c1", "text": "大家好欢迎收听本期节目", "expected": "大家好，欢迎收听本期节目。"},
    {"id": "c9", "text": "他跑的非常快，我们怎么也追不上", "expected": "他跑得非常快，我们怎么也追不上。"},
    {"id": "c10", "text": "请你把这份文件在检查一遍，然后发给我", "expected": "请你把这份文件再检查一遍，然后发给我。"},
    {"id": "c11", "text": "我门今天要讨论的是如何提高工作效率", "expected": "我们今天要讨论的是如何提高工作效率。"},
    {"id": "c12", "text": "这个方案还需要进一步完尚，明天开会时在做讨论", "expected": "这个方案还需要进一步完善，明天开会时再做讨论。"},
    {"id": "c16", "text": "那里的风景真美，我们拍了很多照片留做纪念", "expected": "那里的风景真美，我们拍了很多照片留作纪念。"},
    {"id": "c20", "text": "这家餐厅的菜味道不错，价格也很便易", "expected": "这家餐厅的菜味道不错，价格也很便宜。"},
    {"id": "c25", "text": "如果你觉得有用，记得点赞和关注，我们下期在见。", "expected": "如果你觉得有用，记得点赞和关注，我们下期再见。"},
]

# Variant A: one user message, numbered list, bare JSON string array.
A_PROMPT = (
    "你是专业字幕校对员。请逐条修正下面每条字幕中的错别字、同音字误用、明显口误和标点错误。"
    "要求：有错必改，不改变原意，不增删内容，不改写句子，不合并或拆分条目，数字和英文词保持不变；"
    "没有错误就原样输出。只输出一个 JSON 字符串数组，数组长度必须等于字幕条数，"
    "每个元素是对应编号修正后的字幕。不要输出解释、Markdown 或额外文本。\n\n"
    + "\n".join(f"{i + 1}. {c['text']}" for i, c in enumerate(CUES))
)

# Variant B: concise system + user, ids in -> {"corrections":[{id,text}]} out.
B_SYSTEM = (
    "你是专业字幕校对员。请逐条修正字幕中的错别字、同音字误用（在/再、做/作、的/地/得、以/已、象/像、因/应、门/们等）、"
    "明显口误和缺失标点。要求：有错必改；不改变原意；不增删内容；不改写句子；不合并或拆分条目；"
    "数字、百分比、英文词保持不变；没有错误的条目原样返回。只输出严格 JSON，不要 Markdown，不要解释：\n"
    '{"corrections":[{"id":"c1","text":"修正后的字幕"},...]}\n'
    "条目数量、id、顺序必须与输入完全一致。"
)
B_USER = ("请校对下面 {n} 条字幕（每行以 [id] 开头），逐条返回修正后的文本：\n{body}")

# Variant D: one cue at a time, plain text out.
D_SYSTEM = (
    "你是专业字幕校对员。请修正这条字幕中的错别字、同音字误用和标点错误，有错必改；"
    "不要改写句子，不要增删内容，不要修改数字和英文词。只输出修正后的字幕文本，不要编号、不要引号、不要解释。"
)
D_USER = "请修正下面这一条字幕：\n{text}"


def b_messages(cues):
    body = "\n".join(f"[{c['id']}] {c['text']}" for c in cues)
    return [{"role": "system", "content": B_SYSTEM},
            {"role": "user", "content": B_USER.format(n=len(cues), body=body)}]


def a_messages():
    return [{"role": "user", "content": A_PROMPT}]


def d_messages(cue):
    return [{"role": "system", "content": D_SYSTEM},
            {"role": "user", "content": D_USER.format(text=cue["text"])}]


def score(rows, cues):
    exp = {c["id"]: c["expected"] for c in cues}
    ok = 0
    detail = []
    for cid, text in rows:
        hit = text == exp.get(cid)
        ok += int(hit)
        detail.append({"id": cid, "got": text, "want": exp.get(cid), "exact": hit})
    return ok, detail


def arr_texts_to_rows(texts, cues):
    rows = []
    for i, t in enumerate(texts):
        cid = cues[i]["id"] if i < len(cues) else f"?{i}"
        rows.append((cid, t))
    return rows


def run_variant(engine, name, cues, messages_fn, parser, max_new=400, sample=False):
    t0 = time.time()
    results, batches = [], []
    if messages_fn == "per_cue":
        for c in cues:
            gen = engine.generate(d_messages(c), max_new_tokens=120, sample=sample)
            ok, after, why = parse_line(gen["text"], c["text"])
            if not ok:
                after = c["text"]
            results.append((c["id"], after))
            batches.append({"elapsedMs": gen["elapsedMs"], "outTokens": gen["outTokens"],
                            "promptTokens": gen["promptTokens"], "text": gen["text"]})
    else:
        gen = engine.generate(messages_fn(cues), max_new_tokens=max_new, sample=sample)
        raw = gen["text"]
        try:
            rows = parser(raw, cues)
        except Exception as e:  # noqa: BLE001
            rows = []
            raw = f"{raw}\n[PARSE ERROR {e}]"
        results = rows
        batches.append({"elapsedMs": gen["elapsedMs"], "outTokens": gen["outTokens"],
                        "promptTokens": gen["promptTokens"], "text": raw,
                        "tokensPerSec": gen["tokensPerSec"]})
    exact, detail = score(results, cues) if len(results) == len(cues) else (0, [])
    out = {
        "variant": name, "cues": len(cues), "exact": exact, "n": len(cues),
        "elapsedMs": int((time.time() - t0) * 1000),
        "outTokens": sum(b["outTokens"] for b in batches),
        "promptTokens": sum(b["promptTokens"] for b in batches),
        "raw": batches, "detail": detail,
    }
    print(f"[{name}] exact {exact}/{len(cues)} elapsed {out['elapsedMs']}ms "
          f"outTok {out['outTokens']}", flush=True)
    for d in detail:
        if not d["exact"]:
            print(f"    MISS {d['id']}: got {d['got']!r} want {d['want']!r}", flush=True)
    return out


def parse_a(raw, cues):
    """Bare array of strings, possibly numbered / fenced / with think tags."""
    from qwen_proofread import extract_json, normalize_payload
    items = normalize_payload(extract_json(raw))
    if len(items) != len(cues):
        raise ValueError(f"count {len(items)} != {len(cues)}")
    return [(cues[i]["id"], items[i]["text"]) for i in range(len(cues))]


def parse_b(raw, cues):
    """Object with ids; validate each item; reject-invalid -> original."""
    from qwen_proofread import parse_corrections
    items, mode = parse_corrections(raw, cues)
    if mode != "ok":
        raise ValueError(mode)
    out = []
    for c, it in zip(cues, items):
        after = it["text"]
        ok, _ = validate_item(c["text"], after)
        out.append((c["id"], after if ok else c["text"]))
    return out


def main():
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(HERE, "out", "qwen_prompt_ab.json"))
    args = ap.parse_args()
    engine = QwenEngine()
    print(f"[load] {engine.loadMs} ms", flush=True)
    out = {"loadMs": engine.loadMs, "variants": []}
    # A: single user message, numbered array; full 8 cues
    out["variants"].append(run_variant(engine, "A_user_numbered_array_8", CUES,
                                       lambda c: a_messages(), parse_a, max_new=360))
    # B: concise system+user object ids; 8 cues (greedy)
    out["variants"].append(run_variant(engine, "B_system_obj_8_greedy", CUES,
                                       b_messages, parse_b, max_new=360))
    # B on 4 cues (greedy)
    out["variants"].append(run_variant(engine, "B_system_obj_4_greedy", CUES[:4],
                                       b_messages, parse_b, max_new=220))
    # B with low-temp sampling (do_sample=True, temperature=0.2, top_p=0.9)
    out["variants"].append(run_variant(engine, "B_system_obj_8_sample02", CUES,
                                       b_messages, parse_b, max_new=360, sample=True))
    # D: per-cue plain text
    out["variants"].append(run_variant(engine, "D_per_cue_plaintext", CUES,
                                       "per_cue", None, max_new=120))
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print("saved", args.out)


if __name__ == "__main__":
    main()
