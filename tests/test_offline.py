import hashlib
import json
import runpy
from pathlib import Path

import pytest


def test_offline_bundle_resolves_dependencies_and_uses_relative_assets(tmp_path, monkeypatch):
    root = Path(__file__).resolve().parents[1]
    bundle = runpy.run_path(str(root / "scripts/offline.py"))["bundle"]
    monkeypatch.setitem(bundle.__globals__, "ROOT", tmp_path)
    source = tmp_path / "dist"
    (source / "js").mkdir(parents=True)
    (source / "build-info.json").write_text(json.dumps({"pyodide": "314.0.8", "plotly": "4.1.1"}))
    (source / "index.html").write_text(
        '<script src="https://cdn.plot.ly/plotly-4.1.1.min.js"></script>'
    )
    (source / "js/worker.mjs").write_text(
        'const runtimeURL = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";'
    )
    digest = hashlib.sha256(b"wheel").hexdigest()
    packages = {
        name: {
            "depends": ["numpy"] if name == "scipy" else [],
            "file_name": name + ".whl",
            "sha256": digest,
        }
        for name in ("numpy", "scipy")
    }
    calls = []

    def download(url, path, expected=None):
        calls.append((url, expected))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(
            json.dumps({"packages": packages}).encode()
            if path.name == "pyodide-lock.json"
            else b"wheel"
        )

    monkeypatch.setitem(bundle.__globals__, "download", download)
    bundle()
    offline = tmp_path / "offline-dist"
    assert "https://" not in (offline / "index.html").read_text()
    assert (
        'new URL("../vendor/pyodide/", import.meta.url).href'
        in (offline / "js/worker.mjs").read_text()
    )
    manifest = json.loads((offline / "vendor/manifest.json").read_text())
    assert len(manifest["assets"]) == 8
    assert len([entry for entry in calls if entry[1] == digest]) == 2
    assert json.loads((offline / "build-info.json").read_text())["offline"]
    assert "https://" in (source / "index.html").read_text()


def test_download_rejects_untrusted_wheel(tmp_path, monkeypatch):
    import io

    root = Path(__file__).resolve().parents[1]
    download = runpy.run_path(str(root / "scripts/offline.py"))["download"]
    monkeypatch.setitem(download.__globals__, "urlopen", lambda *a, **k: io.BytesIO(b"corrupt"))
    with pytest.raises(ValueError, match="Checksum"):
        download("https://example.invalid/wheel", tmp_path / "wheel", "0" * 64)
    assert not (tmp_path / "wheel").exists()
