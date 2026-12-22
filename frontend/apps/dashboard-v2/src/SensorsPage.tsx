import { useDispatch, useSelector } from "react-redux"
import { staleAfter } from "@kamaji/floorplan/resolve"
import { sensorSelected, type RootState } from "./store"
import { Card, CardContent } from "@/components/ui/card"
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import { BarChart } from "@/components/charts/BarChart"

import { useRef } from "react"
import { ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import { bounds } from "@kamaji/floorplan/model"
import { plan, labels, affectedRooms } from "./floorplan/plan"

const box = bounds(plan.rooms.flatMap((room) => room.points))
function SensorMap({ id }: { id: string }) {
  const affected = affectedRooms(id)
  return (
    <figure className="flex flex-col items-center justify-center gap-2">
      {plan.rooms.length > 0 && (
        <svg
          aria-hidden="true"
          className="h-48 w-full sm:h-56"
          viewBox={[box.x, box.y, box.width, box.height].join(" ")}
        >
          {plan.rooms.map((room, index) => {
            const { x, y, size } = labels[index]
            const active = affected.includes(room)
            return (
              <g key={room.id}>
                <polygon
                  points={room.points.join(" ")}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={2}
                  className={
                    active
                      ? "fill-teal-600 stroke-card dark:fill-teal-700"
                      : "fill-muted stroke-card"
                  }
                />
                <text
                  x={x}
                  y={y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={size}
                  fontWeight={600}
                  className={active ? "fill-white" : "fill-muted-foreground"}
                >
                  {room.name}
                </text>
              </g>
            )
          })}
        </svg>
      )}
      <figcaption className="text-center text-xs text-muted-foreground">
        {affected.length
          ? "Affected rooms · " + affected.map((room) => room.name).join(", ")
          : "No rooms use this sensor"}
      </figcaption>
    </figure>
  )
}
const metrics = [
  {
    key: "temperature",
    title: "Temperature",
    format: (v: number) => v.toFixed(1) + " °C",
  },
  {
    key: "humidity",
    title: "Humidity",
    format: (v: number) => Math.round(v) + "%",
    min: 0,
    max: 100,
  },
  {
    key: "battery",
    title: "Battery",
    format: (v: number) => v + "%",
    min: 0,
    max: 100,
    warning: 20,
    critical: 10,
  },
  {
    key: "rssi",
    title: "Signal strength",
    format: (v: number) => v + " dBm",
    max: 0,
    warning: -80,
    critical: -90,
  },
] as const
function age(timestamp: string | undefined, now: number) {
  if (!timestamp) return "—"
  const seconds = Math.max(0, Math.floor((now - Date.parse(timestamp)) / 1000))
  if (seconds < 60) return seconds + "s ago"
  if (seconds < 3600) return Math.floor(seconds / 60) + "m ago"
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago"
  return Math.floor(seconds / 86400) + "d ago"
}
export default function SensorsPage() {
  const dispatch = useDispatch()
  const picker = useRef<HTMLButtonElement>(null)
  function select(id: string) {
    dispatch(sensorSelected(id))
    picker.current?.focus({ preventScroll: true })
    picker.current?.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    })
  }
  const { sensors, connection, now, selectedId } = useSelector(
    (state: RootState) => state.live
  )
  if (connection || !sensors.length)
    return (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        {connection || "No sensors configured."}
      </p>
    )
  const rows = sensors
    .map(({ id, alias, room, latest, stale }) => {
      const status = !latest?.timestamp
        ? "No reading"
        : stale || now - Date.parse(latest.timestamp) >= staleAfter
          ? "Stale"
          : "Active"
      return { id, name: alias || room || id, room, status, latest }
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"))
  const summary = {
    "Total sensors": rows.length,
    Active: rows.filter((r) => r.status === "Active").length,
    Stale: rows.filter((r) => r.status === "Stale").length,
    "Low battery": rows.filter(
      (r) => (r.latest?.battery ?? Infinity) <= metrics[2].warning
    ).length,
  }
  const details = rows.map((row) => ({
    ...row,
    fields: [
      ["Status", row.status],
      ...metrics.map((m) => {
        const value = row.latest?.[m.key]
        return [m.title, value == null ? "—" : m.format(value)]
      }),
      ["Last reading", age(row.latest?.timestamp, now)],
      ["Battery updated", age(row.latest?.battery_timestamp, now)],
    ],
  }))
  const selected = details.find((row) => row.id === selectedId) ?? details[0]
  return (
    <div className="flex-1 overflow-y-auto bg-muted/30">
      <div className="mx-auto max-w-7xl space-y-5 p-4 tabular-nums sm:p-6">
        <Card size="sm">
          <CardContent className="grid gap-5 md:grid-cols-2 md:items-center">
            <div className="min-w-0 space-y-4">
              <h2 className="font-heading text-lg font-semibold">
                Sensor spotlight
              </h2>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      ref={picker}
                      variant="outline"
                      className="max-w-full"
                    />
                  }
                  aria-label={"Spotlight sensor: " + selected.name}
                >
                  <span className="truncate">{selected.name}</span>
                  <ChevronDown />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuRadioGroup
                    value={selected.id}
                    onValueChange={(id: string) => dispatch(sensorSelected(id))}
                  >
                    {rows.map((row) => (
                      <DropdownMenuRadioItem
                        key={row.id}
                        value={row.id}
                        closeOnClick
                      >
                        {row.name}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <p className="text-xs break-words text-muted-foreground">
                {[selected.room, selected.id].filter(Boolean).join(" · ")}
              </p>
              <dl className="grid grid-cols-2 gap-3">
                {selected.fields.map(([label, value]) => (
                  <div
                    key={label}
                    className={label === "Status" ? "col-span-2" : ""}
                  >
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <SensorMap id={selected.id} />
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {Object.entries(summary).map(([title, count]) => (
            <Card key={title} size="sm">
              <CardContent>
                <h2 className="text-sm text-muted-foreground">{title}</h2>
                <p className="mt-1 text-2xl font-semibold">{count}</p>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {metrics.map((metric) => {
            const values = rows.map(({ latest, status }) =>
              status !== "Active" &&
              metric.key !== "battery" &&
              metric.key !== "rssi"
                ? null
                : (latest?.[metric.key] ?? null)
            )
            const colours = values.map((value) => {
              if (value != null && "warning" in metric) {
                if (value <= metric.critical) return "var(--destructive)"
                if (value <= metric.warning) return "#d97706"
              }
              return "var(--foreground)"
            })
            return (
              <Card key={metric.key} size="sm">
                <CardContent>
                  <h2 className="mb-3 font-medium">{metric.title}</h2>
                  <div
                    className="cursor-pointer"
                    style={{ height: rows.length * 32 }}
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect()
                      const row =
                        rows[
                          Math.floor(
                            ((event.clientY - rect.top) * rows.length) /
                              rect.height
                          )
                        ]
                      if (row) select(row.id)
                    }}
                  >
                    <BarChart
                      labels={rows.map((r) => r.name)}
                      values={values}
                      colours={colours}
                      format={metric.format}
                      min={"min" in metric ? metric.min : undefined}
                      max={"max" in metric ? metric.max : undefined}
                    />
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
        <h2 className="font-heading text-lg font-semibold">Sensor details</h2>
        <Card size="sm" className="hidden lg:block">
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Sensor</TableHead>
                  {details[0].fields.map(([label]) => (
                    <TableHead key={label}>{label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {details.map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer"
                    data-state={selected.id === row.id ? "selected" : undefined}
                    onClick={() => select(row.id)}
                  >
                    <TableCell className="font-medium">
                      <button
                        type="button"
                        className="cursor-pointer hover:underline"
                        aria-pressed={selected.id === row.id}
                      >
                        {row.name}
                      </button>
                      {row.room && row.room !== row.name && (
                        <div className="text-xs text-muted-foreground">
                          {row.room}
                        </div>
                      )}
                    </TableCell>
                    {row.fields.map(([label, value]) => (
                      <TableCell key={label}>{value}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <div className="grid gap-4 sm:grid-cols-2 lg:hidden">
          {details.map((row) => (
            <Card
              key={row.id}
              size="sm"
              className="relative has-aria-pressed:ring-2"
            >
              <button
                type="button"
                className="absolute inset-0 cursor-pointer"
                aria-label={"Spotlight " + row.name}
                aria-pressed={selected.id === row.id}
                onClick={() => select(row.id)}
              />
              <CardContent>
                <h3 className="font-semibold">
                  {row.name}
                  {row.room && row.room !== row.name && " · " + row.room}
                </h3>
                <dl className="mt-3 space-y-2">
                  {row.fields.map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  )
}
