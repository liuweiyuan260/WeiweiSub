"""Robust resumable parallel downloader for the WeiweiSub toolchain bootstrap.

Why this exists: on this network, direct GitHub / ziglang.org / pythonhosted.org
downloads are throttled to ~10-40 KB/s and connections drop mid-transfer.
Chinese mirrors (Tencent/Aliyun/Huawei PyPI) serve the same files faster, and
many parallel ranged connections aggregate throughput. This helper retries each
chunk from the exact byte where the previous attempt stopped and rotates
through mirror URLs.

Usage:
  python tools/dl_robust.py <out> <url> [<url> ...] [--sha256 HEX] [--threads 16] [--chunk 524288]
  python tools/dl_robust.py <out> <url> --single     # plain GET (small files / no Range support)

Exit code 0 on success, 1 on failure.
"""
import argparse
import concurrent.futures
import hashlib
import os
import ssl
import sys
import time
import urllib.request

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131 Safari/537.36"
)
CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


def probe(url):
    """Return (total_bytes, supports_range). Tries HEAD, then a 1-byte GET."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA}, method="HEAD")
        with urllib.request.urlopen(req, timeout=20, context=CTX) as r:
            n = int(r.headers.get("Content-Length", "0"))
            if n > 0:
                return n, True
    except Exception:
        pass
    try:
        req = urllib.request.Request(url, headers={**UA, "Range": "bytes=0-0"})
        with urllib.request.urlopen(req, timeout=20, context=CTX) as r:
            cr = r.headers.get("Content-Range", "")
            if "/" in cr:
                return int(cr.rsplit("/", 1)[1]), True
            n = int(r.headers.get("Content-Length", "0"))
            if n > 0:
                return n, False
    except Exception:
        pass
    return 0, False


def download_chunk(urls, start, end, buf, tries=30):
    """Fetch bytes [start, end] into buf, resuming at the first missing byte."""
    pos = start
    attempt = 0
    while pos <= end:
        u = urls[attempt % len(urls)]
        try:
            req = urllib.request.Request(
                u, headers={**UA, "Range": f"bytes={pos}-{end}"}
            )
            with urllib.request.urlopen(req, timeout=25, context=CTX) as r:
                while pos <= end:
                    b = r.read(min(65536, end - pos + 1))
                    if not b:
                        break
                    buf[pos - start : pos - start + len(b)] = b
                    pos += len(b)
            if pos <= end:
                raise RuntimeError(f"short read, at {pos}/{end}")
            return
        except Exception as e:  # noqa: BLE001
            attempt += 1
            if attempt >= tries:
                raise RuntimeError(
                    f"chunk {start}-{end} failed at {pos}: {type(e).__name__}: {e}"
                )
            time.sleep(min(0.4 * attempt, 3.0))


def single_get(url, out):
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    req = urllib.request.Request(url, headers=UA)
    tmp = out + ".part"
    with urllib.request.urlopen(req, timeout=90, context=CTX) as r, open(tmp, "wb") as f:
        while True:
            b = r.read(65536)
            if not b:
                break
            f.write(b)
    os.replace(tmp, out)
    print(f"[dl] single GET -> {out} ({os.path.getsize(out)} bytes)", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("urls", nargs="+")
    ap.add_argument("--sha256", default="")
    ap.add_argument("--threads", type=int, default=16)
    ap.add_argument("--chunk", type=int, default=524288)
    ap.add_argument("--single", action="store_true", help="plain GET, no ranges")
    args = ap.parse_args()

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    if os.path.exists(args.out) and os.path.getsize(args.out) > 0:
        if not args.sha256 or sha256_file(args.out) == args.sha256:
            print(f"[dl] already complete: {args.out}", flush=True)
            return
    if args.single:
        last = None
        for u in args.urls:
            try:
                single_get(u, args.out)
                if args.sha256 and sha256_file(args.out).lower() != args.sha256.lower():
                    print("[dl] sha256 mismatch, trying next url", flush=True)
                    os.remove(args.out)
                    continue
                return
            except Exception as e:  # noqa: BLE001
                last = e
                print(f"[dl] GET failed {u[:90]}: {type(e).__name__}: {e}", flush=True)
        sys.exit(f"all urls failed: {last}")

    total = 0
    urls = []
    for u in args.urls:
        n, ranged = probe(u)
        if n > 0:
            urls.append(u)
            total = n
            print(f"[dl] {u[:95]} -> {n} bytes (range={ranged})", flush=True)
            if ranged:
                break
            # Server without Range support: only usable as single stream.
            print("[dl] server ignores Range; falling back to single GET", flush=True)
            return single_get(u, args.out)
    if not urls:
        sys.exit("no usable url")
    if args.sha256 and os.path.exists(args.out) and sha256_file(args.out) == args.sha256:
        print(f"[dl] already complete: {args.out}", flush=True)
        return

    tmp = args.out + ".part"
    with open(tmp, "wb") as f:
        f.truncate(total)

    chunks = [(s, min(s + args.chunk - 1, total - 1)) for s in range(0, total, args.chunk)]
    print(f"[dl] {len(chunks)} chunks, {args.threads} threads, {total/1048576:.1f} MB", flush=True)
    t0 = time.time()
    done = 0
    last_report = 0.0
    with open(tmp, "r+b") as f:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.threads) as ex:
            futs = {}
            for s, e in chunks:
                buf = bytearray(e - s + 1)
                futs[ex.submit(download_chunk, urls, s, e, buf)] = (s, e, buf)
            for fut in concurrent.futures.as_completed(futs):
                s, e, buf = futs[fut]
                fut.result()
                f.seek(s)
                f.write(buf)
                done += len(buf)
                now = time.time()
                if now - last_report > 8 or done == total:
                    last_report = now
                    el = max(now - t0, 0.01)
                    print(
                        f"[dl] {done/1048576:.1f}/{total/1048576:.1f} MB "
                        f"{done/1048576/el:.2f} MB/s",
                        flush=True,
                    )
    if args.sha256:
        got = sha256_file(tmp)
        if got.lower() != args.sha256.lower():
            sys.exit(f"sha256 mismatch: got {got} expected {args.sha256}")
    os.replace(tmp, args.out)
    print(f"[dl] done {args.out} in {time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
