# CURFEW

**CURve Fitting Engine for the Web** — a scientific curve-fitting application
being developed for researchers, engineers, scientists, and students.

## Current status

Milestone 1 establishes the repository and reproducible development environment.
There is no fitting engine, importable Python package, web interface, or deployed
application yet. Package code and testing infrastructure begin in milestone 2.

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
| `just test` | Run Pytest; explicitly report the expected absence of tests in milestone 1 |
| `just lint` | Run Ruff lint and formatting checks |
| `just format` | Format Python code |
| `just check` | Run lint/tests, parse metadata, and verify scientific imports |
| `nix flake check` | Validate the flake |

No Python source or tests exist yet, so Ruff may report that no Python files
were found. The test recipe tolerates only Pytest's no-tests exit code (5);
all actual test failures propagate. This milestone verifies environment setup,
not numerical behavior.

Build and serve commands will be added when the static application exists.
There is currently nothing to preview, build, or deploy. Later milestones will
add GitHub Actions for tests and GitHub Pages deployment from `main`, using
relative asset paths for project-site URLs.

## Repository layout

```text
.github/workflows/  Future CI and deployment workflows
docs/              Future architecture, development, and fitting documentation
src/curfew/        Future scientific Python package
tests/             Future Python tests
web/               Future static frontend (css/, js/, assets/)
flake.nix          Development shell definition
flake.lock         Pinned Nix dependencies
.envrc             direnv activation
pyproject.toml     Python metadata and Ruff configuration
justfile           Development commands
```

Licensing is deferred. No license is granted by this repository at this stage.
