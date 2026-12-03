import { defineConfig, devices } from '@playwright/test';

// Local runs use the preinstalled Chromium. CI also installs WebKit (stand-in for iPhone Safari).
const withWebkit = !!process.env.CI || !!process.env.E2E_WEBKIT;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'off' },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000
  },
  projects: [
    { name: 'chromium-phone', use: { ...devices['Pixel 7'] } },
    ...(withWebkit ? [{ name: 'webkit-phone', use: { ...devices['iPhone 14'] } }] : [])
  ]
});
