import type { JSHandle, Locator, Page } from '@playwright/test';
import { uiText } from '../../../web/src/i18n/fi.js';
import { expect, test } from '../../src/fixtures/isolatedWebTest.js';

interface DialogProbe {
  close(): void;
  releaseStatus(): void;
}

async function withProbe(page: Page, check: (probe: Locator, handle: JSHandle<DialogProbe>) => Promise<void>) {
  const handle = await page.evaluateHandle(async () => {
    const path = '/src/features/workReports/components/WorkReportWorkspaceDialog.testMount.ts';
    const { mountWorkReportWorkspaceDialogProbe } = await import(path) as { mountWorkReportWorkspaceDialogProbe(): DialogProbe };
    return mountWorkReportWorkspaceDialogProbe();
  });
  let failure: { error: unknown } | undefined;
  try {
    await check(page.getByRole('region', { name: 'Work Report workspace dialog probe' }), handle);
  } catch (error) { failure = { error }; }
  finally {
    try { await handle.evaluate(controller => controller.close()); }
    catch (error) { failure ??= { error }; }
    try { await handle.dispose(); }
    catch (error) { failure ??= { error }; }
  }
  if (failure !== undefined) throw failure.error;
}

for (const view of ['editor', 'original'] as const) {
  test(`DESK-WORK-REPORT-FOCUS-001 keeps the ${view} behind the company dialog after a delayed status reply`, async ({ e2eWeb }) => {
    const { page } = e2eWeb;
    await withProbe(page, async (probe, handle) => {
      const labels = uiText.workReports;
      const opener = probe.getByRole('button', { name: uiText.workspaces.selectorLabel('Synthetic company'), exact: true });
      await probe.getByRole('button', { name: 'Synthetic focus report', exact: true }).click();
      await probe.getByRole('button', { name: view === 'editor' ? labels.editor.open : labels.openOriginal, exact: true }).click();
      const back = probe.getByText(labels.backToReport, { exact: true });
      const content = probe.getByText(view === 'editor' ? labels.editor.localVersion : labels.originalHeading, { exact: true });
      await expect(content).toBeVisible();
      await opener.click();
      const dialog = probe.getByRole('dialog', { name: uiText.workspaces.heading });
      const close = dialog.getByRole('button', { name: uiText.workspaces.close, exact: true });
      await expect(dialog.getByText(uiText.workspaces.loading, { exact: true })).toBeVisible();
      await expect(back).toHaveCount(0);
      await close.focus();
      await expect(close).toBeFocused();

      await handle.evaluate(controller => controller.releaseStatus());
      await expect(dialog.getByText(uiText.workspaces.loading, { exact: true })).toHaveCount(0);
      await expect(back).toBeVisible();
      await expect(close).toBeFocused();
      await back.evaluate(button => (button as HTMLButtonElement).focus());
      await expect(close).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
      await close.focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();
      await expect(content).toBeVisible();
    });
  });
}

test('DESK-WORK-REPORT-LAYOUT-001 keeps entry and material controls aligned above validation messages', async ({ e2eWeb }) => {
  const { page } = e2eWeb;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1300, height: 900 });
  await withProbe(page, async probe => {
    const labels = uiText.workReports;
    const field = (name: string) => probe.getByLabel(name, { exact: true });
    const top = (name: string) => field(name).evaluate(element => element.getBoundingClientRect().top);
    await probe.getByRole('button', { name: 'Synthetic focus report', exact: true }).click();
    await probe.getByRole('button', { name: labels.editor.open, exact: true }).click();
    await expect(field(labels.editor.siteName)).toHaveAttribute('aria-invalid', 'true');
    const titleTop = await top(labels.title);
    for (const name of [labels.editor.siteName, labels.address, labels.organization]) {
      expect(await top(name)).toBe(titleTop);
    }

    await field(labels.editor.hours).fill('1,234');
    await expect(field(labels.editor.hours)).toHaveAttribute('aria-invalid', 'true');
    expect(await top(labels.editor.hours)).toBe(await top(labels.editor.date));

    await probe.getByRole('button', { name: labels.editor.addMaterial }).click();
    await field(labels.material).fill('Laasti');
    await field(labels.editor.unit).fill('kg');
    await field(labels.quantity).fill('1,234');
    await expect(field(labels.quantity)).toHaveAttribute('aria-invalid', 'true');
    const materialTop = await top(labels.material);
    expect(await top(labels.quantity)).toBe(materialTop);
    expect(await top(labels.editor.unit)).toBe(materialTop);
    const remove = probe.getByRole('button', { name: labels.editor.removeMaterial });
    const buttonTop = () => remove.evaluate(element => element.getBoundingClientRect().top);
    expect(await buttonTop()).toBe(materialTop);

    // In two columns the unit and remove button wrap to a second visual row.
    await field(labels.quantity).fill('2');
    await page.setViewportSize({ width: 540, height: 900 });
    const rowDistance = async () => await top(labels.editor.unit) - await top(labels.material);
    const before = await rowDistance();
    expect(before).toBeGreaterThan(0);
    expect(await buttonTop()).toBe(await top(labels.editor.unit));
    await field(labels.editor.unit).fill('!');
    await expect(field(labels.editor.unit)).toHaveAttribute('aria-invalid', 'true');
    expect(await rowDistance()).toBe(before);
    expect(await buttonTop()).toBe(await top(labels.editor.unit));
  });
});
