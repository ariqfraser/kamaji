export type Point = [number, number]
export type Metric = 'temperature' | 'humidity'
export const metrics: Metric[] = ['temperature', 'humidity']
export const fixtureTypes = ['sensor', 'radiator', 'door', 'window'] as const
export type FixtureType = (typeof fixtureTypes)[number]
export type Fixture = {
  type: FixtureType
  at: Point
  sensorId?: string
  width?: number
  rotation?: number
  hinge?: 'left' | 'right'
}
export type Source =
  | { type: 'unavailable' }
  | { type: 'sensor'; id: string }
  | { type: 'inherit'; room: string }
  | { type: 'weighted'; inputs: { room: string; weight: number }[] }

export interface Room {
  id: string
  name: string
  shape: 'rectangle' | 'polygon'
  points: Point[]
  fixtures: Fixture[]
  temperature: Source
  humidity: Source
}
export interface Plan {
  version: 1
  name: string
  rooms: Room[]
  connections: [string, string][]
}

export function bounds(points: Point[]) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const x = Math.min(...xs),
    y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

export function rectangle(a: Point, b: Point): Point[] {
  const { x, y, width, height } = bounds([a, b])
  return [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ]
}

export function neighbours(plan: Plan, id: string) {
  return plan.connections.filter((edge) => edge.includes(id)).map(([a, b]) => (a === id ? b : a))
}

export function sources(source: Source): string[] {
  if (source.type === 'inherit') return [source.room]
  if (source.type === 'weighted') return source.inputs.map((input) => input.room)
  return []
}

const named = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
const point = (p: unknown): p is Point => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
const fail = (message: string): never => {
  throw new Error(message)
}

function cross(a: Point, b: Point, c: Point) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function intersects(a: Point, b: Point, c: Point, d: Point) {
  if (
    [0, 1].some(
      (i) => Math.max(a[i], b[i]) < Math.min(c[i], d[i]) || Math.max(c[i], d[i]) < Math.min(a[i], b[i]),
    )
  )
    return false
  return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0
}

export function validateGeometry(room: Room) {
  const p = room.points
  if (!Array.isArray(p) || p.length < 3 || !p.every(point)) fail(room.name + ': invalid vertices.')
  const next = (i: number) => p[(i + 1) % p.length]
  const area = p.reduce((sum, a, i) => sum + cross([0, 0], a, next(i)), 0)
  if (!area || new Set(p.map((v) => v.join(','))).size !== p.length)
    fail(room.name + ': room needs distinct corners and a nonzero area.')
  if (room.shape === 'rectangle') {
    if (p.length !== 4 || p.some((a, i) => a[0] !== next(i)[0] && a[1] !== next(i)[1]))
      fail(room.name + ': invalid rectangle.')
  } else if (room.shape !== 'polygon') fail(room.name + ': unknown shape.')
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue
      if (intersects(p[i], next(i), p[j], next(j))) fail(room.name + ': edges cross.')
    }
  }
}

export function parsePlan(input: unknown): Plan {
  const plan = input as Plan
  if (
    !plan ||
    plan.version !== 1 ||
    !named(plan.name) ||
    !Array.isArray(plan.rooms) ||
    !Array.isArray(plan.connections)
  )
    fail('Expected a named version 1 floorplan with rooms and connections.')
  const ids = new Set<string>()
  const sensorIds = new Set<string>()
  for (const room of plan.rooms) {
    if (!room || !named(room.id) || !named(room.name) || ids.has(room.id))
      fail('Rooms need names and unique IDs.')
    ids.add(room.id)
    validateGeometry(room)
    if (!Array.isArray(room.fixtures)) fail(room.name + ': expected a fixture list.')
    for (const f of room.fixtures) {
      if (!f || !fixtureTypes.includes(f.type) || !point(f.at)) fail(room.name + ': invalid fixture.')
      if (f.width !== undefined && (!Number.isFinite(f.width) || f.width <= 0))
        fail(room.name + ': opening width must be positive.')
      if (f.rotation !== undefined && !Number.isFinite(f.rotation)) fail(room.name + ': invalid rotation.')
      if (f.hinge !== undefined && !['left', 'right'].includes(f.hinge)) fail(room.name + ': invalid hinge.')
      if (f.type === 'sensor') {
        if (!named(f.sensorId) || sensorIds.has(f.sensorId))
          fail(room.name + ': sensor ID missing or duplicated.')
        sensorIds.add(f.sensorId!)
      }
    }
  }
  const edges = new Set<string>()
  for (const edge of plan.connections) {
    if (!Array.isArray(edge) || edge.length !== 2 || !edge.every((id) => ids.has(id)) || edge[0] === edge[1])
      fail('Connection refers to a missing room or itself.')
    const key = JSON.stringify([...edge].sort())
    if (edges.has(key)) fail('Duplicate room connection.')
    edges.add(key)
  }
  for (const metric of metrics) {
    for (const room of plan.rooms) {
      const source = room[metric]
      const error = (reason: string) => fail(room.name + ' ' + metric + ': ' + reason)
      if (!source || !['unavailable', 'sensor', 'inherit', 'weighted'].includes(source.type))
        error('unknown source.')
      if (
        source.type === 'sensor' &&
        !room.fixtures.some((f) => f.type === 'sensor' && f.sensorId === source.id)
      )
        error('sensor must be placed in this room.')
      if (
        source.type === 'weighted' &&
        (!Array.isArray(source.inputs) ||
          !source.inputs.length ||
          source.inputs.some((input) => !input || !Number.isFinite(input.weight) || input.weight <= 0))
      )
        error('weights must be finite and positive.')
      const refs = sources(source)
      if (new Set(refs).size !== refs.length || refs.some((id) => !neighbours(plan, room.id).includes(id)))
        error('sources must be distinct connected rooms.')
    }
    const visiting = new Set<string>(),
      done = new Set<string>()
    const rooms = new Map(plan.rooms.map((r) => [r.id, r]))
    function visit(id: string) {
      if (visiting.has(id)) fail(rooms.get(id)!.name + ': circular ' + metric + ' dependency.')
      if (done.has(id)) return
      visiting.add(id)
      sources(rooms.get(id)![metric]).forEach(visit)
      visiting.delete(id)
      done.add(id)
    }
    ids.forEach(visit)
  }
  return plan
}
