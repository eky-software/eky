import { defineConfig } from '@playwright/test';
import standard from './playwright.config.js';
import { ELECTRON_E2E_TEST_TIMEOUT_MILLISECONDS } from './src/fixtures/electronLaunchBudgets.js';

export default defineConfig({
  ...standard,
  retries: 0,
  globalTimeout: 160_000,
  use: { ...standard.use, trace: 'off', screenshot: 'off' },
  projects: [{
    name: 'electron-development',
    testMatch: /joint\/workReportJointDemo\.spec\.ts/,
    timeout: ELECTRON_E2E_TEST_TIMEOUT_MILLISECONDS,
  }],
});
