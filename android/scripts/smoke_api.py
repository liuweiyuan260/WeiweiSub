#!/usr/bin/env python3
"""End-to-end API smoke test for a running WeiweiSub Android app (host side).

The Android host serves the API on 127.0.0.1:<port>; with a device/emulator:
    adb shell am start -n com.weiweisu.app/com.weiweisu.app.MainActivity --ei port 38766
    adb forward tcp:38766 tcp:38766
    python scripts/smoke_api.py --port 38766 --media /storage/emulated/0/Android/data/com.weiweisu.app/files/media/test.wav
Also copies a local audio/video into the app's external files dir first if --push is given:
    python scripts/smoke_api.py --port 38766 --push tests/audio/zh_full_xiaoxiao.16k.wav --pkg com.weiweisu.app
    python scripts/smoke_api.py --port 38766 --push video.mp4 --pkg com.weiweisu.app --burn

It never fails hard on an unavailable optional capability: each step is reported and
the script continues; exit code is 0 when health + export work.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ANDROID = os.path.dirname(HERE)
PROJECT = os.path.dirname(ANDROID)
DEV = os.path.join(os.path.dirname(PROJECT), "android-dev")
ADB = os.path.join(DEV, "sdk", "platform-tools", "adb.exe")

SAMPLE_CUES = [
    {"id": "c1", "start": 200, "end": 2400, "text": "大家好，欢迎来到本期节目。"},
    {"id": "c2", "start": 2600, "end": 5200, "text": "今天我们来聊一聊本地字幕工作流。"},
]
SAMPLE_STYLE = {
    "font": "sans", "fontSize": 46, "bold": True, "textColor": "#FFFFFF", "outlineColor": "#000000",
    "outlineWidth": 3, "shadow": 1, "bgEnabled": False, "bgColor": "#000000", "bgOpacity": 0.55,
    "position": "bottom", "marginV": 56, "align": "center", "maxWidth": 84, "lineHeight": 1.25,
}


class Client:
    def __init__(self, base: str, timeout: float = 30.0):
        self.base = base.rstrip("/")
        self.timeout = timeout

    def call(self, method: str, path: str, body=None, timeout: float | None = None):
        url = self.base + path
        data = None
        headers = {}
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout or self.timeout) as r:
                raw = r.read()
                ctype = r.headers.get("Content-Type", "")
                if "json" in ctype:
                    return r.status, json.loads(raw.decode("utf-8"))
                return r.status, raw.decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", "replace")
            try:
                return e.code, json.loads(raw)
            except Exception:
                return e.code, raw

    def wait_job(self, job_id: str, timeout: float = 600.0):
        t0 = time.time()
        last = None
        while time.time() - t0 < timeout:
            st, job = self.call("GET", "/api/job?id=" + urllib.parse.quote(job_id))
            if st != 200:
                return job
            last = job
            state = job.get("state")
            if state in ("done", "error", "cancelled"):
                return job
            time.sleep(0.7)
        return last or {"state": "timeout"}


def adb(*args: str) -> str:
    p = subprocess.run([ADB] + list(args), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
    return (p.stdout or "") + (p.stderr or "")


def push_media(audio: str, pkg: str, remote_name: str | None = None) -> str:
    remote_dir = f"/sdcard/Android/data/{pkg}/files/media"
    adb("shell", "mkdir", "-p", remote_dir)
    name = remote_name or os.path.basename(audio)
    remote = f"{remote_dir}/{name}"
    out = adb("push", audio, remote)
    print("  adb push:", out.strip().splitlines()[-1] if out.strip() else "(no output)")
    return remote


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=38766)
    ap.add_argument("--base", default="")
    ap.add_argument("--push", default="", help="host audio/video file to push into the app external files dir")
    ap.add_argument("--pkg", default="com.weiweisu.app", help="package name (debug: com.weiweisu.app.debug)")
    ap.add_argument("--media", default="", help="device media path for transcribe/burn")
    ap.add_argument("--burn", action="store_true", help="run /api/burn with --media (video)")
    ap.add_argument("--qwen", action="store_true", help="run /api/llm/correct (needs bundled Qwen)")
    ap.add_argument("--out", default=os.path.join(PROJECT, "deliverables", "android-api-smoke.txt"))
    args = ap.parse_args()

    base = args.base or f"http://127.0.0.1:{args.port}"
    c = Client(base)
    lines: list[str] = []
    ok = True

    def out(s: str = "") -> None:
        print(s)
        lines.append(s)

    out("=" * 74)
    out(f"WeiweiSub Android API smoke  base={base}")
    out("=" * 74)

    # 1. health
    st, health = c.call("GET", "/api/health")
    out(f"[health] HTTP {st}")
    out(json.dumps(health, ensure_ascii=False, indent=2) if isinstance(health, dict) else str(health))
    if st != 200 or not isinstance(health, dict) or not health.get("ok"):
        out("FAIL: health not ok")
        ok = False

    # 2. models
    st, models = c.call("GET", "/api/models")
    out(f"\n[models] HTTP {st}")
    if isinstance(models, dict):
        out(f"  qwen: {json.dumps(models.get('qwen'), ensure_ascii=False)}")
        out(f"  storage: {json.dumps(models.get('storage'), ensure_ascii=False)}")
        for m in models.get("models", []):
            out(f"  - {m.get('id'):14s} state={m.get('state'):11s} downloaded={m.get('downloaded')} size={m.get('sizeBytes')} progress={m.get('progress')}")
    else:
        out(str(models))

    # 3. export (synchronous) for every format
    out("\n[export]")
    for fmt in ("srt", "vtt", "ass", "txt", "lrc"):
        st, res = c.call("POST", "/api/export", {
            "format": fmt, "cues": SAMPLE_CUES, "style": SAMPLE_STYLE, "title": "API冒烟测试",
            "includeTimestamps": fmt == "txt", "includeSpeakers": False, "outputName": "api-smoke",
        })
        job_id = res.get("jobId") if isinstance(res, dict) else None
        if st != 200 or not job_id:
            out(f"  {fmt}: FAIL HTTP {st} {res}")
            ok = False
            continue
        job = c.wait_job(job_id, 60)
        result = job.get("result") or {}
        path = result.get("outputPath")
        out(f"  {fmt}: state={job.get('state')} outputPath={path} size={result.get('sizeBytes')} shareUri={result.get('shareUri')}")
        if fmt == "srt" and path:
            stf, text = c.call("GET", "/api/file?path=" + urllib.parse.quote(path))
            out(f"    GET /api/file -> HTTP {stf}, {len(text) if isinstance(text, str) else 0} chars")
            if isinstance(text, str):
                out("    " + text.replace("\n", "\n    ")[:400])
            if stf != 200:
                ok = False

    # 4. transcribe (needs --media and a downloaded model)
    media = args.media
    if args.push:
        media = push_media(args.push, args.pkg)
        out(f"\n[push] {args.push} -> {media}")
    if media:
        st, pr = c.call("POST", "/api/media/inspect", {"path": media})
        out(f"\n[inspect] HTTP {st}: {json.dumps(pr, ensure_ascii=False)[:400]}")
        ready = [m for m in (models.get("models") or []) if m.get("downloaded")] if isinstance(models, dict) else []
        model_id = ready[0]["id"] if ready else "sensevoice"
        st, res = c.call("POST", "/api/transcribe", {"path": media, "modelId": model_id, "language": "auto", "maxChars": 18})
        out(f"[transcribe] model={model_id} HTTP {st} {res}")
        if st == 200 and isinstance(res, dict) and res.get("jobId"):
            job = c.wait_job(res["jobId"], 900)
            out(f"  job state={job.get('state')} stage={job.get('stage')} error={job.get('error')}")
            result = job.get("result") or {}
            cues = result.get("cues") or []
            out(f"  language={result.get('language')} durationMs={result.get('durationMs')} cues={len(cues)} stats={json.dumps(result.get('stats'), ensure_ascii=False)}")
            for cue in cues[:12]:
                out(f"  [{cue.get('start')} - {cue.get('end')}] {cue.get('text')}")
            if job.get("state") != "done":
                out("  FAIL: transcribe did not finish done")
                ok = False
        else:
            out("  (transcribe skipped/failed; download a model first)")
    else:
        out("\n[transcribe] skipped (pass --media/--push)")

    # 5. Qwen correction
    if args.qwen:
        out("\n[llm/correct]")
        cues_in = [{"id": "c1", "text": "今天天气真不错我们一起去公园完吧"},
                   {"id": "c2", "text": "他唱的非常好听"},
                   {"id": "c3", "text": "另外有60%的受访者表示他们更愿意用语音来搜索信息"}]
        st, res = c.call("POST", "/api/llm/correct", {"cues": cues_in, "level": "standard"})
        out(f"  HTTP {st} {res}")
        if st == 200 and isinstance(res, dict) and res.get("jobId"):
            job = c.wait_job(res["jobId"], 1200)
            out(f"  job state={job.get('state')} error={job.get('error')} message={job.get('message')}")
            result = job.get("result") or {}
            for corr in result.get("corrections", []):
                out(f"  {corr.get('id')}: {corr.get('before')} -> {corr.get('after')}  (changed={corr.get('changed')})")
            out(f"  changedCount={result.get('changedCount')} batchFailures={result.get('batchFailures')} lineFallbacks={result.get('lineFallbacks')}")
            if job.get("state") != "done":
                out("  FAIL: correct did not finish done")
                ok = False
        else:
            out("  (Qwen unavailable / rejected; expected 503 on shell builds)")
    else:
        out("\n[llm/correct] skipped (pass --qwen)")

    # 6. burn
    if args.burn and media:
        out("\n[burn]")
        st, res = c.call("POST", "/api/burn", {
            "media": media, "cues": SAMPLE_CUES, "style": SAMPLE_STYLE,
            "crf": 23, "preset": "fast", "outputName": "api-smoke",
        })
        out(f"  HTTP {st} {res}")
        if st == 200 and isinstance(res, dict) and res.get("jobId"):
            job = c.wait_job(res["jobId"], 1800)
            out(f"  job state={job.get('state')} error={job.get('error')} message={job.get('message')}")
            out(f"  result={json.dumps(job.get('result'), ensure_ascii=False)}")
            if job.get("state") != "done":
                ok = False
    else:
        out("\n[burn] skipped (pass --burn with a video --media/--push)")

    out("\nRESULT:", "PASS" if ok else "FAIL")
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("report written to", args.out)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
