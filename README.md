# CURFEW

**CURve Fitting Engine for the Web** — a scientific curve-fitting application
being developed for researchers, engineers, scientists, and students.

## Current status

Paste X/Y data or upload CSV, fit eleven model families or custom expressions,
explore curves, compare diagnostics, and export parameters and fitted values. All computation runs locally in the browser through Pyodide.

Run `just serve` inside the Nix development shell, then open
http://localhost:8000. Load the example, choose candidate models and select
**Run fit**. **Fit automatically** is on by default: selecting or adding a model
starts its fit in a background worker and updates the plot as it finishes.
Editing data, formulas or parameters triggers a short debounced refit. Up to two
fits run concurrently; inputs stay editable. Cancel one fit from its status row,
or use **Cancel all**. Completed curves remain visible. Turn automatic fitting
off to run only when requested. First load downloads the scientific runtime
and may take a minute.
The example is fitted automatically. Use CSV header names or zero-based indices
to select columns. Correct invalid rows before fitting. Review equations,
parameters and diagnostics; no model is automatically declared the winner.
Export each successful model as parameter CSV, result JSON or observation/fitted
CSV; use the plot toolbar's camera button for a PNG.

For a custom function, select **Custom**, enter an expression such as
`a * exp(-k*x) + c`, list the parameters (`a, k, c`) and initial values
(`2, 0.5, 1`). Add an optional function name, or leave it blank. Additional
candidates let you compare several expressions or polynomial degrees with
independent names and settings. Use `**` for powers, `log` for natural logarithms, and `x` as
the independent variable. See [custom function syntax](docs/fitting-methods.md#custom-functions).

Select **Uncertainty columns (1σ)** to choose no uncertainties, Y only,
or X and Y. For pasted tables, use columns `X Y σy` or `X Y σx σy` respectively.
For CSV files, choose uncertainty columns by index or header name. Standard
deviations must be finite and strictly positive. The plot displays error bars;
results show minimized χ², reduced χ² and degrees of freedom. With no supplied
uncertainties, unit σy is assumed and χ² equals SSR.

The workspace has four tabs:

- **Fit:** curve overlay, optional bands, model comparison and exports.
- **Diagnostics:** vertical/normalized residuals, X/Y corrections, parameter
  errors, correlations, starting-point outcomes, profile intervals and seeded
  parametric bootstrap.
- **Data:** raw input, column mapping, uncertainties, axis labels/units and an
  editable preview with invalid cells highlighted. Apply table edits before fitting.
- **Session:** save/reopen raw data, settings, formulas, bounds, results and
  software provenance. Imported results are historical until recomputed.

Advanced fit settings are collapsed by default. They provide initial values,
lower/upper bounds, fixed parameters and up to eight deterministic starting
points for each model instance. Huber and soft-L1 losses report their minimized
cost separately from raw χ²; bootstrap supplies noise-model-dependent intervals.
The Data tab also accepts positive-definite within-axis covariance matrices
(up to 500 observations).

Physical candidates include sigmoid transitions, Lorentzian peaks, exponential
decay, saturation and damped oscillation. Each has domain restrictions and
physical parameter bounds; see [model formulas and applications](docs/fitting-methods.md#physical-process-models).

**Suggest models** offers up to five candidates that pass held-out screening,
parameter-identification checks and a constant-baseline comparison. Review fold
variation and choose interleaved, blocked, forward or experimental-group
validation. A small shortlist is intentional when evidence is weak. At least
nine observations and six distinct X values are required.

No application URL is available yet: this checkout has no Git remote configured.
See [deployment instructions](docs/development.md#github-pages).

## Architecture and technology

The numerical engine is an independently testable Python package
using NumPy, SciPy, and Pandas. A lightweight HTML/CSS/JavaScript frontend
runs it locally through Pyodide and displays interactive plots using Plotly.js.
The application supports static hosting on GitHub Pages; experimental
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
| `just lint` | Run Python/frontend lint and formatting checks |
| `just format` | Format Python and frontend code |
| `just check` | Run lint/tests, parse metadata, and verify scientific imports |
| `nix flake check` | Validate the flake |
| `just build` | Assemble the static application in dist/ |
| `just serve` | Build and serve locally at localhost:8000 |
| `just build-offline` | Bundle pinned runtime and plotting assets in offline-dist/ |
| `just browser-check` | Run Chromium, Firefox and WebKit acceptance checks (x86-64 Linux) |
| `just calibrate` | Generate seeded interval-coverage experiments |

Run `just test` or `python -m pytest` from the repository root inside the Nix
shell. Pytest discovers tests under `tests/` and adds `src/` to its import path,
so source-tree tests require no package installation. Test failures, invocation
errors, and an empty test suite all produce a failing command. Current tests
verify data validation, model definitions, fitting recovery, diagnostics, the
JSON bridge, static assembly, and export formatting.

Pytest's path configuration applies only to tests. To use CURFEW from other
Python programs, build and install the package in your chosen Python environment.
Within the Nix shell, build a wheel with the provided packaging tools:

```sh
python -m build --wheel --no-isolation
```

The wheel is written to `dist/`. In a separate Python 3.12+ environment with
pip available, install it using `python -m pip install dist/curfew-0.3.0-py3-none-any.whl`.
This installs the declared scientific dependencies as needed. Outside Nix,
dependency versions are not locked.

See [architecture](docs/architecture.md), [development and deployment](docs/development.md),
and [fitting methods and limitations](docs/fitting-methods.md).

Fits support no uncertainties, Y uncertainties, or both X/Y uncertainties.
Local optimization may fail or find a local
minimum. R² alone is not a model-selection criterion. Runtime and plotting
assets require an initial internet connection for the normal build. An optional
`just build-offline` distribution runs without external requests after assembly;
serve `offline-dist/` over local HTTP. Licensing remains deferred.

## Repository layout

```text
.github/workflows/  CI and deployment workflows
docs/              Architecture, development, and fitting documentation
src/curfew/        Scientific Python package and data-input module
tests/             CPython tests
web/               Static frontend (css/, js/, assets/)
flake.nix          Development shell definition
flake.lock         Pinned Nix dependencies
.envrc             direnv activation
pyproject.toml     Python metadata and Ruff configuration
justfile           Development commands
```

## Data parsing and validation

The `curfew.data` module runs in ordinary Python and runs in the browser through
Pyodide. It uses Python's standard `csv` library and NumPy; no browser or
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
sample-size requirements are checked by the fitting engine.

`parse_table` accepts two columns by default, three with `uncertainties="y"`
(X,Y,σy), or four with `uncertainties="xy"` (X,Y,σx,σy). Tab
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
