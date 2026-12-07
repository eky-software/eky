import type { ElectronApplication, Page } from '@playwright/test';

import { hasRenderedWorkReportPage } from '../../src/assertions/hasRenderedWorkReportPage.js';
import { pinOwnedWorkReportPdf } from '../../src/assertions/readOwnedWorkReportPdf.js';
import { readSyntheticWorkReportPdfText } from '../../src/assertions/readSyntheticWorkReportPdfText.js';
import { readSyntheticWorkReports, syntheticOfficeNote } from '../../src/data/createWorkReportProfile.js';
import { expect, test } from '../../src/fixtures/isolatedElectronTest.js';

test.use({ e2eWorkReportProfile: 'received' });

function pdfButton(page: Page) {
  return page.getByRole('button', { name: 'Avaa PDF', exact: true });
}

function windowCount(app: ElectronApplication) {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
}

async function openReport(page: Page, title: string) {
  await page.getByRole('row').filter({ hasText: title }).getByRole('button').click();
  await expect(page.getByRole('heading', { level: 2, name: title, exact: true })).toBeVisible();
}

test('DESK-WORK-REPORT-PDF-001 opens the real report PDF with pending office edits and revokes the preview', async ({
  e2eElectron,
}) => {
  const { page, electronApp } = e2eElectron;
  const [bathroom, message] = readSyntheticWorkReports();
  if (!bathroom?.officeMessage || !message?.officeMessage || message.entries.length !== 0) {
    throw new Error('WR_PDF_E2E_FIXTURES');
  }
  async function readOpenedPdf() {
    const { page, electronApp } = e2eElectron;
    // The main-side open budget is 30 s after autosave, which is proved separately at the click.
    await expect(page.getByRole('status').filter({ hasText: /^PDF avattu\.$/u })).toBeVisible({ timeout: 35_000 });
    const preview = await pinOwnedWorkReportPdf(electronApp);
    try {
      expect(preview.title).toBe('Eky - Työraportin PDF');
      await expect.poll(() => hasRenderedWorkReportPage(electronApp, preview.id), { timeout: 15_000 }).toBe(true);
      return { ...preview, text: readSyntheticWorkReportPdfText(await preview.read()) };
    } catch (error) {
      await preview.dispose();
      throw error;
    }
  }

  async function closePreview(preview: Awaited<ReturnType<typeof readOpenedPdf>>) {
    try {
      await preview.close();
      await expect.poll(() => windowCount(e2eElectron.electronApp)).toBe(1);
      expect(await preview.isRevoked()).toBe(true);
    } finally {
      await preview.dispose();
    }
  }

  await page.getByRole('button', { name: 'Työraportit', exact: true }).click();
  await openReport(page, bathroom.title);
  expect(await windowCount(electronApp)).toBe(1);

  const shownReportId = page.locator('dl > div').filter({ has: page.getByText('Raportin tunniste', { exact: true }) }).getByRole('definition');
  await expect(shownReportId).toBeVisible();
  const visibleId = (await shownReportId.innerText()).trim();
  expect(visibleId).toBe(bathroom.reportId);
  await pdfButton(page).click();
  const original = await readOpenedPdf();
  expect(original.text.split('\n')).toContain('Raportin tunniste: ' + visibleId);
  expect(original.text).toContain(`Työntekijä: ${bathroom.authorName}\n${bathroom.title}`);
  expect(original.text).toContain('Versio: Alkuperäinen | Käsittelytila: Käsittelemätön');
  expect(original.text).toContain('13/01/2026 | 8 h');
  expect(original.text).toContain('Tunnit yhteensä: 20 h');
  expect(original.text).not.toContain(syntheticOfficeNote);
  await closePreview(original);

  await page.getByRole('button', { name: 'Muokkaa', exact: true }).click();
  const hours = page.getByRole('listitem').filter({
    has: page.locator('summary time[datetime="2026-01-13"]'),
  }).getByRole('textbox', { name: 'Tunnit', exact: true });
  const notes = page.getByRole('textbox', { name: 'Toimiston lisätiedot', exact: true });
  await expect(hours).toHaveValue('8');
  await expect(notes).toHaveValue('');
  const open = pdfButton(page);
  // Observe public save feedback at the actual click, before React can flush either edit.
  const atClick = await open.evaluateHandle(button => {
    const snapshot = { statuses: [] as string[] };
    button.addEventListener('click', event => {
      if (!event.isTrusted) return;
      snapshot.statuses = [...document.querySelectorAll('[role="status"]')].map(node => node.textContent?.trim() ?? '');
    }, { capture: true, once: true });
    return snapshot;
  });
  try {
    await hours.fill('7,25');
    await notes.fill(syntheticOfficeNote);
    await open.click();
    expect((await atClick.jsonValue()).statuses).toEqual(expect.arrayContaining([
      'Raportin sisältö: Odottaa tallennusta',
      'Toimiston lisätiedot: Odottaa tallennusta',
    ]));
  } finally {
    await atClick.dispose();
  }

  const edited = await readOpenedPdf();
  expect(edited.url === original.url).toBe(false);
  expect(await edited.isRevoked(original.url)).toBe(true);
  expect(edited.text).toContain('Versio: Työversio | Käsittelytila: Käsittelemätön');
  expect(edited.text).toContain('13/01/2026 | 7,25 h');
  expect(edited.text).toContain('Tunnit yhteensä: 19,25 h');
  expect(edited.text).not.toMatch(/13\/01\/2026 \| 8 h|Tunnit yhteensä: 20 h/u);
  expect(edited.text).toContain('Työntekijän viesti\n' + bathroom.officeMessage);
  expect(edited.text).toContain('Toimiston lisätiedot\n' + syntheticOfficeNote);
  await closePreview(edited);
  await expect(hours).toHaveValue('7,25');
  await expect(notes).toHaveValue(syntheticOfficeNote);

  await page.getByRole('button', { name: 'Näytä alkuperäinen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 3, name: bathroom.title, exact: true })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Vedeneristys' }).getByText('8 h', { exact: true })).toBeVisible();
  await expect(page.getByText('20 h', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Takaisin raporttiin', exact: true }).click();
  await page.getByRole('button', { name: 'Takaisin raporttiin', exact: true }).click();
  await page.getByRole('button', { name: 'Takaisin työraportteihin', exact: true }).click();
  await openReport(page, message.title);
  expect(await windowCount(electronApp)).toBe(1);

  await pdfButton(page).click();
  const messageOnly = await readOpenedPdf();
  expect(messageOnly.url === edited.url || messageOnly.url === original.url).toBe(false);
  expect(await messageOnly.isRevoked(edited.url)).toBe(true);
  expect(messageOnly.text).toContain(message.title);
  expect(messageOnly.text).toContain('Työntekijän viesti\n' + message.officeMessage);
  expect(messageOnly.text).not.toMatch(/Tunnit yhteensä|Tarvikkeet yhteensä|Toimiston lisätiedot/u);
  expect(messageOnly.text).not.toContain(bathroom.title);

  // Leave the viewer open across process shutdown, then probe its exact address in a live new session.
  const previousUrl = messageOnly.url;
  await messageOnly.dispose();
  const { previousRuntimeInstanceId } = await e2eElectron.restart();
  expect(e2eElectron.runtime.runtimeInstanceId === previousRuntimeInstanceId).toBe(false);
  const restartedPage = e2eElectron.page;
  await restartedPage.getByRole('button', { name: 'Työraportit', exact: true }).click();
  await openReport(restartedPage, message.title);
  expect(await windowCount(e2eElectron.electronApp)).toBe(1);
  await pdfButton(restartedPage).click();
  const reopened = await readOpenedPdf();
  expect(reopened.url === previousUrl).toBe(false);
  expect(reopened.text).toContain('Työntekijän viesti\n' + message.officeMessage);
  expect(await reopened.isRevoked(previousUrl)).toBe(true);
  await closePreview(reopened);
});
