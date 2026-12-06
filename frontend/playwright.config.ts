import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: 'node_modules/.cache/kamaji-browser',
  use: { baseURL: 'http://127.0.0.1:4391' },
  webServer: {
    command: 'npm exec -w dashboard -- vite preview --host 127.0.0.1 --port 4391 --strictPort',
    url: 'http://127.0.0.1:4391',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'ios', use: { ...devices['iPhone 13'], reducedMotion: 'reduce' } },
  ],
})
