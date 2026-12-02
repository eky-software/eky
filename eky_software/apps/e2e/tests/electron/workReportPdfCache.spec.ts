import { e2eWorkReportPdfCacheScenario } from '../../../backend/e2e/e2eWorkReportRecipient.js';
import { hasNoWorkReportPreviewOnDisk } from '../../src/assertions/checkWorkReportPdfPreviewDisk.js';
import { pinOwnedWorkReportPdf, workReportPdfPrefixLength } from '../../src/assertions/readOwnedWorkReportPdf.js';
import { readSyntheticWorkReportPdfText } from '../../src/assertions/readSyntheticWorkReportPdfText.js';
import { readSyntheticWorkReports } from '../../src/data/createWorkReportProfile.js';
import { expect, test } from '../../src/fixtures/isolatedElectronTest.js';

test.skip(process.platform !== 'win32' || process.env.EKY_WR_PDF_CACHE_E2E !== '1',
  'Requires an explicit local Windows PDF cache check.');
test.use({ e2eWorkReportProfile: 'received' });

test(`${e2eWorkReportPdfCacheScenario} does not persist preview data across an owned restart`, async ({ e2eElectron }) => {
  const [report] = readSyntheticWorkReports();
  if (report === undefined) throw new Error('WR_PDF_E2E_FIXTURES');
  const { title } = report;

  async function open() {
    const { page, electronApp } = e2eElectron;
    await page.getByRole('button', { name: 'Työraportit', exact: true }).click();
    await page.getByRole('row').filter({ hasText: title }).getByRole('button').click();
    await page.getByRole('button', { name: 'Avaa PDF', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /^PDF avattu\.$/u })).toBeVisible({ timeout: 35_000 });
    return pinOwnedWorkReportPdf(electronApp);
  }

  const first = await open();
  try {
    const bytes = await first.read();
    expect(readSyntheticWorkReportPdfText(bytes).includes(title)).toBe(true);
    expect((await first.read('prefix')).equals(bytes.subarray(0, workReportPdfPrefixLength))).toBe(true);
  } finally {
    // Quit with the viewer still open, rather than clearing the cache or closing it first.
    await first.dispose();
  }

  const { runtime, runRoot, paths } = e2eElectron;
  const { previousRuntimeInstanceId } = await e2eElectron.restart({
    afterStop() {
      expect(hasNoWorkReportPreviewOnDisk(runRoot, [runtime.userDataPath, runtime.profile.root, paths.tempRoot])).toBe(true);
    },
  });
  expect(e2eElectron.runtime.runtimeInstanceId === previousRuntimeInstanceId).toBe(false);
  expect(e2eElectron.runtime.userDataPath === runtime.userDataPath).toBe(true);

  const reopened = await open();
  try {
    expect(reopened.url === first.url).toBe(false);
    expect(await reopened.isRevoked(first.url)).toBe(true);
    expect(await reopened.isRevoked(first.url, 'prefix')).toBe(true);
    const bytes = await reopened.read();
    expect(readSyntheticWorkReportPdfText(bytes).includes(title)).toBe(true);
    expect((await reopened.read('prefix')).equals(bytes.subarray(0, workReportPdfPrefixLength))).toBe(true);
    await reopened.close();
    await expect.poll(() => e2eElectron.electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().length)).toBe(1);
    expect(await reopened.isRevoked()).toBe(true);
    expect(await reopened.isRevoked(reopened.url, 'prefix')).toBe(true);
  } finally {
    await reopened.dispose();
  }
});
