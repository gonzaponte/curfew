"""Bundle the pinned runtime and scientific wheels using only the standard library."""

import hashlib
import json
import shutil
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def download(url, path, expected=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and (
        expected is None or hashlib.sha256(path.read_bytes()).hexdigest() == expected
    ):
        return
    for attempt in range(3):
        try:
            with urlopen(url, timeout=120) as response:
                content = response.read()
            if expected and hashlib.sha256(content).hexdigest() != expected:
                raise ValueError(f"Checksum mismatch: {url}")
            temporary = path.with_suffix(path.suffix + ".part")
            temporary.write_bytes(content)
            temporary.replace(path)
            return
        except OSError:
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def bundle():
    source = ROOT / "dist"
    info = json.loads((source / "build-info.json").read_text())
    pyodide, plotly = info["pyodide"], info["plotly"]
    base = f"https://cdn.jsdelivr.net/pyodide/v{pyodide}/full/"
    cache = ROOT / ".cache/offline" / pyodide
    manifest = []

    def asset(url, relative, digest=None):
        cached = cache / relative
        download(url, cached, digest)
        manifest.append(
            {
                "file": "vendor/" + relative,
                "url": url,
                "sha256": hashlib.sha256(cached.read_bytes()).hexdigest(),
            }
        )

    asset(base + "pyodide-lock.json", "pyodide/pyodide-lock.json")
    lock = json.loads((cache / "pyodide/pyodide-lock.json").read_text())
    packages = lock["packages"]
    needed = set()

    def require(name):
        if name in needed:
            return
        needed.add(name)
        for dependency in packages[name]["depends"]:
            require(dependency)

    for name in ("numpy", "scipy"):
        require(name)
    for name in sorted(needed):
        package = packages[name]
        filename = package["file_name"]
        if Path(filename).name != filename:
            raise ValueError("Invalid runtime package filename")
        asset(base + filename, "pyodide/" + filename, package["sha256"])
    for filename in ("pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip"):
        asset(base + filename, "pyodide/" + filename)
    asset(f"https://cdn.plot.ly/plotly-{plotly}.min.js", "plotly.min.js")
    destination = ROOT / "offline-dist"
    if destination.exists():
        shutil.rmtree(destination)
    shutil.copytree(source, destination)
    (destination / "vendor").mkdir()
    for entry in manifest:
        target = destination / entry["file"]
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(cache / entry["file"].removeprefix("vendor/"), target)
    worker = destination / "js/worker.mjs"
    text = worker.read_text()
    original = f'"{base}"'
    if original not in text:
        raise ValueError("Worker runtime version does not match build metadata")
    worker.write_text(text.replace(original, 'new URL("../vendor/pyodide/", import.meta.url).href'))
    page = destination / "index.html"
    page.write_text(
        page.read_text().replace(
            f"https://cdn.plot.ly/plotly-{plotly}.min.js", "./vendor/plotly.min.js"
        )
    )
    info["offline"] = True
    (destination / "build-info.json").write_text(json.dumps(info))
    (destination / "vendor/manifest.json").write_text(json.dumps({"assets": manifest}, indent=2))
    print(f"Offline application: {destination} (serve over local HTTP, not file://)")


if __name__ == "__main__":
    bundle()
