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

Optional browser QA uses an existing Chromium executable and Node 24:

```sh
just build
CHROME_BIN=/path/to/chromium node scripts/browser-check.mjs
```

The browser check starts and stops its own local server and Chromium profile,
loads the real CDN runtime, tests the project URL subpath, successful/failed fits,
input recovery, custom formulas and formula errors, model suggestions/application, CSV file uploads, downloaded
CSV/JSON/PNG files and mobile overflow. It needs internet access
and free ports 18883 and 19229. It is separate from offline-friendly unit checks.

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
