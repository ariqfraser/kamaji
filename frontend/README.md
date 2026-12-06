# Kamaji frontend

From `frontend/`, run `npm ci` with Node 24. Use `npm run dashboard` for the dashboard on port 5173 or `npm run studio` for the independent local editor on port 5174. The dashboard dev server forwards API requests to Kamaji on 127.0.0.1:8080. Studio works offline after the local dependencies are installed.

Run `npm run check`, `npm test`, and `npm run build` for verification. Each app also builds independently with `npm run build -w dashboard` or `npm run build -w studio`.

## Floorplan

Dashboard and Studio start with the ground floor in `default/floorplan.json`. Double Bedroom 1 is Bedroom, Double Bedroom 2 / Dining Room is Study, and Reception is Living room. The four printed room sizes set the scale. Hallway, bathroom, storage, openings and recesses are traced approximations. Sensor markers identify their rooms; their exact positions are illustrative. The sliding glazing in the living room is represented as a window.

The kitchen inherits temperature from the living room through their connecting door. The bathroom inherits from the hallway. Storage has no reading, and unsensored rooms have no humidity estimate. Both sources are editable in Studio. Coordinates and opening widths are in metres, and rotations are clockwise degrees in drawing coordinates.

The colour scales span 12–27 °C and 25–80% RH. Temperature colours interpolate through stops at 12, 15, 18, 21, 24, and 27 °C. Hatching and ≈ indicate estimates. Freshness uses the backend's two-minute threshold. A stale direct value retains its label and loses its heatmap colour. An estimate requires all contributors to be fresh. Playback uses raw data, including two minutes of pre-window context, for periods of up to six hours. The API point limit still applies at shorter sampling intervals.

## Deployment

Run the existing root `deploy.ps1` to build on the development machine and install the dashboard alongside the ARMv6 executable. On first deployment it seeds `~/.kamaji/floorplan.json` with the ground floor. Subsequent deployments preserve the installed configuration and update `~/.kamaji/floorplan.default.json`. To adopt the new default on an existing installation, copy that file over `~/.kamaji/floorplan.json` and reload. Go accepts `-dashboard-dir` and `-floorplan` to override the installed paths. For a local production smoke test from the repository root, run:

```sh
go run . -dashboard-dir frontend/apps/dashboard/dist -floorplan frontend/default/floorplan.json
```

Heating status and commands require a controller contract. The current service only provides sensor data.

