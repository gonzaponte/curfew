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
cover CSV serialization and session validation/checksums.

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

Firefox and Safari are not yet covered by this automated browser suite.

## Session reproducibility

Session JSON uses format `curfew-session`, schema version 1. It contains the raw
input and parsing choices, custom expression/parameter order, model selections,
initial/bound/fixed options, starts, validation groups, units, band selection,
saved results and runtime versions. A SHA-256 checksum detects changed settings;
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
