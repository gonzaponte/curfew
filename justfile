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

# Run tests; milestone 1 has no tests yet.
test:
    #!/usr/bin/env bash
    set -euo pipefail
    status=0
    python -m pytest || status=$?
    if [ "$status" -eq 5 ]; then
        echo "No tests collected: testing infrastructure arrives in milestone 2."
    else
        exit "$status"
    fi

# Check the foundation, metadata, and scientific Python environment.
check: lint test
    python -c 'import pathlib, tomllib; import numpy, scipy, pandas; metadata = tomllib.loads(pathlib.Path("pyproject.toml").read_text()); assert metadata["project"]["name"] == "curfew"; print("Project metadata and scientific Python imports OK")'
