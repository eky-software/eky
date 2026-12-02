import { uiText } from '../../../web/src/i18n/fi.js';
import { expect, test } from '../../src/fixtures/isolatedWebTest.js';

interface DialogProbe {
  close(): void;
  releaseStatus(): void;
}

for (const view of ['editor', 'original'] as const) {
  test(`DESK-WORK-REPORT-FOCUS-001 keeps the ${view} behind the company dialog after a delayed status reply`, async ({ e2eWeb }) => {
    const { page } = e2eWeb;
    const handle = await page.evaluateHandle(async () => {
      const path = '/src/features/workReports/components/WorkReportWorkspaceDialog.testMount.ts';
      const { mountWorkReportWorkspaceDialogProbe } = await import(path) as { mountWorkReportWorkspaceDialogProbe(): DialogProbe };
      return mountWorkReportWorkspaceDialogProbe();
    });
    let failure: { error: unknown } | undefined;
    try {
      const probe = page.getByRole('region', { name: 'Work Report workspace dialog probe' });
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
    } catch (error) { failure = { error }; }
    finally {
      try { await handle.evaluate(controller => controller.close()); }
      catch (error) { failure ??= { error }; }
      try { await handle.dispose(); }
      catch (error) { failure ??= { error }; }
    }
    if (failure !== undefined) throw failure.error;
  });
}
