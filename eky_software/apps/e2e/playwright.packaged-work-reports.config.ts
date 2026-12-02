import { defineConfig } from '@playwright/test';

import existingPackaged from './playwright.packaged-legacy.config.js';

const [existingProject] = existingPackaged.projects ?? [];
if (existingProject === undefined) throw new Error('WORK_REPORT_PACKAGED_PROJECT_UNAVAILABLE');

export default defineConfig({
  ...existingPackaged,
  projects: [{
    ...existingProject,
    name: 'packaged-work-reports',
    testMatch: /packaged\/workReportRecovery\.spec\.ts/u,
  }],
});
