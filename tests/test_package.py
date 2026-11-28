"""Smoke tests for the Python package."""

from importlib import import_module


def test_package_is_importable():
    package = import_module("curfew")

    # A regular package must resolve to a file, rather than an empty namespace.
    assert package.__file__ is not None


def test_reported_version_matches_package_metadata():
    import tomllib
    from pathlib import Path

    import curfew

    metadata = tomllib.loads((Path(__file__).resolve().parents[1] / "pyproject.toml").read_text())
    assert curfew.__version__ == metadata["project"]["version"]
