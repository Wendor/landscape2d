import { defineConfig, devices } from '@playwright/test'
import { env } from 'node:process'

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://127.0.0.1:4173' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(env.PLAYWRIGHT_CHROME_CHANNEL ? { channel: 'chrome' } : {}),
      },
    },
    ...(env.PLAYWRIGHT_MULTI_BROWSER ? [
      { name: 'firefox', use: devices['Desktop Firefox'], testMatch: '**/smoke.spec.ts' },
      { name: 'webkit', use: devices['Desktop Safari'], testMatch: '**/smoke.spec.ts' },
    ] : []),
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !env.CI,
  },
})
