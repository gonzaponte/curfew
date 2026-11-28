# List available commands.
default:
    @just --list

# Run Python lint and formatting checks.
lint:
    ruff check .
    ruff format --check .
    prettier --check web scripts/*.mjs tests/*.mjs .github/workflows/*.yml
    node --check web/js/app.mjs
    node --check web/js/worker.mjs
    node --check web/js/plot.mjs
    node --check web/js/results.mjs
    node --check web/js/suggestions.mjs

# Format Python sources.
format:
    ruff format .
    prettier --write web scripts/*.mjs tests/*.mjs .github/workflows/*.yml

# Run the CPython test suite.
test:
    python -m pytest
    node --test tests/*.test.mjs

# Check the foundation, metadata, and scientific Python environment.
check: lint test
    python -c 'import pathlib, tomllib; import numpy, scipy, pandas; metadata = tomllib.loads(pathlib.Path("pyproject.toml").read_text()); assert metadata["project"]["name"] == "curfew"; print("Project metadata and scientific Python imports OK")'

# Prepare the static application for deployment.
build:
    python scripts/build.py

# Serve the static application at http://localhost:8000.
serve: build
    python -m http.server 8000 --bind 127.0.0.1 --directory dist
