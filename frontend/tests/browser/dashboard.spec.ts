import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

async function audit(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual([])
}

test('live home, accessible layers, sheet, devices and browser navigation', async ({ page }) => {
  const errors: string[] = [],
    external: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (new URL(r.url()).hostname !== '127.0.0.1') external.push(r.url())
  })
  await page.addInitScript(() => {
    class Live extends EventTarget {
      constructor() {
        super()
        setTimeout(() => {
          const sensors = [
            ['study', 20, 0],
            ['living-room', 24, 0],
            ['bedroom', 14, 180000],
          ].map(([id, temperature, age]) => ({
            id,
            room: id,
            alias: id + ' sensor',
            stale: false,
            latest: {
              temperature,
              humidity: 45,
              timestamp: new Date(Date.now() - Number(age)).toISOString(),
              battery: 75,
              rssi: -57,
            },
          }))
          this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(sensors) }))
        }, 0)
      }
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { value: Live })
  })
  await page.goto('/')
  await expect(page.getByLabel('22.0 degrees Celsius')).toBeVisible()
  await expect(page.getByText('2 measured rooms')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Boost' })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Bedroom.*stale/i })).toBeVisible()
  await expect(page.getByRole('button', { name: /Kitchen.*≈/i })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await audit(page)
  await page.getByRole('button', { name: 'Humidity', exact: true }).click()
  const room = page.locator('[data-room="study"]')
  await room.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('45%')
  await audit(page)
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(room).toBeFocused()
  await page.getByRole('button', { name: 'Devices', exact: true }).click()
  await page.getByRole('button', { name: 'Study sensor', exact: true }).click()
  await expect(sheet).toContainText('-57 dBm')
  await sheet.getByRole('button', { name: 'Close details' }).click()
  await page.getByRole('link', { name: 'Devices', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Devices' })).toBeVisible()
  await audit(page)
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Home climate' })).toBeVisible()
  expect(errors).toEqual([])
  expect(external).toEqual([])
})

test('recorded trend, playback, historical details and empty period', async ({ page }) => {
  let empty = false
  await page.route('**/api/v1/readings?**', (route) => {
    const query = new URL(route.request().url()).searchParams
    const start = Date.parse(query.get('from')!) + 120000
    const readings = empty
      ? []
      : [0, 30000, 60000].map((dt, i) => ({
          sensor_id: 'study',
          temperature: 18 + i,
          humidity: 45,
          timestamp: new Date(start + dt).toISOString(),
        }))
    return route.fulfill({
      json: { from: query.get('from'), to: query.get('to'), resolution: 'raw', readings },
    })
  })
  await page.goto('/#insights')
  await expect(page.getByText('18.0–20.0°C', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Play history' }).click()
  await page.getByRole('button', { name: 'Pause playback' }).click()
  await page.getByRole('slider', { name: 'Playback time' }).focus()
  await page.keyboard.press('Home')
  await page.locator('[data-room="study"]').click()
  await expect(page.getByRole('dialog')).toContainText('18.0°C')
  await expect(page.getByRole('dialog')).toContainText('Historical')
  await page.getByRole('button', { name: 'Close details' }).click()
  await audit(page)
  empty = true
  await page.getByRole('button', { name: 'Load readings' }).click()
  await expect(page.getByText('No readings in this period.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play history' })).toBeDisabled()
})

test('missing readings, invalid plan and failed history stay explicit', async ({ page }) => {
  await page.route('**/floorplan.json', (r) => r.fulfill({ json: {} }))
  await page.route('**/api/v1/readings/live', (r) => r.fulfill({ status: 503, body: '' }))
  await page.route('**/api/v1/readings?**', (r) =>
    r.fulfill({ status: 503, json: { error: 'Storage unavailable' } }),
  )
  await page.goto('/')
  await expect(page.getByText('No fresh readings')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Floorplan unavailable')
  await expect(page.getByLabel('Increase target')).toBeDisabled()
  await page.getByRole('link', { name: 'Insights' }).click()
  await expect(page.getByText('Storage unavailable')).toBeVisible()
})
