"""Smoke tests for the Python package."""

from importlib import import_module


def test_package_is_importable():
    package = import_module("curfew")

    # A regular package must resolve to a file, rather than an empty namespace.
    assert package.__file__ is not None
