import type { Sample, Reading } from '../floorplan/resolve.ts'
import { staleAfter } from '../floorplan/resolve.ts'

export interface Sensor extends Sample {
  id: string
  alias: string
  room: string
  stale: boolean
}
export interface HistoryPoint extends Reading {
  sensor_id: string
  timestamp: string
}
interface RawHistory {
  from: string
  to: string
  resolution: 'raw'
  readings: HistoryPoint[]
}

export async function getJSON<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: 'no-store' })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || 'Request failed (' + response.status + ').')
  }
  return response.json()
}

export async function history(from: number, to: number, signal: AbortSignal) {
  const query = new URLSearchParams({
    from: new Date(from - staleAfter).toISOString(),
    to: new Date(to).toISOString(),
    resolution: 'raw',
  })
  const response = await getJSON<RawHistory>('/api/v1/readings?' + query, signal)
  const rows = new Map<string, HistoryPoint[]>()
  for (const row of response.readings) {
    if (!rows.has(row.sensor_id)) rows.set(row.sensor_id, [])
    rows.get(row.sensor_id)!.push(row)
  }
  return rows
}

export function samplesAt(rows: Map<string, HistoryPoint[]>, time: number) {
  const samples = new Map<string, Sample>()
  for (const [id, points] of rows) {
    let low = 0,
      high = points.length
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      if (Date.parse(points[mid].timestamp) <= time) low = mid + 1
      else high = mid
    }
    if (low) {
      const latest = points[low - 1]
      // A battery advertisement can arrive after the climate reading in a saved batch.
      const futureBattery = latest.battery_timestamp && Date.parse(latest.battery_timestamp) > time
      samples.set(id, {
        latest: futureBattery ? { ...latest, battery: null, battery_timestamp: undefined } : latest,
      })
    }
  }
  return samples
}
