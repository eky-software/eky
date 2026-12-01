import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { pinOwnedWorkReportPdf } from '../../src/assertions/readOwnedWorkReportPdf.js';
import { readSyntheticWorkReports } from '../../src/data/createWorkReportProfile.js';
import { assertPathUnderRoot } from '../../src/environment/assertE2eSafetyBoundary.js';
import { workReportPdfExportScenario } from '../../src/environment/workReportPdfExportStage.js';
import { expect, test } from '../../src/fixtures/isolatedElectronTest.js';

test.skip(process.env.EKY_WR_PDF_EXPORT_E2E !== '1', 'Requires explicit opt-in and a prebuilt Windows PDF writer.');
test.use({ e2eWorkReportProfile: 'received' });

test(`${workReportPdfExportScenario} saves the preview bytes and rejects a second export to the same name`, async ({
  e2eElectron: { page, electronApp, runtime, paths },
}) => {
  const [bathroom, message] = readSyntheticWorkReports();
  if (!bathroom || !message) throw new Error('WR_PDF_E2E_FIXTURES');
  const testRoot = realpathSync.native(runtime.runtimeRoot);
  assertPathUnderRoot(runtime.userDataPath, testRoot);
  const exportDirectory = dirname(runtime.supportBundlePath);
  const exportName = 'work-report-export.pdf';
  const exportPath = join(exportDirectory, exportName);
  expect(exportDirectory === paths.supportBundlesRoot).toBe(true);
  assertPathUnderRoot(exportDirectory, testRoot);
  const destinationEntries = () => readdirSync(exportDirectory);

  const save = page.getByRole('button', { name: 'Tallenna PDF', exact: true });
  const opened = page.getByRole('status').filter({ hasText: /^PDF avattu\.$/u });
  const saved = page.getByRole('status').filter({ hasText: /^PDF tallennettu\.$/u });
  const collision = page.getByRole('alert').filter({ hasText: /^Tiedosto on jo olemassa\. Valitse toinen tiedostonimi\.$/u });
  const verifiedAttempts = () => electronApp.evaluate(() => (
    globalThis as typeof globalThis & {
      __EKY_ELECTRON_E2E__?: { verifiedWorkReportPdfExportAttempts?(): number };
    }
  ).__EKY_ELECTRON_E2E__?.verifiedWorkReportPdfExportAttempts?.());

  async function openPdf(title: string) {
    await page.getByRole('row').filter({ hasText: title }).getByRole('button').click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 2 })).toBeVisible();
    await page.getByRole('button', { name: 'Avaa PDF', exact: true }).click();
    await expect(opened).toBeVisible({ timeout: 35_000 });
    const preview = await pinOwnedWorkReportPdf(electronApp);
    try {
      return { preview, bytes: await preview.read() };
    } catch (error) {
      await preview.dispose();
      throw error;
    }
  }

  async function closePdf(preview: Awaited<ReturnType<typeof pinOwnedWorkReportPdf>>) {
    try {
      await preview.close();
      await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
      expect(await preview.isRevoked()).toBe(true);
    } finally {
      await preview.dispose();
    }
  }

  function expectExport(expected: Buffer, description: string) {
    expect(destinationEntries()).toEqual([exportName]);
    const info = lstatSync(exportPath);
    expect(info.isFile() && info.nlink === 1 && info.size === expected.length).toBe(true);
    assertPathUnderRoot(exportPath, exportDirectory);
    expect(readFileSync(exportPath).equals(expected), description).toBe(true);
  }

  await page.getByRole('button', { name: 'Työraportit', exact: true }).click();
  expect(await verifiedAttempts()).toBe(0);
  const first = await openPdf(bathroom.title);
  expect(destinationEntries()).toEqual([]);
  await save.click();
  await expect(saved).toBeVisible({ timeout: 35_000 });
  expect(await verifiedAttempts()).toBe(1);
  expectExport(first.bytes, 'Export must match every preview byte');
  await closePdf(first.preview);

  await page.getByRole('button', { name: 'Takaisin työraportteihin', exact: true }).click();
  const second = await openPdf(message.title);
  // Different source bytes make an accidental overwrite observable.
  expect(second.bytes.equals(first.bytes)).toBe(false);
  await save.click();
  await expect(collision).toBeVisible({ timeout: 35_000 });
  await expect(saved).toHaveCount(0);
  expect(await verifiedAttempts()).toBe(2);
  expectExport(first.bytes, 'Collision must preserve every published byte');

  await closePdf(second.preview);
  expectExport(first.bytes, 'Closing the preview must not remove the export');
});
