# Kamaji

The Go service lives in `backend/`. Run all commands from the repository root. Node 24 and npm manage the frontend workspaces under `frontend/apps` and `frontend/packages`. Run `npm ci` once from the repository root. Commit changes to the root lockfile alongside dependency changes.

| Command | Purpose |
| --- | --- |
| `npm run dashboard:v2` | React dashboard on port 5175 |
| `npm run dashboard` | Original Svelte dashboard on port 5173 |
| `npm run studio` | Floorplan editor on port 5174 |
| `npm run check` | Check Svelte and React types |
| `npm run lint` | Run workspace linters |
| `npm test` | Run frontend unit tests |
| `npm run build` | Build all three apps |
| `npm run test:browser` | Run Playwright against the built original dashboard |
| `go -C backend run .` | Run the Go service |
| `go -C backend build .` | Build the Go service |
| `go -C backend test ./...` | Run Go tests |

V2 uses the shared `@kamaji/floorplan` model and resolver and bundles [the default floorplan](frontend/default/floorplan.json). Its development server proxies live readings to `http://kamaji:8080`. Set `KAMAJI_URL` before starting Vite to use another service.

Use `npm run build -w dashboard-v2` for a single build. Add dependencies with `npm install <package> -w dashboard-v2` or the relevant workspace name.

Run `./scripts/deploy.ps1` from PowerShell to [deploy dashboard V2 and Kamaji to the Pi](frontend/README.md#deployment).

The Go service embeds [default settings](backend/defaults/settings.json) from the same file that V2 imports. See [diagnostics](docs/diagnostics.md) for service installation and troubleshooting.
