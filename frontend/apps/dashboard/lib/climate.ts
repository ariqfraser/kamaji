import type { Plan, Room } from '../../../packages/floorplan/model'
import type { Result, Sample } from '../../../packages/floorplan/resolve'
import type { Sensor } from '../../../packages/api-client'

export type Layer = 'temperature' | 'humidity' | 'devices'
export interface HouseholdDevice {
  id: string
  name: string
  kind: 'sensor' | 'radiator'
  location: string
  room?: Room
}
export type Selection = { room: Room } | { device: HouseholdDevice } | { average: true }

export function devices(plan: Plan | null, sensors: Sensor[]): HouseholdDevice[] {
  const discovered = new Map(sensors.map((s) => [s.id, s]))
  const placed = new Set<string>()
  const list: HouseholdDevice[] = []
  for (const room of plan?.rooms ?? []) {
    room.fixtures.forEach((f, index) => {
      if (f.type === 'sensor' && f.sensorId) {
        placed.add(f.sensorId)
        list.push({
          id: f.sensorId,
          name: discovered.get(f.sensorId)?.alias || room.name + ' sensor',
          kind: 'sensor',
          room,
          location: room.name,
        })
      } else if (f.type === 'radiator') {
        list.push({
          id: room.id + ':' + index,
          name: room.name + ' radiator',
          kind: 'radiator',
          room,
          location: room.name,
        })
      }
    })
  }
  for (const s of sensors) {
    if (!placed.has(s.id))
      list.push({ id: s.id, name: s.alias || s.id, kind: 'sensor', location: s.room || 'Unplaced' })
  }
  return list
}

export function measuredMean(results: Map<string, Result>) {
  const fresh = [...results.values()].filter((r) => r.status === 'fresh' && !r.estimated && r.value !== null)
  return {
    count: fresh.length,
    value: fresh.length ? fresh.reduce((sum, r) => sum + r.value!, 0) / fresh.length : null,
  }
}

export function readingState(result: Result) {
  if (result.value === null) return 'Unavailable'
  if (result.status === 'stale') return result.estimated ? 'Stale estimate' : 'Stale'
  return result.estimated ? 'Estimated' : 'Measured'
}

export function timeLabel(timestamp?: string) {
  const date = new Date(timestamp || '')
  return Number.isFinite(+date) && date.getUTCFullYear() > 1
    ? date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'Unavailable'
}

export type Samples = Map<string, Sample>
