# Architecture

CURFEW is a static application. `web/` contains semantic HTML, CSS and native ES
modules. `src/curfew/` is independently importable Python. `scripts/build.py`
copies both into `dist/`, putting Python modules under `python/curfew/`.
No frontend bundler or server framework is required.

The main thread owns inputs, plotting, results and downloads. A bounded pool of
module workers loads pinned Pyodide 314.0.8 from jsDelivr and its NumPy/SciPy packages, fetches
our Python files with relative URLs, and installs them into an in-memory
filesystem. Requests are JSON containing decoded data, header/column settings,
uncertainty mode/column settings, model names, polynomial degree and an optional
custom expression specification, independent candidate IDs/options, optional
custom display names, robust loss settings and covariance inputs. An optional `action: "suggest"` request runs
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

Inputs remain editable during fitting. Automatic fitting is enabled by default:
selection/addition schedules a candidate immediately; text, data and parameter
edits debounce for 350 ms. Turning it off restores explicit Run fit operation.
The pool uses up to two Web Workers (one on a reported single-core device),
loading an independent Python runtime in each. Requests queue once the pool is
full. Each candidate is a separate fit request; preview, screening and advanced
inference also use the same bounded pool. NumPy/SciPy stay inside the workers.

`fit-jobs.mjs` reconciles stable candidate IDs and request keys. Adding or editing
one candidate preserves unrelated completed/running fits. Completed results
update the plot independently, retaining selection order. A changed data/noise
specification invalidates every affected candidate immediately. Removed and
superseded jobs are cancelled, and identity checks discard late responses.
Plotly updates are serialized and checked against the current render revision.
Inputs with unapplied table edits or invalid parameter settings cannot launch
fits. Presentation changes redraw without refitting.

Each pending/running fit has a Cancel button; Cancel all also stops scheduled
work and advanced analysis. Cancelling a running request terminates only its
worker; queued cancellation removes the request without starting it. Finished
curves and the in-memory cache survive. Cancelled candidates stay stopped until
they are edited, deselected/reselected, automatic mode is re-enabled, or Run fit
is pressed. Missing worker slots are initialized on demand. Startup failures expose retry instead of an
unbounded automatic retry loop.

Progress covers fits, screening, profiles and bootstrap. A pool-level in-memory
cache reuses unchanged individual fits across workers, bounded by 16 entries
and an approximate 8 MB budget. Candidate settings are isolated before keying;
analysis controls and unrelated candidate settings cannot invalidate a fit.
No stochastic analysis is cached. Reloading clears the cache. The UI remains
responsive to input, tab changes and cancellation during Python computation.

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


The analysis area uses accessible keyboard-operated Fit, Diagnostics, Data and
Session tabs. Residual plots render on demand; optional bands and advanced
parameter controls are not added to the default plot. Data preview is a
separate Python action that returns raw strings plus per-cell validation errors.
Edits serialize as CSV only when applied. Original source text is retained
until then; unapplied edits block fitting/saving. Validation errors never discard
observations. Axis labels and units are presentation metadata.

`inference.py` computes local conditional covariance/correlations and pointwise
bands; `diagnostics.py` supplies the residual components for each noise model.
Configured models optimize only free parameters. Multistart fits reuse the same
SciPy solver with deterministic seeds and retain per-start outcomes.

Session files are versioned local JSON snapshots, validated before UI mutation.
Saved results carry Python/NumPy/SciPy/CURFEW versions and build provenance.
Imported results are historical and may be recomputed; no saved executable code
is evaluated beyond the normal restricted custom expression interpreter.
Build provenance comes from Git HEAD, a dirty-worktree flag and pinned runtime/library versions.

`advanced.py` implements conditional parameter profiles and parametric bootstrap
using the same estimator configuration as the original fit. Analysis requests
report progress, return serializable samples/curves, and attach to candidate IDs
in the session. `noise.py` centralizes Cholesky whitening across fitting,
diagnostics, inference, resampling and validation. `calibration.py` runs seeded
coverage experiments outside the interactive UI. Custom names are display
metadata (`CustomModel.display_name`); the internal family key remains `custom`
so numerical behavior and stable candidate IDs are independent of labels.
Browser CI uses Nix-pinned Chromium with the real CDN runtime, plus Playwright
Chromium/Firefox/WebKit against the offline distribution with remote requests
blocked. `scripts/offline.py` bundles versioned runtime/core files and the
NumPy/SciPy dependency closure, verifies wheel hashes, rewrites only runtime
and Plotly URLs in the separate output, and records an asset manifest.
