import { readFileSync } from 'node:fs';

import type { Page } from '@playwright/test';

import { createSyntheticCompanySettingsInput } from '../../src/data/syntheticBusinessInputs.js';
import { expect, test } from '../../src/fixtures/isolatedElectronTest.js';

test.use({ e2eWorkReportProfile: 'fetch' });

function secondEntry(page: Page) {
  return page.getByRole('listitem').filter({ has: page.getByText('Kirjaus 2 · 2026-01-13', { exact: true }) })
    .getByRole('textbox', { name: 'Tunnit', exact: true });
}

test('DESK-WORK-REPORT-FETCH-001 @recovery fetches one bathroom twice and retains the independent office hours after restart', async ({ e2eElectron }) => {
  const report = JSON.parse(readFileSync(new URL('../../../work-report-relay/test/fixtures/bathroom.json', import.meta.url), 'utf8')) as
    { reportId: string; title: string; entries: { workHoursHundredths: number }[] };
  const dto = '/work-reports/' + report.reportId;
  const { page, api } = e2eElectron;
  const settings = await api.put('/company-settings', { data: createSyntheticCompanySettingsInput() });
  expect(settings.status()).toBe(200);
  await page.getByRole('button', { name: 'Oma yritys', exact: true }).click();
  await page.getByRole('button', { name: 'Avaa yritysparin vahvistus', exact: true }).click();
  await expect(page.getByText('Yrityspari vahvistettiin ja raporttien haku sallittiin tähän työtilaan.', { exact: true })).toBeVisible();
  expect((await api.get(dto)).status()).toBe(404);
  await page.getByRole('button', { name: 'Työraportit', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: report.title });
  await expect(row).toHaveCount(0);
  const start = page.getByRole('button', { name: 'Hae raportit', exact: true });
  for (const [added, duplicate] of [[1, 0], [0, 1]] as const) {
    await start.click();
    await expect(page.getByText(`Uusia tallennettuja raportteja ${added}. Aiemmin vastaanotettuja ${duplicate}.`, { exact: true })).toBeVisible();
    await expect(page.getByText('Haku valmistui.', { exact: true })).toBeVisible();
    await expect(row).toHaveCount(1);
  }
  const list = await api.get('/work-reports?handlingState=unhandled');
  expect(list.status()).toBe(200);
  expect(await list.json()).toMatchObject({ workReportPage: { totalCount: 1 } });
  const original = await api.get(dto + '/original');
  expect(original.status()).toBe(200);
  const received = await original.json();
  expect(received.originalWorkReport.report).toEqual(report);

  await row.getByRole('button').click();
  await page.getByRole('button', { name: 'Muokkaa', exact: true }).click();
  await expect(secondEntry(page)).toHaveValue('8');
  await secondEntry(page).fill('7,25');
  await expect(page.getByRole('status').filter({ hasText: /^Tallennettu$/u })).toBeVisible();

  const previous = await e2eElectron.restart();
  expect(e2eElectron.runtime.runtimeInstanceId).not.toBe(previous.previousRuntimeInstanceId);
  const next = e2eElectron.page;
  const reopenedApi = e2eElectron.api;
  expect((await reopenedApi.get(dto, { headers: { 'x-eky-local-session': previous.previousSessionSecret } })).status()).toBe(401);
  await next.getByRole('button', { name: 'Työraportit', exact: true }).click();
  await expect(next.getByRole('button', { name: 'Hae raportit', exact: true })).toBeEnabled();
  const reopenedRow = next.getByRole('row').filter({ hasText: report.title });
  await expect(reopenedRow).toHaveCount(1);
  await reopenedRow.getByRole('button').click();
  const recordedHours = next.locator('dl > div').filter({ has: next.getByText('Kirjattu työaika', { exact: true }) });
  await expect(recordedHours.getByRole('definition')).toHaveText('19,25 h');
  await expect(recordedHours.getByRole('definition')).toBeVisible();
  await next.getByRole('button', { name: 'Muokkaa', exact: true }).click();
  await expect(secondEntry(next)).toHaveValue('7,25');
  await next.getByRole('button', { name: 'Takaisin raporttiin', exact: true }).click();
  await next.getByRole('button', { name: 'Näytä alkuperäinen', exact: true }).click();
  await expect(recordedHours.getByRole('definition')).toHaveText('20 h');
  await expect(recordedHours.getByRole('definition')).toBeVisible();
  const waterproofing = next.getByRole('listitem').filter({ has: next.getByText('Vedeneristys', { exact: true }) });
  await expect(waterproofing.getByRole('heading', { name: '13.1.2026', exact: true })).toBeVisible();
  await expect(waterproofing.getByText('8 h', { exact: true })).toBeVisible();
  const detail = await reopenedApi.get(dto);
  expect(detail.status()).toBe(200);
  const content = (await detail.json()).workReport.content;
  expect(content.source).toBe('workingCopy');
  expect(content.value.entries.map((entry: { workHoursHundredths: number }) => entry.workHoursHundredths)).toEqual([400, 725, 800]);
  const unchanged = await reopenedApi.get(dto + '/original');
  expect(unchanged.status()).toBe(200);
  expect(await unchanged.json()).toEqual(received);
  expect(report.entries.map(entry => entry.workHoursHundredths)).toEqual([400, 800, 800]);
});
