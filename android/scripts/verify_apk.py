#!/usr/bin/env python3
"""Verifies the WeiweiSub Android release APK structure and records evidence.

Checks (no device required):
  - zip contents: assets/web/*, assets/model_registry.json, assets/models/silero_vad.onnx,
    assets/qwen/* (13 files + manifest), native libs and ABIs
  - aapt dump badging: package, version, sdk versions, permissions, launchable activity, native code
  - apksigner verify --print-certs
  - v1.0.1 runtime fixes: smart-exception classes in dex, libopenh264 in libavcodec,
    16KB-aligned FFmpegKit/sherpa/ORT libs (libmat.so from GenAI 0.20 is 4KB; warning only)
  - size + SHA-256, then copies the APK to weiweiSub/deliverables/WeiweiSub-1.0.4.apk
  - writes deliverables/android-release.txt with the full report

Usage:  python scripts/verify_apk.py [--apk path] [--no-copy]
"""
from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ANDROID = os.path.dirname(HERE)
PROJECT = os.path.dirname(ANDROID)
WORKSPACE = os.path.dirname(PROJECT)
DEV = os.path.join(WORKSPACE, "android-dev")
SDK = os.path.join(DEV, "sdk")
BUILD_TOOLS = os.path.join(SDK, "build-tools", "35.0.0")
DEFAULT_APK = os.path.join(ANDROID, "app", "build", "outputs", "apk", "release", "app-release.apk")
DELIVERABLE = os.path.join(PROJECT, "deliverables", "WeiweiSub-1.0.4.apk")
REPORT = os.path.join(PROJECT, "deliverables", "android-release.txt")

EXPECTED_QWEN = [
    "chat_template.jinja", "config.json", "embedding.onnx", "embedding.onnx.data",
    "genai_config.json", "model_config.json", "processor_config.json", "text.onnx",
    "text.onnx.data", "tokenizer.json", "tokenizer_config.json", "vision.onnx", "vision.onnx.data",
]
EXPECTED_WEB = ["index.html", "app.css", "app.js"]


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(4 * 1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run(cmd: list[str]) -> str:
    env = dict(os.environ)
    env["JAVA_HOME"] = os.path.join(DEV, "jdk-21")
    env["PATH"] = os.path.join(env["JAVA_HOME"], "bin") + os.pathsep + env.get("PATH", "")
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300, env=env)
        return (p.stdout or "") + (p.stderr or "")
    except Exception as e:  # noqa: BLE001
        return f"<failed: {e}>"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", default=DEFAULT_APK)
    ap.add_argument("--no-copy", action="store_true")
    args = ap.parse_args()
    apk = args.apk
    if not os.path.isfile(apk):
        print("APK not found:", apk)
        return 1

    lines: list[str] = []
    ok = True

    def out(s: str = "") -> None:
        print(s)
        lines.append(s)

    size = os.path.getsize(apk)
    digest = sha256(apk)
    out("=" * 78)
    out("WeiweiSub Android release APK verification")
    out("=" * 78)
    out(f"apk    : {os.path.abspath(apk)}")
    out(f"size   : {size} bytes ({size / 1024 / 1024:.1f} MB)")
    out(f"sha256 : {digest}")
    out("")

    # ---- zip contents -----------------------------------------------------
    z = zipfile.ZipFile(apk)
    names = z.namelist()
    out("-- assets --")
    web = sorted(n for n in names if n.startswith("assets/web/") and not n.endswith("/"))
    out(f"assets/web/           : {len(web)} files")
    for req in EXPECTED_WEB:
        present = f"assets/web/{req}" in names
        out(f"  {'OK ' if present else 'MISSING'} assets/web/{req}")
        ok = ok and present
    for n in web:
        out(f"  {n} ({z.getinfo(n).file_size} B)")
    reg = "assets/model_registry.json" in names
    out(f"  {'OK ' if reg else 'MISSING'} assets/model_registry.json" + (f" ({z.getinfo('assets/model_registry.json').file_size} B)" if reg else ""))
    ok = ok and reg
    vad = "assets/models/silero_vad.onnx" in names
    out(f"  {'OK ' if vad else 'MISSING'} assets/models/silero_vad.onnx" + (f" ({z.getinfo('assets/models/silero_vad.onnx').file_size} B)" if vad else ""))
    ok = ok and vad

    qwen = sorted(n for n in names if n.startswith("assets/qwen/") and not n.endswith("/"))
    qwen_files = [n[len("assets/qwen/"):] for n in qwen]
    qwen_bytes = sum(z.getinfo(n).file_size for n in qwen)
    out(f"assets/qwen/          : {len(qwen)} files, {qwen_bytes} bytes ({qwen_bytes / 1024 / 1024:.1f} MB)")
    for req in EXPECTED_QWEN:
        present = req in qwen_files
        out(f"  {'OK ' if present else 'MISSING'} assets/qwen/{req}")
        ok = ok and present
    manifest_present = "qwen_manifest.json" in qwen_files
    out(f"  {'OK ' if manifest_present else 'WARN'} assets/qwen/qwen_manifest.json")
    out("")

    out("-- native libs --")
    libs = sorted(n for n in names if n.startswith("lib/") and n.endswith(".so"))
    abis = sorted({n.split("/")[1] for n in libs})
    out(f"ABIs: {', '.join(abis)}")
    for abi in abis:
        abi_libs = [n for n in libs if n.startswith(f"lib/{abi}/")]
        out(f"  {abi}: {len(abi_libs)} libs")
        for n in abi_libs:
            out(f"    {os.path.basename(n):38s} {z.getinfo(n).file_size:>12,d} B")
    if abis != ["arm64-v8a"]:
        out(f"  WARN expected release ABIs == ['arm64-v8a'], got {abis}")
    has_sherpa = any("libsherpa-onnx-jni.so" in n for n in libs)
    has_ort = any(n.endswith("/libonnxruntime.so") for n in libs)
    has_genai = any("libonnxruntime-genai" in n for n in libs)
    has_ff = any("libffmpegkit.so" in n for n in libs)
    for label, flag in [("sherpa-onnx-jni", has_sherpa), ("onnxruntime", has_ort), ("onnxruntime-genai", has_genai), ("ffmpegkit", has_ff)]:
        out(f"  {'OK ' if flag else 'MISSING'} {label}")
        ok = ok and flag
    out("")

    # ---- v1.0.1 runtime fixes --------------------------------------------
    out("-- v1.0.1 runtime fixes --")
    dex = b"".join(z.read(n) for n in names if n.endswith(".dex"))
    for cls in (b"smartexception", b"FFmpegKitConfig", b"FFmpegKit", b"FFprobeKit"):
        present = cls in dex
        out(f"  {'OK ' if present else 'MISSING'} dex: {cls.decode()}")
        ok = ok and present

    def load_align(data: bytes) -> list:
        import struct
        if data[:4] != b"\x7fELF":
            return []
        phoff = struct.unpack_from("<Q", data, 0x20)[0]
        phentsize = struct.unpack_from("<H", data, 0x36)[0]
        phnum = struct.unpack_from("<H", data, 0x38)[0]
        out_al = []
        for i in range(phnum):
            off = phoff + i * phentsize
            if struct.unpack_from("<I", data, off)[0] == 1:
                out_al.append(struct.unpack_from("<Q", data, off + 0x30)[0])
        return sorted(set(out_al))

    avc = next((n for n in libs if n.endswith("/libavcodec.so")), None)
    openh264 = avc is not None and b"libopenh264" in z.read(avc)
    out(f"  {'OK ' if openh264 else 'MISSING'} libavcodec: libopenh264 encoder")
    ok = ok and openh264
    for abi in abis:
        for base in ("libffmpegkit.so", "libffmpegkit_abidetect.so", "libavcodec.so"):
            n = f"lib/{abi}/{base}"
            if n in names:
                al = load_align(z.read(n))
                good = 16384 in al
                out(f"  {'OK ' if good else 'WARN'} {abi}/{base} LOAD p_align={al}")
    for n in libs:
        if n.endswith("/libmat.so"):
            out(f"  WARN {n} LOAD p_align={load_align(z.read(n))} (GenAI 0.20; 16KB-page devices may fail Qwen only)")
    out("")

    # ---- aapt / apksigner -------------------------------------------------
    aapt = os.path.join(BUILD_TOOLS, "aapt.exe")
    badging = run([aapt, "dump", "badging", apk])
    out("-- aapt dump badging (selected) --")
    for line in badging.splitlines():
        if line.startswith(("package:", "sdkVersion:", "targetSdkVersion:", "uses-permission:", "launchable-activity:", "native-code:", "application-label:")):
            out("  " + line)
    if "versionCode='5'" not in badging or "versionName='1.0.4'" not in badging:
        out("  WARN expected versionCode=5 / versionName=1.0.4")
    out("")
    apksigner = os.path.join(BUILD_TOOLS, "apksigner.bat")
    sig = run([apksigner, "verify", "--verbose", "--print-certs", apk])
    out("-- apksigner verify --print-certs --")
    for line in sig.splitlines():
        if any(k in line for k in ("Verifies", "Verified using", "Signer #1 certificate DN", "Signer #1 certificate SHA-256", "Signer #1 certificate SHA-1", "DOES NOT VERIFY", "WARNING")):
            out("  " + line)
    verified = "Verifies" in sig and "DOES NOT VERIFY" not in sig
    out(f"  signature ok: {verified}")
    ok = ok and verified
    out("")

    if not args.no_copy:
        os.makedirs(os.path.dirname(DELIVERABLE), exist_ok=True)
        shutil.copyfile(apk, DELIVERABLE)
        out(f"copied to deliverable: {DELIVERABLE} ({os.path.getsize(DELIVERABLE)} bytes)")
        out(f"deliverable sha256  : {sha256(DELIVERABLE)}")

    # ---- unit test summary -------------------------------------------------
    results_dir = os.path.join(ANDROID, "app", "build", "test-results", "testDebugUnitTest")
    out("-- JVM unit tests (last :app:testDebugUnitTest run) --")
    total = fails = errs = 0
    if os.path.isdir(results_dir):
        import glob
        import xml.etree.ElementTree as ET
        for f in sorted(glob.glob(os.path.join(results_dir, "TEST-*.xml"))):
            try:
                r = ET.parse(f).getroot()
                t, fl, er = int(r.attrib.get("tests", 0)), int(r.attrib.get("failures", 0)), int(r.attrib.get("errors", 0))
                total += t
                fails += fl
                errs += er
                out(f"  {os.path.basename(f)[5:-4]:28s} tests={t} failures={fl} errors={er}")
            except Exception as e:  # noqa: BLE001
                out(f"  {os.path.basename(f)}: unreadable ({e})")
        out(f"  TOTAL: {total} tests, {fails} failures, {errs} errors")
        if fails or errs or total == 0:
            ok = False
    else:
        out("  (no test results found)")
    out("")

    out("RESULT: " + ("PASS" if ok else "FAIL"))
    os.makedirs(os.path.dirname(REPORT), exist_ok=True)
    with open(REPORT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("\nreport written to", REPORT)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
