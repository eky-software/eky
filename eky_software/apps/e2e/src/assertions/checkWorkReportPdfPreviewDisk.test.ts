import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { hasNoWorkReportPreviewOnDisk } from './checkWorkReportPdfPreviewDisk.js';

let runRoot: string;
let profile: string;
beforeEach(() => {
  runRoot = realpathSync(mkdtempSync(join(tmpdir(), 'eky-pdf-disk-')));
  profile = join(runRoot, 'profile');
  mkdirSync(profile);
});
afterEach(() => rmSync(runRoot, { recursive: true }));

it('accepts ordinary profile files but rejects PDF bytes in a cache file', () => {
  const cache = join(profile, 'cache-entry');
  writeFileSync(cache, 'ordinary cache data');
  expect(hasNoWorkReportPreviewOnDisk(runRoot, [profile])).toBe(true);
  writeFileSync(cache, 'cache record prefix\x00%PDF-1.3');
  expect(hasNoWorkReportPreviewOnDisk(runRoot, [profile])).toBe(false);
});

it.each(['preview.PDF', 'eky-work-report-pdf'])('rejects a persistent preview entry named %s', name => {
  writeFileSync(join(profile, name), '');
  expect(hasNoWorkReportPreviewOnDisk(runRoot, [profile])).toBe(false);
});

it('fails an unreadable or out-of-scope census instead of returning a clean result', () => {
  for (const root of [join(profile, 'missing'), tmpdir()]) {
    expect(() => hasNoWorkReportPreviewOnDisk(runRoot, [root])).toThrow('WR_PDF_E2E_DISK_CHECK_INCOMPLETE');
  }
});
