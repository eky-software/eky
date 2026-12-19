import { createHash } from 'node:crypto';

import {
  expect,
  test,
  type IsolatedWebHarness,
} from '../../src/fixtures/isolatedWebTest.js';
import { markCurrentInvoicePaidThroughUi } from '../../src/journeys/invoicePaymentJourney.js';
import {
  approveCurrentInvoiceDraft,
  createCurrentInvoicePdf,
  createInvoiceDraftThroughUi,
  markCurrentInvoiceSentManually,
  openInvoicingWorkspace,
  seedInvoiceJourneyPrerequisites,
} from '../../src/journeys/invoicingWebJourney.js';

test('INV-LIST-VISIBILITY-001 @critical hides and restores a paid invoice using its exact number', async ({
  e2eWeb,
}) => {
  const { page, api } = e2eWeb;
  const customer = await seedInvoiceJourneyPrerequisites(e2eWeb);
  await createInvoiceDraftThroughUi(page, {
    customerId: customer.customerId,
    subject: 'Synthetic list visibility',
  });
  const { invoiceId, invoiceNumber } = await approveCurrentInvoiceDraft(page);
  await createCurrentInvoicePdf(page);
  await markCurrentInvoiceSentManually(page);
  const payment = await markCurrentInvoicePaidThroughUi(page, '2026-07-30');
  expect(payment).toMatchObject({ invoiceId, invoiceNumber, paymentState: 'paid' });
  const original = await readInvoiceEvidence(e2eWeb, invoiceId);

  await page.reload();
  await openInvoicingWorkspace(page);
  const invoiceLink = page.getByRole('button', {
    name: `Laskunumero ${invoiceNumber}`,
    exact: true,
  });
  const paid = page.getByRole('table', { name: 'Maksetut laskut', exact: true })
    .getByRole('row').filter({ has: invoiceLink });
  const hidden = page.getByRole('table', { name: 'Poistetut lähetetyt laskut', exact: true })
    .getByRole('row').filter({ has: invoiceLink });
  await expect(paid).toContainText('Maksettu');
  await paid.getByRole('button', { name: 'Poista listalta', exact: true }).click();
  const hide = page.getByRole('dialog', {
    name: `Poistetaanko lasku ${invoiceNumber} listalta?`,
    exact: true,
  });
  const hideButton = hide.getByRole('button', { name: 'Poista listalta', exact: true });
  const numberLabel = `Vahvista kirjoittamalla alkuperäinen laskunumero ${invoiceNumber}`;
  const number = hide.getByRole('textbox', { name: numberLabel, exact: true });
  await number.fill(`0${invoiceNumber}`);
  await expect(hideButton).toBeDisabled();
  await number.fill(invoiceNumber);
  await hideButton.click();
  await expect(hide.getByText('Lasku poistettiin listalta.', { exact: true })).toBeVisible();
  await hide.getByRole('button', { name: 'Sulje', exact: true }).click();
  await expect(page.getByText('Maksettuja laskuja ei ole vielä.', { exact: true })).toBeVisible();
  await expect(invoiceLink).toHaveCount(0);
  expect(await readInvoiceEvidence(e2eWeb, invoiceId)).toEqual(original);

  await page.getByRole('button', { name: 'Oma yritys', exact: true }).click();
  const preference = page.getByRole('checkbox', {
    name: 'Näytä poistetut lähetetyt laskut',
    exact: true,
  });
  await expect(preference).not.toBeChecked();
  await preference.check();
  await expect(page.getByText('Laskulistan asetus tallennettu.', { exact: true })).toBeVisible();
  await page.reload();
  await openInvoicingWorkspace(page);
  await expect(hidden).toContainText('Maksettu');
  await expect(invoiceLink).toBeDisabled();
  expect((await api.delete('/invoices/' + invoiceId + '/payment')).status()).toBe(409);
  expect(await readInvoiceEvidence(e2eWeb, invoiceId)).toEqual(original);
  await expect(page.getByText('Maksettuja laskuja ei ole vielä.', { exact: true })).toBeVisible();
  await hidden.getByRole('button', { name: 'Palauta listalle', exact: true }).click();
  const restore = page.getByRole('dialog', {
    name: `Palautetaanko lasku ${invoiceNumber} listalle?`,
    exact: true,
  });
  const restoreButton = restore.getByRole('button', { name: 'Palauta listalle', exact: true });
  await expect(restoreButton).toBeDisabled();
  await restore.getByRole('textbox', { name: numberLabel, exact: true }).fill(invoiceNumber);
  await restoreButton.click();
  await expect(restore.getByText('Lasku palautettiin listalle.', { exact: true })).toBeVisible();
  await restore.getByRole('button', { name: 'Sulje', exact: true }).click();
  await expect(paid).toContainText('Maksettu');
  await expect(page.getByText('Listalta poistettuja lähetettyjä laskuja ei ole.', {
    exact: true,
  })).toBeVisible();
  expect(await readInvoiceEvidence(e2eWeb, invoiceId)).toEqual(original);

  const response = await api.get('/activity?category=invoicing&pageSize=100');
  expect(response.status()).toBe(200);
  const { activityItems } = await response.json() as { activityItems: { type: string }[] };
  const changes = activityItems.filter(({ type }) =>
    type === 'invoice.listHidden' || type === 'invoice.listRestored',
  );
  const reference = { kind: 'invoiceNumber', value: invoiceNumber };
  expect(changes).toMatchObject([
    { type: 'invoice.listRestored', reference, outcome: 'success' },
    { type: 'invoice.listHidden', reference, outcome: 'success' },
  ]);
  expect(JSON.stringify(changes)).not.toContain('local-owner');
  expect(JSON.stringify(changes)).not.toContain(invoiceId);
});

async function readInvoiceEvidence({ api }: IsolatedWebHarness, invoiceId: string) {
  const path = `/invoices/${invoiceId}`;
  const [detail, history, pdf] = await Promise.all([
    api.get(path),
    api.get(path + '/delivery-events'),
    api.get(path + '/pdf'),
  ]);
  expect([detail.status(), history.status(), pdf.status()]).toEqual([200, 200, 200]);
  expect(await detail.json()).toMatchObject({
    invoice: { id: invoiceId, status: 'sent', paymentState: 'paid', paidOn: '2026-07-30' },
  });
  expect(await history.json()).toMatchObject({
    events: [{ status: 'succeeded' }],
  });
  return {
    invoice: createHash('sha256').update(await detail.body()).digest('hex'),
    history: createHash('sha256').update(await history.body()).digest('hex'),
    pdf: createHash('sha256').update(await pdf.body()).digest('hex'),
  };
}
