#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verify downloaded model files + Qwen bundle against tools/model_registry.json.

Checks, for every registry file: existence, exact size, sha256.
Also checks the registered totals and the bundled VAD copy.

Usage:
  python tests/verify_registry.py [--models-dir models] [--qwen-dir _models/qwen/cpu]
"""
import argparse
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(8 * 1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


def check(label, path, size, sha):
    if not os.path.isfile(path):
        return False, f"MISSING {label}: {path}"
    got_size = os.path.getsize(path)
    if got_size != size:
        return False, f"SIZE {label}: {got_size} != {size}"
    got = sha256_file(path)
    if sha and got.lower() != sha.lower():
        return False, f"SHA256 {label}: {got} != {sha}"
    return True, f"OK {label} ({got_size} B, {got[:16]}…)"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--registry", default=os.path.join(PROJECT, "tools", "model_registry.json"))
    ap.add_argument("--models-dir", default=os.path.join(PROJECT, "models"))
    ap.add_argument("--qwen-dir", default=os.path.join(PROJECT, "_models", "qwen", "cpu"))
    ap.add_argument("--skip-qwen", action="store_true")
    args = ap.parse_args()
    reg = json.load(open(args.registry, encoding="utf-8"))
    ok_all, total, n = True, 0, 0

    # VAD (bundled copy under models/vad; optional)
    v = reg["vad"]
    vp = os.path.join(args.models_dir, "vad", v["name"])
    if os.path.isfile(vp):
        ok, msg = check("vad/" + v["name"], vp, v["sizeBytes"], v["sha256"])
        print(("PASS " if ok else "FAIL ") + msg)
        ok_all &= ok
    else:
        print(f"SKIP vad/{v['name']} (not copied to models/vad)")

    for m in reg["models"]:
        for fi in m["files"]:
            p = os.path.join(args.models_dir, m["id"], fi["name"])
            ok, msg = check(f"{m['id']}/{fi['name']}", p, fi["sizeBytes"], fi["sha256"])
            print(("PASS " if ok else "FAIL ") + msg)
            ok_all &= ok
            total += fi["sizeBytes"]
            n += 1
        actual = sum(fi["sizeBytes"] for fi in m["files"])
        if actual != m["sizeBytes"]:
            ok_all = False
            print(f"FAIL {m['id']} sizeBytes {m['sizeBytes']} != sum(files) {actual}")
    if total != reg["totals"]["asrModelsBytes"]:
        ok_all = False
        print(f"FAIL totals.asrModelsBytes {reg['totals']['asrModelsBytes']} != {total}")

    if not args.skip_qwen:
        qtot = 0
        for fi in reg["qwen"]["files"]:
            p = os.path.join(args.qwen_dir, fi["name"])
            ok, msg = check("qwen/" + fi["name"], p, fi["sizeBytes"], fi["sha256"])
            print(("PASS " if ok else "FAIL ") + msg)
            ok_all &= ok
            qtot += fi["sizeBytes"]
        if qtot != reg["qwen"]["sizeBytes"]:
            ok_all = False
            print(f"FAIL qwen sizeBytes {reg['qwen']['sizeBytes']} != {qtot}")
        if reg["qwen"]["sizeBytes"] != reg["totals"]["qwenBytes"]:
            ok_all = False
            print("FAIL totals.qwenBytes mismatch")
        print(f"qwen: {len(reg['qwen']['files'])} files, {qtot} B")
    print(f"asr: {n} files, {total} B; totals.allBytes={reg['totals']['allBytes']}")
    print("RESULT:", "PASS" if ok_all else "FAIL")
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
