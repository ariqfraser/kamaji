# System diagnostics

Kamaji samples immediately on startup and then every 10 seconds, whether or not
a browser is connected. System samples have a separate 7-day retention period;
sensor history retains its existing sampling and retention settings.

```bash
./kamaji -listen 192.168.1.10:8080 -stats-interval 10s -stats-retention-days 7
```

Use the Pi's actual trusted LAN address. The minimum stats interval is one second.
The default bind address remains `127.0.0.1:8080`.

## Dashboard

Open **Diagnostics** for live RAM, CPU, temperature, disk and Kamaji runtime stats.
The last saved timestamp and write duration are separate from the latest collected
sample. A storage failure does not stop collection or live streaming. Missing
metrics are explicitly unavailable.

Load 30 minutes, one hour or three hours of raw history, optionally ending at a
chosen local date/time. Charts preserve individual spikes and break across long
sample gaps or app-run changes. A gap offers **View 30 minutes before**. History
refreshes on request; the current-value panel updates live. App-run/boot changes
and increases in the kernel's OOM-kill counter appear in the history events.

## API

| Request/event | Response |
| --- | --- |
| `GET /api/v1/system/stats` | Latest sample, interval, sample age, stale flag, previous run, last saved time, write duration and storage error |
| `GET /api/v1/system/stats/history?range=1h` | Raw samples in timestamp order; default range is one hour |
| `GET /api/v1/system/stats/history?from=2026-12-06T12:00:00Z&to=2026-12-06T12:30:00Z` | Raw samples in the half-open interval `[from,to)` |
| `system_stats` on `/api/v1/readings/live` | The monitor state, alongside the existing `snapshot` sensor events |

SSE sends current state on connection and subsequent changes within one second.
There is one collector for all clients and the existing four-stream limit applies.
On reconnection, use REST history to retrieve missed samples. Derive live sample
age from `latest.timestamp`; the SSE event does not include a ticking age field.

History is limited to 2,000 samples per response and the configured retention
duration. Only raw resolution is supported, to preserve crash precursors. Narrow
the time range if a query exceeds the limit (roughly 5.5 hours at default cadence).
Unavailable history returns 503; a failed write is exposed in `storage_error`
while the current stats endpoint remains available. Samples older than three
sampling intervals are marked stale.

## Storage and overhead

The existing database is migrated transactionally from schema v1 to v2, retaining
all sensor history. `system_samples` contains one JSON sample per row, indexed by
timestamp and run ID. `system_runs` records starts and clean shutdowns. At default
cadence, seven days contain about 60,480 samples; disk usage depends on the payload
and SQLite overhead. Retention runs hourly in bounded batches.

The collector reads `/proc` and `/sys` directly, with no subprocess per sample.
Disk throughput and busy time describe the Pi's `mmcblk0` device, excluding its
partitions. Free space describes the filesystem containing the database. CPU and
process CPU percentages are normalized to the machine's total capacity. Rate
metrics are null for the initial observation and after counter resets. Memory
values use bytes; CPU temperature is Celsius; I/O rates use bytes per second.

A single-slot mailbox coalesces pending persistence work during database stalls.
Writes use the existing single SQLite writer connection, WAL and FULL synchronous
mode, with a two-second operation timeout. There is no unbounded in-memory backlog
or automatic replay of samples lost during storage trouble.

## Logs and restart evidence

Run Kamaji under systemd to capture stdout/stderr, including Go panic output:

```bash
sudo install -m 0644 scripts/kamaji.service /etc/systemd/system/kamaji.service
sudo systemctl daemon-reload
sudo systemctl enable --now kamaji
sudo journalctl -u kamaji -f
```

The supplied service defaults to loopback. To expose the dashboard on the trusted
LAN, set `KAMAJI_LISTEN=192.168.1.10:8080` (using the Pi's actual address) in
`/etc/default/kamaji`, then restart the service. Adjust `User`, `WorkingDirectory`
and `ExecStart` if the installation differs. Stop a manually launched Kamaji before
starting the service; only one Kamaji process should own a database.

With persistent journald configured, inspect previous-boot kernel logs using
`sudo journalctl -k -b -1`, and previous-boot app logs with
`sudo journalctl -u kamaji -b -1`. The service is supplied as a template; deployment
does not install or enable it automatically.

An unfinished previous run is reported as an **unclean exit**, without asserting
whether it was a kill, power loss or a system failure. Missing samples can also
mean a storage failure, scheduling delay or a deliberate stop. Boot IDs distinguish
OS boots; app run IDs distinguish process starts. Neither provides a guaranteed
crash cause. Wall-clock adjustments can affect time ordering.

The original Pi Zero W has no low-voltage detection circuitry: a clean firmware
flag cannot establish that its power supply is healthy. See the official
[power supply warnings](https://www.raspberrypi.com/documentation/computers/raspberry-pi.html#power-supply-warnings).
If Kamaji or the whole Pi stops, its collector stops too; sudden power loss or SD
failure may still prevent the final evidence from being saved. Non-Linux builds
expose Go runtime metrics and report OS counters as unsupported.
