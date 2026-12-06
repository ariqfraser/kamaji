# Kamaji frontend audit and design specification

## 1. Existing frontend

The npm workspace has two independent static Vite entries. Dashboard serves the household at / and switches between Overview and Playback in component state. Studio runs separately and edits, imports and exports the floorplan. Both use the Svelte SVG renderer, version 1 plan parser, metric resolver and global stylesheet. Geometry, openings, fixtures, inheritance and weighted estimates come from the installed floorplan.json.

Dashboard App.svelte owns SSE, request cancellation, the one-second clock, metric, room selection, raw history and playback. The API client fetches history with two minutes of leading context and uses binary search for the last observation at the cursor. Go serves static files and read-only GET routes for health, sensors, history and snapshots. There is no controller telemetry, command route, calibration API or authoritative whole-home reading.

The current visual language mixes cool blue controls, orange branding, rainbow fills, dotted drafting paper, small technical labels and repeated bordered panels. Baseline production build on this checkout measured 31.73 kB gzip JS and 2.32 kB gzip CSS.

## 2. Household UX

The first screen prioritises plan layers and sensor diagnostics. Heating is last. Battery, selected sensor and room values recur across panels. On phones the top bar wraps into two rows, while room selection changes details farther down the page. SVG rooms accept Enter and Space, but some polygons and abbreviated labels are small. The existing stale label can accompany a saturated fresh-looking fill.

Use a single current temperature with its measurement basis, explicit controller availability, then spatial exploration. Include text and pattern cues for status. Offer equivalent room buttons for small SVG targets. Keep diagnostics at the point of selection. Distinguish no samples, a stale last measurement, a lost connection and a missing plan.

## 3. Dependencies and existing solutions

The lockfile has 78 entries excluding the root, including workspace links and optional platform binaries. Installed core versions are Svelte 5.60.2, Vite 8.4.1, Svelte plugin 7.3.3 and Lucide 1.88.0. Reuse the existing Node 24 test runner, TypeScript and svelte-check. Pin direct packages to resolved versions.

| Selection | Reason and expected cost |
| --- | --- |
| Tailwind CSS 4 and its Vite plugin | Build-time token and utility generation. The 4.3.5 plugin declares support for Vite 8. Limit its scope to Dashboard. |
| Local Manrope variable font | One Latin WOFF2 for the household UI, system fallback, no runtime network provider. |
| shadcn-svelte Drawer and Vaul | Generate local source, customise the modal sheet, reuse focus management, dismissal and touch dragging. Lazy-load the sheet. Keep only imports used by the selected registry component. |
| Playwright and axe | Development-only mobile engine and accessibility checks. Existing Node unit coverage exercises the pure model and resolver. |
| CSS and svelte/motion | Transition environmental fills, dial and temperature digits. No separate motion runtime. |

The Svelte Bits Counter and Animated Content overlap with native Svelte transitions. Dock suggests a compact navigation shape, but hover magnification is a poor fit for touch. Dark Veil, Light Rays and Paper Shaders would introduce a continuous GPU workload for a status which the service cannot report. Use static ambient lighting in the unavailable state. CSS can transition real heating changes over 2.5 seconds when a verified signal exists. A separate chart, interpolation library, rendering engine, toast stack or switch adds no capability to this read-only service.

References: [shadcn-svelte Drawer](https://www.shadcn-svelte.com/docs/components/drawer), [Svelte motion](https://svelte.dev/docs/svelte/svelte-motion), [Svelte Bits](https://github.com/DavidHDev/svelte-bits), [Paper Shaders](https://shaders.paper.design/).

## 4. Design specification

Warm charcoal #101010 canvas, #1C1B19 surfaces, #F1EDE7 type, #D8A47F copper interaction accents and #91A7BC cool readings. Manrope, tabular measurements, quiet uppercase functional labels, fine architectural rules. Reserve elevated surfaces for the floorplan, selected segments, dock and modal. Maintain visible focus, text alternatives, safe-area padding and 44px touch controls.

Home places the current indoor temperature in a graduated instrument, with a labelled mean of fresh, directly measured rooms. Exclude duplicates, estimates, stale, missing and future readings. Unknown temperature uses an em dash. Target, +/- and Home/Away/Sleep/Boost stay disabled while the controller is unavailable. Heating state never derives from a BLE connection. At phone widths stack the compact instrument and floorplan; on wide screens place them alongside each other. Room sheets show source, contributor rooms, measurements and device diagnostics.

Temperature and humidity colour only fresh values. Use hatching and ≈ for estimates, neutral fills and text for stale/unavailable. Devices emphasises real fixture locations. Keep doors, windows and all polygon vertices. Use 250ms fill transitions and about 300ms for changed digits; reduced motion shows final values immediately. Stop playback when hidden and avoid idle animation loops. Insights retains explicit period/end/speed controls, a scrubber, recorded trends and historical floorplan. Devices lists placed and discovered sensors with contextual detail.

## 5. Implementation and acceptance

1. Preserve installed plans, Studio editing, HTTP endpoints and deployment output. Isolate Dashboard theme and add small shared components.
2. Build the live shell, temperature instrument, disabled heating controls and compact hash navigation with browser Back support.
3. Extend Floorplan.svelte with optional household presentation; keep editor defaults. Share map and room details between Home and Insights.
4. Load historical UI and the modal on demand. Use the existing history client, abort obsolete requests, and label historical timestamps.
5. Validate both workspace builds, Svelte diagnostics and unit tests. Exercise small mobile and desktop widths, touch/keyboard sheet access, reduced motion, real contract shapes, stale and absent telemetry, playback, API failures and same-origin assets. Measure production chunks, transitive packages and browser interaction timing. Physical-device performance requires hardware measurement.

## Verification on the implemented frontend

A clean npm ci, svelte-check, all three existing unit tests, both static workspace builds and go test ./... passed. Nine Playwright cases covered desktop Chromium, Android Chrome emulation and iPhone WebKit emulation with reduced motion. The tested Home, room sheet, Devices and Insights states passed axe WCAG A/AA checks. A separate Chromium touch-input check dismissed the sheet with a downward swipe. The UI also fit a 320px viewport without horizontal scrolling.

The local Go executable served the production assets, external floorplan and live BLE snapshots. The dial displayed the average of the four fresh physical rooms and opened its contributing-room list. The tests used controlled observations only inside the browser test process for stale readings, historical boundary cases and API failures. External network requests observed while navigating the live UI amounted to zero.

| Dashboard resource | Uncompressed | Gzip |
| --- | ---: | ---: |
| Initial JavaScript | 100.00 kB | 37.74 kB |
| Initial CSS | 16.59 kB | 5.17 kB |
| Latin variable font | 24.83 kB | WOFF2 |
| Insights, on demand | 6.29 kB | 3.09 kB |
| Detail sheet JavaScript, on demand | 66.90 kB | 20.93 kB |
| Detail sheet CSS, on demand | 5.02 kB | 0.95 kB |

Gzip figures describe compressibility. The existing Go file handler serves the static assets directly. The initial JS increase over baseline is 6.01 kB gzip. The npm lock grew from 78 to 124 entries, including build-time native binaries and browser test tooling. Vaul uses Bits UI 1.8.0 for its dialog and brings runed and svelte-toolbelt. Floating UI, date helpers and tabbable enter the dependency tree through Bits UI. The modal code is fetched on first inspection. npm audit reported zero known vulnerabilities at verification time.

Across 120 animation frames while repeatedly switching layers on the development machine, median/p95 intervals were 16.7/16.8 ms in mobile Chromium emulation and 16/20 ms in mobile WebKit emulation. These figures describe that local browser sample. Physical Android/iOS frame rates and Pi Zero W serving latency remain unmeasured.

Run npm run build and npm run test:browser from frontend after installing the Playwright Chromium and WebKit binaries. The application uses local static assets in production. Its LAN connection to Kamaji supplies live and historical readings.
