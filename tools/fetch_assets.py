"""Download carruler.com car images (side, front, rear) for offline use in Carfitin."""
import concurrent.futures
import os
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIST = os.path.join(ROOT, "_research", "image-paths.txt")
DEST = os.path.join(ROOT, "assets", "cars")
BASE = "https://carruler.com"

with open(LIST, encoding="utf-8") as fh:
    paths = [p.strip() for p in fh if p.strip()]

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Carfitin/3.0"}


def fetch(src):
    rel = src.replace("/img/cars/", "", 1)
    out = os.path.join(DEST, *rel.split("/"))
    if os.path.exists(out) and os.path.getsize(out) > 1000:
        return "skip", src
    os.makedirs(os.path.dirname(out), exist_ok=True)
    try:
        req = urllib.request.Request(BASE + src, headers=UA)
        with urllib.request.urlopen(req, timeout=25) as r:
            data = r.read()
        if len(data) < 1000:
            return "empty", src
        with open(out, "wb") as f:
            f.write(data)
        return "ok", src
    except Exception as exc:
        return "fail:%s" % exc, src


if __name__ == "__main__":
    results = {"ok": 0, "skip": 0, "empty": 0, "fail": 0}
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        for status, src in pool.map(fetch, paths):
            key = status.split(":")[0]
            results[key] = results.get(key, 0) + 1
            if key.startswith("fail") or key == "empty":
                print(status, src, flush=True)
    print("RESULT", results, flush=True)
    total = sum(
        os.path.getsize(os.path.join(dp, f))
        for dp, _, fs in os.walk(DEST)
        for f in fs
    )
    print("TOTAL BYTES", total, flush=True)
