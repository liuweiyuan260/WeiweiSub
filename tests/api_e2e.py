"""End-to-end API conformance test for WeiweiSub.

Usage:
  python tests/api_e2e.py --base http://127.0.0.1:38765 --media tests/media/sample_zh.mp4
  python tests/api_e2e.py --base http://127.0.0.1:38766 --media /data/user/0/.../sample.mp4 --remote

Works against both the Windows C++ backend and the Android Kotlin backend.
"""
import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

PASS = 0
FAIL = 0
FAILURES = []


def call(base, method, path, body=None, timeout=30, raw=False):
    url = base.rstrip("/") + path
    data = None
    headers = {"Accept": "application/json"}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            payload = r.read()
            if raw:
                return r.status, payload
            return r.status, json.loads(payload.decode("utf-8"))
    except urllib.error.HTTPError as e:
        payload = e.read()
        try:
            return e.code, json.loads(payload.decode("utf-8"))
        except Exception:
            return e.code, {"ok": False, "error": payload.decode("utf-8", "replace")[:500]}


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  PASS  {name}" + (f"  [{detail}]" if detail else ""), flush=True)
    else:
        FAIL += 1
        FAILURES.append(f"{name}: {detail}")
        print(f"  FAIL  {name}  {detail}", flush=True)


def wait_job(base, job_id, timeout=600, label="job"):
    t0 = time.time()
    last = ""
    while time.time() - t0 < timeout:
        st, j = call(base, "GET", f"/api/job?id={urllib.parse.quote(job_id)}")
        if st != 200 or not j.get("ok"):
            return j
        state = j.get("state")
        msg = f"{j.get('stage')} {int((j.get('progress') or 0) * 100)}% {j.get('message') or ''}"
        if msg != last and (time.time() - t0 > 2 or state in ("done", "error")):
            print(f"    [{label}] {state} {msg}", flush=True)
            last = msg
        if state in ("done", "error", "cancelled"):
            return j
        time.sleep(0.35)
    return {"ok": False, "state": "timeout", "error": f"timeout waiting for {label}"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:38765")
    ap.add_argument("--media", default="")
    ap.add_argument("--remote", action="store_true", help="media path is on Android device; skip host file checks")
    ap.add_argument("--model", default="")
    ap.add_argument("--language", default="zh")
    ap.add_argument("--skip-burn", action="store_true")
    ap.add_argument("--skip-qwen", action="store_true")
    ap.add_argument("--timeout", type=float, default=600)
    ap.add_argument("--out", default="tests/out")
    args = ap.parse_args()
    base = args.base
    import os
    os.makedirs(args.out, exist_ok=True)

    print(f"== WeiweiSub API E2E {base}", flush=True)
    st, health = call(base, "GET", "/api/health")
    check("GET /api/health", st == 200 and health.get("ok"), f"status={st} {health.get('error','')}")
    if st != 200 or not health.get("ok"):
        sys.exit(1)
    platform = health.get("platform")
    print(f"  platform={platform} version={health.get('version')} app={health.get('app')}", flush=True)
    check("health has capabilities", isinstance(health.get("capabilities"), dict), str(health.get("capabilities")))
    check("health has ffmpeg/qwen", "ffmpeg" in health and "qwen" in health, "")

    st, models = call(base, "GET", "/api/models")
    check("GET /api/models", st == 200 and models.get("ok"), f"status={st}")
    model_list = models.get("models", []) if isinstance(models, dict) else []
    check("models list >= 3", len(model_list) >= 3, f"{[m.get('id') for m in model_list]}")
    ready = [m for m in model_list if m.get("downloaded")]
    print(f"  models: " + ", ".join(f"{m.get('id')}={'ready' if m.get('downloaded') else m.get('state')}" for m in model_list), flush=True)
    model_id = args.model or (ready[0]["id"] if ready else None)
    check("an ASR model is downloaded", model_id is not None, f"ready={[m.get('id') for m in ready]}")

    st, em = call(base, "POST", "/api/export", {"format": "srt", "cues": [{"id": "c1", "start": 500, "end": 1800, "text": "你好，世界。"}], "outputName": "e2e_smoke"})
    check("POST /api/export smoke", st in (200, 202) and em.get("ok"), f"status={st} {em.get('error','')}")
    if em.get("jobId"):
        j = wait_job(base, em["jobId"], timeout=60, label="export-smoke")
        check("export smoke done", j.get("state") == "done", str(j.get("error") or j.get("state")))

    if not args.media:
        print("  (no --media; skipping media/transcribe/burn)", flush=True)
    else:
        st, mi = call(base, "POST", "/api/media/inspect", {"path": args.media})
        check("POST /api/media/inspect", st == 200 and mi.get("ok"), f"status={st} {mi.get('error','')}")
        media = mi.get("media", {}) if isinstance(mi, dict) else {}
        if media:
            print(f"  media: {media.get('name')} {media.get('durationMs')}ms {media.get('width')}x{media.get('height')} audio={media.get('hasAudio')} video={media.get('hasVideo')}", flush=True)
            check("media has duration", (media.get("durationMs") or 0) > 0, str(media.get("durationMs")))
            check("media has audio", bool(media.get("hasAudio")), str(media.get("hasAudio")))

        st, wf = call(base, "POST", "/api/media/waveform", {"path": args.media, "buckets": 240})
        peaks = wf.get("peaks", []) if isinstance(wf, dict) else []
        check("POST /api/media/waveform", st == 200 and wf.get("ok") and len(peaks) > 10, f"status={st} peaks={len(peaks)} {wf.get('error','')}")
        if peaks:
            check("waveform peaks in 0..1", all(0 <= p <= 1 for p in peaks[:50]), f"min={min(peaks):.2f} max={max(peaks):.2f}")

        # Range streaming
        url = base.rstrip("/") + "/media?path=" + urllib.parse.quote(args.media, safe="")
        try:
            req = urllib.request.Request(url, headers={"Range": "bytes=0-1023"})
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
                check("GET /media range 206", r.status in (200, 206) and len(data) > 0, f"status={r.status} len={len(data)}")
        except Exception as e:  # noqa: BLE001
            check("GET /media range 206", False, f"{type(e).__name__}: {e}")

        if model_id:
            st, tr = call(base, "POST", "/api/transcribe", {"path": args.media, "modelId": model_id, "language": args.language, "maxChars": 18})
            check("POST /api/transcribe", st in (200, 202) and tr.get("ok"), f"status={st} {tr.get('error','')}")
            if tr.get("jobId"):
                j = wait_job(base, tr["jobId"], timeout=args.timeout, label="transcribe")
                res = j.get("result") or {}
                cues = res.get("cues") or []
                check("transcribe done", j.get("state") == "done", str(j.get("error") or j.get("state")))
                check("transcribe cues non-empty", len(cues) > 0, f"cues={len(cues)}")
                if cues:
                    good = all(isinstance(c.get("start"), int) and isinstance(c.get("end"), int) and c["end"] > c["start"] and c.get("text") for c in cues)
                    check("cues valid timings/text", good, str(cues[:2]))
                    mono = all(cues[i]["start"] >= cues[i - 1]["start"] and cues[i]["start"] >= cues[i - 1]["end"] - 5 for i in range(1, len(cues)))
                    check("cues monotonic non-overlap", mono, "")
                    print("  sample cues:", json.dumps(cues[:3], ensure_ascii=False), flush=True)
                    json.dump(res, open(os.path.join(args.out, f"transcribe_{platform}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
                print(f"  transcribe stats: {res.get('stats')} lang={res.get('language')}", flush=True)

                if cues and not args.skip_qwen:
                    payload = {"cues": [{"id": c["id"], "text": c["text"]} for c in cues[:8]], "level": "standard"}
                    st, qj = call(base, "POST", "/api/llm/correct", payload)
                    check("POST /api/llm/correct", st in (200, 202) and qj.get("ok"), f"status={st} {qj.get('error','')}")
                    if qj.get("jobId"):
                        j2 = wait_job(base, qj["jobId"], timeout=args.timeout, label="qwen")
                        rr = j2.get("result") or {}
                        corr = rr.get("corrections") or []
                        check("qwen done", j2.get("state") == "done", str(j2.get("error") or j2.get("state")))
                        check("qwen returns corrections", len(corr) == len(payload["cues"]), f"{len(corr)}/{len(payload['cues'])}")
                        print("  qwen corrections:", json.dumps([{"before": c.get("before"), "after": c.get("after")} for c in corr[:4]], ensure_ascii=False), flush=True)
                        json.dump(rr, open(os.path.join(args.out, f"qwen_{platform}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

                if not args.skip_burn and media.get("hasVideo"):
                    st, bj = call(base, "POST", "/api/burn", {"media": args.media, "cues": cues, "crf": 24, "preset": "veryfast", "outputName": "e2e_burn"})
                    check("POST /api/burn", st in (200, 202) and bj.get("ok"), f"status={st} {bj.get('error','')}")
                    if bj.get("jobId"):
                        j3 = wait_job(base, bj["jobId"], timeout=args.timeout, label="burn")
                        br = j3.get("result") or {}
                        check("burn done", j3.get("state") == "done", str(j3.get("error") or j3.get("state")))
                        check("burn result has output", bool(br.get("outputPath") or br.get("shareUri")), str(br))
                        if br:
                            print("  burn output:", json.dumps(br, ensure_ascii=False), flush=True)
                            json.dump(br, open(os.path.join(args.out, f"burn_{platform}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    # Export formats using synthetic cues (works without media)
    cues = [
        {"id": "c1", "start": 500, "end": 1800, "text": "大家好，欢迎来到本期节目。"},
        {"id": "c2", "start": 2000, "end": 3600, "text": "今天我们来聊聊字幕制作。"},
    ]
    style = {"font": "sans", "fontSize": 46, "bold": True, "textColor": "#FFFFFF", "outlineColor": "#000000", "outlineWidth": 3, "shadow": 1, "bgEnabled": False, "bgColor": "#000000", "bgOpacity": 0.55, "position": "bottom", "marginV": 56, "align": "center", "maxWidth": 84, "lineHeight": 1.25}
    for fmt in ["srt", "vtt", "ass", "txt", "lrc"]:
        st, ex = call(base, "POST", "/api/export", {"format": fmt, "cues": cues, "style": style, "title": "e2e", "includeTimestamps": False, "includeSpeakers": False, "outputName": f"e2e_{fmt}"})
        ok = st in (200, 202) and ex.get("ok")
        job_id = ex.get("jobId") if isinstance(ex, dict) else None
        result = None
        if ok and job_id:
            j = wait_job(base, job_id, timeout=60, label=f"export-{fmt}")
            ok = j.get("state") == "done"
            result = j.get("result")
        check(f"export {fmt}", ok, str((result or {}).get("outputPath") or (ex or {}).get("error")))
        if result and result.get("outputPath") and not args.remote:
            p = result["outputPath"]
            try:
                txt = open(p, encoding="utf-8-sig").read()
                print(f"    {fmt}: {p} ({len(txt)} chars)", flush=True)
                if fmt == "txt":
                    check("txt contains plain text", "大家好，欢迎来到本期节目。" in txt, txt[:80])
                if fmt == "srt":
                    check("srt has index/timecode", "1\n" in txt and "-->" in txt, txt[:80])
                if fmt == "ass":
                    check("ass has script/style/dialogue", "[Script Info]" in txt and "Dialogue:" in txt, txt[:80])
            except Exception as e:  # noqa: BLE001
                check(f"read export {fmt}", False, f"{type(e).__name__}: {e}")

    print(f"\n== RESULT: {PASS} passed, {FAIL} failed", flush=True)
    if FAILURES:
        print("Failures:", flush=True)
        for f in FAILURES:
            print(" -", f, flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
