import type { Locator, Page, TestInfo } from '@playwright/test';

import { e2eWorkReportJointDemoScenario } from '../../../backend/e2e/e2eWorkReportRecipient.js';
import type { OriginalWorkReportView } from '../../../backend/src/modules/workReports/application/readWorkReportOriginal.js';
import { compareWorkReportJointOriginal, type WorkReportJointOriginalRead } from '../../src/data/compareWorkReportJointOriginal.js';
import { expect, test } from '../../src/fixtures/isolatedElectronTest.js';

test.use({ e2eWorkReportProfile: 'jointDemo' });

test(`${e2eWorkReportJointDemoScenario} opens both Android originals after restart`, async ({ e2eElectron }, testInfo) => {
  const originals = e2eElectron.jointWorkReportOriginals;
  if (originals === undefined || originals.length !== 2) throw new Error('WR_JOINT_RECEPTION_EVIDENCE_MISSING');
  const previous = await e2eElectron.restart();
  const listRoute = '/work-reports?handlingState=unhandled';
  if (e2eElectron.runtime.runtimeInstanceId === previous.previousRuntimeInstanceId ||
      (await e2eElectron.api.get(listRoute, { headers: { 'x-eky-local-session': previous.previousSessionSecret } })).status() !== 401) {
    throw new Error('WR_JOINT_RESTART_SESSION_NOT_REPLACED');
  }

  const { page } = e2eElectron;
  await page.getByRole('button', { name: 'Työraportit', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Työraportit', exact: true })).toBeVisible();
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(3);
  const ordered = [...originals].sort((left, right) =>
    compareAscii(right.received.cloudReceivedAt, left.received.cloudReceivedAt) ||
    compareAscii(left.report.reportId, right.report.reportId));
  for (const [index, original] of ordered.entries()) {
    await openAndCompareOriginal(page, rows.nth(index + 1), original, index + 1, testInfo);
    await page.getByRole('button', { name: 'Takaisin raporttiin', exact: true }).click();
    await page.getByRole('button', { name: 'Takaisin työraportteihin', exact: true }).click();
    await expect(rows).toHaveCount(3);
  }
});

async function openAndCompareOriginal(
  page: Page, row: Locator, expected: OriginalWorkReportView, position: number, testInfo: TestInfo,
) {
  let stage = 'open';
  try {
    await row.getByRole('button', { name: expected.report.title, exact: true }).click();
    await page.getByRole('button', { name: 'Näytä alkuperäinen', exact: true }).click();
    await expect(page.getByRole('heading', { level: 3, name: expected.report.title, exact: true })).toBeVisible();
    stage = 'visibleReceipts';
    const original = page.getByRole('article');
    await expect(original.locator(`time[datetime="${expected.received.cloudReceivedAt}"]`)).toBeVisible();
    await expect(original.locator(`time[datetime="${expected.received.localImportedAt}"]`)).toBeVisible();
    if (expected.report.officeMessage?.trim()) {
      await expect(original.getByText(expected.report.officeMessage, { exact: true })).toBeVisible();
    }
    stage = 'protocolRead';
    const response = await page.evaluate(async (reportId): Promise<WorkReportJointOriginalRead> => {
      try {
        const context = await window.ekyDesktop?.readWorkReportViewContext?.();
        if (typeof context !== 'string') return { kind: 'viewContextMissing' };
        const route = `eky://app/work-reports/${reportId}/original`;
        const response = await fetch(route, {
          headers: { 'X-Eky-Work-Report-Context': context },
        });
        const receipt = { kind: 'response', status: response.status, urlMatches: response.url === route } as const;
        try {
          return { ...receipt, json: 'read', body: await response.json() as unknown };
        } catch {
          return { ...receipt, json: 'unreadable' };
        }
      } catch {
        return { kind: 'dispatchFailed' };
      }
    }, expected.report.reportId);
    const comparison = compareWorkReportJointOriginal(response, expected);
    await testInfo.attach('work-report-original-comparison-' + position, {
      body: JSON.stringify(comparison),
      contentType: 'application/json',
    });
    if (comparison.httpStatus !== 200 || comparison.urlMatches !== true ||
        comparison.idMatches !== true || comparison.exactDtoMatches !== true) throw new Error();
  } catch {
    throw new Error('WR_JOINT_ORIGINAL_COMPARE_FAILED: ' + stage);
  }
}

function compareAscii(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
