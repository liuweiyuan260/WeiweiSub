"""WeiweiSub v1.1 storage-path configuration E2E test (self-contained).

Spawns the real headless C++ host on a D:-only isolated data dir and verifies
docs/API.md §7 end-to-end:
  defaults, settings shape, usage/free/total, suggested root, warnings,
  models/exports/videos migration (incl. merge + conflict-safe names),
  export/burn into the new dirs, 400 validation cases, 409 busy,
  migrate=false semantics, reset-to-defaults (+migration), persistence across
  restart, locked env overrides, 8GiB low-space warnings, headless pick-folder.

Everything is written under --root (default weiweiSub/_tmp/storage-test) on the
workspace drive; USERPROFILE is pointed at <root>/profile so the default
Documents/Videos output dirs stay off C:.

Usage: python windows/scripts/storage_test.py [--root DIR] [--port 38772]
"""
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
WIN = os.path.dirname(HERE)
REPO = os.path.dirname(WIN)
EXE = os.path.join(WIN, "dist", "app", "WeiweiSub.exe")
MODELS_SRC = os.path.join(REPO, "models")
AUDIO = os.path.join(REPO, "tests", "audio", "zh_short_xiaoxiao.16k.wav")
MEDIA = os.path.join(REPO, "tests", "media", "sample_zh.mp4")
MODEL_IDS = ["sensevoice", "paraformer", "whisper-base"]
THRESHOLD = 8 * 1024 * 1024 * 1024  # 8 GiB
MARGIN = 256 * 1024 * 1024

PASS = 0
FAIL = 0
FAILURES = []


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  PASS  {name}" + (f"  [{detail}]" if detail else ""), flush=True)
    else:
        FAIL += 1
        FAILURES.append(f"{name}: {detail}")
        print(f"  FAIL  {name}  {detail}", flush=True)


def call(base, method, path, body=None, timeout=180):
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(base + path, data=data, method=method,
                                 headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw.decode("utf-8"))
        except Exception:
            return e.code, {"ok": False, "error": raw.decode("utf-8", "replace")[:300]}


def get_text(base, path, timeout=30):
    try:
        with urllib.request.urlopen(base + path, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def wait_job(base, jid, timeout=240):
    t0 = time.time()
    while time.time() - t0 < timeout:
        st, j = call(base, "GET", f"/api/job?id={urllib.parse.quote(jid)}")
        if j.get("state") in ("done", "error", "cancelled"):
            return j
        time.sleep(0.25)
    return {"state": "timeout", "error": "timeout"}


def norm(p):
    return os.path.normcase(os.path.normpath(p))


def dir_size(path):
    total = 0
    if not os.path.isdir(path):
        return 0
    for r, ds, fs in os.walk(path):
        for f in fs:
            try:
                total += os.path.getsize(os.path.join(r, f))
            except OSError:
                pass
    return total


def link_models(dst):
    """Hardlink the repo's real ASR models into dst (fast, same volume)."""
    os.makedirs(dst, exist_ok=True)
    for mid in MODEL_IDS:
        src_dir = os.path.join(MODELS_SRC, mid)
        d = os.path.join(dst, mid)
        os.makedirs(d, exist_ok=True)
        for f in os.listdir(src_dir):
            s = os.path.join(src_dir, f)
            if os.path.isfile(s):
                t = os.path.join(d, f)
                if not os.path.exists(t):
                    try:
                        os.link(s, t)
                    except OSError:
                        shutil.copy2(s, t)


class App:
    def __init__(self, root, port):
        self.root = root
        self.port = port
        self.base = f"http://127.0.0.1:{port}"
        self.proc = None
        self.log = None
        self.profile = os.path.join(root, "profile")

    def start(self, data_dir, env_extra=None, profile=None):
        self.stop()
        self.profile = profile or self.profile
        env = os.environ.copy()
        for k in list(env):
            if k.startswith("WEIWEISUB_"):
                del env[k]
        env["TEMP"] = os.path.join(REPO, "_tmp", "ps-temp")
        env["TMP"] = env["TEMP"]
        env["USERPROFILE"] = self.profile
        if env_extra:
            env.update(env_extra)
        os.makedirs(env["TEMP"], exist_ok=True)
        os.makedirs(os.path.dirname(data_dir), exist_ok=True)
        self.log = data_dir + f"-{self.port}.out.log"
        lf = open(self.log, "wb")
        self.proc = subprocess.Popen(
            [EXE, "--headless", "--port", str(self.port), "--data-dir", data_dir],
            cwd=REPO, env=env, stdout=lf, stderr=subprocess.STDOUT)
        self.logf = lf
        t0 = time.time()
        while time.time() - t0 < 40:
            try:
                st, h = call(self.base, "GET", "/api/health", timeout=3)
                if st == 200 and h.get("ok"):
                    return h
            except Exception:
                pass
            if self.proc.poll() is not None:
                raise RuntimeError(f"app exited early (code {self.proc.returncode}); see {self.log}")
            time.sleep(0.2)
        raise RuntimeError(f"app did not become ready; see {self.log}")

    def stop(self):
        if self.proc is not None:
            try:
                self.proc.terminate()
                self.proc.wait(timeout=8)
            except Exception:
                try:
                    self.proc.kill()
                except Exception:
                    pass
            self.proc = None
            try:
                self.logf.close()
            except Exception:
                pass


def storage_snapshot(base):
    st, r = call(base, "GET", "/api/settings")
    return r.get("storage") or {}


def make_export(base, out_name):
    cues = [{"id": "c1", "start": 0, "end": 1000, "text": "存储路径测试。"},
            {"id": "c2", "start": 1000, "end": 2000, "text": "Second line."}]
    st, r = call(base, "POST", "/api/export", {"format": "srt", "cues": cues, "outputName": out_name})
    if st != 200 or not r.get("ok"):
        return None, f"{st} {r.get('error')}"
    j = wait_job(base, r["jobId"])
    return (j.get("result") or {}).get("outputPath", ""), j.get("error")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.join(REPO, "_tmp", "storage-test"))
    ap.add_argument("--port", type=int, default=38772)
    ap.add_argument("--keep", action="store_true")
    args = ap.parse_args()
    root = os.path.abspath(args.root)
    if not args.keep and os.path.isdir(root):
        shutil.rmtree(root, ignore_errors=True)
    os.makedirs(root, exist_ok=True)

    data = os.path.join(root, "data")
    profile = os.path.join(root, "profile")
    new = os.path.join(root, "new")
    old_exports = os.path.join(profile, "Documents", "WeiweiSub")
    old_videos = os.path.join(profile, "Videos", "WeiweiSub")
    old_media = os.path.join(data, "media")
    old_models = os.path.join(data, "models")
    targets = {
        "modelsDir": os.path.join(new, "models"),
        "mediaDir": os.path.join(new, "recordings"),
        "exportsDir": os.path.join(new, "exports"),
        "videosDir": os.path.join(new, "videos"),
    }
    defaults = {
        "modelsDir": old_models,
        "mediaDir": old_media,
        "exportsDir": old_exports,
        "videosDir": old_videos,
    }

    print("== prepare isolated tree on D:", root, flush=True)
    link_models(old_models)
    os.makedirs(old_exports, exist_ok=True)
    os.makedirs(old_videos, exist_ok=True)
    os.makedirs(old_media, exist_ok=True)
    with open(os.path.join(old_exports, "old_export.srt"), "w", encoding="utf-8") as f:
        f.write("1\n00:00:00,000 --> 00:00:01,000\nold\n")
    with open(os.path.join(old_exports, "old_export2.vtt"), "w", encoding="utf-8") as f:
        f.write("WEBVTT\n\n00:00.000 --> 00:01.000\nold2\n")
    with open(os.path.join(old_videos, "old_video.mp4"), "wb") as f:
        f.write(b"\x00" * 300)
    with open(os.path.join(old_media, "old_rec.wav"), "wb") as f:
        f.write(b"RIFF" + b"\x00" * 200)
    models_bytes = dir_size(old_models)
    exports_bytes = dir_size(old_exports)
    videos_bytes = dir_size(old_videos)
    media_bytes = dir_size(old_media)

    app = App(root, args.port)
    print("== A. startup defaults / settings shape / health / models", flush=True)
    h = app.start(data)
    check("health version 1.1.2", h.get("version") == "1.1.2", str(h.get("version")))
    check("capabilities.customPaths is True", h.get("capabilities", {}).get("customPaths") is True, "")
    check("health.paths.mediaDir present", bool(h.get("paths", {}).get("mediaDir")), "")
    check("health.paths absolute dataDir", os.path.isabs(h.get("paths", {}).get("dataDir", "")), h["paths"].get("dataDir"))
    check("health.paths.modelsDir default", norm(h["paths"]["modelsDir"]) == norm(old_models), h["paths"]["modelsDir"])
    check("health.paths.exportsDir default", norm(h["paths"]["exportsDir"]) == norm(old_exports), h["paths"]["exportsDir"])

    base = app.base
    st, s0 = call(base, "GET", "/api/settings")
    check("GET /api/settings 200", st == 200 and s0.get("ok"), f"{st} {s0.get('error')}")
    s0s = s0.get("storage") or {}
    for key in ["dataDir", "dataDirDefault", "modelsDir", "modelsDirDefault", "modelsDirCustom",
                "mediaDir", "mediaDirDefault", "mediaDirCustom", "exportsDir", "exportsDirDefault",
                "exportsDirCustom", "videosDir", "videosDirDefault", "videosDirCustom", "locked",
                "freeBytes", "totalBytes", "usageBytes", "lowSpaceThresholdBytes", "warnings",
                "suggested", "canMigrate"]:
        check(f"storage has {key}", key in s0s, "")
    check("dataDir absolute + equals --data-dir", norm(s0s.get("dataDir", "")) == norm(data), s0s.get("dataDir"))
    check("dataDirDefault is absolute real default", os.path.isabs(s0s.get("dataDirDefault", "")) and
          s0s.get("dataDirDefault", "").lower().endswith("\\weiweisub") and
          norm(s0s.get("dataDirDefault", "")) != norm(data), s0s.get("dataDirDefault"))
    for k in ("modelsDir", "mediaDir", "exportsDir", "videosDir"):
        check(f"{k} default value", norm(s0s.get(k, "")) == norm(defaults[k]), s0s.get(k))
        check(f"{k}Default", norm(s0s.get(k + "Default", "")) == norm(defaults[k]), s0s.get(k + "Default"))
        check(f"{k}Custom false", s0s.get(k + "Custom") is False, str(s0s.get(k + "Custom")))
        check(f"locked.{k} false", s0s.get("locked", {}).get(k) is False, "")
    check("defaults object matches", all(norm((s0.get("defaults") or {}).get(k, "")) == norm(defaults[k])
                                         for k in defaults), str(s0.get("defaults")))
    check("threshold 8GiB", s0s.get("lowSpaceThresholdBytes") == THRESHOLD, str(s0s.get("lowSpaceThresholdBytes")))
    fb, tb = s0s.get("freeBytes", {}), s0s.get("totalBytes", {})
    check("freeBytes has 5 keys", set(fb.keys()) == {"dataDir", "modelsDir", "mediaDir", "exportsDir", "videosDir"}, str(fb.keys()))
    check("totalBytes has 5 keys", set(tb.keys()) == {"dataDir", "modelsDir", "mediaDir", "exportsDir", "videosDir"}, str(tb.keys()))
    check("free/total positive on D", fb.get("modelsDir", 0) > 0 and tb.get("modelsDir", 0) > 0, f"{fb.get('modelsDir')}/{tb.get('modelsDir')}")
    check("free == dataDir volume free", fb.get("dataDir") == fb.get("modelsDir"), "")
    usage = s0s.get("usageBytes", {})
    check("usage models == 627,564,584", usage.get("models") == models_bytes, f"{usage.get('models')} vs {models_bytes}")
    check("usage media", usage.get("media") == media_bytes, str(usage.get("media")))
    check("usage exports", usage.get("exports") == exports_bytes, str(usage.get("exports")))
    check("usage videos", usage.get("videos") == videos_bytes, str(usage.get("videos")))
    check("warnings empty on D", s0s.get("warnings") == [], str(s0s.get("warnings")))
    sug = s0s.get("suggested") or {}
    check("suggested.root on non-system largest drive", sug.get("root", "").upper().startswith("D:\\") and
          sug.get("root", "").lower().endswith("\\weiweisub"), sug.get("root"))
    check("suggested dirs under root", norm(sug.get("modelsDir", "")) == norm(sug.get("root", "") + "\\models") and
          norm(sug.get("mediaDir", "")) == norm(sug.get("root", "") + "\\recordings") and
          norm(sug.get("exportsDir", "")) == norm(sug.get("root", "") + "\\exports") and
          norm(sug.get("videosDir", "")) == norm(sug.get("root", "") + "\\videos"), str(sug))
    check("canMigrate true when idle", s0s.get("canMigrate") is True, "")

    st, m0 = call(base, "GET", "/api/models")
    m0s = m0.get("storage") or {}
    check("3 models ready from default modelsDir", all(x.get("downloaded") for x in m0.get("models", [])), str([(x["id"], x["downloaded"]) for x in m0.get("models", [])]))
    check("models.storage.modelsDir", norm(m0s.get("modelsDir", "")) == norm(old_models), str(m0s.get("modelsDir")))
    # Free space is live (other processes write to D:); compare with a tolerance.
    check("models.storage.freeBytes ~= settings freeBytes.modelsDir (modelsDir drive)",
          m0s.get("freeBytes", 0) > 0 and abs(m0s.get("freeBytes", 0) - fb.get("modelsDir", 0)) < 512 * 1024 * 1024,
          f"{m0s.get('freeBytes')} vs {fb.get('modelsDir')}")
    check("models.storage.totalBytes == settings totalBytes.modelsDir", m0s.get("totalBytes") == tb.get("modelsDir"), "")
    check("models.storage.lowSpace false", m0s.get("lowSpace") is False, "")
    check("models.storage.warning null", m0s.get("warning") is None, str(m0s.get("warning")))
    check("models.storage.modelsBytes == usage models", m0s.get("modelsBytes") == models_bytes, str(m0s.get("modelsBytes")))
    check("health defaultModelId valid", h.get("defaultModelId") in MODEL_IDS, str(h.get("defaultModelId")))

    print("== B. migrate all four dirs to new root (models/exports/videos migrated)", flush=True)
    payload = dict(targets)
    payload["migrate"] = {"models": True, "exports": True, "videos": True}
    expect_moved = models_bytes + exports_bytes + videos_bytes
    st, r = call(base, "POST", "/api/settings/storage", payload)
    check("migrate POST 200", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    mig = r.get("migrated") or {}
    check("migrated.models == 3", mig.get("models") == 3, str(mig))
    check("migrated.exports == 2", mig.get("exports") == 2, str(mig))
    check("migrated.videos == 1", mig.get("videos") == 1, str(mig))
    check("migrated.movedBytes == sum", mig.get("movedBytes") == expect_moved, f"{mig.get('movedBytes')} vs {expect_moved}")
    check("message 存储位置已更新", r.get("message") == "存储位置已更新", str(r.get("message")))
    rs = r.get("storage") or {}
    for k in targets:
        check(f"response storage.{k} updated", norm(rs.get(k, "")) == norm(targets[k]), str(rs.get(k)))
        check(f"response {k}Custom true", rs.get(k + "Custom") is True, "")
    check("media default old recording remains", os.path.isfile(os.path.join(old_media, "old_rec.wav")), "")
    check("models moved (old dir empty)", os.path.isdir(old_models) and os.listdir(old_models) == [], str(os.listdir(old_models) if os.path.isdir(old_models) else "missing"))
    check("exports moved (old dir empty)", os.path.isdir(old_exports) and os.listdir(old_exports) == [], "")
    check("videos moved (old dir empty)", os.path.isdir(old_videos) and os.listdir(old_videos) == [], "")
    check("new models has 3 model dirs", sorted(os.listdir(targets["modelsDir"])) == sorted(MODEL_IDS), str(os.listdir(targets["modelsDir"])))
    check("new exports has 2 files", sorted(os.listdir(targets["exportsDir"])) == ["old_export.srt", "old_export2.vtt"], str(os.listdir(targets["exportsDir"])))
    check("new videos has 1 file", sorted(os.listdir(targets["videosDir"])) == ["old_video.mp4"], str(os.listdir(targets["videosDir"])))
    check("new media dir created", os.path.isdir(targets["mediaDir"]), "")
    check("new media empty (no migration)", os.listdir(targets["mediaDir"]) == [], "")

    s1 = storage_snapshot(base)
    check("GET custom flags true", all(s1.get(k + "Custom") is True for k in targets), "")
    check("GET modelsDir", norm(s1.get("modelsDir", "")) == norm(targets["modelsDir"]), "")
    check("GET usage.models migrated", s1.get("usageBytes", {}).get("models") == models_bytes, str(s1.get("usageBytes", {}).get("models")))
    check("GET usage.media 0 (new dir, old recording not migrated)", s1.get("usageBytes", {}).get("media") == 0, str(s1.get("usageBytes", {}).get("media")))
    check("GET usage.exports == new dir size", s1.get("usageBytes", {}).get("exports") == exports_bytes, str(s1.get("usageBytes", {}).get("exports")))
    check("GET usage.videos == new dir size", s1.get("usageBytes", {}).get("videos") == videos_bytes, "")
    check("freeBytes.modelsDir reflects D:", s1.get("freeBytes", {}).get("modelsDir", 0) > 0, "")
    check("warnings still empty", s1.get("warnings") == [], "")
    st, m1 = call(base, "GET", "/api/models")
    check("models ready after migrate", all(x.get("downloaded") for x in m1.get("models", [])), "")
    check("models storage.modelsDir new", norm((m1.get("storage") or {}).get("modelsDir", "")) == norm(targets["modelsDir"]), "")
    st, h1 = call(base, "GET", "/api/health")
    check("health paths updated", norm(h1["paths"]["modelsDir"]) == norm(targets["modelsDir"]) and
          norm(h1["paths"]["exportsDir"]) == norm(targets["exportsDir"]) and
          norm(h1["paths"]["videosDir"]) == norm(targets["videosDir"]) and
          norm(h1["paths"]["mediaDir"]) == norm(targets["mediaDir"]), str(h1["paths"]))
    check("health defaultModelId still valid", h1.get("defaultModelId") in MODEL_IDS, str(h1.get("defaultModelId")))

    print("== C. export writes to new exportsDir; /api/file reads it", flush=True)
    out, err = make_export(base, "new_export")
    check("export done", bool(out) and not err, str(err))
    check("export under new exportsDir", bool(out) and norm(os.path.dirname(out)) == norm(targets["exportsDir"]), str(out))
    if out:
        st, body = get_text(base, "/api/file?path=" + urllib.parse.quote(out))
        check("/api/file reads new exports", st == 200 and "存储路径测试" in body, f"{st} {body[:60]}")

    print("== D. burn writes to new videosDir", flush=True)
    cues = [{"id": "c1", "start": 0, "end": 1500, "text": "存储路径测试。"}]
    st, br = call(base, "POST", "/api/burn", {"media": MEDIA, "cues": cues, "outputName": "new_burn", "preset": "ultrafast", "crf": 26})
    check("burn accepted", st == 200 and br.get("ok"), f"{st} {br.get('error')}")
    bj = wait_job(base, br.get("jobId", ""))
    bres = bj.get("result") or {}
    check("burn done", bj.get("state") == "done", str(bj.get("error")))
    check("burn output under new videosDir", norm(os.path.dirname(bres.get("outputPath", ""))) == norm(targets["videosDir"]), str(bres.get("outputPath")))
    check("burn output exists", os.path.isfile(bres.get("outputPath", "")), "")

    print("== E. 400 validation cases (settings must not change)", flush=True)
    before = storage_snapshot(base)
    cases = [
        ("relative path", {"modelsDir": "relative\\models"}, "bad_path"),
        ("drive root", {"modelsDir": "D:\\"}, "bad_path"),
        ("overlap equal", {"modelsDir": targets["exportsDir"]}, "overlap"),
        ("overlap nested", {"modelsDir": os.path.join(targets["exportsDir"], "sub")}, "overlap"),
        ("inside install dir", {"modelsDir": os.path.join(WIN, "dist", "app", "resources")}, "inside_install"),
        ("dataDir itself", {"modelsDir": data}, "inside_data"),
        ("ancestor of dataDir", {"modelsDir": root}, "inside_data"),
        ("overlap with old dir of moving target", {"modelsDir": targets["exportsDir"], "exportsDir": os.path.join(new, "exports2"), "migrate": {"exports": True}}, "migrate_overlap"),
    ]
    blocker = os.path.join(root, "blocker.txt")
    with open(blocker, "w", encoding="utf-8") as f:
        f.write("x")
    cases.append(("existing file", {"modelsDir": blocker}, "is_file"))
    for name, body, code in cases:
        st, r = call(base, "POST", "/api/settings/storage", body)
        check(f"400 {name}", st == 400 and r.get("ok") is False and r.get("code") == code, f"{st} {r.get('code')} {r.get('error')}")
    after = storage_snapshot(base)
    check("settings unchanged after 400s", all(after.get(k) == before.get(k) for k in targets), "")

    print("== F. busy (409) while a job runs; canMigrate flips", flush=True)
    st, tr = call(base, "POST", "/api/transcribe", {"path": AUDIO, "modelId": "sensevoice", "language": "auto", "maxChars": 18})
    check("transcribe accepted", st == 200 and tr.get("ok"), f"{st} {tr.get('error')}")
    time.sleep(0.4)
    sbusy = storage_snapshot(base)
    check("canMigrate false while job running", sbusy.get("canMigrate") is False, str(sbusy.get("canMigrate")))
    st, r = call(base, "POST", "/api/settings/storage", {"mediaDir": os.path.join(new, "recordings2")})
    check("409 busy on change", st == 409 and r.get("code") == "busy", f"{st} {r.get('code')} {r.get('error')}")
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": os.path.join(new, "models-other"), "migrate": {"models": True}})
    check("409 busy on migrate", st == 409 and r.get("code") == "busy", f"{st} {r.get('code')} {r.get('error')}")
    tj = wait_job(base, tr.get("jobId", ""))
    check("transcribe job done", tj.get("state") == "done", str(tj.get("error")))
    sdone = storage_snapshot(base)
    check("canMigrate true after job", sdone.get("canMigrate") is True, "")
    st, r = call(base, "POST", "/api/settings/storage", {"mediaDir": os.path.join(new, "recordings2")})
    check("mediaDir change accepted when idle", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    check("mediaDir updated, old recording untouched", norm((r.get("storage") or {}).get("mediaDir", "")) == norm(os.path.join(new, "recordings2")) and
          os.path.isfile(os.path.join(old_media, "old_rec.wav")), "")
    check("only mediaDir changed", norm((r.get("storage") or {}).get("modelsDir", "")) == norm(targets["modelsDir"]) and
          norm((r.get("storage") or {}).get("exportsDir", "")) == norm(targets["exportsDir"]), "")

    print("== G. headless pick-folder -> 501", flush=True)
    st, pf = call(base, "POST", "/api/system/pick-folder", {"title": "选择模型存储位置", "startPath": targets["modelsDir"]})
    check("pick-folder 501", st == 501 and pf.get("ok") is False and pf.get("code") == "headless", f"{st} {pf.get('code')} {pf.get('error')}")

    print("== H. migrate=false: old files stay, new dir empty, models only see new dir", flush=True)
    exports3 = os.path.join(new, "exports3")
    st, r = call(base, "POST", "/api/settings/storage", {"exportsDir": exports3})
    check("exportsDir changed without migrate", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    check("old exports files kept", os.path.isfile(os.path.join(targets["exportsDir"], "old_export.srt")), "")
    check("new exports3 empty", os.path.isdir(exports3) and os.listdir(exports3) == [], "")
    check("usage.exports 0 after no-migrate change", (r.get("storage") or {}).get("usageBytes", {}).get("exports") == 0, str((r.get("storage") or {}).get("usageBytes")))
    old_file = os.path.join(targets["exportsDir"], "old_export.srt")
    st, _ = get_text(base, "/api/file?path=" + urllib.parse.quote(old_file))
    check("/api/file 403 for old exports dir", st == 403, str(st))
    out2, err2 = make_export(base, "exports3_file")
    check("export goes to exports3", bool(out2) and norm(os.path.dirname(out2)) == norm(exports3), f"{out2} {err2}")
    models3 = os.path.join(new, "models3")
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": models3})
    check("modelsDir changed without migrate", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    st, m2 = call(base, "GET", "/api/models")
    check("models missing in new empty modelsDir", all(not x.get("downloaded") for x in m2.get("models", [])), str([(x["id"], x["downloaded"]) for x in m2.get("models", [])]))
    check("models.storage.modelsDir == models3", norm((m2.get("storage") or {}).get("modelsDir", "")) == norm(models3), "")
    check("old model files still on disk", os.path.isdir(os.path.join(targets["modelsDir"], "sensevoice")), "")
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": targets["modelsDir"]})
    check("modelsDir back without migrate", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    st, m3 = call(base, "GET", "/api/models")
    check("models ready again", all(x.get("downloaded") for x in m3.get("models", [])), "")

    print("== I. reset to defaults WITH migration (models/exports/videos -> defaults)", flush=True)
    # Current: media=recordings2, exports=exports3 (1 file), videos=new/videos (1 old + 1 burn), models=new/models (3)
    vids_before = dir_size(targets["videosDir"])
    exp3_before = dir_size(exports3)
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": "", "mediaDir": "", "exportsDir": "", "videosDir": "",
                                                         "migrate": {"models": True, "exports": True, "videos": True}})
    check("reset+migrate 200", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    mig = r.get("migrated") or {}
    check("reset migrated models=3", mig.get("models") == 3, str(mig))
    check("reset migrated exports=1", mig.get("exports") == 1, str(mig))
    check("reset migrated videos=2", mig.get("videos") == 2, str(mig))
    check("reset movedBytes", mig.get("movedBytes") == models_bytes + exp3_before + vids_before, f"{mig.get('movedBytes')} vs {models_bytes + exp3_before + vids_before}")
    rs = r.get("storage") or {}
    check("reset custom flags false", all(rs.get(k + "Custom") is False for k in targets), "")
    for k in defaults:
        check(f"reset {k} == default", norm(rs.get(k, "")) == norm(defaults[k]), str(rs.get(k)))
    check("reset models back in default dir", sorted(os.listdir(old_models)) == sorted(MODEL_IDS), str(os.listdir(old_models)))
    check("reset exports file in default exports", os.path.isfile(os.path.join(old_exports, "exports3_file.srt")), str(os.listdir(old_exports)))
    check("reset videos files in default videos", os.path.isfile(os.path.join(old_videos, "old_video.mp4")) and os.path.isfile(os.path.join(old_videos, "new_burn.mp4")), str(os.listdir(old_videos)))
    check("new exports3 emptied", os.listdir(exports3) == [], "")
    st, m4 = call(base, "GET", "/api/models")
    check("models ready in default dir", all(x.get("downloaded") for x in m4.get("models", [])), "")
    check("models.storage.modelsDir default", norm((m4.get("storage") or {}).get("modelsDir", "")) == norm(old_models), "")

    print("== J. conflict-safe naming + persistence across restart", flush=True)
    # Seed conflict files: models merge (same dir + same filename) and exports (same filename).
    os.makedirs(os.path.join(new, "models", "sensevoice"), exist_ok=True)
    with open(os.path.join(new, "models", "sensevoice", "conflict.txt"), "w", encoding="utf-8") as f:
        f.write("target-side")
    with open(os.path.join(old_models, "sensevoice", "conflict.txt"), "w", encoding="utf-8") as f:
        f.write("source-side")
    with open(os.path.join(new, "exports", "exports3_file.srt"), "w", encoding="utf-8") as f:
        f.write("existing target export\n")
    models_src_bytes = dir_size(old_models)
    exports_src_bytes = dir_size(old_exports)
    videos_src_bytes = dir_size(old_videos)
    st, r = call(base, "POST", "/api/settings/storage", {
        "modelsDir": targets["modelsDir"], "exportsDir": targets["exportsDir"], "videosDir": targets["videosDir"],
        "migrate": {"models": True, "exports": True, "videos": True}})
    check("migrate with conflicts 200", st == 200 and r.get("ok"), f"{st} {r.get('error')}")
    mig = r.get("migrated") or {}
    check("conflict migrated.models=3", mig.get("models") == 3, str(mig))
    check("conflict migrated.exports=1", mig.get("exports") == 1, str(mig))
    check("conflict migrated.videos=2", mig.get("videos") == 2, str(mig))
    check("conflict movedBytes", mig.get("movedBytes") == models_src_bytes + exports_src_bytes + videos_src_bytes,
          f"{mig.get('movedBytes')} vs {models_src_bytes + exports_src_bytes + videos_src_bytes}")
    mc = os.path.join(targets["modelsDir"], "sensevoice", "conflict.txt")
    mc2 = os.path.join(targets["modelsDir"], "sensevoice", "conflict (2).txt")
    check("model conflict: target kept", os.path.isfile(mc) and open(mc, encoding="utf-8").read() == "target-side", "")
    check("model conflict: source renamed (2)", os.path.isfile(mc2) and open(mc2, encoding="utf-8").read() == "source-side", "")
    ec = os.path.join(targets["exportsDir"], "exports3_file.srt")
    ec2 = os.path.join(targets["exportsDir"], "exports3_file (2).srt")
    check("export conflict: target kept", os.path.isfile(ec) and "existing target export" in open(ec, encoding="utf-8").read(), "")
    check("export conflict: source renamed (2)", os.path.isfile(ec2) and "存储路径测试" in open(ec2, encoding="utf-8").read(), "")
    st, m5 = call(base, "GET", "/api/models")
    check("models ready after merge", all(x.get("downloaded") for x in m5.get("models", [])), "")

    # persistence: restart with same dataDir/profile
    settings_path = os.path.join(data, "settings.json")
    raw = json.load(open(settings_path, encoding="utf-8")) if os.path.isfile(settings_path) else {}
    check("settings.json exists + raw fields", norm(raw.get("modelsDir", "")) == norm(targets["modelsDir"]) and
          norm(raw.get("exportsDir", "")) == norm(targets["exportsDir"]) and
          norm(raw.get("videosDir", "")) == norm(targets["videosDir"]) and raw.get("mediaDir", "") == "", str(raw))
    h2 = app.start(data)
    check("restart health ok", h2.get("ok") is True, "")
    s2 = storage_snapshot(base)
    check("settings survive restart", all(norm(s2.get(k, "")) == norm(targets[k]) for k in ("modelsDir", "exportsDir", "videosDir")) and
          s2.get("modelsDirCustom") is True and s2.get("exportsDirCustom") is True, str({k: s2.get(k) for k in targets}))
    check("custom mediaDir did NOT persist (was reset)", s2.get("mediaDirCustom") is False and norm(s2.get("mediaDir", "")) == norm(old_media), str(s2.get("mediaDir")))
    st, m6 = call(base, "GET", "/api/models")
    check("models ready after restart", all(x.get("downloaded") for x in m6.get("models", [])), "")
    out3, err3 = make_export(base, "after_restart")
    check("export after restart -> target exportsDir", bool(out3) and norm(os.path.dirname(out3)) == norm(targets["exportsDir"]), f"{out3} {err3}")
    app.stop()

    print("== K. locked env overrides (WEIWEISUB_MODELS_DIR / WEIWEISUB_EXPORTS_DIR)", flush=True)
    ldata = os.path.join(root, "locked-data")
    lmodels = os.path.join(root, "locked-models")
    lexports = os.path.join(root, "locked-exports")
    os.makedirs(lmodels, exist_ok=True)
    os.makedirs(lexports, exist_ok=True)
    app.start(ldata, env_extra={"WEIWEISUB_MODELS_DIR": lmodels, "WEIWEISUB_EXPORTS_DIR": lexports})
    st, sl = call(base, "GET", "/api/settings")
    sls = sl.get("storage") or {}
    check("locked.modelsDir true", sls.get("locked", {}).get("modelsDir") is True, "")
    check("locked.exportsDir true", sls.get("locked", {}).get("exportsDir") is True, "")
    check("locked.modelsDir effective", norm(sls.get("modelsDir", "")) == norm(lmodels), str(sls.get("modelsDir")))
    check("locked.exportsDir effective", norm(sls.get("exportsDir", "")) == norm(lexports), str(sls.get("exportsDir")))
    check("locked exportsDirCustom true", sls.get("exportsDirCustom") is True, "")
    check("unlocked videosDir false", sls.get("locked", {}).get("videosDir") is False, "")
    st, r = call(base, "POST", "/api/settings/storage", {"modelsDir": os.path.join(new, "locked-try")})
    check("400 locked modelsDir", st == 400 and r.get("code") == "locked", f"{st} {r.get('code')} {r.get('error')}")
    st, r = call(base, "POST", "/api/settings/storage", {"exportsDir": ""})
    check("400 locked exportsDir reset", st == 400 and r.get("code") == "locked", f"{st} {r.get('code')} {r.get('error')}")
    st, r = call(base, "POST", "/api/settings/storage", {"videosDir": os.path.join(new, "locked-videos")})
    check("unlocked dir can still change", st == 200 and r.get("ok") and r["storage"]["locked"]["exportsDir"] is True, f"{st} {r.get('error')}")
    raw = json.load(open(os.path.join(ldata, "settings.json"), encoding="utf-8")) if os.path.isfile(os.path.join(ldata, "settings.json")) else {}
    check("locked env values NOT persisted", raw.get("modelsDir", "") == "" and raw.get("exportsDir", "") == "", str(raw))
    app.stop()

    print("== L. low-space warnings (8GiB default + test threshold override)", flush=True)
    wdata = os.path.join(root, "warn-data")
    app.start(wdata, env_extra={"WEIWEISUB_LOW_SPACE_THRESHOLD_BYTES": "1000000000000"})
    st, sw = call(base, "GET", "/api/settings")
    sws = sw.get("storage") or {}
    check("threshold override echoed", sws.get("lowSpaceThresholdBytes") == 1000000000000, str(sws.get("lowSpaceThresholdBytes")))
    warns = sws.get("warnings") or []
    check("4 warnings (one per target)", len(warns) == 4, str([w.get("target") for w in warns]))
    check("warning targets", {w.get("target") for w in warns} == {"modelsDir", "mediaDir", "exportsDir", "videosDir"}, str([w.get("target") for w in warns]))
    check("warnings have code/path/freeBytes/message", all(w.get("code") == "low_space" and w.get("path") and w.get("freeBytes", 0) > 0 and "可用空间仅" in w.get("message", "") for w in warns), str(warns[:1]))
    mw = [w for w in warns if w.get("target") == "modelsDir"]
    check("modelsDir warning hint mentions 下载/迁移大模型", bool(mw) and "下载/迁移大模型前建议改到其他磁盘" in mw[0].get("message", ""), str(mw[:1]))
    check("warning path uses drive label", bool(mw) and "（D:）" in mw[0].get("message", ""), mw[0].get("message", "") if mw else "")
    st, wm = call(base, "GET", "/api/models")
    wms = wm.get("storage") or {}
    check("models lowSpace true", wms.get("lowSpace") is True, str(wms.get("lowSpace")))
    check("models warning object", isinstance(wms.get("warning"), dict) and wms["warning"].get("code") == "low_space" and wms["warning"].get("target") == "modelsDir", str(wms.get("warning")))
    check("models warning message matches settings", bool(mw) and wms["warning"].get("message") == mw[0].get("message"), "")
    app.stop()

    print("== M. model download preflight (unwritable modelsDir -> structured error)", flush=True)
    udata = os.path.join(root, "unwritable-data")
    # A path under C:\Windows is not creatable/writable in this environment.
    bad_models = r"C:\Windows\WeiweiSub-NoWrite-Test\models"
    app.start(udata, env_extra={"WEIWEISUB_MODELS_DIR": bad_models})
    st, r = call(base, "POST", "/api/models/download", {"id": "sensevoice"})
    check("download preflight rejects unwritable modelsDir", st == 500 and r.get("ok") is False and r.get("code") == "models_dir_unwritable", f"{st} {r.get('code')} {r.get('error')}")
    check("preflight error message clear", "模型目录不可写" in r.get("error", "") and "存储与路径" in r.get("error", ""), r.get("error", ""))
    st, r2 = call(base, "POST", "/api/models/download", {"id": "nope"})
    check("unknown model 404 preserved", st == 404 and r2.get("code") == "model_not_found", f"{st} {r2.get('code')}")
    app.stop()

    print("== N. low-space simulations via WEIWEISUB_TEST_FREE_BYTES (capped free)", flush=True)
    # N1: 300MB free, 8GiB warning threshold -> warnings + download 409 + migration 409.
    # Old models dir holds a 100MB non-model blob: migration needs 100MB+256MB > 300MB,
    # while SenseVoice is still not downloaded so the download preflight also trips.
    n1data = os.path.join(root, "lowspace1-data")
    os.makedirs(os.path.join(n1data, "models"), exist_ok=True)
    with open(os.path.join(n1data, "models", "blob.bin"), "wb") as f:
        f.write(b"\0" * (100 * 1024 * 1024))
    app.start(n1data, env_extra={"WEIWEISUB_TEST_FREE_BYTES": "314572800"})
    st, sn = call(base, "GET", "/api/settings")
    sns = sn.get("storage") or {}
    check("N1 reported free capped to 300MB", sns.get("freeBytes", {}).get("modelsDir") == 314572800, str(sns.get("freeBytes", {}).get("modelsDir")))
    check("N1 totalBytes still real volume size", sns.get("totalBytes", {}).get("modelsDir", 0) > 100 * 1024 ** 3, str(sns.get("totalBytes", {}).get("modelsDir")))
    wn = sns.get("warnings") or []
    check("N1 4 low-space warnings at 8GiB threshold", len(wn) == 4 and {w["target"] for w in wn} == {"modelsDir", "mediaDir", "exportsDir", "videosDir"}, str([w["target"] for w in wn]))
    st, nm = call(base, "GET", "/api/models")
    nms = nm.get("storage") or {}
    check("N1 models lowSpace true", nms.get("lowSpace") is True, "")
    check("N1 models warning message", isinstance(nms.get("warning"), dict) and nms["warning"].get("message", "").startswith("模型目录所在磁盘（D:）可用空间仅 0.3 GB"), str(nms.get("warning", {}).get("message")))
    check("N1 models freeBytes capped", nms.get("freeBytes") == 314572800, str(nms.get("freeBytes")))
    # download preflight: sensevoice 239,549,735 + 256MB margin
    needed = 239549735 + 268435456
    st, dl = call(base, "POST", "/api/models/download", {"id": "sensevoice"})
    check("N1 download 409 insufficient_space", st == 409 and dl.get("ok") is False and dl.get("code") == "insufficient_space", f"{st} {dl.get('code')} {dl.get('error')}")
    check("N1 download details needed/free", (dl.get("details") or {}).get("neededBytes") == needed and (dl.get("details") or {}).get("freeBytes") == 314572800, str(dl.get("details")))
    check("N1 download message", "模型目录所在磁盘（D:）可用空间不足：需要约 0.5 GB，可用 0.3 GB。请到「设置 → 存储与路径」更改模型位置后重试。" == dl.get("error", ""), dl.get("error", ""))
    check("N1 no download job created", all(j.get("type") != "download" for j in (call(base, "GET", "/api/jobs")[1].get("jobs") or [])), "")
    # migration preflight: models 627,564,584 + 256MB > 300MB
    st, mg = call(base, "POST", "/api/settings/storage", {"modelsDir": os.path.join(root, "lowspace1-new", "models"), "migrate": {"models": True}})
    check("N1 migration 409 insufficient_space", st == 409 and mg.get("code") == "insufficient_space", f"{st} {mg.get('code')} {mg.get('error')}")
    check("N1 migration details", (mg.get("details") or {}).get("freeBytes") == 314572800 and
          (mg.get("details") or {}).get("neededBytes") == 100 * 1024 * 1024 + MARGIN and
          (mg.get("details") or {}).get("target") == "modelsDir", str(mg.get("details")))
    check("N1 migration rejected -> settings unchanged", norm(storage_snapshot(base).get("modelsDir", "")) == norm(os.path.join(n1data, "models")), "")
    app.stop()
    # N2: 50MB free -> export + burn preflight 409 (below 100MB floor).
    n2data = os.path.join(root, "lowspace2-data")
    n2exports = os.path.join(root, "lowspace2-exports")
    n2videos = os.path.join(root, "lowspace2-videos")
    os.makedirs(n2exports, exist_ok=True)
    os.makedirs(n2videos, exist_ok=True)
    app.start(n2data, env_extra={"WEIWEISUB_TEST_FREE_BYTES": "52428800",
                                 "WEIWEISUB_EXPORTS_DIR": n2exports,
                                 "WEIWEISUB_VIDEOS_DIR": n2videos})
    cues = [{"id": "c1", "start": 0, "end": 1000, "text": "low space"}]
    st, ex = call(base, "POST", "/api/export", {"format": "srt", "cues": cues, "outputName": "low"})
    check("N2 export 409 insufficient_space", st == 409 and ex.get("code") == "insufficient_space" and (ex.get("details") or {}).get("target") == "exportsDir", f"{st} {ex.get('code')} {ex.get('error')}")
    check("N2 export error message", "导出目录所在磁盘（D:）可用空间不足" in ex.get("error", "") and "至少需要 0.1 GB" in ex.get("error", ""), ex.get("error", ""))
    st, bn = call(base, "POST", "/api/burn", {"media": MEDIA, "cues": cues, "outputName": "low"})
    check("N2 burn 409 insufficient_space", st == 409 and bn.get("code") == "insufficient_space" and (bn.get("details") or {}).get("target") == "videosDir", f"{st} {bn.get('code')} {bn.get('error')}")
    check("N2 burn error message", "视频目录所在磁盘（D:）可用空间不足" in bn.get("error", ""), bn.get("error", ""))
    app.stop()

    print(f"\n== RESULT: {PASS} passed, {FAIL} failed", flush=True)
    if FAILURES:
        for f in FAILURES:
            print(" -", f, flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
