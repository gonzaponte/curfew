# Development

Install Nix with flakes and nix-command enabled, Git and direnv. Add
`eval "$(direnv hook zsh)"` to `~/.zshrc` (or the bash equivalent to `~/.bashrc`).
Enter the repository and run `direnv allow`. Alternatively run `nix develop`.
The first shell may download or compile substantial scientific dependencies.
The committed flake.lock pins the development environment; avoid unreviewed updates.

Use `just` to list commands, `just test` for Python and JavaScript tests,
`just lint` for Ruff, JavaScript syntax and Prettier checks, `just format` for Python/frontend formatting,
`just check` for all checks, `just build` to replace dist/ with the static site,
and `just serve` to build and preview at http://localhost:8000. Stop with Ctrl-C.
Do not open index.html as a file URL; workers and fetch require HTTP(S).

Pytest config adds src/ to the test path. For ordinary Python use, build a wheel
with `python -m build --wheel --no-isolation` and install it into a separate
Python 3.12+ environment. `just build` replaces dist/, including wheels stored there.

## Browser and numerical checks

Python regression cases cover analytic weighted covariance and Deming fits,
local X/Y covariance, bounds and fixed parameters, narrow peaks, ill-conditioned
designs, nearly redundant parameters and extreme uncertainty ratios. Node tests
cover CSV serialization, session validation/checksums, concurrent worker limits,
queued/running cancellation, cache reuse, candidate isolation and stale-result
races. Fake worker tests deliberately deliver replies after termination and
cancel after completion has been queued to verify neither can publish stale fits.

Browser checks run automatically on pushes, pull requests, manual dispatch and
daily at 04:23 UTC. CI builds Chromium from the committed nixpkgs revision.
The browser is optional locally and does not inflate the default development
shell. On x86-64 Linux, use exactly the CI browser:

```sh
nix build .#browser
just build
CHROME_BIN="$PWD/result/bin/chromium" node scripts/browser-check.mjs
```

An existing Chromium executable can also be supplied through CHROME_BIN. The
script uses Node 24's DevTools/WebSocket support and starts/stops its own HTTP
server and temporary browser profile. It tests the project URL subpath, actual
Pyodide/SciPy, uncertainty fits, suggestions, exports, tabbed diagnostics,
bands, editable invalid cells, bounds/fixed parameters, session roundtrips,
rejected session imports and mobile overflow. Ports 18883 and 19229 must be free.
Network access is needed for pinned CDN assets. CI validates those assets daily;
a CDN outage can fail browser CI independently of offline unit checks.

A second acceptance suite covers Chromium, Firefox and WebKit with real
Pyodide/SciPy, independent candidate instances, correlated errors, profiles,
bootstrap, robust loss, caching, saved analyses, automatic selection/addition,
debounced custom edits, manual mode and individual/global cancellation. On x86-64 Linux:

```sh
just build-offline
OFFLINE=1 nix run .#browser-check
```

Pass `-- firefox` (or `chromium`/`webkit`) to run one engine. The launcher supplies
the pinned Playwright runner/browsers and Mesa software rendering. It uses port
18884 and writes screenshots to `.cache/screenshots/`. CI runs each engine and
uploads screenshots; all external browser requests are blocked in these tests.
WebKit coverage is not a claim to have tested Apple's Safari binary.

## Offline distribution

`just build-offline` first builds the normal site, then creates `offline-dist/`
with the same pinned Pyodide, NumPy, SciPy and Plotly versions. Assembly needs an
internet connection and caches assets in `.cache/offline/`. Scientific wheels
are checked against the pinned runtime lockfile SHA-256 hashes; the output
`vendor/manifest.json` records every source URL and file hash. Runtime/core
assets use versioned HTTPS sources; their recorded hashes are provenance, not
independent signatures. Third-party assets retain their upstream licensing.

Serve the directory with `python -m http.server 8000 --directory offline-dist`.
After assembly, all application requests stay on that HTTP origin; no external
connection is needed. This is a separate static distribution, not a service
worker installation. Normal `dist/` builds keep CDN loading. Clearing
`.cache/offline/` forces a fresh asset download.

`just calibrate` produces `.cache/calibration.json` with seeded coverage
experiments for known/estimated Y noise, both-axis noise, correlated errors,
boundaries, weak identification and model selection. Reports include withheld
intervals and binomial uncertainty. The daily/manual calibration CI job uploads
the report; finite simulation coverage is not a universal calibration guarantee.

## Session reproducibility

Session JSON uses format `curfew-session`, schema version 1. It contains the raw
input and parsing choices, custom expression/parameter order, model selections,
initial/bound/fixed/loss options, starts, independent candidate instances, optional
custom names, covariance matrices, validation groups, units, band selection,
saved results/analyses and runtime versions. The automatic-fit preference is
optional for older sessions. Restoring a session never launches fits implicitly;
results remain historical until explicitly recomputed or an input changes.
Sessions saved while jobs are unfinished retain only completed results and mark
the result payload `partial: true`; pending tasks are not resumed on import. A SHA-256 checksum detects changed settings;
it is not an authenticity signature or a scientific verification of results.
Files are validated before applying them and stay local. Unsupported versions,
malformed numeric arrays and unsafe object keys are rejected. Loaded results
are marked historical. Recompute explicitly to validate against the current
runtime. No database migration or browser storage is required.

## GitHub Pages

Create a GitHub repository, add its remote, and push main. In repository Settings
→ Pages choose GitHub Actions as the build source. The deployment workflow needs
Pages enabled and the github-pages environment permitted to deploy from main.
No secrets are required. Pushes and pull requests run checks; pushes to main
also build/deploy. A manual workflow dispatch can retry a deployment.
The Actions deployment output supplies the actual URL, usually
`https://OWNER.github.io/REPOSITORY/`; no deployment URL is asserted until hosted.
Check the Actions logs and Pages environment for failures. Revert a bad commit
and push the revert to redeploy. No database or migrations are needed.
