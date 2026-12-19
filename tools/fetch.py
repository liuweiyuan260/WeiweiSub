"""Parallel ranged downloader with retry + sha256 verification.

Usage: python fetch.py <url> <out> [--sha256 HEX] [--threads 8] [--mirror-prefix PREFIX]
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


def get_chunk(url, start, end, tries=4):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": UA, "Range": f"bytes={start}-{end}"},
            )
            with urllib.request.urlopen(req, timeout=45) as r:
                data = r.read()
            if len(data) == end - start + 1:
                return start, data
            last = f"short read {len(data)} != {end - start + 1}"
        except Exception as e:  # noqa: BLE001
            last = f"{type(e).__name__}: {e}"
        time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"chunk {start}-{end} failed: {last}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("out")
    ap.add_argument("--sha256", default="")
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--chunk", type=int, default=512 * 1024)
    ap.add_argument("--mirror", default="", help="mirror prefix, e.g. https://gh-proxy.com/")
    args = ap.parse_args()

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    urls = [args.url]
    if args.mirror:
        urls.insert(0, args.mirror + args.url)
    total = 0
    chosen = None
    for u in urls:
        try:
            total, final = head(u)
            if total > 0:
                chosen = u
                print(f"[fetch] {final[:100]} ({total/1048576:.1f} MB)", flush=True)
                break
        except Exception as e:  # noqa: BLE001
            print(f"[fetch] head failed for {u[:80]}: {e}", flush=True)
    if not chosen:
        sys.exit("no usable url")

    if os.path.exists(args.out) and os.path.getsize(args.out) == total:
        if not args.sha256 or sha256_file(args.out) == args.sha256:
            print("[fetch] already complete")
            return

    chunks = [(s, min(s + args.chunk - 1, total - 1)) for s in range(0, total, args.chunk)]
    tmp = args.out + ".part"
    with open(tmp, "wb") as f:
        f.truncate(total)
    done = 0
    t0 = time.time()
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.threads) as ex:
        futs = {ex.submit(get_chunk, chosen, s, e): (s, e) for s, e in chunks}
        with open(tmp, "r+b") as f:
            for fut in concurrent.futures.as_completed(futs):
                s, data = fut.result()
                f.seek(s)
                f.write(data)
                done += len(data)
                if done % (16 * 1024 * 1024) < args.chunk or done == total:
                    el = max(time.time() - t0, 0.01)
                    print(f"[fetch] {done/1048576:.1f}/{total/1048576:.1f} MB {done/1048576/el:.2f} MB/s", flush=True)
    if args.sha256:
        got = sha256_file(tmp)
        if got.lower() != args.sha256.lower():
            sys.exit(f"sha256 mismatch: got {got} expected {args.sha256}")
    os.replace(tmp, args.out)
    print(f"[fetch] done {args.out} in {time.time()-t0:.1f}s", flush=True)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


if __name__ == "__main__":
    main()
