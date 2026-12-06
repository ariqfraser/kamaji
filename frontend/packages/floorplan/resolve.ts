import type { Metric, Plan } from './model.ts'

export const staleAfter = 120_000
export interface Reading {
  temperature: number | null
  humidity: number | null
  timestamp?: string
  battery?: number | null
  battery_timestamp?: string
  rssi?: number
}
export interface Sample {
  latest: Reading | null
  stale?: boolean
}
export interface Result {
  value: number | null
  estimated: boolean
  status: 'fresh' | 'stale' | 'missing'
}
export const missing: Result = { value: null, estimated: false, status: 'missing' }

// Call with a validated plan. Each metric has its own dependency graph.
export function resolve(plan: Plan, samples: Map<string, Sample>, clock: number, metric: Metric) {
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]))
  const results = new Map<string, Result>()
  function visit(id: string): Result {
    const cached = results.get(id)
    if (cached) return cached
    const source = rooms.get(id)![metric]
    let result = missing
    if (source.type === 'sensor') {
      const sample = samples.get(source.id)
      const reading = sample?.latest
      const time = Date.parse(reading?.timestamp ?? '')
      const value = reading?.[metric]
      if (value != null && Number.isFinite(value) && time <= clock) {
        result = {
          value,
          estimated: false,
          status: sample?.stale || clock - time >= staleAfter ? 'stale' : 'fresh',
        }
      }
    } else if (source.type === 'inherit' || source.type === 'weighted') {
      const inputs = source.type === 'inherit' ? [{ room: source.room, weight: 1 }] : source.inputs
      const parts = inputs.map((i) => ({ result: visit(i.room), weight: i.weight }))
      const status = parts.some((p) => p.result.status === 'missing')
        ? 'missing'
        : parts.some((p) => p.result.status === 'stale')
          ? 'stale'
          : 'fresh'
      const max = Math.max(...parts.map((p) => p.weight))
      const sum = parts.reduce((n, p) => n + p.weight / max, 0)
      const value =
        status === 'missing' ? null : parts.reduce((n, p) => n + p.result.value! * (p.weight / max / sum), 0)
      result = { value, status, estimated: true }
    }
    results.set(id, result)
    return result
  }
  rooms.forEach((room) => visit(room.id))
  return results
}

export function display(result: Result, metric: Metric) {
  return result.value == null
    ? '—'
    : (result.estimated ? '≈ ' : '') +
        result.value.toFixed(metric === 'temperature' ? 1 : 0) +
        (metric === 'temperature' ? '°C' : '%')
}
