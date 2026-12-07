import { readFileSync } from 'node:fs';

import type { Page } from '@playwright/test';

import { expect, test } from '../../src/fixtures/isolatedElectronTest.js';
import { syntheticOfficeNote } from '../../src/data/createWorkReportProfile.js';

test.use({ e2eWorkReportProfile: 'received' });

interface OriginalFixture {
  reportId: string;
  title: string;
  officeMessage: string;
}

function readExpectedOriginal(name: 'bathroom' | 'message'): OriginalFixture {
  // Compare against the source JSON without running the validator used to seed and read SQLite.
  return JSON.parse(readFileSync(
    new URL(`../../../work-report-relay/test/fixtures/${name}.json`, import.meta.url), 'utf8',
  )) as OriginalFixture;
}

async function openList(page: Page) {
  await page.getByRole('button', { name: 'Työraportit', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Työraportit', exact: true })).toBeVisible();
}

async function openOriginal(page: Page, report: OriginalFixture) {
  const row = page.getByRole('row').filter({ hasText: report.title });
  await expect(row).toHaveCount(1);
  await row.getByRole('button').click();
  await page.getByRole('button', { name: 'Näytä alkuperäinen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 3, name: report.title, exact: true })).toBeVisible();
  await expect(page.getByText(report.officeMessage, { exact: true })).toBeVisible();
}

async function readViewContext(page: Page) {
  const viewContext = await page.evaluate(() => window.ekyDesktop?.readWorkReportViewContext?.());
  if (typeof viewContext !== 'string') throw new Error('WORK_REPORT_VIEW_CONTEXT_MISSING');
  return viewContext;
}

function readOriginalThroughApp(page: Page, path: string, viewContext: string) {
  return page.evaluate(async ({ path, viewContext }) => {
    const response = await fetch(`eky://app${path}`, {
      headers: { 'X-Eky-Work-Report-Context': viewContext },
    });
    return { status: response.status, body: await response.json() as unknown };
  }, { path, viewContext });
}

async function expectOriginalDto(page: Page, report: OriginalFixture, viewContext: string) {
  const response = await readOriginalThroughApp(page, `/work-reports/${report.reportId}/original`, viewContext);
  expect(response).toEqual({
    status: 200,
    body: {
      originalWorkReport: {
        report,
        received: {
          cloudReceivedAt: '2026-11-25T08:00:00.123456Z',
          localImportedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u),
        },
      },
    },
  });
  return response;
}

test('DESK-WORK-REPORT-001 @recovery opens the locally received original after an Electron restart', async ({ e2eElectron }) => {
  const bathroom = readExpectedOriginal('bathroom');
  const message = readExpectedOriginal('message');
  const url = '/work-reports?handlingState=unhandled';
  const response = await e2eElectron.api.get(url);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ workReportPage: { totalCount: 2 } });

  await openList(e2eElectron.page);
  await expect(e2eElectron.page.getByRole('row').filter({ hasText: bathroom.title })).toHaveCount(1);
  const originalContext = await readViewContext(e2eElectron.page);
  const originalBathroom = await expectOriginalDto(e2eElectron.page, bathroom, originalContext);
  const originalMessage = await expectOriginalDto(e2eElectron.page, message, originalContext);
  const previous = await e2eElectron.restart();
  expect(e2eElectron.runtime.runtimeInstanceId).not.toBe(previous.previousRuntimeInstanceId);
  expect((await e2eElectron.api.get(url, { headers: { 'x-eky-local-session': previous.previousSessionSecret } })).status())
    .toBe(401);
  const { page } = e2eElectron;
  await openList(page);
  await openOriginal(page, bathroom);
  const viewContext = await readViewContext(page);
  expect(await expectOriginalDto(page, bathroom, viewContext)).toEqual(originalBathroom);
  const missing = await e2eElectron.api.get('/work-reports/00000000-0000-4000-8000-000000000000/original');
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toMatchObject({ code: 'WR_NOT_FOUND' });

  await page.getByRole('button', { name: 'Takaisin raporttiin', exact: true }).click();
  await page.getByRole('button', { name: 'Takaisin työraportteihin', exact: true }).click();
  await openOriginal(page, message);
  expect(await expectOriginalDto(page, message, viewContext)).toEqual(originalMessage);
});

test('DESK-WORK-REPORT-ISOLATION-001 @security does not reveal the first company’s report in another workspace', async ({
  e2eElectron,
}) => {
  const report = readExpectedOriginal('bathroom');
  const companyName = 'Synteettinen raporttiyritys B';
  const originalPath = `/work-reports/${report.reportId}/original`;
  expect((await e2eElectron.api.get(originalPath)).status()).toBe(200);

  async function openCompanies(page: Page) {
    await page.getByRole('button', { name: /^Vaihda yritystä\. Aktiivinen yritys:/u }).click();
    await expect(page.getByRole('dialog', { name: 'Yritykset' })).toBeVisible();
  }
  const beforeCreate = e2eElectron.page;
  await openCompanies(beforeCreate);
  await beforeCreate.getByRole('button', { name: 'Lisää yritys Ekyyn' }).click();
  await beforeCreate.getByRole('textbox', { name: 'Yrityksen nimi' }).fill(companyName);
  await e2eElectron.performRelaunchingOperation(async () => {
    await beforeCreate.getByRole('button', { name: 'Luo yritys', exact: true }).click();
  });
  const beforeSwitch = e2eElectron.page;
  await openList(beforeSwitch);
  await openOriginal(beforeSwitch, report);
  const oldViewContext = await readViewContext(beforeSwitch);
  expect((await readOriginalThroughApp(beforeSwitch, originalPath, oldViewContext)).status).toBe(200);

  await openCompanies(beforeSwitch);
  await beforeSwitch.getByRole('listitem').filter({ hasText: companyName })
    .getByRole('button', { name: 'Avaa yritys', exact: true }).click();
  await e2eElectron.performRelaunchingOperation(async () => {
    await beforeSwitch.getByRole('button', { name: 'Vaihda yritys', exact: true }).click();
  });
  const { page } = e2eElectron;
  await expect(page.getByRole('button', { name: `Vaihda yritystä. Aktiivinen yritys: ${companyName}` }))
    .toBeVisible();
  // Reissue the same read through Main with A's handle, without replacing it with B's.
  expect(await readOriginalThroughApp(page, originalPath, oldViewContext)).toEqual({
    status: 409, body: { code: 'WR_CONTEXT_CHANGED', error: expect.any(String) },
  });
  const currentViewContext = await readViewContext(page);
  expect(await readOriginalThroughApp(page, originalPath, currentViewContext)).toEqual({
    status: 403, body: { code: 'WR_FORBIDDEN', error: expect.any(String) },
  });
  await openList(page);
  await expect(page.getByText('Työraporttien lukemiseen ei ole oikeutta.', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('row').filter({ hasText: report.title })).toHaveCount(0);
  await expect(page.getByText(report.officeMessage, { exact: true })).toHaveCount(0);
  const denied = await e2eElectron.api.get(originalPath);
  expect(denied.status()).toBe(403);
  expect(await denied.json()).toMatchObject({ code: 'WR_FORBIDDEN' });
  const deniedList = await e2eElectron.api.get('/work-reports?handlingState=unhandled');
  expect(deniedList.status()).toBe(403);
  expect(await deniedList.json()).toMatchObject({ code: 'WR_FORBIDDEN' });
  const deniedWrite = await e2eElectron.api.put('/work-reports/' + report.reportId + '/office-notes', {
    data: {
      mutationId: '12345678-1234-4123-8123-123456789012', expectedRevision: null, officeNotes: syntheticOfficeNote,
    },
  });
  expect(deniedWrite.status()).toBe(403);
  expect(await deniedWrite.json()).toMatchObject({ code: 'WR_FORBIDDEN' });
});

test('DESK-WORK-REPORT-OFFICE-001 @recovery saves independent office edits and preserves the worker original after restart', async ({
  e2eElectron,
}) => {
  const report = readExpectedOriginal('bathroom');
  const before = e2eElectron.page;
  await openList(before);
  const original = await expectOriginalDto(before, report, await readViewContext(before));
  await before.getByRole('row').filter({ hasText: report.title }).getByRole('button').click();
  await before.getByRole('button', { name: 'Muokkaa', exact: true }).click();
  const correctedEntry = (page: Page) => page.getByRole('listitem').filter({
    has: page.locator('summary time[datetime="2026-01-13"]'),
  }).getByRole('textbox', { name: 'Tunnit', exact: true });
  await expect(correctedEntry(before)).toHaveValue('8');
  await correctedEntry(before).fill('7,25');
  const newDay = '2026-01-15';
  await before.getByRole('button', { name: 'Lisää kirjaus', exact: true }).click();
  const addedEntry = before.getByRole('listitem').filter({ has: before.getByText('Kirjaus 4', { exact: true }) });
  const calendar = addedEntry.locator('input[type=date]');
  await expect(calendar).toBeVisible();
  await calendar.fill(newDay);
  const datedEntry = (page: Page) => page.getByRole('listitem').filter({ has: page.locator('summary time[datetime="2026-01-15"]') });
  await expect(datedEntry(before).locator('summary time')).toHaveText('15.1.2026');
  await datedEntry(before).getByRole('textbox', { name: 'Työn kuvaus', exact: true }).fill('Synteettinen kalenterikoe');
  await datedEntry(before).getByRole('textbox', { name: 'Tunnit', exact: true }).fill('1');
  await before.getByRole('textbox', { name: 'Toimiston lisätiedot' }).fill(syntheticOfficeNote);
  await expect(before.getByRole('status').filter({ hasText: /^Tallennettu$/u })).toBeVisible();
  await before.getByRole('button', { name: 'Takaisin raporttiin', exact: true }).click();
  await before.getByRole('button', { name: 'Merkitse käsitellyksi', exact: true }).click();
  await expect(before.getByRole('button', { name: 'Palauta käsittelemättömäksi', exact: true })).toBeVisible();
  await expect(before.getByText(report.officeMessage, { exact: true })).toBeVisible();

  const previous = await e2eElectron.restart();
  const { page } = e2eElectron;
  expect(e2eElectron.runtime.runtimeInstanceId).not.toBe(previous.previousRuntimeInstanceId);
  const stale = await e2eElectron.api.put('/work-reports/' + report.reportId + '/office-notes', {
    headers: { 'x-eky-local-session': previous.previousSessionSecret },
    data: {
      mutationId: '12345678-1234-4123-8123-123456789013', expectedRevision: null, officeNotes: '',
    },
  });
  expect(stale.status()).toBe(401);
  await openList(page);
  const row = page.getByRole('row').filter({ hasText: report.title });
  await expect(row).toHaveCount(1);
  await row.getByRole('button').click();
  await expect(page.getByRole('button', { name: 'Palauta käsittelemättömäksi', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Toimiston lisätiedot' })).toHaveValue(syntheticOfficeNote);
  await page.getByRole('button', { name: 'Muokkaa', exact: true }).click();
  await expect(correctedEntry(page)).toHaveValue('7,25');
  await expect(datedEntry(page).locator('input[type=date]')).toHaveValue(newDay);
  await expect(datedEntry(page).locator('summary time')).toHaveText('15.1.2026');

  await page.getByRole('button', { name: 'Takaisin raporttiin', exact: true }).click();
  await page.getByRole('button', { name: 'Näytä alkuperäinen', exact: true }).click();
  await expect(page.getByText(report.officeMessage, { exact: true })).toBeVisible();
  expect(await expectOriginalDto(page, report, await readViewContext(page))).toEqual(original);
});
