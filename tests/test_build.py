import runpy
from pathlib import Path


def test_distribution_is_self_contained_and_rebuilds(monkeypatch, tmp_path):
    root = Path(__file__).resolve().parents[1]
    namespace = runpy.run_path(str(root / "scripts/build.py"))
    build = namespace["build"]
    monkeypatch.setitem(build.__globals__, "ROOT", tmp_path)
    (tmp_path / "web/js").mkdir(parents=True)
    (tmp_path / "web/index.html").write_text('<link href="./css/app.css">')
    (tmp_path / "src/curfew").mkdir(parents=True)
    (tmp_path / "src/curfew/data.py").write_text("# scientific engine")
    build()
    (tmp_path / "dist/stale").touch()
    build()
    assert not (tmp_path / "dist/stale").exists()
    assert (tmp_path / "dist/python/curfew/data.py").read_text() == "# scientific engine"
    assert (tmp_path / "dist/.nojekyll").exists()
