import { useEffect, type ReactNode } from "react"
import { useDispatch, useSelector } from "react-redux"
import { Card, CardContent } from "@/components/ui/card"
import { GaugeChart } from "@/components/charts/GaugeChart"
import { DoughnutChart } from "@/components/charts/DoughnutChart"
import { BarChart } from "@/components/charts/BarChart"
import type { RootState } from "@/store"
import { system } from "./system"

type Reading = number | null
function format(value: Reading, unit = "", digits = 1) {
  return value == null
    ? "—"
    : value.toLocaleString("en-GB", { maximumFractionDigits: digits }) + unit
}
function bytes(value: Reading, rate = false) {
  if (value == null) return "—"
  const i = Math.min(
    4,
    Math.floor(Math.log(Math.max(1, value)) / Math.log(1024))
  )
  return format(
    value / 1024 ** i,
    " " + ["B", "KiB", "MiB", "GiB", "TiB"][i] + (rate ? "/s" : "")
  )
}
function uptime(seconds: Reading) {
  if (seconds == null) return "—"
  return [
    Math.floor(seconds / 86400) + "d",
    (Math.floor(seconds / 3600) % 24) + "h",
    (Math.floor(seconds / 60) % 60) + "m",
  ].join(" ")
}
function Metric({
  title,
  value,
  caption,
  children,
}: {
  title: string
  value: string
  caption: string
  children?: ReactNode
}) {
  return (
    <Card size="sm">
      <CardContent className="flex h-full items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">{title}</h3>
          <p className="my-1 text-2xl font-semibold tracking-tight">{value}</p>
          <p className="text-xs text-muted-foreground">{caption}</p>
        </div>
        {children && <div className="size-20 shrink-0">{children}</div>}
      </CardContent>
    </Card>
  )
}
function Capacity({
  title,
  used,
  total,
}: {
  title: string
  used: Reading
  total: Reading
}) {
  return (
    <Metric
      title={title}
      value={total === 0 ? "Disabled" : bytes(used)}
      caption={total === 0 ? "No swap configured" : "Used of " + bytes(total)}
    >
      {used != null && total != null && total > 0 && (
        <DoughnutChart values={[used, total - used]} />
      )}
    </Metric>
  )
}
export default function SystemPage() {
  const dispatch = useDispatch()
  const { stats, status } = useSelector((state: RootState) => state.system)
  const now = useSelector((state: RootState) => state.live.now)
  useEffect(() => {
    const controller = new AbortController()
    fetch("/api/v1/system/stats", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((data) => dispatch(system.actions.snapshot(data)))
      .catch(() => {
        if (!controller.signal.aborted) dispatch(system.actions.unavailable())
      })
    return () => controller.abort()
  }, [dispatch])
  const s = stats?.latest
  if (!s)
    return (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        {status === "Unavailable"
          ? "System readings unavailable."
          : "Waiting for system readings…"}
      </p>
    )
  const updated = new Date(s.timestamp)
  const stale = now - updated.getTime() > 3000 * stats.interval_seconds
  const memory =
    s.memory_total_bytes != null && s.memory_available_bytes != null
      ? s.memory_total_bytes - s.memory_available_bytes
      : null
  const runtime = {
    "CPU usage": format(s.process_cpu_percent, "%"),
    "Resident memory": bytes(s.process_rss_bytes),
    "Go heap": bytes(s.go_heap_bytes),
    Goroutines: s.goroutines,
    "Active streams": s.active_streams,
    Scanning: s.scanning ? "Active" : "Inactive",
  }
  return (
    <div className="flex-1 overflow-y-auto bg-muted/30">
      <div className="mx-auto max-w-7xl space-y-5 p-4 tabular-nums sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-xl font-semibold">Raspberry Pi</h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <span
                className={
                  status === "Live" && !stale
                    ? "size-2 rounded-full bg-emerald-500"
                    : "size-2 rounded-full bg-amber-500"
                }
              />
              {stale ? "Stale readings" : status}
            </span>
            <span>Updated {updated.toLocaleTimeString("en-GB")}</span>
            <span>Uptime {uptime(s.uptime_seconds)}</span>
          </div>
        </div>
        {stats.storage_error && (
          <p role="alert" className="text-sm text-destructive">
            Storage error · {stats.storage_error}
          </p>
        )}
        {s.errors?.length ? (
          <p role="alert" className="text-sm text-destructive">
            {s.errors.join(" · ")}
          </p>
        ) : null}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Metric
            title="CPU utilisation"
            value={format(s.cpu_percent, "%")}
            caption={
              "Load " +
              format(s.load_1, "", 2) +
              " · I/O wait " +
              format(s.io_wait_percent, "%")
            }
          >
            {s.cpu_percent != null && <GaugeChart value={s.cpu_percent} />}
          </Metric>
          <Metric
            title="Temperature"
            value={format(s.temperature_c, " °C")}
            caption="CPU · 0–100 °C"
          >
            {s.temperature_c != null && (
              <GaugeChart value={s.temperature_c} colour="#d97706" />
            )}
          </Metric>
          <Metric
            title="Disk activity"
            value={format(s.disk_busy_percent, "%")}
            caption={bytes(s.disk_available_bytes) + " available"}
          >
            {s.disk_busy_percent != null && (
              <GaugeChart value={s.disk_busy_percent} />
            )}
          </Metric>
          <Capacity title="Memory" used={memory} total={s.memory_total_bytes} />
          <Capacity
            title="Swap"
            used={s.swap_used_bytes}
            total={s.swap_total_bytes}
          />
          <Card size="sm">
            <CardContent>
              <h3 className="font-medium">Disk throughput</h3>
              <div className="mt-2 flex gap-3 text-xs">
                <div className="grid h-14 flex-1">
                  <p className="flex items-center justify-between gap-2">
                    Read{" "}
                    <span>{bytes(s.disk_read_bytes_per_second, true)}</span>
                  </p>
                  <p className="flex items-center justify-between gap-2">
                    Write{" "}
                    <span>{bytes(s.disk_write_bytes_per_second, true)}</span>
                  </p>
                </div>
                <div className="h-14 w-1/3">
                  <BarChart
                    values={[
                      s.disk_read_bytes_per_second,
                      s.disk_write_bytes_per_second,
                    ]}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
        <h2 className="pt-2 font-heading text-lg font-semibold">
          Kamaji runtime
        </h2>
        <Card size="sm">
          <CardContent>
            <dl className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-6">
              {Object.entries(runtime).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-base font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
