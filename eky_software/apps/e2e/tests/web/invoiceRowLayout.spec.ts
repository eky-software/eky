import type { Locator } from '@playwright/test';
import { expect, test } from '../../src/fixtures/isolatedWebTest.js';
import { openInvoicingWorkspace, seedInvoiceJourneyPrerequisites } from '../../src/journeys/invoicingWebJourney.js';

const top = (locator: Locator) => locator.evaluate(element => element.getBoundingClientRect().top);
const height = (locator: Locator) => locator.evaluate(element => element.getBoundingClientRect().height);

test('INV-ROW-LAYOUT-001 keeps inputs and actions aligned as validation messages wrap and clear', async ({ e2eWeb }) => {
  const { page } = e2eWeb;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedInvoiceJourneyPrerequisites(e2eWeb);
  await openInvoicingWorkspace(page);
  await page.getByRole('button', { name: 'Uusi lasku', exact: true }).click();
  const row = page.getByRole('group', { name: 'Rivi 1', exact: true });
  const field = (name: string) => row.getByLabel(name, { exact: true });
  const discount = row.getByRole('button', { name: 'Alennus 1', exact: true });
  const quantity = field('Määrä');
  const price = field('Yksikköhinta');
  await field('Nimike').fill('Testityö');
  await quantity.fill('');
  await price.fill('');
  const initialHeight = await height(row);
  const initialOffset = await top(field('Nimike')) - await top(row);
  await page.getByRole('button', { name: 'Tallenna', exact: true }).click();
  await expect(row.getByRole('alert')).toHaveCount(2);

  for (const width of [1440, 720]) {
    await page.setViewportSize({ width, height: 900 });
    const rowTop = await top(row);
    const rowHeight = await height(row);
    expect(rowHeight).toBeGreaterThan(initialHeight);
    for (const control of [field('Nimike'), quantity, field('Yksikkö'), price, field('ALV %')]) {
      expect(await top(control) - rowTop).toBe(initialOffset);
    }
    const center = await top(quantity) + await height(quantity) / 2;
    expect(await top(discount) + await height(discount) / 2).toBe(center);
    for (const message of await row.getByRole('alert').all()) {
      const wrapped = await message.evaluate(element => {
        const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
        return element.clientHeight > lineHeight && element.scrollWidth <= element.clientWidth;
      });
      expect(wrapped).toBe(true);
      expect(await top(message)).toBeGreaterThanOrEqual(await top(quantity) + await height(quantity));
      expect(await top(message) + await height(message)).toBeLessThanOrEqual(rowTop + rowHeight);
    }
  }

  await quantity.fill('1');
  await price.fill('12');
  await expect(row.getByRole('alert')).toHaveCount(0);
  expect(await height(row)).toBe(initialHeight);

  await page.setViewportSize({ width: 1440, height: 900 });
  await discount.click();
  const type = field('Alennus');
  const value = field('Alennuksen arvo');
  await type.selectOption('percentage');
  await value.fill('150');
  await expect(row.getByRole('alert')).toHaveCount(1);
  expect(await top(type)).toBe(await top(value));
  expect(await height(type)).toBe(await height(value));
});
