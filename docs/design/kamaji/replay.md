# Floorplan replay

Proposed first release for the V2 floorplan at `/analytics/floorplan`.

Someone who notices a cold living room should be able to rewind to this morning, watch the temperature change across the flat, pause on a reading and return to the same view live.

## How it works

1. **Enter replay.** Put Replay beside the sensor menu. Open the last hour, paused at its start. Freeze the end time when the user opens replay. Preserve the selected room, viewing angle, 3D or plan view, labels, metric and colour settings.
2. **Choose a period.** The header shows Replay, the cursor's local date and time including seconds, and Go live. Select the date to choose a window of 1, 3 or 6 hours anywhere in the stored history. For yesterday morning from 06:00 to 09:00, choose 3 hours ending yesterday at 09:00. Offer Now, disallow future ends and load only on Apply. Pause while editing. Cancel keeps the old position. Apply starts the new period paused.
3. **Scrub.** Put Play, a timeline with labelled ends and a speed menu just above the metric controls. Dragging, tapping or using the keyboard pauses and immediately updates the whole floorplan. Leave it paused on release. A gap shows the same neutral rooms and dashes as missing live data.
4. **Play.** Offer 1×, 10×, 60× and 300×. Default to 60× so one recorded minute takes one second. Changing speed preserves the current instant and playing or paused state. Stop on the last instant. Play there restarts the same period. Pause on tab hide and require Play to resume.
5. **Explore.** Switching metric, rotating the map or opening a room keeps the clock running if it was playing. The inspector, room list, labels and lighting all follow the same time. Users can watch one room or pause to inspect it.
6. **Go live.** Keep this action available during loading, errors and playback. Switch immediately to the current live feed or its connection status. Leaving the route ends replay. Reopening the floorplan starts live.

## Design constraints

- Keep the existing dark floorplan and edge controls. Use the space for the orbit hint while replaying. Reserve space for the timeline on small screens and lift the inspector and reset control clear of it. Keep the scrubber separate from canvas gestures. Use tabular digits so time changes do not move the controls.
- Use a labelled range input with a 44 px touch area, local date and time as its accessible value, arrow keys for one-minute steps and Home / End for the bounds. Preserve the canvas shortcuts when the canvas has focus. Announce mode changes, pauses and errors. Suppress repeated live-region announcements while time advances.
- Replace Live and Active with historical wording. Show the observation time in the inspector. Use recorded battery and signal only when available. Keep the room list and navigation accessible, hide current Pi statistics and live connection notices in replay, and avoid displaying a live sensor count as historical.

## Implementation order

Paths below are relative to `frontend/apps/dashboard-v2` unless stated otherwise.

1. **Separate the time source.** In `src/floorplan/Floorplan.tsx`, derive one pair of samples and clock time for the entire view. Preserve the current live path including its clock-skew handling. Keep the existing Redux subscription running in the background. Never write history into live state or fill gaps from live values.
2. **Load a fixed window.** In `vite.config.ts`, broaden the existing proxy prefix to `/api/v1/readings` to cover both history and the live stream. Reuse `history(from, to, signal)` from `frontend/packages/api-client/index.ts` at the repository root. It already requests raw samples with two minutes of leading context and groups them by sensor. Fetch once per applied window. Cancel superseded requests, ignore late results and clear the old readings when a new request starts.
3. **Resolve each instant.** Use `samplesAt(rows, cursor)` and pass the cursor into `@kamaji/floorplan/resolve` for both metrics. The last observation at or before the cursor wins. Never interpolate. The shared resolver expires readings at exactly 120 seconds and handles inherited and weighted estimates. Preserve `lighting.ts` and the mounted viewport. A time change must never reset the camera or recreate WebGL resources.
4. **Add the controls and clock.** Keep the rows and clock local to the floorplan in a small replay hook. Use elapsed monotonic time multiplied by the chosen rate, rebasing on seek, pause or rate changes. Clamp to `[from, to)` with `to - 1 ms` as the last instant. Use UTC for requests and elapsed time, local time for display, and include the offset when a clock change makes labels ambiguous. Stop work when paused and clean up on exit.

## Empty and failed periods

Show a neutral map while loading. If no relevant reading can be fresh anywhere in the period, show “No readings in this period” and disable playback. A still-fresh sample just before the start counts. Keep partial gaps on the timeline. Offer Retry for storage errors and a shorter period for the API point-limit error.

The service keeps 90 days by default. Retention is configurable, so the picker should avoid promising a specific earliest date. The API caps each response at 2,000 points across all sensors. Four sensors sampled once a minute need about 1,448 points for six hours including context. Faster sampling can exceed the limit.

Defer longer windows, automatic chunking, trend charts and system history. No Go, database, V1 or deployment changes are needed.

## Acceptance checks

- Given a living-room reading at 09:59:30 and the next at 10:02:00, replay from 10:00 shows the first reading and the kitchen estimate. Both disappear at 10:01:30, return at 10:02 and rewind correctly. Kitchen humidity stays unavailable. Battery readings dated after the cursor stay hidden.
- Five seconds at 60× followed by two at 10× advances exactly 5 min 20 s. Verify pause, seeking both ways, endpoint restart and hiding the tab. Scrubbing, changing speed and switching metrics issue no requests.
- Test slow responses arriving out of order, empty and partial periods, the point limit, storage failure, midnight and daylight-saving changes. Disconnect and reconnect the live stream during replay, then use Go live.
- Check V2 on desktop, narrow portrait and short landscape screens with touch, keyboard, reduced motion and the 2D fallback. Confirm that the room inspector never covers the timeline. The existing browser suite targets V1, so exercise V2 directly.
- Add deterministic tests under `frontend/tests`. From the repository root run `npm run check`, `npm run lint`, `npm test` and `npm run build -w dashboard-v2`.
