# CURFEW

**CURve Fitting Engine for the Web** — a scientific curve-fitting application
being developed for researchers, engineers, scientists, and students.

## Current status

Milestones 1–3 establish the reproducible development environment, an importable
Python package, and tested X/Y data parsing and validation. There is no fitting
engine, web interface, or deployed application yet.

Planned capabilities include pasting or uploading X/Y data, interactive plots,
SciPy-based model fitting, fit diagnostics, model comparison, and exports.
Numerical correctness and a clear scientific workflow take priority over feature
quantity.

Screenshot: to be added when the web interface is implemented.

## Architecture and technology

The planned numerical engine will be an independently testable Python package
using NumPy, SciPy, and Pandas. A lightweight HTML/CSS/JavaScript frontend will
run it locally through Pyodide and display interactive plots using Plotly.js.
The application is intended for static hosting on GitHub Pages; experimental
data will be processed in the browser without a backend server.

The development environment uses Nix, direnv, Python 3.12, Pytest, Ruff, Node.js,
and just. `flake.lock` pins nixpkgs and therefore the development toolchain and
scientific packages. Python metadata lists dependencies for future ordinary
CPython installation; it is not a separate locked environment.

## Development setup

Install Git, Nix with flakes and the `nix-command` feature enabled, and direnv.
For a Nix installation that does not already enable these features, add this to
`~/.config/nix/nix.conf`:

```ini
experimental-features = nix-command flakes
```

Enable direnv in your shell configuration. For zsh, add the following to
`~/.zshrc` and open a new shell:

```sh
eval "$(direnv hook zsh)"
```

For bash, use `eval "$(direnv hook bash)"` in `~/.bashrc` instead.

From the repository directory, activate the environment:

```sh
direnv allow
just
just check
```

direnv loads the flake automatically on subsequent visits. Initial activation
requires network access and may download or build substantial scientific
dependencies when prebuilt packages are unavailable.
Alternatively, without direnv:

```sh
nix develop
just check
```

Supported development systems are x86-64 and ARM64 Linux and macOS. Validation
for this milestone is performed on the local host; other systems are declared
but are not cross-platform test guarantees.

## Commands and validation

| Command | Purpose |
| --- | --- |
| `just` | List available commands |
| `just test` | Run the CPython test suite with Pytest |
| `just lint` | Run Ruff lint and formatting checks |
| `just format` | Format Python code |
| `just check` | Run lint/tests, parse metadata, and verify scientific imports |
| `nix flake check` | Validate the flake |

Run `just test` or `python -m pytest` from the repository root inside the Nix
shell. Pytest discovers tests under `tests/` and adds `src/` to its import path,
so source-tree tests require no package installation. Test failures, invocation
errors, and an empty test suite all produce a failing command. Current tests
verify package importability and data validation; fitting tests arrive with the
fitting engine.

Pytest's path configuration applies only to tests. To use CURFEW from other
Python programs, build and install the package in your chosen Python environment.
Within the Nix shell, build a wheel with the provided packaging tools:

```sh
python -m build --wheel --no-isolation
```

The wheel is written to `dist/`. In a separate Python 3.12+ environment with
pip available, install it using `python -m pip install dist/curfew-0.1.0-py3-none-any.whl`.
This installs the declared scientific dependencies as needed. Outside Nix,
dependency versions are not locked.

Build and serve commands will be added when the static application exists.
There is currently nothing to preview, build, or deploy. Later milestones will
add GitHub Actions for tests and GitHub Pages deployment from `main`, using
relative asset paths for project-site URLs.

## Repository layout

```text
.github/workflows/  Future CI and deployment workflows
docs/              Future architecture, development, and fitting documentation
src/curfew/        Scientific Python package and data-input module
tests/             CPython tests
web/               Future static frontend (css/, js/, assets/)
flake.nix          Development shell definition
flake.lock         Pinned Nix dependencies
.envrc             direnv activation
pyproject.toml     Python metadata and Ruff configuration
justfile           Development commands
```

## Data parsing and validation

The `curfew.data` module runs in ordinary Python and is intended for later use
in Pyodide. It uses Python's standard `csv` library and NumPy; no browser or
file-system APIs are required. Both parsers accept decoded text, not file paths.

```python
from curfew.data import Dataset, DataValidationError, parse_csv, parse_table

observations = parse_table("X\tY\n1\t2.5\n2\t4.1", has_header=True)
observations = parse_csv(
    'sample,time,response\nA,1,2.5\n"B, repeated",2,4.1',
    has_header=True,
    x_column="time",
    y_column="response",
)
observations = Dataset([1, 2], [2.5, 4.1])
```

`Dataset` makes independent, read-only one-dimensional float64 arrays, `x` and
`y`, with equal lengths and at least one observation. Order and duplicate X
values are preserved. Negative values are allowed. Model-specific domain and
sample-size requirements will be checked by the fitting engine.

`parse_table` accepts exactly two tab- or whitespace-separated columns. Tab
separators preserve empty cells. `parse_csv` accepts comma-separated records
with standard CSV quoting, including quoted multiline fields. Additional CSV
columns may contain arbitrary text, but all records must have the same width.
Column selectors default to zero-based indices 0 and 1. With `has_header=True`,
selectors may also be unique, case-sensitive header names; surrounding
whitespace is trimmed. X and Y must select different columns.

Headers are explicit (`has_header=False` by default), never guessed. Both
parsers ignore completely blank lines, trim cell whitespace, and accept a
leading UTF-8 BOM and common line endings. Quoted empty CSV fields remain
missing values. Use decimal points; scientific notation is supported. Decimal
commas, alternate CSV delimiters, and automatic delimiter detection are not
supported. Quoted fields are supported only by `parse_csv`.

Missing selected values, nonnumeric values, `NaN`, infinity, and malformed rows
raise `DataValidationError`, a `ValueError` subclass. The first error rejects the
entire dataset; observations are never silently discarded. Observation errors
identify the source line and column (one-based); multiline CSV records are
reported at their first physical line. Unselected columns are not checked for
numeric content. Catch `DataValidationError` to present an import error to users.

Licensing is deferred. No license is granted by this repository at this stage.
