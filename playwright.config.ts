import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeBarcodeVideo } from './tests/e2e/fakeCamera';

// Local runs use the preinstalled Chromium. CI also installs WebKit (stand-in for iPhone Safari).
const withWebkit = !!process.env.CI || !!process.env.E2E_WEBKIT;

// Chromium's fake camera shows a barcode (Great Value whole milk) for the scanning test.
const CAMERA_BARCODE = '0078742351865';
const cameraVideo = join(tmpdir(), `meal-planner-barcode-${CAMERA_BARCODE}.y4m`);
writeBarcodeVideo(cameraVideo, CAMERA_BARCODE);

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
    { name: 'chromium-phone', use: { ...devices['Pixel 7'] }, testIgnore: /camera\.spec/ },
    {
      name: 'chromium-camera', testMatch: /camera\.spec/,
      use: {
        ...devices['Pixel 7'], permissions: ['camera'],
        launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${cameraVideo}`] }
      }
    },
    ...(withWebkit ? [{ name: 'webkit-phone', use: { ...devices['iPhone 14'] }, testIgnore: /camera\.spec/ }] : [])
  ]
});
