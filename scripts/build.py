"""Prepare a project-site-safe static distribution without downloading dependencies."""

import shutil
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
    (destination / ".nojekyll").touch()
    print(f"Static application: {destination}")


if __name__ == "__main__":
    build()
