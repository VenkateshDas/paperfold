import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://127.0.0.1:4173/paperfold/',
    launchOptions: { executablePath: process.env.PAPERFOLD_CHROMIUM, args: ['--no-sandbox'] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: { command: 'npm run build && node scripts/serve.mjs', port: 4173, timeout: 60_000 },
})
