import { defineConfig, devices } from '@playwright/test'

const exe = process.env.PW_CHROMIUM_PATH
export default defineConfig({
  testDir: 'e2e',
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173/cardmarketplace/',
    trace: 'off',
    ...devices['Desktop Chrome'],
    launchOptions: exe ? { executablePath: exe } : {},
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/cardmarketplace/',
    reuseExistingServer: true,
    env: { BASE_PATH: '/cardmarketplace/' },
  },
})
