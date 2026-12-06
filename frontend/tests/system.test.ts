import test from 'node:test'
import assert from 'node:assert/strict'
import { mib, percent, systemEvents, systemTrend, type SystemSample } from '../apps/dashboard/lib/system.ts'

const sample = (seconds: number, run = 'one', memory: number | null = 100): SystemSample => ({
  timestamp: new Date(1800000000000 + seconds * 1000).toISOString(),
  run_id: run, boot_id: run, memory_available_bytes: memory, oom_kills: 0,
} as SystemSample)

test('system charts preserve spikes and break at gaps and app runs', () => {
  const rows = [sample(0), sample(10, 'one', 1), sample(60, 'one', 50), sample(70, 'two', 100)]
  const trend = systemTrend(rows, 'memory_available_bytes', 10)!
  assert.equal(trend.low, 1)
  assert.equal(trend.high, 100)
  assert.equal((trend.path.match(/M/g) ?? []).length, 3)
  const events = systemEvents(rows, 10)
  assert.ok(events.some((e) => e.message === 'Pi reboot'))
  assert.equal(events.find((e) => e.beforeGap)?.beforeGap, rows[1].timestamp)
  assert.equal(mib(0), '0.0 MiB')
  assert.equal(percent(0), '0.0%')
  assert.equal(mib(null), 'Unavailable')
})

test('OOM counter increments apply within a boot and unavailable metrics stay empty', () => {
  const rows = [sample(0), { ...sample(10), oom_kills: 1 }, { ...sample(20, 'two'), oom_kills: 4 }]
  assert.equal(systemEvents(rows, 10).filter((e) => e.message.includes('OOM')).length, 1)
  assert.equal(systemTrend([sample(0, 'one', null)], 'memory_available_bytes', 10), null)
  const missing = systemTrend([sample(0), sample(10, 'one', null), sample(20)], 'memory_available_bytes', 10)!
  assert.equal((missing.path.match(/M/g) ?? []).length, 2)
})
