#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""WeiweiSub ASR reference pipeline (portable spec, Python + sherpa-onnx 2.0.1).

Stages
  1. extract : ffmpeg -> 16 kHz mono PCM s16le WAV
  2. vad     : Silero VAD (sherpa-onnx VoiceActivityDetector) -> speech segments
  3. asr     : offline recognizer per segment (SenseVoice / Paraformer / Whisper)
  4. cues    : split text on punctuation + max chars, align with token timestamps
               (or proportional fallback), merge short / split long, enforce
               monotonic non-overlapping times.
  5. output  : JSON compatible with GET /api/job result for /api/transcribe,
               plus optional SRT.

Run:
  python tests/asr_pipeline_ref.py tests/audio/zh_full_xiaoxiao.16k.wav \
      --model sensevoice --language auto --use-itn --max-chars 18 \
      --out tests/out/zh_full_sensevoice.json --srt tests/out/zh_full_sensevoice.srt

Reference port notes (C++ / Kotlin):
  - Time unit in output cues is integer milliseconds (start/end).
  - VAD sample indices are at 16 kHz; segment end = seg.start + len(seg.samples).
  - See docs/MODELS.md for the full pseudocode and recommended parameters.
"""
from __future__ import annotations

import argparse
import difflib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
DEFAULT_FFMPEG = r"C:\Users\tangliming\AppData\Roaming\Python\Python313\Scripts\ffmpeg.exe"
SAMPLE_RATE = 16000

# --- cue building constants (defaults; override via CLI) --------------------
SENT_END = "。！？!?…"            # hard sentence terminators (cue must end here)
SOFT_PUNCT = "，,、；;：:"          # clause punctuation (preferred split points)
CLOSERS = "”’」』）)]】》\"'"
ALNUM = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")

DEFAULTS = dict(
    max_chars=18,        # max visible chars per cue (CJK); API default 18
    min_chars=4,         # below this a cue is "short" and may be merged
    merge_gap_ms=250,    # merge adjacent cues when the gap is <= this
    max_dur_ms=6500,     # split cues longer than this
    min_dur_ms=650,      # extend cues shorter than this when room allows
    max_cps=9.0,         # reading speed cap (visible chars / second)
    strip_trailing_soft=True,  # drop trailing ，、；： at cue end (keeps 。！？…)
)


# ---------------------------------------------------------------------------
# 1. audio extraction / reading
# ---------------------------------------------------------------------------
def find_ffmpeg(explicit: str | None = None) -> str:
    cands = [explicit, os.environ.get("FFMPEG"), DEFAULT_FFMPEG, "ffmpeg", "ffmpeg.exe"]
    for c in cands:
        if not c:
            continue
        if os.path.isfile(c):
            return c
        w = shutil.which(c)
        if w:
            return w
    raise RuntimeError("ffmpeg not found; pass --ffmpeg or set FFMPEG")


def extract_wav(src: str, dst: str, ffmpeg: str) -> dict:
    """Extract 16 kHz mono PCM s16le WAV from any audio/video file."""
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", src,
           "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-c:a", "pcm_s16le", dst]
    t0 = time.time()
    p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if p.returncode != 0:
        raise RuntimeError(f"ffmpeg failed ({p.returncode}): {p.stderr.strip()[:800]}")
    return {"extractMs": int((time.time() - t0) * 1000), "wav": dst}


def read_wav(path: str) -> np.ndarray:
    """Read a 16 kHz mono s16le WAV -> float32 in [-1, 1]."""
    with wave.open(path, "rb") as w:
        if w.getframerate() != SAMPLE_RATE or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise ValueError(
                f"{path}: need 16k mono s16le, got {w.getframerate()}Hz "
                f"{w.getnchannels()}ch {w.getsampwidth()*8}bit")
        raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


# ---------------------------------------------------------------------------
# 2. Silero VAD
# ---------------------------------------------------------------------------
def run_vad(samples: np.ndarray, vad_model: str, threshold: float = 0.5,
            min_silence: float = 0.3, min_speech: float = 0.25,
            max_speech: float = 14.0, window: int = 512,
            num_threads: int = 1) -> tuple[list[dict], dict]:
    """Return speech segments [{start, end (samples), startSec, endSec, samples}]."""
    import sherpa_onnx

    cfg = sherpa_onnx.VadModelConfig()
    cfg.silero_vad.model = vad_model
    cfg.silero_vad.threshold = threshold
    cfg.silero_vad.min_silence_duration = min_silence
    cfg.silero_vad.min_speech_duration = min_speech
    cfg.silero_vad.max_speech_duration = max_speech
    cfg.silero_vad.window_size = window
    cfg.sample_rate = SAMPLE_RATE
    cfg.num_threads = num_threads
    cfg.provider = "cpu"

    vad = sherpa_onnx.VoiceActivityDetector(cfg, buffer_size_in_seconds=60)
    t0 = time.time()
    n = len(samples)
    # feed exactly window_size samples per call; pad the tail with zeros
    for i in range(0, n, window):
        chunk = samples[i:i + window]
        if len(chunk) < window:
            chunk = np.concatenate([chunk, np.zeros(window - len(chunk), dtype=np.float32)])
        # NOTE: sherpa-onnx 2.0.1 Python API takes only the samples; the sample
        # rate lives in VadModelConfig. (Older 1.x took (sample_rate, samples).)
        vad.accept_waveform(chunk)
    vad.flush()

    segs: list[dict] = []
    while not vad.empty():
        seg = vad.front
        s = int(seg.start)
        data = np.asarray(seg.samples, dtype=np.float32)
        e = s + len(data)
        segs.append({"start": s, "end": e, "startSec": s / SAMPLE_RATE,
                     "endSec": e / SAMPLE_RATE, "samples": data})
        vad.pop()
    segs.sort(key=lambda x: x["start"])
    meta = {"vadMs": int((time.time() - t0) * 1000), "segments": len(segs),
            "speechMs": int(sum(x["end"] - x["start"] for x in segs) * 1000 / SAMPLE_RATE)}
    return segs, meta


# ---------------------------------------------------------------------------
# 3. ASR (sherpa-onnx offline recognizers)
# ---------------------------------------------------------------------------
def resolve_model(model_id: str, model_dir: str | None = None) -> dict:
    """Locate model files for a model id. Returns dict of absolute paths."""
    dirs = []
    if model_dir:
        dirs.append(model_dir)
    dirs += [
        os.path.join(PROJECT, "models", model_id),
        os.path.join(PROJECT, "models", model_id.replace("-", "_")),
    ]
    if model_id == "sensevoice":
        dirs += [r"D:\astrbot-voice-libs\sensevoice"]
    for d in dirs:
        if not os.path.isdir(d):
            continue
        if model_id == "sensevoice":
            m, t = os.path.join(d, "model.int8.onnx"), os.path.join(d, "tokens.txt")
            if os.path.isfile(m) and os.path.isfile(t):
                return {"id": "sensevoice", "dir": d, "model": m, "tokens": t}
        elif model_id == "paraformer":
            m, t = os.path.join(d, "model.int8.onnx"), os.path.join(d, "tokens.txt")
            if os.path.isfile(m) and os.path.isfile(t):
                return {"id": "paraformer", "dir": d, "model": m, "tokens": t}
        elif model_id == "whisper-base":
            e, dec, t = (os.path.join(d, "base-encoder.int8.onnx"),
                         os.path.join(d, "base-decoder.int8.onnx"),
                         os.path.join(d, "base-tokens.txt"))
            if os.path.isfile(e) and os.path.isfile(dec) and os.path.isfile(t):
                return {"id": "whisper-base", "dir": d, "encoder": e,
                        "decoder": dec, "tokens": t}
    raise FileNotFoundError(f"model {model_id!r} not found in {dirs}")


def create_recognizer(model_id: str, paths: dict, language: str = "auto",
                      use_itn: bool = True, num_threads: int = 4):
    import sherpa_onnx

    if model_id == "sensevoice":
        # language: "auto" | "zh" | "en" | "ja" | "ko" | "yue"
        return sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=paths["model"], tokens=paths["tokens"],
            num_threads=num_threads, sample_rate=SAMPLE_RATE, feature_dim=80,
            decoding_method="greedy_search", provider="cpu",
            language=language, use_itn=use_itn)
    if model_id == "paraformer":
        # Paraformer-zh: no language / ITN switch; supports zh + en.
        return sherpa_onnx.OfflineRecognizer.from_paraformer(
            paraformer=paths["model"], tokens=paths["tokens"],
            num_threads=num_threads, sample_rate=SAMPLE_RATE, feature_dim=80,
            decoding_method="greedy_search", provider="cpu")
    if model_id == "whisper-base":
        # Whisper: language "zh"/"en"/... ; "auto" is not a valid whisper code,
        # sherpa-onnx expects "" for auto-detect (or an explicit language).
        lang = "" if language in ("auto", "") else language
        # NOTE: the int8 whisper-base decoder has NO cross-attention outputs, so
        # token timestamps are unavailable ("enable_token_timestamps=true but the
        # decoder model does not have cross-attention outputs" warning). Leave it
        # off; the cue builder falls back to proportional char distribution.
        return sherpa_onnx.OfflineRecognizer.from_whisper(
            encoder=paths["encoder"], decoder=paths["decoder"],
            tokens=paths["tokens"], language=lang, task="transcribe",
            num_threads=num_threads, decoding_method="greedy_search",
            provider="cpu", tail_paddings=-1, enable_token_timestamps=False,
            enable_segment_timestamps=False)
    raise ValueError(f"unknown model {model_id!r}")


def transcribe_segment(rec, samples: np.ndarray, model_id: str) -> dict:
    t0 = time.time()
    stream = rec.create_stream()
    stream.accept_waveform(SAMPLE_RATE, samples)
    rec.decode_stream(stream)
    r = stream.result
    # Whisper's `tokens`/`timestamps` can raise UnicodeDecodeError in the 2.0.1
    # Python binding; also they are unavailable without cross-attention outputs.
    try:
        tokens = list(getattr(r, "tokens", None) or [])
    except Exception:  # noqa: BLE001
        tokens = []
    try:
        timestamps = [float(x) for x in (getattr(r, "timestamps", None) or [])]
    except Exception:  # noqa: BLE001
        timestamps = []
    out = {
        "text": (r.text or "").strip(),
        "tokens": tokens,
        "timestamps": timestamps,
        "lang": getattr(r, "lang", "") or "",
        "emotion": getattr(r, "emotion", "") or "",
        "event": getattr(r, "event", "") or "",
        "asrMs": int((time.time() - t0) * 1000),
    }
    return out


# ---------------------------------------------------------------------------
# 4. text -> cues
# ---------------------------------------------------------------------------
def visible_len(text: str) -> int:
    """Count CJK chars + alphanumeric runs as 1 each (CJK) / 1 per char;
    whitespace and punctuation are not counted for CPS limits."""
    t = re.sub(r"\s+", "", text)
    t = re.sub(r"[。！？!?…，,、；;：:\.\-—~～\"'“”‘’（）()\[\]【】《》「」『』]", "", t)
    return len(t)


def _cut_in_word(t: str, k: int) -> bool:
    """True if cutting between t[k-1] and t[k] would split an ASCII word/number."""
    if k <= 0 or k >= len(t):
        return False
    a, b = t[k - 1], t[k]
    if a in ALNUM and b in ALNUM:
        return True
    if a in ALNUM and b in ".%" and k + 1 < len(t) and t[k + 1] in ALNUM:
        return True
    if a in ".%" and b in ALNUM and k - 2 >= 0 and t[k - 2] in ALNUM:
        return True
    return False


def _hard_split(text: str, max_chars: int) -> list[str]:
    """Balanced hard split of a too-long clause, never inside ASCII words/numbers."""
    n = len(text)
    if n <= max_chars:
        return [text]
    parts = math.ceil(n / max_chars)
    target = math.ceil(n / parts)
    out, i = [], 0
    while i < n:
        if n - i <= max_chars:
            out.append(text[i:])
            break
        j = min(i + target, n)
        k = j
        while k > i + 1 and _cut_in_word(text, k):
            k -= 1
        # keep closing quotes/brackets with the left part
        m = k
        while m < n and text[m] in CLOSERS:
            m += 1
        if m - i > max_chars:
            m = j
        if m <= i:
            m = j
        out.append(text[i:m])
        i = m
    # rebalance a tiny tail ("。" alone) into the previous cue when it fits
    while len(out) >= 2 and len(out[-1]) <= 2 and len(out[-2]) + len(out[-1]) <= max_chars + 2:
        out[-2] += out[-1]
        out.pop()
    return out


def split_sentence(sentence: str, max_chars: int) -> list[str]:
    """Split one sentence (already ends at hard punctuation) into cue strings."""
    sentence = sentence.strip()
    if not sentence:
        return []
    # atoms: punctuation (and a directly following closer) stays with its text
    atoms, cur = [], ""
    for ch in sentence:
        if not cur and ch in CLOSERS and atoms:
            atoms[-1] += ch
            continue
        cur += ch
        if ch in SOFT_PUNCT or ch in SENT_END:
            atoms.append(cur)
            cur = ""
    if cur.strip():
        atoms.append(cur)

    cues, buf = [], ""
    for atom in atoms:
        atom = atom.strip()
        if not atom:
            continue
        if len(atom) > max_chars:
            if buf:
                cues.append(buf)
                buf = ""
            cues.extend(_hard_split(atom, max_chars))
            continue
        if len(buf) + len(atom) <= max_chars:
            buf += atom
        else:
            if buf:
                cues.append(buf)
            buf = atom
    if buf:
        cues.append(buf)
    return [c.strip() for c in cues if c.strip()]


def _split_sentences(text: str) -> list[str]:
    sents, cur = [], ""
    for ch in text:
        if not cur and ch in CLOSERS and sents:
            sents[-1] += ch
            continue
        cur += ch
        if ch in SENT_END:
            sents.append(cur)
            cur = ""
    if cur.strip():
        sents.append(cur)
    return [s.strip() for s in sents if s.strip()]


def split_text(text: str, max_chars: int) -> list[str]:
    """Split a segment's text into cue strings.

    Rules:
      * hard sentence punctuation 。！？!?… always ends a cue (closing quotes kept);
      * soft punctuation ，,、；;：: is the preferred split point;
      * every cue is <= max_chars (balanced hard split, not inside ASCII words);
      * trailing soft punctuation is dropped at a cue boundary (configurable),
        sentence-ending punctuation is kept;
      * a cue too long for one line is split further by the caller's merge pass.
    """
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return []
    cues: list[str] = []
    for s in _split_sentences(text):
        cues.extend(split_sentence(s, max_chars))
    if DEFAULTS["strip_trailing_soft"]:
        cues = [c[:-1].rstrip() if c and c[-1] in SOFT_PUNCT else c for c in cues]
    return [c for c in cues if c]


# --- token timestamp alignment ---------------------------------------------
def _special(tok: str) -> bool:
    return (tok.startswith("<|") and tok.endswith("|>")) or tok in ("<s>", "</s>", "<pad>", "<unk>")


def build_char_times(seg_text: str, tokens: list[str], timestamps: list[float],
                     seg_start: float, seg_end: float) -> tuple[list[float], str]:
    """Return (char_start_time per char of seg_text, mode) where mode is
    'tokens' (aligned to model token timestamps) or 'proportional'."""
    n = len(seg_text)
    if n == 0:
        return [], "proportional"
    fallback = [seg_start + (seg_end - seg_start) * (j / n) for j in range(n)]
    toks = [t for t in tokens]
    if not toks or not timestamps:
        return fallback, "proportional"
    pair = [(t, timestamps[i] if i < len(timestamps) else None) for i, t in enumerate(toks)]
    pair = [(t, ts) for t, ts in pair if not _special(t)]
    if not pair:
        return fallback, "proportional"
    # Token timestamps from sherpa-onnx are relative to the segment (0-based).
    # Detect that and shift into absolute file time; if a model ever returns
    # absolute timestamps (max > segment duration) leave them as-is.
    dur = seg_end - seg_start
    nums = [float(x) for x in timestamps if x is not None]
    shift = seg_start if (nums and max(nums) <= dur + 1.0) else 0.0
    # char list with start times: token chars share the token's duration
    tok_chars, tok_times = [], []
    for i, (t, ts) in enumerate(pair):
        if ts is None:
            continue
        t0 = shift + float(ts)
        nxt = next((float(pair[k][1]) for k in range(i + 1, len(pair)) if pair[k][1] is not None), None)
        t1 = shift + nxt if nxt is not None else max(seg_end, t0 + 0.08)
        if t1 <= t0:
            t1 = t0 + 0.08
        if seg_end > seg_start:
            t0 = min(max(t0, seg_start), seg_end)
            t1 = min(max(t1, t0 + 0.04), max(seg_end, t0 + 0.04))
        chars = [c for c in t if not c.isspace()]
        for k, ch in enumerate(chars):
            tok_chars.append(ch)
            tok_times.append(t0 + (t1 - t0) * (k / len(chars)))
    tok_str = "".join(tok_chars)
    if not tok_chars:
        return fallback, "proportional"
    # whitespace-insensitive compare target
    sm = difflib.SequenceMatcher(None, tok_str, seg_text, autojunk=False)
    matched = sum(b.size for b in sm.get_matching_blocks())
    if matched < 0.6 * min(len(tok_str), n):
        return fallback, "proportional"
    out = [None] * n
    last_t = seg_start
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for d in range(i2 - i1):
                out[j1 + d] = tok_times[i1 + d]
                last_t = tok_times[i1 + d]
        elif tag in ("replace", "insert"):
            t_lo = tok_times[i1] if i1 < len(tok_times) else last_t
            if i2 < len(tok_times):
                t_hi = tok_times[i2]
            elif i1 < len(tok_times) and i1 > 0:
                t_hi = tok_times[i1] + (tok_times[i1] - tok_times[i1 - 1])
            else:
                t_hi = seg_end
            if t_hi <= t_lo:
                t_hi = t_lo + 0.08 * max(1, j2 - j1)
            for d in range(j2 - j1):
                out[j1 + d] = t_lo + (t_hi - t_lo) * (d / max(1, j2 - j1))
            last_t = t_hi
        # delete: ignore token-only chars
    # fill gaps
    prev = seg_start
    for j in range(n):
        if out[j] is None:
            out[j] = prev
        prev = out[j]
    # enforce non-decreasing
    for j in range(1, n):
        if out[j] < out[j - 1]:
            out[j] = out[j - 1]
    return out, "tokens"


def _find_cue_spans(seg_text: str, cue_texts: list[str]) -> list[tuple[int, int]]:
    """Locate each cue text within seg_text sequentially.

    Cue texts are contiguous substrings of seg_text except that trailing soft
    punctuation may have been dropped; `find` skips over it naturally.
    """
    spans, cur = [], 0
    for ct in cue_texts:
        idx = seg_text.find(ct, cur)
        if idx < 0:
            return []
        spans.append((idx, idx + len(ct)))
        cur = idx + len(ct)
    return spans


def build_segment_cues(seg_text: str, tokens: list[str], timestamps: list[float],
                       seg_start: float, seg_end: float, opts: dict,
                       model_has_ts: bool = True) -> tuple[list[dict], dict]:
    """Build internal cues for one speech segment.

    Internal cue: {text, char_times, start, end, seg}
    Returns (cues, info) with info = {alignMode, nCues}.
    """
    max_chars = opts["max_chars"]
    seg_text = re.sub(r"\s+", " ", seg_text or "").strip()
    cue_texts = split_text(seg_text, max_chars)
    if not cue_texts:
        return [], {"alignMode": "none", "nCues": 0}
    if model_has_ts:
        char_times, mode = build_char_times(seg_text, tokens, timestamps, seg_start, seg_end)
    else:
        char_times, mode = build_char_times(seg_text, [], [], seg_start, seg_end)
    spans = _find_cue_spans(seg_text, cue_texts)
    if not spans:
        # proportional fallback: distribute by char count over the whole segment
        total = sum(max(1, len(c)) for c in cue_texts)
        acc = 0
        spans = []
        for c in cue_texts:
            a = int(round(len(seg_text) * acc / total))
            acc += max(1, len(c))
            b = int(round(len(seg_text) * acc / total))
            a = min(a, max(0, len(seg_text) - 1))
            spans.append((a, max(a + 1, min(b, len(seg_text)))))
        mode = "proportional"

    out = []
    for i, ((a, b), ct) in enumerate(zip(spans, cue_texts)):
        ct_times = char_times[a:b] if b <= len(char_times) else []
        if i + 1 < len(spans):
            end = char_times[spans[i + 1][0]] if spans[i + 1][0] < len(char_times) else seg_end
        else:
            end = seg_end
        start = ct_times[0] if ct_times else seg_start
        if end <= start:
            end = min(seg_end, start + 0.25) if seg_end > start else start + 0.25
        out.append({"text": ct, "char_times": ct_times, "start": float(start),
                    "end": float(end), "seg": int(round(seg_start * 1000))})
    return out, {"alignMode": mode, "nCues": len(out)}


# --- merge / split / timing polish -----------------------------------------
def _ends_sentence(t: str) -> bool:
    t = t.rstrip().rstrip("".join(CLOSERS))
    return bool(t) and t[-1] in SENT_END


def merge_short_cues(cues: list[dict], opts: dict) -> list[dict]:
    """Merge adjacent cues when one of them is too short (a fragment), and the
    gap / combined length / combined duration allow it."""
    i = 0
    while i < len(cues) - 1:
        a, b = cues[i], cues[i + 1]
        gap_ms = (b["start"] - a["end"]) * 1000
        comb_text = a["text"] + b["text"]
        dur_ms = (b["end"] - a["start"]) * 1000
        short_a = visible_len(a["text"]) < opts["min_chars"]
        short_b = visible_len(b["text"]) < opts["min_chars"]
        ok_len = len(comb_text) <= opts["max_chars"]
        ok_time = gap_ms <= opts["merge_gap_ms"] and dur_ms <= opts["max_dur_ms"]
        if (short_a or short_b) and ok_len and ok_time:
            a["text"] = comb_text
            a["char_times"] = a["char_times"] + b["char_times"]
            a["end"] = b["end"]
            del cues[i + 1]
        else:
            i += 1
    return cues


def split_long_cues(cues: list[dict], opts: dict) -> list[dict]:
    """Split cues longer than max_dur_ms at a punctuation or midpoint boundary."""
    out = []
    for c in cues:
        dur_ms = (c["end"] - c["start"]) * 1000
        if dur_ms <= opts["max_dur_ms"] or len(c["text"]) < 6:
            out.append(c)
            continue
        text = c["text"]
        n = len(text)
        lo, hi = int(n * 0.3), max(int(n * 0.3) + 1, int(n * 0.7))
        best = None
        for j in range(lo, min(hi, n - 2) + 1):
            if text[j - 1] in SOFT_PUNCT + SENT_END:
                best = j
                break
        cut = best if best else n // 2
        if cut <= 0 or cut >= n:
            cut = n // 2
        ct = c["char_times"]
        if ct and cut < len(ct):
            t_split = ct[cut]
        else:
            t_split = c["start"] + (c["end"] - c["start"]) * cut / n
        t_split = min(max(t_split, c["start"] + 0.2), c["end"] - 0.2)
        left = {"text": text[:cut].strip(), "char_times": ct[:cut], "start": c["start"],
                "end": float(t_split), "seg": c["seg"]}
        right = {"text": text[cut:].strip(), "char_times": ct[cut:], "start": float(t_split),
                 "end": c["end"], "seg": c["seg"]}
        if opts["strip_trailing_soft"] and left["text"] and left["text"][-1] in SOFT_PUNCT:
            left["text"] = left["text"][:-1].rstrip()
        out.extend([x for x in (left, right) if x["text"]])
    return out


def enforce_timing(cues: list[dict], opts: dict, audio_end: float | None = None) -> list[dict]:
    """Extend short cues (min duration / CPS) and enforce monotonic, non-overlapping ms."""
    if not cues:
        return []
    n = len(cues)
    starts = [max(0.0, c["start"]) for c in cues]
    ends = [max(c["start"] + 0.08, c["end"]) for c in cues]
    # 1. reading-speed / min-duration extension (only into the gap before next cue)
    for i, c in enumerate(cues):
        chars = max(1, visible_len(c["text"]))
        want = max(opts["min_dur_ms"] / 1000.0, chars / max(0.1, opts["max_cps"]))
        if ends[i] - starts[i] < want:
            limit = starts[i + 1] if i + 1 < n else (audio_end if audio_end else 1e9)
            ends[i] = min(max(ends[i], starts[i] + want), max(starts[i] + 0.08, limit))
    # 2. forward pass: monotonic, non-overlapping, integer ms
    out = []
    prev_end = 0
    for i, c in enumerate(cues):
        s = int(round(starts[i] * 1000))
        e = int(round(ends[i] * 1000))
        if s < prev_end:
            s = prev_end
        if e < s + 80:
            e = s + 80
        out.append({"start": s, "end": e, "text": c["text"]})
        prev_end = e
    return out


# ---------------------------------------------------------------------------
# 5. full pipeline
# ---------------------------------------------------------------------------
def transcribe_file(input_path: str, model_id: str = "sensevoice",
                    language: str = "auto", use_itn: bool = True,
                    max_chars: int = 18, model_dir: str | None = None,
                    vad_model: str | None = None,
                    vad_threshold: float = 0.5, vad_min_silence: float = 0.3,
                    vad_min_speech: float = 0.25, vad_max_speech: float = 14.0,
                    num_threads: int = 4, ffmpeg: str | None = None,
                    work_dir: str | None = None, progress=None,
                    cue_opts: dict | None = None) -> dict:
    """Run the full extract -> VAD -> ASR -> cue pipeline. Returns result dict."""
    t_all = time.time()
    opts = dict(DEFAULTS)
    opts["max_chars"] = max_chars
    if cue_opts:
        opts.update(cue_opts)

    if not vad_model:
        cand = [os.path.join(PROJECT, "models", "vad", "silero_vad.onnx"),
                os.path.join(PROJECT, "models", "silero_vad.onnx"),
                r"D:\astrbot-voice-libs\sensevoice\silero_vad.onnx"]
        vad_model = next((p for p in cand if os.path.isfile(p)), None)
    if not vad_model or not os.path.isfile(vad_model):
        raise FileNotFoundError("silero_vad.onnx not found; pass --vad-model")

    tmpdir = None
    if work_dir:
        os.makedirs(work_dir, exist_ok=True)
    else:
        # keep temp files inside the project tree: on Windows the DSH sandbox
        # denies ffmpeg writes to %TEMP% and to tempfile.mkdtemp() dirs, but
        # plain os.makedirs() dirs under the workspace are writable.
        import uuid
        tmpdir = os.path.join(PROJECT, "_tmp", "asr_work", uuid.uuid4().hex[:8])
        os.makedirs(tmpdir, exist_ok=True)
        work_dir = tmpdir
    try:
        wav = os.path.join(work_dir, "audio16k.wav")
        if progress:
            progress("extract", 0.02, "提取 16k 音频")
        extract = extract_wav(input_path, wav, find_ffmpeg(ffmpeg))
        samples = read_wav(wav)
        duration = len(samples) / SAMPLE_RATE

        if progress:
            progress("vad", 0.08, "VAD 语音检测")
        segs, vad_meta = run_vad(samples, vad_model, threshold=vad_threshold,
                                 min_silence=vad_min_silence, min_speech=vad_min_speech,
                                 max_speech=vad_max_speech, num_threads=1)
        if not segs:
            return {"cues": [], "language": language, "modelId": model_id,
                    "durationMs": int(round(duration * 1000)),
                    "stats": {"speechMs": 0, "segments": 0,
                              "elapsedMs": int((time.time() - t_all) * 1000)},
                    "config": {"maxChars": max_chars, "language": language,
                               "useItn": use_itn, "vad": {"threshold": vad_threshold,
                               "minSilence": vad_min_silence, "minSpeech": vad_min_speech,
                               "maxSpeech": vad_max_speech}},
                    "segments": []}

        if progress:
            progress("asr", 0.15, "加载识别模型")
        paths = resolve_model(model_id, model_dir)
        rec = create_recognizer(model_id, paths, language=language, use_itn=use_itn,
                                num_threads=num_threads)
        # Verified on sherpa-onnx 2.0.1: only SenseVoice returns per-token
        # timestamps. Paraformer returns tokens but an EMPTY timestamps list;
        # Whisper's decoder has no cross-attention and its tokens accessor even
        # raises UnicodeDecodeError. Both fall back to proportional alignment.
        model_has_ts = model_id == "sensevoice"

        seg_results, all_cues = [], []
        asr_total_ms = 0
        for k, seg in enumerate(segs):
            t0 = time.time()
            res = transcribe_segment(rec, seg["samples"], model_id)
            asr_ms = int((time.time() - t0) * 1000)
            asr_total_ms += asr_ms
            seg_start, seg_end = seg["startSec"], seg["endSec"]
            cues, info = build_segment_cues(
                res["text"], res["tokens"], res["timestamps"],
                seg_start, seg_end, opts, model_has_ts=model_has_ts)
            for c in cues:
                c["seg"] = k
            all_cues.extend(cues)
            seg_results.append({
                "index": k, "startMs": int(round(seg_start * 1000)),
                "endMs": int(round(seg_end * 1000)),
                "text": res["text"], "lang": res["lang"], "emotion": res["emotion"],
                "event": res["event"], "tokens": len(res["tokens"]),
                "timestamps": len(res["timestamps"]),
                "asrMs": asr_ms, "alignMode": info["alignMode"],
                "nCues": info["nCues"],
            })
            if progress:
                progress("asr", 0.15 + 0.75 * (k + 1) / len(segs),
                         f"正在识别 {k + 1}/{len(segs)} 段")

        if progress:
            progress("merge", 0.92, "合并与切分字幕")
        cues = merge_short_cues(all_cues, opts)
        cues = split_long_cues(cues, opts)
        cues = enforce_timing(cues, opts, audio_end=duration)
        if progress:
            progress("done", 1.0, "完成")

        result = {
            "cues": cues,
            "language": (seg_results[0]["lang"].strip("<|>") if seg_results and seg_results[0]["lang"]
                         else language),
            "modelId": model_id,
            "durationMs": int(round(duration * 1000)),
            "stats": {
                "speechMs": vad_meta["speechMs"], "segments": len(segs),
                "elapsedMs": int((time.time() - t_all) * 1000),
                "extractMs": extract["extractMs"], "vadMs": vad_meta["vadMs"],
                "asrMs": asr_total_ms,
            },
            "config": {
                "maxChars": max_chars, "language": language, "useItn": use_itn,
                "vad": {"threshold": vad_threshold, "minSilence": vad_min_silence,
                        "minSpeech": vad_min_speech, "maxSpeech": vad_max_speech},
                "align": {"sensevoice": "token timestamps (per char, relative to segment)",
                          "paraformer": "proportional char distribution (timestamps empty)",
                          "whisper-base": "proportional char distribution (no token timestamps)"}.get(
                              model_id, "proportional"),
            },
            "segments": seg_results,
        }
        return result
    finally:
        if tmpdir:
            shutil.rmtree(tmpdir, ignore_errors=True)


def to_srt(cues: list[dict]) -> str:
    def ts(ms: int) -> str:
        ms = max(0, int(ms))
        h, ms = divmod(ms, 3600000)
        m, ms = divmod(ms, 60000)
        s, ms = divmod(ms, 1000)
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"
    out = []
    for i, c in enumerate(cues, 1):
        out.append(f"{i}\n{ts(c['start'])} --> {ts(c['end'])}\n{c['text']}\n")
    return "\n".join(out)


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
            sys.stderr.reconfigure(encoding="utf-8")
        except Exception:
            pass
    ap = argparse.ArgumentParser(description="WeiweiSub ASR reference pipeline")
    ap.add_argument("input", help="input audio/video file")
    ap.add_argument("--model", default="sensevoice",
                    choices=["sensevoice", "paraformer", "whisper-base"])
    ap.add_argument("--language", default="auto",
                    help="auto|zh|en|ja|ko|yue (paraformer ignores; whisper auto -> '')")
    ap.add_argument("--use-itn", dest="use_itn", action="store_true", default=True)
    ap.add_argument("--no-itn", dest="use_itn", action="store_false")
    ap.add_argument("--max-chars", type=int, default=18)
    ap.add_argument("--model-dir", default=None)
    ap.add_argument("--vad-model", default=None)
    ap.add_argument("--vad-threshold", type=float, default=0.5)
    ap.add_argument("--vad-min-silence", type=float, default=0.3)
    ap.add_argument("--vad-min-speech", type=float, default=0.25)
    ap.add_argument("--vad-max-speech", type=float, default=14.0)
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--ffmpeg", default=None)
    ap.add_argument("--work-dir", default=None)
    ap.add_argument("--out", default=None, help="write full result JSON")
    ap.add_argument("--srt", default=None, help="write SRT")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    prog_state = {"last": 0.0}

    def progress(stage, p, msg):
        if not args.quiet and time.time() - prog_state["last"] > 0.4:
            prog_state["last"] = time.time()
            print(f"[{stage}] {p*100:5.1f}% {msg}", file=sys.stderr, flush=True)

    res = transcribe_file(
        args.input, model_id=args.model, language=args.language,
        use_itn=args.use_itn, max_chars=args.max_chars, model_dir=args.model_dir,
        vad_model=args.vad_model, vad_threshold=args.vad_threshold,
        vad_min_silence=args.vad_min_silence, vad_min_speech=args.vad_min_speech,
        vad_max_speech=args.vad_max_speech, num_threads=args.threads,
        ffmpeg=args.ffmpeg, work_dir=args.work_dir, progress=progress)
    if args.out:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False, indent=2)
    if args.srt:
        os.makedirs(os.path.dirname(os.path.abspath(args.srt)), exist_ok=True)
        with open(args.srt, "w", encoding="utf-8") as f:
            f.write(to_srt(res["cues"]))
    if not args.quiet:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
