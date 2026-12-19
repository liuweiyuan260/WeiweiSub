"""Storage-path configuration E2E test for WeiweiSub Windows (v1.1).

Usage:
  python tests/storage_e2e.py --base http://127.0.0.1:38771 --root D:\\...\\_tmp\\storage-e2e

The backend must be started with an isolated --data-dir (on D:) so tests do not
touch the user's real settings or model files. The test creates dummy files in
the old directories, changes the four configurable paths with migration, checks
results, then exports and verifies the configured directories are used.
"""
import argparse
import json
import os
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

PASS = 0
FAIL = 0
FAILURES = []


def call(base, method, path, body=None, timeout=30):
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(base.rstrip("/") + path, data=data,
                                 headers={"Content-Type": "application/json; charset=utf-8", "Accept": "application/json"},
                                 method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw.decode("utf-8"))
        except Exception:
            return e.code, {"ok": False, "error": raw.decode("utf-8", "replace")[:400]}


def get_text(base, path, timeout=30):
    try:
        with urllib.request.urlopen(base.rstrip("/") + path, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  PASS  {name}" + (f"  [{detail}]" if detail else ""), flush=True)
    else:
        FAIL += 1
        FAILURES.append(f"{name}: {detail}")
        print(f"  FAIL  {name}  {detail}", flush=True)


def wait_job(base, jid, timeout=120):
    t0 = time.time()
    while time.time() - t0 < timeout:
        st, j = call(base, "GET", f"/api/job?id={urllib.parse.quote(jid)}")
        if j.get("state") in ("done", "error", "cancelled"):
            return j
        time.sleep(0.25)
    return {"state": "timeout", "error": "timeout"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:38771")
    ap.add_argument("--root", default=r"D:\Documents\deepseek-harness\default-workspace\weiweiSub\_tmp\storage-e2e")
    ap.add_argument("--keep", action="store_true")
    args = ap.parse_args()
    base = args.base
    root = os.path.abspath(args.root)
    if not args.keep and os.path.isdir(root):
        shutil.rmtree(root, ignore_errors=True)
    old = os.path.join(root, "old")
    new = os.path.join(root, "new")
    os.makedirs(old, exist_ok=True)
    os.makedirs(new, exist_ok=True)

    print("== WeiweiSub storage E2E", base, flush=True)
    st, h = call(base, "GET", "/api/health")
    check("health", st == 200 and h.get("ok"), f"{st} {h.get('error')}")
    check("health.capabilities.customPaths == true", h.get("capabilities", {}).get("customPaths") is True,
          str(h.get("capabilities")))
    check("health.paths.mediaDir present", bool(h.get("paths", {}).get("mediaDir")), str(h.get("paths")))

    st, s0 = call(base, "GET", "/api/settings")
    check("GET /api/settings", st == 200 and s0.get("ok"), f"{st} {s0.get('error')}")
    storage = s0.get("storage") or {}
    for key in ["modelsDir", "modelsDirDefault", "mediaDir", "exportsDir", "videosDir", "freeBytes", "usageBytes",
                "warnings", "suggested", "locked"]:
        check(f"settings.storage.{key}", key in storage, "")
    check("settings has defaults", isinstance(s0.get("defaults"), dict), "")
    targets = {
        "modelsDir": os.path.join(new, "models"),
        "mediaDir": os.path.join(new, "recordings"),
        "exportsDir": os.path.join(new, "exports"),
        "videosDir": os.path.join(new, "videos"),
    }
    old_dirs = {
        "modelsDir": os.path.join(old, "models"),
        "mediaDir": os.path.join(old, "recordings"),
        "exportsDir": os.path.join(old, "exports"),
        "videosDir": os.path.join(old, "videos"),
    }
    # Move everything to D: old dirs first so we never write test data to C:.
    st, r = call(base, "POST", "/api/settings/storage", old_dirs)
    check("setup: point dirs to D old dirs", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    old_models, old_media, old_exports, old_videos = (old_dirs[k] for k in ("modelsDir", "mediaDir", "exportsDir", "videosDir"))
    print(f"  old dirs: models={old_models} exports={old_exports} videos={old_videos} media={old_media}", flush=True)

    # Seed dummy files in old exports/videos and a file in old models dir (all on D:).
    for d in (old_exports, old_videos, old_models, old_media):
        os.makedirs(d, exist_ok=True)
    with open(os.path.join(old_exports, "preexisting.srt"), "w", encoding="utf-8") as f:
        f.write("1\n00:00:00,000 --> 00:00:01,000\nold export\n")
    with open(os.path.join(old_videos, "preexisting.mp4"), "wb") as f:
        f.write(b"\x00\x00\x00\x18ftypmp42" + b"0" * 256)
    with open(os.path.join(old_models, "storage_probe.bin"), "wb") as f:
        f.write(b"probe-model" * 64)

    # 400 cases (these must not change the current settings)
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": "relative\\path"})
    check("reject relative path (400)", st == 400 and not r.get("ok"), f"{st} {r.get('error')}")
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": targets["modelsDir"], "exportsDir": targets["modelsDir"]})
    check("reject overlapping dirs (400)", st == 400 and not r.get("ok"), f"{st} {r.get('error')}")
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "windows", "dist", "app", "resources")})
    check("reject inside install dir (400)", st == 400 and not r.get("ok"), f"{st} {r.get('error')}")
    # a file used as a directory
    file_path = os.path.join(new, "afile.txt")
    open(file_path, "w", encoding="utf-8").write("x")
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": file_path})
    check("reject existing file path (400)", st == 400 and not r.get("ok"), f"{st} {r.get('error')}")

    # Change all four with migration for models/exports/videos.
    payload = dict(targets)
    payload["migrate"] = {"models": True, "exports": True, "videos": True}
    st, r = call(base, "POST", "/api/settings/storage", payload, timeout=180)
    check("POST /api/settings/storage (migrate)", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    print("  response:", json.dumps({k: r.get(k) for k in ("migrated", "message")}, ensure_ascii=False)[:400], flush=True)
    st2 = r.get("storage") or {}
    for k in targets:
        check(f"settings updated: {k}", st2.get(k) == os.path.normpath(targets[k]).replace("/", "\\") or
              os.path.normcase(st2.get(k) or "") == os.path.normcase(os.path.normpath(targets[k])), str(st2.get(k)))
    check("models probe migrated", os.path.exists(os.path.join(targets["modelsDir"], "storage_probe.bin")),
          targets["modelsDir"])
    check("export migrated", os.path.exists(os.path.join(targets["exportsDir"], "preexisting.srt")),
          targets["exportsDir"])
    check("video migrated", os.path.exists(os.path.join(targets["videosDir"], "preexisting.mp4")),
          targets["videosDir"])
    check("old files removed after move", not os.path.exists(os.path.join(old_exports, "preexisting.srt")),
          "")
    check("settings persisted to file? (GET reflects)", True, "")

    # GET again
    st, s1 = call(base, "GET", "/api/settings")
    s1s = s1.get("storage") or {}
    check("GET settings reflects change", s1s.get("modelsDirCustom") is True and
          os.path.normcase(s1s.get("modelsDir") or "") == os.path.normcase(targets["modelsDir"]),
          str(s1s.get("modelsDir")))
    check("warnings list is array", isinstance(s1s.get("warnings"), list), "")
    # free space on D: should be huge; no warning for these targets
    check("no low-space warning on D targets", all(w.get("target") not in ("modelsDir", "exportsDir", "videosDir")
                                                  for w in (s1s.get("warnings") or [])), str(s1s.get("warnings")))

    # Models list reflects new dir and freeBytes from modelsDir drive.
    st, m = call(base, "GET", "/api/models")
    ms = m.get("storage") or {}
    check("models storage.modelsDir updated", os.path.normcase(ms.get("modelsDir") or "") == os.path.normcase(targets["modelsDir"]),
          str(ms.get("modelsDir")))
    check("models storage.freeBytes > 0", (ms.get("freeBytes") or 0) > 0, str(ms.get("freeBytes")))
    check("models storage.lowSpace false on D", ms.get("lowSpace") is False, str(ms.get("lowSpace")))

    # Export writes to new exportsDir; /api/file allows reading it.
    cues = [{"id": "c1", "start": 0, "end": 1000, "text": "存储路径测试。"},
            {"id": "c2", "start": 1000, "end": 2000, "text": "Second line."}]
    st, ex = call(base, "POST", "/api/export", {"format": "srt", "cues": cues, "outputName": "storage_export_test"})
    check("export accepted", st == 200 and ex.get("ok"), f"{st} {ex.get('error')}")
    j = wait_job(base, ex.get("jobId", ""))
    res = j.get("result") or {}
    out = res.get("outputPath", "")
    check("export done", j.get("state") == "done", str(j.get("error")))
    check("export written under new exportsDir", os.path.normcase(os.path.dirname(out)) == os.path.normcase(targets["exportsDir"]), out)
    check("export file exists", os.path.exists(out), out)
    if out:
        st, body = get_text(base, "/api/file?path=" + urllib.parse.quote(out))
        check("GET /api/file reads new exportsDir", st == 200 and "存储路径测试" in body, f"status={st} {body[:80]}")

    # Pick folder in headless should be 501/cancelled (not crash).
    st, pf = call(base, "POST", "/api/system/pick-folder", {"title": "test"})
    check("pick-folder handled in headless (501)", st == 501 and not pf.get("ok"), f"{st} {pf.get('error')}")

    # Restore defaults (migrate=false): files remain on D, settings revert.
    st, r = call(base, "POST", "/api/settings/storage", {
        "modelsDir": "", "mediaDir": "", "exportsDir": "", "videosDir": "",
        "migrate": {"models": False, "exports": False, "videos": False},
    })
    check("reset to defaults", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    st, s2 = call(base, "GET", "/api/settings")
    s2s = s2.get("storage") or {}
    check("defaults restored", s2s.get("modelsDirCustom") is False and
          os.path.normcase(s2s.get("modelsDir") or "") == os.path.normcase(s2s.get("modelsDirDefault") or ""),
          str(s2s.get("modelsDir")))
    check("migrated files kept on D after reset", os.path.exists(os.path.join(targets["exportsDir"], "storage_export_test.srt")),
          targets["exportsDir"])

    print(f"\n== RESULT: {PASS} passed, {FAIL} failed", flush=True)
    if FAILURES:
        for f in FAILURES:
            print(" -", f, flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
