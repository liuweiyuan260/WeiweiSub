#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Resumable parallel ranged downloader (sibling of tools/fetch.py).

tools/fetch.py cannot resume a killed download (it restarts every chunk).
This variant reuses the already-written chunks of an existing `<out>.part`
(the file is pre-sized with truncate, so completed chunks are non-zero and
unwritten holes are zero) and downloads only the missing ranges.

Usage:
  python tests/fetch_resume.py <url> <out> [--sha256 HEX] [--threads 16] [--chunk 524288]
"""
import argparse
import concurrent.futures
import hashlib
import os
import sys
import time
import urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36"


def head(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA}, method="HEAD")
    with urllib.request.urlopen(req, timeout=30) as r:
        return int(r.headers.get("Content-Length", "0")), r.geturl()


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(8 * 1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


def get_chunk(url, start, end, tries=5):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(
                url, headers={"User-Agent": UA, "Range": f"bytes={start}-{end}"})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            if len(data) == end - start + 1:
                return start, data
            last = f"short read {len(data)} != {end - start + 1}"
        except Exception as e:  # noqa: BLE001
            last = f"{type(e).__name__}: {e}"
        time.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"chunk {start}-{end} failed: {last}")


def filled_ranges(part, total, chunk):
    """Return (present_bytes, missing_chunk_list). A chunk counts as present if
    its bytes are mostly non-zero (pre-sized holes are zero)."""
    present = 0
    missing = []
    with open(part, "rb") as f:
        off = 0
        while off < total:
            n = min(chunk, total - off)
            b = f.read(n)
            non_zero = n - b.count(0)
            if n >= 4096 and non_zero > n * 0.75:
                present += n
            elif n < 4096 and non_zero >= n * 0.5:
                present += n
            else:
                missing.append((off, off + n - 1))
            off += n
    return present, missing


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("out")
    ap.add_argument("--sha256", default="")
    ap.add_argument("--threads", type=int, default=16)
    ap.add_argument("--chunk", type=int, default=512 * 1024)
    args = ap.parse_args()

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    total, final = head(args.url)
    if total <= 0:
        sys.exit("no content-length")
    print(f"[resume] {final[:100]} ({total/1048576:.1f} MB)", flush=True)

    # A finished `out` can be trusted via sha256. A `.part` is by definition
    # incomplete, so its sha256 is never checked here; only its filled chunks
    # are reused. (Verifying a .part would wrongly delete a resumable file.)
    if os.path.isfile(args.out) and os.path.getsize(args.out) == total:
        if not args.sha256 or sha256_file(args.out) == args.sha256:
            print(f"[resume] already complete: {args.out}", flush=True)
            return
        print("[resume] existing final file has wrong sha; removing", flush=True)
        os.remove(args.out)

    part = args.out + ".part"
    missing = None
    present = 0
    if os.path.isfile(part) and os.path.getsize(part) == total:
        present, missing = filled_ranges(part, total, args.chunk)
        print(f"[resume] reusing {present/1048576:.1f} MB, {len(missing)} chunks to fetch",
              flush=True)
    if missing is None:
        with open(part, "wb") as f:
            f.truncate(total)
        missing = [(s, min(s + args.chunk - 1, total - 1)) for s in range(0, total, args.chunk)]

    done = present
    t0 = time.time()
    if missing:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.threads) as ex:
            futs = {ex.submit(get_chunk, args.url, s, e): (s, e) for s, e in missing}
            with open(part, "r+b") as f:
                for fut in concurrent.futures.as_completed(futs):
                    s, data = fut.result()
                    f.seek(s)
                    f.write(data)
                    done += len(data)
                    if done % (16 * 1024 * 1024) < args.chunk or done >= total:
                        el = max(time.time() - t0, 0.01)
                        print(f"[resume] {done/1048576:.1f}/{total/1048576:.1f} MB "
                              f"{done/1048576/el:.2f} MB/s (session)", flush=True)
    if args.sha256:
        got = sha256_file(part)
        if got.lower() != args.sha256.lower():
            # one clean retry: drop the part and fetch every chunk again
            if os.environ.get("RESUME_RETRY") == "1":
                sys.exit(f"sha256 mismatch after retry: got {got} expected {args.sha256}")
            print(f"[resume] sha256 mismatch ({got[:12]}); retrying from scratch", flush=True)
            os.remove(part)
            os.environ["RESUME_RETRY"] = "1"
            return main()
    os.replace(part, args.out)
    print(f"[resume] done {args.out} in {time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
