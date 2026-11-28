"""Prepare a project-site-safe static distribution without downloading dependencies."""

import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build():
    destination = ROOT / "dist"
    if destination.exists():
        shutil.rmtree(destination)
    shutil.copytree(ROOT / "web", destination, ignore=shutil.ignore_patterns(".gitkeep"))
    shutil.copytree(
        ROOT / "src/curfew",
        destination / "python/curfew",
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".gitkeep"),
    )
    revision = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True
    )
    status = subprocess.run(
        ["git", "status", "--porcelain"], cwd=ROOT, capture_output=True, text=True
    )
    (destination / "build-info.json").write_text(
        json.dumps(
            {
                "source_commit": revision.stdout.strip() if revision.returncode == 0 else None,
                "source_dirty": bool(status.stdout.strip()) if status.returncode == 0 else None,
                "pyodide": "314.0.8",
                "plotly": "4.1.1",
            }
        )
    )
    (destination / ".nojekyll").touch()
    print(f"Static application: {destination}")


if __name__ == "__main__":
    build()
