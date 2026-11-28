# List available commands.
default:
    @just --list

# Run Python lint and formatting checks.
lint:
    ruff check .
    ruff format --check .

# Format Python sources.
format:
    ruff format .

# Run the CPython test suite.
test:
    python -m pytest

# Check the foundation, metadata, and scientific Python environment.
check: lint test
    python -c 'import pathlib, tomllib; import numpy, scipy, pandas; metadata = tomllib.loads(pathlib.Path("pyproject.toml").read_text()); assert metadata["project"]["name"] == "curfew"; print("Project metadata and scientific Python imports OK")'
