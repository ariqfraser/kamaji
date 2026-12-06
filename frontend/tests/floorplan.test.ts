import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parsePlan } from '../packages/floorplan/model.ts'
import { resolve, staleAfter } from '../packages/floorplan/resolve.ts'
import { samplesAt } from '../packages/api-client/index.ts'

const fixture = () =>
  parsePlan(JSON.parse(readFileSync(new URL('../example/floorplan.json', import.meta.url), 'utf8')))
const clock = Date.parse('2026-12-06T12:00:00Z')
function reading(temperature: number, time = clock) {
  return { temperature, humidity: 40, timestamp: new Date(time).toISOString() }
}
test('measured, inherited and weighted temperatures coexist with unavailable humidity', () => {
  const plan = fixture()
  const samples = new Map([
    ['living-room', { latest: reading(23) }],
    ['hallway', { latest: reading(17) }],
  ])
  const temp = resolve(plan, samples, clock, 'temperature')
  assert.deepEqual(temp.get('bathroom'), { value: 17, estimated: true, status: 'fresh' })
  assert.equal(temp.get('kitchen')!.value, 21)
  assert.equal(temp.get('hallway')!.estimated, false)
  assert.equal(resolve(plan, samples, clock, 'humidity').get('kitchen')!.status, 'missing')
  assert.deepEqual(resolve(plan, samples, clock + staleAfter, 'temperature').get('kitchen'), {
    value: 21,
    estimated: true,
    status: 'stale',
  })
  samples.delete('hallway')
  assert.equal(resolve(plan, samples, clock, 'temperature').get('kitchen')!.value, null)
})
test('rejects dangling references, bad weights and cycles, including humidity-only cycles', () => {
  const plan = fixture()
  const kitchen = plan.rooms.find((r) => r.id === 'kitchen')!
  kitchen.temperature = { type: 'weighted', inputs: [{ room: 'hallway', weight: -1 }] }
  assert.throws(() => parsePlan(plan), /weights/)
  kitchen.temperature = { type: 'inherit', room: 'unknown' }
  assert.throws(() => parsePlan(plan), /connected rooms/)
  kitchen.temperature = { type: 'unavailable' }
  kitchen.humidity = { type: 'inherit', room: 'hallway' }
  plan.rooms.find((r) => r.id === 'hallway')!.humidity = { type: 'inherit', room: 'kitchen' }
  assert.throws(() => parsePlan(plan), /circular humidity/)
})
test('backward seek and the first sample boundary do not leak future observations', () => {
  const rows = new Map([
    [
      'study',
      [
        { ...reading(19), sensor_id: 'study' },
        { ...reading(21, clock + 1000), sensor_id: 'study' },
      ],
    ],
  ])
  assert.equal(samplesAt(rows, clock + 1000).get('study')!.latest?.temperature, 21)
  assert.equal(samplesAt(rows, clock + 999).get('study')!.latest?.temperature, 19)
  assert.equal(samplesAt(rows, clock - 1).size, 0)
})
