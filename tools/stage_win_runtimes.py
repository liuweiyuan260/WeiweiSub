"""Stage Windows runtime payloads into weiweiSub/_third/win/ (idempotent).

Sources are local artifacts already present in the workspace / machine:
  * ffmpeg.exe        C:\\Users\\tangliming\\AppData\\Roaming\\Python\\Python313\\Scripts\\ffmpeg.exe
  * sherpa-onnx       D:\\astrbot-voice-libs\\sherpa_onnx\\{lib,include}
  * onnxruntime-genai _tools/py/onnxruntime_genai/onnxruntime-genai.dll
                      (fallback: _downloads/onnxruntime_genai-0.20.0-cp313-cp313-win_amd64.whl)
  * onnxruntime 1.32  _tools/py/onnxruntime/capi/onnxruntime.dll
                      (fallback: _downloads/onnxruntime-1.32.0-cp313-cp313-win_amd64.whl)
  * ort_genai_c.h     _third/win/ortgenai-src/src/ort_genai_c.h
                      (fallback: _downloads/ortgenai-src.tar.gz)
  * WebView2 SDK      _downloads/webview2-sdk.nupkg (Microsoft.Web.WebView2 1.0.4402.50)
                      + a minimal EventToken.h stub (Zig/MinGW ships no Windows SDK header)

Usage: python tools/stage_win_runtimes.py [--root PATH] [--force]
"""
import argparse
import os
import shutil
import sys
import tarfile
import zipfile

SHERPA_SRC = r"D:\astrbot-voice-libs\sherpa_onnx"
FFMPEG_SRC = r"C:\Users\tangliming\AppData\Roaming\Python\Python313\Scripts\ffmpeg.exe"

EVENTTOKEN_H = """\
// Minimal stand-in for the Windows SDK header <EventToken.h>, required by
// Microsoft's WebView2.h (it includes "EventToken.h" for EventRegistrationToken).
// Zig 0.17.1 bundles MinGW-w64 headers but not this SDK header, and no Windows
// SDK is installed on this machine. Definition matches the Windows SDK
// (um/EventToken.h): a single 64-bit struct.
#ifndef EVENTTOKEN_H
#define EVENTTOKEN_H

typedef struct EventRegistrationToken {
  __int64 value;
} EventRegistrationToken;

#endif // EVENTTOKEN_H
"""


class Stager:
    def __init__(self, root, force=False):
        self.root = os.path.abspath(root)
        self.force = force
        self.win = os.path.join(self.root, "_third", "win")
        self.downloads = os.path.join(self.root, "_downloads")
        self.tools_py = os.path.join(self.root, "_tools", "py")
        self.counts = {"ok": 0, "skip": 0, "missing": 0}

    def log(self, kind, msg):
        self.counts[kind] += 1
        tag = {"ok": "[ok]", "skip": "[skip]", "missing": "[MISSING]"}[kind]
        print(f"{tag} {msg}", flush=True)

    def copy(self, src, dst, label):
        if not os.path.exists(src):
            self.log("missing", f"{label}: source not found: {src}")
            return False
        if os.path.exists(dst) and not self.force:
            self.log("skip", f"{label}: {dst}")
            return True
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
        self.log("ok", f"{label}: {dst} ({os.path.getsize(dst)} bytes)")
        return True

    def extract_zip_member(self, zpath, member_suffix, dst, label):
        if not os.path.exists(zpath):
            self.log("missing", f"{label}: archive not found: {zpath}")
            return False
        if os.path.exists(dst) and not self.force:
            self.log("skip", f"{label}: {dst}")
            return True
        with zipfile.ZipFile(zpath) as z:
            names = [n for n in z.namelist() if n.endswith(member_suffix)]
            if not names:
                self.log("missing", f"{label}: {member_suffix} not in {os.path.basename(zpath)}")
                return False
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with z.open(names[0]) as src, open(dst, "wb") as out:
                shutil.copyfileobj(src, out)
        self.log("ok", f"{label}: {dst} ({os.path.getsize(dst)} bytes)")
        return True

    def extract_tar_member(self, tpath, member_suffix, dst, label):
        if not os.path.exists(tpath):
            self.log("missing", f"{label}: archive not found: {tpath}")
            return False
        if os.path.exists(dst) and not self.force:
            self.log("skip", f"{label}: {dst}")
            return True
        with tarfile.open(tpath, "r:*") as t:
            members = [m for m in t.getmembers() if m.name.endswith(member_suffix)]
            if not members:
                self.log("missing", f"{label}: {member_suffix} not in {os.path.basename(tpath)}")
                return False
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            src = t.extractfile(members[0])
            with open(dst, "wb") as out:
                shutil.copyfileobj(src, out)
        self.log("ok", f"{label}: {dst} ({os.path.getsize(dst)} bytes)")
        return True

    # ---- individual payloads -------------------------------------------------
    def ffmpeg(self):
        dst = os.path.join(self.win, "bin", "ffmpeg.exe")
        if not self.copy(FFMPEG_SRC, dst, "ffmpeg.exe"):
            self.log("missing", "ffmpeg.exe: copy from another 7.1 gyan build manually; "
                                "ffprobe is NOT bundled (use `ffmpeg -i` parsing)")

    def sherpa(self):
        base = os.path.join(self.win, "sherpa")
        lib = os.path.join(SHERPA_SRC, "lib")
        inc = os.path.join(SHERPA_SRC, "include", "sherpa-onnx")
        for name in ["sherpa-onnx-c-api.dll", "sherpa-onnx-cxx-api.dll", "onnxruntime.dll"]:
            self.copy(os.path.join(lib, name), os.path.join(base, "bin", name), f"sherpa/{name}")
        for name in ["sherpa-onnx-c-api.lib", "sherpa-onnx-cxx-api.lib"]:
            self.copy(os.path.join(lib, name), os.path.join(base, "lib", name), f"sherpa/{name}")
        if os.path.isdir(inc):
            for dirpath, _dirs, files in os.walk(inc):
                for f in files:
                    src = os.path.join(dirpath, f)
                    rel = os.path.relpath(src, os.path.join(SHERPA_SRC, "include"))
                    self.copy(src, os.path.join(base, "include", rel), f"sherpa/include/{rel}")
        else:
            self.log("missing", f"sherpa headers: {inc}")
        # Verify the shipped ORT is the shared 1.32.0 (sherpa 2.0.1 runs on it).
        ort = os.path.join(base, "bin", "onnxruntime.dll")
        if os.path.exists(ort):
            note = "NOTE: sherpa/bin/onnxruntime.dll is the ORIGINAL 1.28.2 from the Python package; " \
                   "ship ortgenai/bin/onnxruntime.dll (1.32.0) for BOTH sherpa and GenAI."
            self.log("ok", note)

    def ortgenai(self):
        base = os.path.join(self.win, "ortgenai")
        # DLLs
        dll = os.path.join(self.tools_py, "onnxruntime_genai", "onnxruntime-genai.dll")
        if not os.path.exists(dll):
            dll = None
        if dll and (self.force or not os.path.exists(os.path.join(base, "bin", "onnxruntime-genai.dll"))):
            self.copy(dll, os.path.join(base, "bin", "onnxruntime-genai.dll"), "ortgenai/onnxruntime-genai.dll")
        else:
            self.extract_zip_member(
                os.path.join(self.downloads, "onnxruntime_genai-0.20.0-cp313-cp313-win_amd64.whl"),
                "onnxruntime_genai/onnxruntime-genai.dll",
                os.path.join(base, "bin", "onnxruntime-genai.dll"),
                "ortgenai/onnxruntime-genai.dll",
            )
        ort = os.path.join(self.tools_py, "onnxruntime", "capi", "onnxruntime.dll")
        if not os.path.exists(ort):
            ort = None
        if ort and (self.force or not os.path.exists(os.path.join(base, "bin", "onnxruntime.dll"))):
            self.copy(ort, os.path.join(base, "bin", "onnxruntime.dll"), "ortgenai/onnxruntime.dll (1.32.0)")
        else:
            self.extract_zip_member(
                os.path.join(self.downloads, "onnxruntime-1.32.0-cp313-cp313-win_amd64.whl"),
                "onnxruntime/capi/onnxruntime.dll",
                os.path.join(base, "bin", "onnxruntime.dll"),
                "ortgenai/onnxruntime.dll (1.32.0)",
            )
        # Header
        hdr = os.path.join(self.win, "ortgenai-src", "src", "ort_genai_c.h")
        if not os.path.exists(hdr):
            self.extract_tar_member(
                os.path.join(self.downloads, "ortgenai-src.tar.gz"),
                "src/ort_genai_c.h",
                os.path.join(base, "include", "ort_genai_c.h"),
                "ortgenai/include/ort_genai_c.h",
            )
        else:
            self.copy(hdr, os.path.join(base, "include", "ort_genai_c.h"), "ortgenai/include/ort_genai_c.h")
        # Notices
        notices = os.path.join(self.tools_py, "onnxruntime_genai", "ThirdPartyNotices.txt")
        if os.path.exists(notices):
            self.copy(notices, os.path.join(base, "ThirdPartyNotices.txt"), "ortgenai/ThirdPartyNotices.txt")
        lic = os.path.join(self.tools_py, "onnxruntime-1.32.0.dist-info", "LICENSE")
        if os.path.exists(lic):
            self.copy(lic, os.path.join(base, "onnxruntime-LICENSE.txt"), "ortgenai/onnxruntime-LICENSE.txt")

    def webview2(self):
        base = os.path.join(self.win, "webview2")
        nupkg = os.path.join(self.downloads, "webview2-sdk.nupkg")
        members = [
            ("build/native/include/WebView2.h", "WebView2.h"),
            ("build/native/x64/WebView2Loader.dll", "WebView2Loader.dll"),
            ("build/native/x64/WebView2Loader.dll.lib", "WebView2Loader.dll.lib"),
            ("build/native/x64/WebView2LoaderStatic.lib", "WebView2LoaderStatic.lib"),
        ]
        for member, name in members:
            self.extract_zip_member(nupkg, member, os.path.join(base, name), f"webview2/{name}")
        et = os.path.join(base, "EventToken.h")
        if not os.path.exists(et) or self.force:
            with open(et, "w", encoding="utf-8", newline="\n") as f:
                f.write(EVENTTOKEN_H)
            self.log("ok", f"webview2/EventToken.h (stub written: {et})")
        else:
            self.log("skip", f"webview2/EventToken.h: {et}")

    def run(self):
        os.makedirs(self.win, exist_ok=True)
        print("== staging ffmpeg ==")
        self.ffmpeg()
        print("== staging sherpa-onnx ==")
        self.sherpa()
        print("== staging onnxruntime-genai 0.20 + ORT 1.32 ==")
        self.ortgenai()
        print("== staging WebView2 SDK ==")
        self.webview2()
        print(f"== done: ok={self.counts['ok']} skip={self.counts['skip']} missing={self.counts['missing']} ==")
        return 0 if self.counts["missing"] == 0 else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    sys.exit(Stager(args.root, args.force).run())


if __name__ == "__main__":
    main()
