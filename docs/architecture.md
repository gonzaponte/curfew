# Architecture

CURFEW is a static application. `web/` contains semantic HTML, CSS and native ES
modules. `src/curfew/` is independently importable Python. `scripts/build.py`
copies both into `dist/`, putting Python modules under `python/curfew/`.
No frontend bundler or server framework is required.

The main thread owns inputs, plotting, results and downloads. A module worker
loads pinned Pyodide 314.0.8 from jsDelivr and its NumPy/SciPy packages, fetches
our Python files with relative URLs, and installs them into an in-memory
filesystem. Requests are JSON containing decoded data, header/column settings,
uncertainty mode/column settings, model names, polynomial degree and an optional
custom expression specification. An optional `action: "suggest"` request runs
`suggestions.suggest_models()` and returns advisory candidates with held-out
scores and skipped-model explanations; it does not change the manual selection.
`bridge.run()` parses/validates the data,
fits each requested model independently, computes diagnostics and generates
300 curve samples. JSON responses contain observations, model equations,
parameters, diagnostics, χ²/degrees of freedom, uncertainty arrays, latent X
coordinates, warnings, curve samples and per-model errors.
Non-finite results cannot be serialized. Custom formulas use a restricted AST
interpreter in `custom.py`; the worker loads this module with the rest of the
engine. No numerical fitting or metrics are
implemented in JavaScript; exported residuals are computed by the Python engine.

Input is disabled during fitting. Cancel terminates the worker and starts a
fresh runtime. Input changes clear results/exports and plots to avoid stale
scientific conclusions. Failed models remain visible alongside successful fits.
Fatal initialization errors permit retry. The worker keeps computation off the
UI thread; nonlinear evaluation counts are bounded.

Plotly.js 4.1.1 loads from its CDN. Its modebar provides zoom, pan, hover and PNG
export. Downloads are created as local Blob URLs. Dataset text is never sent to
an application server. Initial runtime, package and plotting downloads require
network access and disclose normal connection metadata to CDN operators. No
analytics, remote dataset storage or persistence is included. Reloading clears data.

GitHub Actions runs the locked Nix checks and assembles the static distribution.
The deployment workflow uploads `dist/` as a Pages artifact and deploys only
from `main` (or manual dispatch). Relative URLs work at `/repository-name/`.
GitHub Pages serves files only; Python executes entirely in the browser.

References: [Pyodide worker documentation](https://pyodide.org/en/stable/usage/webworker.html)
and [Plotly setup](https://plotly.com/javascript/getting-started/).
