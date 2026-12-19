#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""WeiweiSub Qwen3.5-0.8B subtitle proofreading reference (prompt + parser + fallback).

Runtime : onnxruntime-genai 0.20.0 (legacy `og.Generator`; `og.Engine` rejects
          model type "qwen3_5"), CPU, greedy (do_sample=False, temperature=0.0).
Model   : weiweiSub/_models/qwen/cpu (13 files, Qwen3.5-0.8B ONNX, Apache-2.0).
Verified: 28-cue test set, 8 cues/batch, 8-shot prompt -> 14/28 exact
          (punctuation 8/8 on pure-punctuation cues, typos 4/14, controls 2/2;
          see tests/REPORT.md section 4). Rule-only prompt -> 1/28. 14/28 also
          with 12/batch, 13/28 with 16/batch. Greedy / low-temp identical.
          Model cannot reliably fix 在/再, 做/作, 门/们, 象/像, 因/应 and may
          make small content edits; validate_item + line fallback guard most.
          Batching: 8 cues/batch recommended (prompt ~510-560 tok, out ~94-188
          tok, ~20-35 s/batch on the 8-core CPU test machine under load).

Output contract (canonical):
  {"corrections":[{"id":"c1","text":"修改后的字幕"}, ...]}
The parser also accepts a bare JSON array, arrays of strings, objects keyed by
id, and items using "after"/"corrected"/"fixed"; it strips "<think>...</think>",
Markdown fences, and "1. "/"c1. "/"[c1] " numbering prefixes. Any batch that
fails validation falls back to one-cue-at-a-time line mode; a cue that still
fails keeps its original text.

Run:
  set PYTHONPATH=weiweiSub\\_tools\\py
  python tests/qwen_proofread.py --cues tests/qwen_cues.json \
      --batch-size 12 --level standard --out tests/out/qwen_standard_b12.json --eval
  python tests/qwen_proofread.py --self-test        # parser/validator unit tests (no model)
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
DEFAULT_MODEL_DIR = os.path.join(PROJECT, "_models", "qwen", "cpu")
PY_TOOLS = os.path.join(PROJECT, "_tools", "py")

# ---------------------------------------------------------------------------
# Prompts
# ---------------------------------------------------------------------------
OUTPUT_FORMAT = '{"corrections":[{"id":"c1","text":"修改后的字幕"},...]}'

# Few-shot examples are the single biggest quality lever for a 0.8B model:
# a rule-only prompt made the model copy the input nearly verbatim (0/8), while
# these 8 examples made it add punctuation and fix 的/得、在/再、门/们、做/作、
# 同音字. Example ids use "e1.." so they never collide with cue ids "c1..".
EXAMPLES = [
    ("e1", "今天天气真不错我们一起去公园完吧", "今天天气真不错，我们一起去公园玩吧。"),
    ("e2", "他唱的非常好听", "他唱得非常好听。"),
    ("e3", "我们明天在讨论这个问题", "我们明天再讨论这个问题。"),
    ("e4", "同学门都到了", "同学们都到了。"),
    ("e5", "这个方案已经做废了", "这个方案已经作废了。"),
    ("e6", "另外有60%的受访者表示他们更愿意用语音来搜索信息",
           "另外，有60%的受访者表示，他们更愿意用语音来搜索信息。"),
    ("e7", "这个APP的界面很简洁不过功能还不够完善",
           "这个APP的界面很简洁，不过功能还不够完善。"),
    ("e8", "这份报告需要你在明天下午三点前提交。", "这份报告需要你在明天下午三点前提交。"),
]

SYSTEM_STANDARD = (
    "你是中文字幕编辑。请把每条字幕改写成规范、通顺的中文：补全标点（，。？），"
    "修正错别字、同音字误用和明显口误；\n"
    "不要改变原意，不要增删信息，不要改动数字、百分比和英文词，不要改变语气，不要合并或拆分条目；\n"
    "没有错误就原样返回。只输出严格 JSON，不要解释，不要 Markdown：\n"
    + OUTPUT_FORMAT + "\n"
    "条目数量、id、顺序必须与输入完全一致。"
)

SYSTEM_STRICT = SYSTEM_STANDARD + (
    "\n在标准基础上，可以修正更隐蔽的同音字误用、语病和明显口误；"
    "仍不得改写风格、增删内容或改动数字/英文。"
)

USER_HEADER = (
    "示例输入：\n{ex_in}\n示例输出：\n{ex_out}\n\n"
    "请按示例修改下面 {n} 条字幕，只输出 JSON：\n{body}"
)
USER_TEMPLATE = USER_HEADER

LINE_EXAMPLES = [
    ("今天天气真不错我们一起去公园完吧", "今天天气真不错，我们一起去公园玩吧。"),
    ("他唱的非常好听", "他唱得非常好听。"),
    ("我们明天在讨论这个问题", "我们明天再讨论这个问题。"),
    ("这份报告需要你在明天下午三点前提交。", "这份报告需要你在明天下午三点前提交。"),
]

LINE_SYSTEM = (
    "你是中文字幕编辑。请按示例把字幕改写成规范中文：补全标点，修正错别字、同音字误用和明显口误；"
    "不改变原意，不增删内容，不改动数字和英文词；只输出修改后的那一句文本，不要解释。"
)
LINE_USER_TEMPLATE = (
    "{examples}\n输入：{text}\n输出："
)


# ---------------------------------------------------------------------------
# JSON extraction + normalization + validation (pure functions, unit-testable)
# ---------------------------------------------------------------------------
def strip_thinking(text: str) -> str:
    """Remove <think>...</think> blocks. An unclosed <think> (truncated output)
    is dropped from the tag to the end: there is no usable answer after it."""
    if not text:
        return ""
    t = re.sub(r"<think>.*?</think>", "", text, flags=re.S | re.I)
    if re.search(r"<think>", t, flags=re.I) and not re.search(r"</think>", t, flags=re.I):
        t = re.split(r"<think>", t, flags=re.I)[0]
    t = re.sub(r"</think>", "", t, flags=re.I)
    return t


def _strip_fences(text: str) -> str:
    t = re.sub(r"```(?:json|JSON)?", "", text)
    return t.replace("```", "")


def _balanced_end(s: str, start: int) -> int:
    """Return index just past the bracket that closes s[start] ('{' or '[')."""
    open_ch = s[start]
    close_ch = "}" if open_ch == "{" else "]"
    depth = 0
    in_str = False
    esc = False
    for i in range(start, len(s)):
        ch = s[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return i + 1
    return -1


def extract_json(text: str):
    """Extract the first JSON object/array from model output. Raises ValueError."""
    t = _strip_fences(strip_thinking(text)).strip()
    if not t:
        raise ValueError("empty output")
    # 1. whole text
    try:
        return json.loads(t)
    except Exception:
        pass
    # 2. balanced scan from every '{' or '['
    for i, ch in enumerate(t):
        if ch in "{[":
            end = _balanced_end(t, i)
            if end > i:
                try:
                    return json.loads(t[i:end])
                except Exception:
                    continue
    raise ValueError("no valid JSON found")


# "1. ", "2、", "c3. ", "[c4] " numbering prefixes; must not eat decimals like "3.5亿"
_NUM_PREFIX = re.compile(r"^\s*\[?(?:c|C)?\d+\]?\s*(?:[、:：)]|\.(?!\d))\s*(?!\d)")
_QUOTES = " \t\r\n\"'“”‘’「」『』"
_CJK = r"\u3400-\u9fff\uf900-\ufaff"


def normalize_spacing(t: str) -> str:
    """Normalise whitespace that the model inserts: Qwen3.5 likes to put spaces
    around digits/English inside Chinese ("2025 年", "AI 助手", "60% 的").
    Remove CJK<->ASCII spaces and spaces next to Chinese punctuation; keep
    ASCII<->ASCII spaces (e.g. "Hello world")."""
    t = re.sub(r"[ \t]+", " ", t).strip()
    t = re.sub(rf"(?<=[{_CJK}]) +(?=[A-Za-z0-9%])", "", t)
    t = re.sub(rf"(?<=[A-Za-z0-9%]) +(?=[{_CJK}])", "", t)
    t = re.sub(r"(?<=\d) +(?=%)", "", t)
    t = re.sub(r" +(?=[，。！？；：、])", "", t)
    t = re.sub(rf"(?<=[，。！？；：、]) +", "", t)
    return t.strip()


def clean_text(t: str) -> str:
    """Strip numbering/quotes/whitespace that models sometimes add to an item."""
    t = str(t).replace("\u3000", " ").strip()
    t = t.strip(_QUOTES)
    t = _NUM_PREFIX.sub("", t, count=1)
    t = t.strip(_QUOTES)
    return normalize_spacing(t)


def normalize_payload(obj) -> list[dict]:
    """Turn any accepted JSON shape into [{id, text}], preserving order."""
    items = None
    if isinstance(obj, dict):
        for key in ("corrections", "items", "results", "cues", "data", "output"):
            if isinstance(obj.get(key), list):
                items = obj[key]
                break
        if items is None:
            lists = [v for v in obj.values() if isinstance(v, list)]
            if len(lists) == 1:
                items = lists[0]
            elif obj and all(isinstance(v, str) for v in obj.values()):
                items = [{"id": k, "text": v} for k, v in obj.items()]
    elif isinstance(obj, list):
        items = obj
    if items is None:
        raise ValueError("unsupported JSON shape")

    out = []
    for it in items:
        if isinstance(it, str):
            out.append({"id": None, "text": clean_text(it)})
        elif isinstance(it, dict):
            tid = None
            for k in ("id", "cueId", "cue_id", "index", "idx"):
                if it.get(k) is not None:
                    tid = it[k]
                    break
            txt = None
            for k in ("text", "after", "corrected", "fixed", "correction", "t", "value"):
                if it.get(k) is not None:
                    txt = it[k]
                    break
            if txt is None:
                raise ValueError(f"item has no text: {it!r}")
            out.append({"id": None if tid is None else str(tid), "text": clean_text(txt)})
        else:
            raise ValueError(f"unsupported item: {it!r}")
    return out


def numbers_sig(s: str) -> list[str]:
    return re.findall(r"\d+(?:[.,]\d+)?%?", s or "")


def latin_sig(s: str) -> list[str]:
    return [w.lower() for w in re.findall(r"[A-Za-z]+", s or "")]


def _content(s: str) -> str:
    """Only CJK + ASCII alnum: what must survive proofreading."""
    return re.sub(r"[^\u3400-\u9fffA-Za-z0-9]", "", s or "")


def content_ratio(before: str, after: str) -> float:
    import difflib
    cb, ca = _content(before), _content(after)
    if not cb and not ca:
        return 1.0
    return difflib.SequenceMatcher(None, cb, ca, autojunk=False).ratio()


def validate_item(before: str, after: str) -> tuple[bool, str]:
    """Return (ok, reason). Guards against content changes / numeric edits."""
    if not isinstance(after, str) or not after.strip():
        return False, "empty"
    if "\n" in after or "\r" in after:
        return False, "multiline"
    if numbers_sig(before) != numbers_sig(after):
        return False, f"numbers changed {numbers_sig(before)} -> {numbers_sig(after)}"
    if latin_sig(before) != latin_sig(after):
        return False, f"english changed {latin_sig(before)} -> {latin_sig(after)}"
    lb, la = len(before), len(after)
    # punctuation fixes add a few chars; content additions/removals are rejected.
    # (6 chars headroom for short cues, 60% for long ones)
    if la > lb + max(6, int(lb * 0.6)):
        return False, f"too long ({lb}->{la})"
    if la < lb - max(3, int(lb * 0.35)):
        return False, f"too short ({lb}->{la})"
    # content preservation: the model may drop at most 2 content chars (e.g.
    # "在见"->"见"), and must stay >= 0.85 similar otherwise (catches rewrites
    # such as "不要迟到" being dropped or a hallucinated replacement line).
    cb, ca = _content(before), _content(after)
    if len(ca) < len(cb) - 2:
        return False, f"content removed ({len(cb)}->{len(ca)})"
    ratio = content_ratio(before, after)
    # a single 1-char fix in a short cue is legitimately low ratio (5 chars ->
    # 0.80, 6 chars -> 0.83); longer cues must stay >= 0.85 similar.
    min_ratio = 0.75 if len(cb) <= 6 else (0.82 if len(cb) <= 8 else 0.85)
    if ratio < min_ratio:
        return False, f"content changed (ratio {ratio:.2f})"
    return True, "ok"


def parse_corrections(text: str, cues: list[dict]) -> tuple[list[dict], str]:
    """Parse model output for a batch.

    Returns (items, mode) where mode is "ok" or "invalid:<reason>".
    items is a list of {id, text} aligned 1:1 with cues (may be partial when
    invalid).
    """
    try:
        obj = extract_json(text)
        items = normalize_payload(obj)
    except Exception as e:
        return [], f"invalid:parse:{e}"
    if len(items) != len(cues):
        return [], f"invalid:count:{len(items)}!={len(cues)}"
    expect_ids = [str(c["id"]) for c in cues]
    got_ids = [it["id"] for it in items]
    if any(g is not None for g in got_ids):
        # ids present: reorder / verify if complete.
        if set(got_ids) == set(expect_ids) and len(got_ids) == len(expect_ids):
            by_id = {it["id"]: it["text"] for it in items}
            items = [{"id": cid, "text": by_id[cid]} for cid in expect_ids]
        else:
            # The model often renumbers a batch as c1..cN or 1..N (as in the
            # few-shot examples). Accept that when it is exactly the sequence
            # 1..N (optionally with a leading c/e) and map positionally.
            def _seq_num(g: str):
                m = re.fullmatch(r"[cCeE]?(\d+)", g or "")
                return int(m.group(1)) if m else None
            nums = [_seq_num(g) for g in got_ids]
            if all(n is not None for n in nums) and sorted(nums) == list(range(1, len(cues) + 1)):
                by_idx = {nums[i]: items[i]["text"] for i in range(len(items))}
                items = [{"id": expect_ids[i], "text": by_idx[i + 1]} for i in range(len(cues))]
            else:
                return [], f"invalid:ids:{got_ids[:5]}"
    else:
        items = [{"id": expect_ids[i], "text": items[i]["text"]} for i in range(len(cues))]
    return items, "ok"


def parse_line(text: str, before: str) -> tuple[bool, str, str]:
    """Parse the one-cue fallback reply (plain text). Returns (ok, after, reason)."""
    t = _strip_fences(strip_thinking(text)).strip()
    if not t:
        return False, before, "empty"
    # first non-empty line
    lines = [ln.strip() for ln in t.splitlines() if ln.strip()]
    t = lines[0] if lines else ""
    # models sometimes echo the few-shot label ("输出：...") or add a prefix
    t = re.sub(r"^(?:修正后|修改后|修正|校对后|校对|答案|结果|输出|答)\s*[:：]\s*", "", t)
    t = clean_text(t)
    ok, why = validate_item(before, t)
    if not ok:
        return False, before, why
    return True, t, "ok"


# ---------------------------------------------------------------------------
# Engine (lazy import so parser tests need no onnxruntime-genai)
# ---------------------------------------------------------------------------
class QwenEngine:
    def __init__(self, model_dir: str = DEFAULT_MODEL_DIR, verbose: bool = False):
        if os.path.isdir(PY_TOOLS) and PY_TOOLS not in sys.path:
            sys.path.insert(0, PY_TOOLS)
        import onnxruntime_genai as og  # noqa: WPS433
        self.og = og
        self.verbose = verbose
        t0 = time.time()
        self.model = og.Model(model_dir)
        self.tok = og.Tokenizer(self.model)
        self.loadMs = int((time.time() - t0) * 1000)

    def generate(self, messages: list[dict], max_new_tokens: int = 512,
                 sample: bool = False, stop_on_newline: bool = False) -> dict:
        """Greedy by default (do_sample=False, temperature=0). `sample=True`
        uses low-temperature sampling (0.2 / top_p 0.9 / top_k 20) for A/B tests.
        `stop_on_newline=True` stops after the first line (used for the
        one-cue fallback, whose answer is a single line)."""
        og = self.og
        prompt = self.tok.apply_chat_template(
            messages=json.dumps(messages, ensure_ascii=False),
            add_generation_prompt=True)
        ids = self.tok.encode(prompt)
        params = og.GeneratorParams(self.model)
        if sample:
            params.set_search_options(max_length=len(ids) + max_new_tokens,
                                      do_sample=True, temperature=0.2, top_p=0.9, top_k=20)
        else:
            params.set_search_options(max_length=len(ids) + max_new_tokens,
                                      do_sample=False, temperature=0.0)
        gen = og.Generator(self.model, params)
        gen.append_tokens(ids)
        out = []
        t0 = time.time()
        first_ms = None
        stream = self.tok.create_stream() if stop_on_newline else None
        while not gen.is_done() and len(out) < max_new_tokens:
            gen.generate_next_token()
            tok = int(gen.get_next_tokens()[0])
            out.append(tok)
            if first_ms is None:
                first_ms = int((time.time() - t0) * 1000)
            if stream is not None:
                piece = stream.decode(tok)
                if "\n" in piece and len(out) > 2:
                    break
        elapsed = int((time.time() - t0) * 1000)
        text = self.tok.decode(out)
        return {"text": text, "promptTokens": len(ids), "outTokens": len(out),
                "elapsedMs": elapsed, "firstTokenMs": first_ms,
                "tokensPerSec": round(len(out) / max(elapsed / 1000.0, 1e-6), 1),
                "prompt": prompt}


def build_batch_messages(cues: list[dict], level: str = "standard") -> list[dict]:
    system = SYSTEM_STRICT if level == "strict" else SYSTEM_STANDARD
    ex_in = "\n".join(f"[{eid}] {a}" for eid, a, _ in EXAMPLES)
    ex_out = json.dumps({"corrections": [{"id": eid, "text": b} for eid, _, b in EXAMPLES]},
                        ensure_ascii=False)
    body = "\n".join(f"[{c['id']}] {c['text']}" for c in cues)
    return [{"role": "system", "content": system},
            {"role": "user", "content": USER_HEADER.format(
                ex_in=ex_in, ex_out=ex_out, n=len(cues), body=body)}]


def build_line_messages(cue: dict) -> list[dict]:
    examples = "\n".join(f"输入：{a}\n输出：{b}" for a, b in LINE_EXAMPLES)
    return [{"role": "system", "content": LINE_SYSTEM},
            {"role": "user", "content": LINE_USER_TEMPLATE.format(
                examples=examples, text=cue["text"])}]


# ---------------------------------------------------------------------------
# Proofread orchestration
# ---------------------------------------------------------------------------
def proofread_cues(engine: QwenEngine, cues: list[dict], level: str = "standard",
                   batch_size: int = 12, max_new_tokens: int = 512,
                   allow_fallback: bool = True, progress=None) -> dict:
    """Proofread cues. Keeps cue order/count/ids; only text may change."""
    t_all = time.time()
    results: list[dict] = []
    batches: list[dict] = []
    n = len(cues)
    for bi in range(0, n, batch_size):
        batch = cues[bi:bi + batch_size]
        ids = [str(c["id"]) for c in batch]
        # Renumber the batch as c1..cN for the prompt (matches the few-shot
        # example ids; short ids are tracked more reliably by the 0.8B model).
        # Results are mapped back to the original ids positionally.
        tmp = [{"id": f"c{i + 1}", "text": c["text"]} for i, c in enumerate(batch)]
        if progress:
            progress(f"batch {bi // batch_size + 1}/{(n + batch_size - 1) // batch_size}",
                     f"{len(batch)} 条")
        gen = engine.generate(build_batch_messages(tmp, level), max_new_tokens=max_new_tokens)
        items, mode = parse_corrections(gen["text"], tmp)
        binfo = {
            "index": len(batches) + 1, "ids": ids, "mode": mode,
            "elapsedMs": gen["elapsedMs"], "firstTokenMs": gen["firstTokenMs"],
            "promptTokens": gen["promptTokens"], "outTokens": gen["outTokens"],
            "tokensPerSec": gen["tokensPerSec"],
            "raw": gen["text"][:1200],
        }
        if mode == "ok":
            applied = []
            for c, it in zip(batch, items):
                after = it["text"]
                ok, why = validate_item(c["text"], after)
                if not ok:
                    if allow_fallback:
                        after, src, why2 = _line_fallback(engine, c, max_new_tokens)
                        applied.append({"id": c["id"], "before": c["text"], "after": after,
                                        "changed": after != c["text"], "source": src,
                                        "note": f"batch-invalid:{why}; line:{why2}"})
                    else:
                        applied.append({"id": c["id"], "before": c["text"], "after": c["text"],
                                        "changed": False, "source": "original",
                                        "note": f"batch-invalid:{why}"})
                else:
                    applied.append({"id": c["id"], "before": c["text"], "after": after,
                                    "changed": after != c["text"], "source": "batch",
                                    "note": ""})
            results.extend(applied)
            binfo["fallbacks"] = sum(1 for r in applied if r["source"] != "batch")
        else:
            binfo["fallbacks"] = len(batch)
            for c in batch:
                if allow_fallback:
                    after, src, why = _line_fallback(engine, c, max_new_tokens)
                    results.append({"id": c["id"], "before": c["text"], "after": after,
                                    "changed": after != c["text"], "source": src,
                                    "note": f"{mode}; line:{why}"})
                else:
                    results.append({"id": c["id"], "before": c["text"], "after": c["text"],
                                    "changed": False, "source": "original",
                                    "note": mode})
        batches.append(binfo)
        if progress:
            progress("done", f"batch {len(batches)} {binfo['mode']} "
                             f"{gen['elapsedMs']}ms {gen['outTokens']}tok")
    # preserve input order & ids
    by_id = {r["id"]: r for r in results}
    ordered = [by_id[str(c["id"])] for c in cues]
    return {
        "corrections": ordered,
        "changedCount": sum(1 for r in ordered if r["changed"]),
        "stats": {
            "cues": n, "batchSize": batch_size, "batches": len(batches),
            "loadMs": engine.loadMs, "elapsedMs": int((time.time() - t_all) * 1000),
            "modelElapsedMs": sum(b["elapsedMs"] for b in batches),
            "promptTokens": sum(b["promptTokens"] for b in batches),
            "outTokens": sum(b["outTokens"] for b in batches),
            "fallbacks": sum(b["fallbacks"] for b in batches),
        },
        "batches": batches,
    }


def _line_fallback(engine: QwenEngine, cue: dict, max_new_tokens: int) -> tuple[str, str, str]:
    """One-cue fallback. Returns (after, source, reason)."""
    try:
        # the answer is one short line; cap tokens and stop at the first newline
        # so a greedy loop cannot burn ~160 tokens (observed ~20-40 s per cue).
        gen = engine.generate(build_line_messages(cue), max_new_tokens=min(max_new_tokens, 64),
                              stop_on_newline=True)
        ok, after, why = parse_line(gen["text"], cue["text"])
        if ok:
            return after, "line", "ok"
        if not allow_empty(gen["text"]):
            pass
        return cue["text"], "original", why
    except Exception as e:  # noqa: BLE001
        return cue["text"], "original", f"exc:{e}"


def allow_empty(text: str) -> bool:
    return bool(text and text.strip())


# ---------------------------------------------------------------------------
# eval helpers
# ---------------------------------------------------------------------------
def evaluate(results: list[dict], cues: list[dict]) -> dict:
    exp = {str(c["id"]): c.get("expected") for c in cues}
    rows = []
    exact = 0
    for r in results:
        e = exp.get(r["id"])
        if e is None:
            continue
        ok = r["after"] == e
        exact += int(ok)
        rows.append({"id": r["id"], "exact": ok, "source": r["source"],
                     "before": r["before"], "after": r["after"], "expected": e})
    return {"exact": exact, "total": len(rows), "rows": rows}


def self_test() -> int:
    """Parser / validator unit tests (no model needed)."""
    cues = [{"id": "c1", "text": "大家好欢迎收听本期节目"},
            {"id": "c2", "text": "他跑的非常快"},
            {"id": "c3", "text": "第3季度营收增长15%"}]
    cases = []
    # canonical object
    cases.append(('{"corrections":[{"id":"c1","text":"大家好，欢迎收听本期节目。"},'
                  '{"id":"c2","text":"他跑得非常快。"},{"id":"c3","text":"第3季度营收增长15%。"}]}',
                  ["大家好，欢迎收听本期节目。", "他跑得非常快。", "第3季度营收增长15%。"], "ok"))
    # think + fence + numbered array of strings
    cases.append(('<think>先想一想...</think>\n```json\n["1. 大家好，欢迎收听本期节目。",'
                  '"2. 他跑得非常快。","3. 第3季度营收增长15%。"]\n```',
                  ["大家好，欢迎收听本期节目。", "他跑得非常快。", "第3季度营收增长15%。"], "ok"))
    # indexed object ids out of order -> reorder
    cases.append(('{"corrections":[{"id":"c3","text":"第3季度营收增长15%。"},'
                  '{"id":"c1","text":"大家好，欢迎收听本期节目。"},'
                  '{"id":"c2","text":"他跑得非常快。"}]}',
                  ["大家好，欢迎收听本期节目。", "他跑得非常快。", "第3季度营收增长15%。"], "ok"))
    # after/before schema (like API result)
    cases.append(('{"corrections":[{"id":"c1","before":"x","after":"大家好，欢迎收听本期节目。"},'
                  '{"id":"c2","after":"他跑得非常快。"},{"id":"c3","after":"第3季度营收增长15%。"}]}',
                  ["大家好，欢迎收听本期节目。", "他跑得非常快。", "第3季度营收增长15%。"], "ok"))
    # wrong count
    cases.append(('{"corrections":[{"id":"c1","text":"大家好，欢迎收听本期节目。"}]}', [], "invalid:count"))
    # truncated / unclosed think -> fail
    cases.append(('<think>我先分析一下这句话哪里有问题，然后', [], "invalid:parse"))
    # numbers changed -> item invalid (parse ok, validator rejects)
    cases.append(('{"corrections":[{"id":"c1","text":"大家好，欢迎收听本期节目。"},'
                  '{"id":"c2","text":"他跑得非常快。"},{"id":"c3","text":"第3季度营收增长150%。"}]}',
                  ["大家好，欢迎收听本期节目。", "他跑得非常快。", "第3季度营收增长150%。"], "ok:num"))
    # English changed
    cases.append(('{"corrections":[{"id":"c1","text":"大家好，欢迎收听本期节目。"},'
                  '{"id":"c2","text":"他跑得非常快。"},{"id":"c3","text":"第三季度营收增长15%。"}]}',
                  ["大家好，欢迎收听本期节目。", "他跑得非常快。", "第三季度营收增长15%。"], "ok:latin"))
    fails = 0
    for text, want, mode in cases:
        try:
            items, got = parse_corrections(text, cues)
        except Exception as e:  # noqa: BLE001
            print("FAIL case raised", e)
            fails += 1
            continue
        if mode == "ok":
            ok = got == "ok" and [i["text"] for i in items] == want
        elif mode.startswith("invalid:"):
            ok = got.startswith(mode) and items == []
        elif mode == "ok:num":
            ok = got == "ok" and not validate_item(cues[2]["text"], items[2]["text"])[0]
        elif mode == "ok:latin":
            ok = got == "ok" and not validate_item(cues[2]["text"], items[2]["text"])[0]
        else:
            ok = False
        print(("PASS" if ok else "FAIL"), mode, "->", got, (items[0]["text"] if items else ""))
        fails += 0 if ok else 1
    # renumbered batch c1..cN -> positional mapping
    renum = ('{"corrections":[{"id":"c1","text":"大家好，欢迎收听本期节目。"},'
             '{"id":"c2","text":"他跑得非常快。"},{"id":"c3","text":"第3季度营收增长15%。"}]}')
    items, got = parse_corrections(renum, cues)
    good = got == "ok" and items[0]["id"] == "c1" and items[1]["text"] == "他跑得非常快。"
    print(("PASS" if good else "FAIL"), "renumbered ids ->", got)
    fails += 0 if good else 1
    # content preservation guards
    guards = [
        ("今天的会议非常重要，请大家准时参加不要迟到", "今天的会议非常重要，请大家准时参加。", False),
        ("我以经把作业做完了，你可以检查一下", "我可以帮你完成这个任务。", False),
        ("我门今天要讨论的是如何提高工作效率", "我们明天再讨论的是如何提高工作效率。", False),
        ("我门今天要讨论的是如何提高工作效率", "我们今天要讨论的是如何提高工作效率。", True),
        ("这个方案还需要进一步完尚，明天开会时在做讨论", "这个方案还需要进一步完善，明天开会时再做讨论。", True),
        ("那里的风景真美，我们拍了很多照片留做纪念", "那里的风景真美，我们拍了很多照片做纪念。", True),
    ]
    for before, after, want in guards:
        ok, why = validate_item(before, after)
        good = ok == want
        print(("PASS" if good else "FAIL"), "guard", repr(before[:10]), "->", ok, why)
        fails += 0 if good else 1
    # line fallback parsing
    for txt, before, want_ok, want in [
        ("修正后：大家好，欢迎收听本期节目。", "大家好欢迎收听本期节目", True, "大家好，欢迎收听本期节目。"),
        ("<think>...</think>1. 他跑得非常快。", "他跑的非常快", True, "他跑得非常快。"),
        ("\"第3季度营收增长15%。\"", "第3季度营收增长15%", True, "第3季度营收增长15%。"),
        ("", "保留原文", False, "保留原文"),
        ("他跑得非常快而且拿了很多奖" , "他跑的非常快", False, "他跑的非常快"),
    ]:
        ok, after, why = parse_line(txt, before)
        good = ok == want_ok and after == want
        print(("PASS" if good else "FAIL"), "line", repr(txt[:22]), "->", after, why)
        fails += 0 if good else 1
    print("SELF-TEST", "PASS" if fails == 0 else f"FAIL ({fails})")
    return 0 if fails == 0 else 1


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
            sys.stderr.reconfigure(encoding="utf-8")
        except Exception:
            pass
    ap = argparse.ArgumentParser(description="Qwen3.5-0.8B subtitle proofreading reference")
    ap.add_argument("--cues", default=os.path.join(HERE, "qwen_cues.json"))
    ap.add_argument("--model-dir", default=DEFAULT_MODEL_DIR)
    ap.add_argument("--level", default="standard", choices=["standard", "strict"])
    ap.add_argument("--batch-size", type=int, default=12)
    ap.add_argument("--max-new-tokens", type=int, default=512)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--no-fallback", action="store_true")
    ap.add_argument("--out", default=None)
    ap.add_argument("--dump-prompt", action="store_true")
    ap.add_argument("--eval", action="store_true")
    ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)
    if args.self_test:
        return self_test()

    data = json.load(open(args.cues, encoding="utf-8"))
    cues = data["cues"] if isinstance(data, dict) else data
    if args.limit:
        cues = cues[:args.limit]
    if args.dump_prompt:
        msgs = build_batch_messages(cues[:args.batch_size], args.level)
        print("=== SYSTEM ===\n" + msgs[0]["content"])
        print("=== USER ===\n" + msgs[1]["content"])
        return 0

    t0 = time.time()
    engine = QwenEngine(args.model_dir)
    if not args.quiet:
        print(f"[qwen] model loaded in {engine.loadMs} ms", file=sys.stderr, flush=True)

    def prog(tag, msg):
        if not args.quiet:
            print(f"[qwen] {tag}: {msg}", file=sys.stderr, flush=True)

    res = proofread_cues(engine, cues, level=args.level, batch_size=args.batch_size,
                         max_new_tokens=args.max_new_tokens,
                         allow_fallback=not args.no_fallback, progress=prog)
    res["config"] = {"level": args.level, "batchSize": args.batch_size,
                     "maxNewTokens": args.max_new_tokens, "model": "Qwen3.5-0.8B ONNX CPU",
                     "runtime": "onnxruntime-genai 0.20.0", "decoding": "greedy (do_sample=false, temperature=0)",
                     "prompt": {"system": SYSTEM_STRICT if args.level == "strict" else SYSTEM_STANDARD,
                                "userTemplate": USER_TEMPLATE,
                                "lineSystem": LINE_SYSTEM, "lineUserTemplate": LINE_USER_TEMPLATE,
                                "outputFormat": OUTPUT_FORMAT}}
    if args.eval:
        ev = evaluate(res["corrections"], cues)
        res["eval"] = ev
        print(f"\n[eval] exact {ev['exact']}/{ev['total']}")
        for row in ev["rows"]:
            if not row["exact"]:
                print(f"  MISS {row['id']} [{row['source']}]: got {row['after']!r} | want {row['expected']!r}")
    if args.out:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False, indent=2)
        print(f"[qwen] saved {args.out}", file=sys.stderr)
    if not args.quiet and not args.eval:
        print(json.dumps(res["corrections"], ensure_ascii=False, indent=1))
    print(f"[qwen] total {res['stats']['elapsedMs']} ms (inference {res['stats']['modelElapsedMs']} ms), "
          f"fallbacks={res['stats']['fallbacks']}, changed={res['changedCount']}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
