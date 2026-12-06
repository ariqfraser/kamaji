export interface SystemSample {
  timestamp: string
  run_id: string
  boot_id: string | null
  uptime_seconds: number | null
  cpu_percent: number | null
  io_wait_percent: number | null
  load_1: number | null
  temperature_c: number | null
  memory_total_bytes: number | null
  memory_available_bytes: number | null
  swap_total_bytes: number | null
  swap_used_bytes: number | null
  swap_in_bytes_per_second: number | null
  swap_out_bytes_per_second: number | null
  oom_kills: number | null
  disk_available_bytes: number | null
  disk_read_bytes_per_second: number | null
  disk_write_bytes_per_second: number | null
  disk_busy_percent: number | null
  process_rss_bytes: number | null
  process_cpu_percent: number | null
  go_heap_bytes: number
  goroutines: number
  active_streams: number
  scanning: boolean
  errors: string[]
}

export interface SystemState {
  latest: SystemSample | null
  interval_seconds: number
  last_saved_at: string | null
  last_write_duration_ms: number | null
  storage_error?: string
  previous_run: {
    id: string
    boot_id: string | null
    started_at: string
    ended_at: string | null
  } | null
}

export const mib = (n: number | null | undefined) => n == null ? 'Unavailable' : (n / 1048576).toFixed(1) + ' MiB'
export const percent = (n: number | null | undefined) => n == null ? 'Unavailable' : n.toFixed(1) + '%'

export function systemTrend(rows: SystemSample[], metric: 'memory_available_bytes' | 'cpu_percent' | 'temperature_c' | 'process_rss_bytes', interval: number) {
  const points = rows.map((sample, index) => ({ sample, index }))
    .filter(({ sample }) => sample[metric] != null && Number.isFinite(sample[metric]))
  if (!points.length) return null
  const low = Math.min(...points.map(({ sample }) => sample[metric]!)), high = Math.max(...points.map(({ sample }) => sample[metric]!))
  const from = Date.parse(rows[0].timestamp), to = Date.parse(rows[rows.length - 1].timestamp)
  const path = points.map(({ sample: point, index }, i) => {
    const previous = points[i - 1]?.sample
    const connected = previous && points[i - 1].index === index - 1 && previous.run_id === point.run_id &&
      Date.parse(point.timestamp) - Date.parse(previous.timestamp) <= interval * 3000
    const x = 4 + 592 * (Date.parse(point.timestamp) - from) / Math.max(1, to - from)
    const y = high === low ? 50 : 90 - 80 * (point[metric]! - low) / (high - low)
    return (connected ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) + 'h.1'
  }).join(' ')
  return { low, high, path }
}

export function systemEvents(rows: SystemSample[], interval: number) {
  const events: { timestamp: string; message: string; beforeGap?: string }[] = []
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1], n = rows[i]
    if (p.run_id !== n.run_id) events.push({ timestamp: n.timestamp,
      message: p.boot_id && n.boot_id && p.boot_id !== n.boot_id ? 'Pi reboot' : 'App run changed' })
    const gap = Date.parse(n.timestamp) - Date.parse(p.timestamp)
    if (gap > interval * 3000) events.push({ timestamp: n.timestamp,
      message: 'Sample gap: ' + Math.round(gap / 1000) + ' seconds', beforeGap: p.timestamp })
    if (n.oom_kills != null && p.oom_kills != null && n.boot_id === p.boot_id && n.oom_kills > p.oom_kills) {
      events.push({ timestamp: n.timestamp, message: 'Kernel OOM kill count increased' })
    }
  }
  return events.slice(-20).reverse()
}
