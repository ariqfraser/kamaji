import { metrics, type Plan } from "@kamaji/floorplan/model"
import { staleAfter } from "@kamaji/floorplan/resolve"
import type { HistoryPoint } from "../../../../packages/api-client/index.ts"

export const hour = 3_600_000
type Span = { from: number; to: number }
type Rows = Map<string, HistoryPoint[]>

export type Replay = Span & {
  rows: Rows
  gaps: Span[]
  status: "loading" | "ready" | "empty" | "limit" | "error"
  cursor: number
  speed: number
  started: number | null
}

export function period(hours: number, to: number, speed = 60): Replay {
  const from = to - hours * hour
  return {
    from,
    to,
    speed,
    cursor: from,
    started: null,
    status: "loading",
    rows: new Map(),
    gaps: [],
  }
}

// Merge the intervals in which at least one mapped sensor has a fresh reading.
// A newer observation replaces the previous one even if its value is missing.
export function recording(plan: Plan, rows: Rows, { from, to }: Span) {
  const spans: Span[] = []
  for (const room of plan.rooms) {
    for (const metric of metrics) {
      const source = room[metric]
      if (source.type !== "sensor") continue
      const points = rows.get(source.id) ?? []
      points.forEach((point, i) => {
        if (!Number.isFinite(point[metric])) return
        const time = Date.parse(point.timestamp)
        const next = points[i + 1]
        const start = Math.max(time, from)
        const end = Math.min(
          to,
          time + staleAfter,
          next ? Date.parse(next.timestamp) : to
        )
        if (end > start) spans.push({ from: start, to: end })
      })
    }
  }
  const gaps: Span[] = []
  let edge = from
  for (const span of spans.sort((a, b) => a.from - b.from)) {
    if (span.from > edge) gaps.push({ from: edge, to: span.from })
    edge = Math.max(edge, span.to)
  }
  if (edge < to) gaps.push({ from: edge, to })
  const status: Replay["status"] = spans.length ? "ready" : "empty"
  return { rows, gaps, status }
}

export type ClockAction =
  "tick" | "play" | "pause" | { seek: number } | { speed: number }

export function move(replay: Replay, action: ClockAction, now: number): Replay {
  if (replay.status !== "ready") return replay
  const { from, to, started, speed } = replay
  const last = to - 1
  const elapsed = started === null ? 0 : Math.max(0, now - started)
  let cursor = Math.min(last, replay.cursor + elapsed * speed)
  let playing = started !== null && cursor < last
  if (action === "pause") playing = false
  if (action === "play") {
    if (cursor === last) cursor = from
    playing = true
  }
  if (typeof action === "object" && "seek" in action) {
    cursor = Math.max(from, Math.min(last, action.seek))
    playing = false
  }
  return {
    ...replay,
    cursor,
    started: playing ? now : null,
    speed:
      typeof action === "object" && "speed" in action ? action.speed : speed,
  }
}
