import re
from pathlib import Path


def test_static_controls_referenced_by_app_exist():
    root = Path(__file__).resolve().parents[1]
    html = (root / "web/index.html").read_text()
    identifiers = set(re.findall(r'\bid="([^"]+)"', html))
    for name in ["app", "diagnostics"]:
        script = (root / f"web/js/{name}.mjs").read_text()
        referenced = set(re.findall(r'\$\("([^"]+)"\)|getElementById\("([^"]+)"\)', script))
        missing = {a or b for a, b in referenced} - identifiers
        assert not missing, (name, missing)
