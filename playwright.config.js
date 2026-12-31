const { defineConfig } = require('@playwright/test');

// Reuses an app already running on :3001, otherwise starts one for the test run.
module.exports = defineConfig({
  webServer: { command: 'npm start', url: 'http://localhost:3001', reuseExistingServer: true },
  testDir: './e2e',
  timeout: 180000,
  expect: { timeout: 15000 },
  workers: 1,
  outputDir: 'test-results',
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3001',
    channel: 'chrome',
    headless: process.env.HEADLESS === '1',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 30000,
  },
});
