import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { hour, move, period, recording } from '../apps/dashboard-v2/src/floorplan/replay.ts'
import { samplesAt, type HistoryPoint } from '../packages/api-client/index.ts'
import { parsePlan } from '../packages/floorplan/model.ts'
import { resolve, staleAfter } from '../packages/floorplan/resolve.ts'

const plan = parsePlan(JSON.parse(readFileSync(new URL('../default/floorplan.json', import.meta.url), 'utf8')))
const start = Date.parse('2026-12-22T10:00:00Z')
const end = start + hour
const iso = (offset: number) => new Date(start + offset).toISOString()
const point = (offset: number, temperature: number | null): HistoryPoint => ({
  timestamp: iso(offset), sensor_id: 'living-room', temperature, humidity: null,
})
const points = [
  { ...point(-30_000, 16.1), battery: 73, battery_timestamp: iso(20_000) },
  point(120_000, 16.5),
]
const rows = new Map([['living-room', points]])
const initial = period(1, end)
const ready = { ...initial, ...recording(plan, rows, initial) }

test('replay uses the leading observation, expires estimates at two minutes and rewinds without future data', () => {
  assert.equal(ready.status, 'ready')
  assert.deepEqual(ready.gaps, [
    { from: start + 90_000, to: start + 120_000 },
    { from: start + 240_000, to: end },
  ])
  for (const [offset, expected] of [[0, 16.1], [90_000, null], [120_000, 16.5], [89_999, 16.1]] as const) {
    const { cursor } = move(ready, { seek: start + offset }, 0)
    const samples = samplesAt(rows, cursor)
    const rooms = resolve(plan, samples, cursor, 'temperature')
    for (const id of ['living-room', 'kitchen']) {
      const r = rooms.get(id)!
      assert.equal(r.status === 'fresh' ? r.value : null, expected)
      assert.equal(r.estimated, id === 'kitchen')
    }
    assert.equal(resolve(plan, samples, cursor, 'humidity').get('kitchen')!.status, 'missing')
  }
  assert.equal(samplesAt(rows, start).get('living-room')!.latest?.battery, null)
  assert.equal(samplesAt(rows, start + 20_000).get('living-room')!.latest?.battery, 73)
})

test('only fresh, mapped observations count, including ones just before the window', () => {
  const status = (...points: HistoryPoint[]) =>
    recording(plan, new Map([['living-room', points]]), initial).status
  assert.equal(status(), 'empty')
  assert.equal(status(point(-staleAfter, 17), point(hour, 18)), 'empty')
  assert.equal(status(point(-staleAfter + 1, 0)), 'ready')
  assert.equal(status(point(-10_000, 18), point(-1, null)), 'empty')
  assert.equal(recording(plan, new Map([['other', points]]), initial).status, 'empty')
  const overlap = new Map(rows)
  overlap.set('study', [{ ...point(45_000, null), sensor_id: 'study', humidity: 55 }])
  assert.deepEqual(recording(plan, overlap, initial).gaps, [{ from: start + 240_000, to: end }])
})

test('irregular ticks and changing speed preserve elapsed time, pause and seek stop the clock', () => {
  assert.equal(move(initial, 'play', 0), initial)
  let state = move(ready, 'play', 0)
  state = move(state, 'tick', 107)
  state = move(state, { speed: 10 }, 5000)
  assert.equal(state.cursor, start + 300_000)
  state = move(state, 'pause', 7000)
  assert.equal(state.cursor, start + 320_000)
  state = move(state, { speed: 300 }, 8000)
  assert.equal(state.started, null)
  state = move(state, 'play', 8500)
  state = move(state, { seek: start - 1 }, 9000)
  assert.equal(state.started, null)
  assert.equal(move(state, 'tick', 9500).cursor, start)
})

test('playback stops before the exclusive end and restarts in the same period', () => {
  const stopped = move(move(ready, 'play', 0), 'tick', 61_000)
  assert.equal(stopped.cursor, end - 1)
  assert.equal(stopped.started, null)
  assert.equal(move(ready, { seek: end }, 0).cursor, end - 1)
  const restarted = move(stopped, 'play', 80_000)
  assert.equal(restarted.cursor, start)
  assert.equal(restarted.rows, rows)
  assert.equal(move(restarted, 'tick', 80_100).cursor, start + 6000)
})
