import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('diagnostics streams stats, exposes storage errors and loads the lead-up to a gap', async ({ page }) => {
  const queries: URLSearchParams[] = []
  await page.addInitScript(() => {
    class Live extends EventTarget {
      constructor() {
        super()
        setTimeout(() => {
          this.dispatchEvent(new MessageEvent('snapshot', { data: '[]' }))
          this.dispatchEvent(new MessageEvent('system_stats', { data: JSON.stringify({
            interval_seconds: 10, last_saved_at: new Date().toISOString(), last_write_duration_ms: 3.5,
            storage_error: 'database locked', previous_run: { id: 'old', boot_id: 'boot', started_at: new Date().toISOString(), ended_at: null },
            latest: { timestamp: new Date().toISOString(), run_id: 'current', boot_id: 'boot',
              memory_available_bytes: 104857600, memory_total_bytes: 471859200, cpu_percent: 25, load_1: 0.3,
              temperature_c: 32.5, uptime_seconds: 3600, disk_available_bytes: 1073741824, disk_busy_percent: 0,
              process_rss_bytes: 20971520, go_heap_bytes: 10485760, goroutines: 12, active_streams: 1,
              swap_used_bytes: 0, swap_in_bytes_per_second: 0, swap_out_bytes_per_second: 0,
              disk_read_bytes_per_second: 0, disk_write_bytes_per_second: 0, oom_kills: 0, scanning: true, errors: [] },
          }) }))
        }, 0)
      }
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { value: Live })
  })
  await page.route('**/api/v1/system/stats/history?**', (route) => {
    const query = new URL(route.request().url()).searchParams
    queries.push(query)
    const base = Date.parse(query.get('to')!) - 120000
    return route.fulfill({ json: { samples: [0, 10000, 90000].map((dt, i) => ({
      timestamp: new Date(base + dt).toISOString(), run_id: 'current', boot_id: 'boot',
      memory_available_bytes: (100 - i) * 1048576, oom_kills: 0,
    })) } })
  })
  await page.goto('/#diagnostics')
  await expect(page.getByRole('heading', { name: 'Diagnostics', exact: true })).toBeVisible()
  await expect(page.getByText('100.0 MiB', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('database locked')
  await expect(page.getByText('unclean exit', { exact: true })).toBeVisible()
  await expect(page.getByText('Sample gap: 80 seconds')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => v.id)).toEqual([])
  await page.getByRole('button', { name: 'View 30 minutes before' }).click()
  await expect.poll(() => queries.length).toBe(2)
  expect(Date.parse(queries[1].get('to')!) - Date.parse(queries[1].get('from')!)).toBe(1800000)
})
