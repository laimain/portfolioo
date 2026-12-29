"""Import the already published v49 static site, with an immutable SHA-256 manifest."""
import hashlib
import json
import pathlib
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

origin = "https://lev-andreev-agr-marco-polo-pilot.stoutflame256.chatgpt.site/"
root = pathlib.Path("dist")
manifest = json.loads(pathlib.Path("source-manifest-v49.json").read_text())

def verify(path, expected):
    return path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == expected

def import_asset(item):
    rel, expected = item
    path = root / rel
    if verify(path, expected):
        return
    if path.suffix == ".html":
        raise RuntimeError(f"Original HTML missing or changed: {rel}")
    path.parent.mkdir(parents=True, exist_ok=True)
    url = origin + urllib.parse.quote(rel)
    req = urllib.request.Request(url, headers={"Accept-Encoding": "identity", "User-Agent":"Portfolio migration"})
    for n in range(3):
        try:
            with urllib.request.urlopen(req, timeout=90) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != expected:
                raise RuntimeError("hash mismatch")
            path.write_bytes(data)
            print(f"Verified {rel}", flush=True)
            return
        except Exception as e:
            if n == 2:
                raise RuntimeError(f"Failed {rel}: {e}") from e
            time.sleep(2 ** n)

with ThreadPoolExecutor(max_workers=8) as pool:
    list(pool.map(import_asset, manifest.items()))
assert all(verify(root / rel, expected) for rel, expected in manifest.items())
print(f"Verified {len(manifest)} source files")
