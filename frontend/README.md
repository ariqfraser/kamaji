# Kamaji frontend

Run `npm ci` from the repository root with Node 24. See the [workspace commands](../README.md) for both dashboards and Studio. The original dashboard proxies API requests to `127.0.0.1:8080`. Studio works offline after installation.

The following notes describe the original dashboard and Studio.

## Floorplan

Dashboard and Studio start with the ground floor in `default/floorplan.json`. Double Bedroom 1 is Bedroom, Double Bedroom 2 / Dining Room is Study, and Reception is Living room. The four printed room sizes set the scale. Hallway, bathroom, storage, openings and recesses are traced approximations. Sensor markers identify their rooms; their exact positions are illustrative. The sliding glazing in the living room is represented as a window.

The kitchen inherits temperature from the living room through their connecting door. The bathroom inherits from the hallway. Storage has no reading, and unsensored rooms have no humidity estimate. Both sources are editable in Studio. Coordinates and opening widths are in metres, and rotations are clockwise degrees in drawing coordinates.

The colour scales span 12–27 °C and 25–80% RH. Temperature colours interpolate through stops at 12, 15, 18, 21, 24, and 27 °C. Hatching and ≈ indicate estimates. Freshness uses the backend's two-minute threshold. A stale direct value retains its label and loses its heatmap colour. An estimate requires all contributors to be fresh. Playback uses raw data, including two minutes of pre-window context, for periods of up to six hours. The API point limit still applies at shorter sampling intervals.

## Deployment

Run `./scripts/deploy.ps1` in PowerShell from the repository root. It builds dashboard V2 and the Linux ARMv6 executable, uploads them to `admin@kamaji.local` and restarts the installed `kamaji.service`. Enter the Pi user's sudo password when prompted.

V2 bundles the default floorplan. The script also refreshes `~/.kamaji/floorplan.default.json` and seeds `~/.kamaji/floorplan.json` only if missing. Existing settings and readings are preserved.

To test the built V2 dashboard locally, run the following from the repository root.

```sh
npm run build -w dashboard-v2
go -C backend run . -dashboard-dir ../frontend/apps/dashboard-v2/dist
```

Heating status and commands require a controller contract. The current service only provides sensor data.

