import { expect, test } from '../../src/fixtures/isolatedElectronTest.js';
import { createApprovedInvoiceWithPdf } from '../../src/journeys/invoicingApiJourney.js';
import { openInvoicingWorkspace } from '../../src/journeys/invoicingWebJourney.js';

test('INV-LIST-VISIBILITY-DESKTOP-001 @critical keeps the original and its credit together', async ({
  e2eElectron: { api, page },
}) => {
  const { invoiceId, invoiceNumber } = await createApprovedInvoiceWithPdf(api);
  const markSent = async (id: string) => {
    const response = await api.post('/invoices/' + id + '/mark-sent', {
      data: { deliveryMethod: 'manual' },
    });
    expect(response.status()).toBe(200);
  };
  await markSent(invoiceId);
  await openInvoicingWorkspace(page);
  const table = (name: string) => page.getByRole('table', { name, exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const sent = table('Lähetetyt laskut');
  await sent.getByRole('button', { name: 'Poista listalta' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('maksamatta');
  await dialog.getByRole('button', { name: 'Peruuta', exact: true }).click();
  await expect(sent).toContainText(invoiceNumber);

  const draft = await api.post('/invoices/' + invoiceId + '/credit-draft');
  expect(draft.status()).toBe(201);
  const { creditInvoiceDraft } = await draft.json();
  const approval = await api.post('/invoice-drafts/' + creditInvoiceDraft.id + '/approve-credit');
  expect(approval.status()).toBe(200);
  const { approvedInvoice: credit } = await approval.json();
  const pdf = await api.post('/invoices/' + credit.invoiceId + '/pdf');
  expect([200, 201]).toContain(pdf.status());
  await markSent(credit.invoiceId);

  await button('Oma yritys').click();
  await page.getByRole('checkbox', { name: 'Näytä poistetut lähetetyt laskut' }).check();
  await expect(page.getByText('Laskulistan asetus tallennettu.')).toBeVisible();
  await openInvoicingWorkspace(page);
  const credited = table('Hyvitetyt laskut');
  const removed = table('Poistetut lähetetyt laskut');
  for (const [source, action, target, result] of [
    [credited, 'Poista listalta', removed, 'Lasku poistettiin listalta.'],
    [removed, 'Palauta listalle', credited, 'Lasku palautettiin listalle.'],
  ] as const) {
    await expect(source).toContainText(invoiceNumber);
    await expect(source).toContainText(credit.invoiceNumber);
    if (source === removed) {
      await expect(source.getByRole('button', { name: 'Laskunumero ' + invoiceNumber })).toBeDisabled();
      await expect(source.getByRole('button', { name: 'Hyvityslasku ' + credit.invoiceNumber })).toBeDisabled();
    }
    await source.getByRole('button', { name: action, exact: true }).click();
    await expect(dialog).toContainText(credit.invoiceNumber);
    const submit = dialog.getByRole('button', { name: action, exact: true });
    const field = dialog.getByRole('textbox');
    await field.fill(credit.invoiceNumber);
    await expect(submit).toBeDisabled();
    await field.fill(invoiceNumber);
    await submit.click();
    await expect(dialog).toContainText(result);
    await dialog.getByRole('button', { name: 'Sulje', exact: true }).click();
    await expect(source).toHaveCount(0);
    await expect(target).toContainText(invoiceNumber);
    await expect(target).toContainText(credit.invoiceNumber);
  }
  expect(await (await api.get('/invoices/' + invoiceId)).json()).toMatchObject({
    invoice: { invoiceNumber, status: 'sent', paymentState: 'unpaid' },
  });
});

test('INV-INTEREST-DESKTOP-001 @critical accepts 0 to 100 percent without changing the saved rate on invalid input', async ({
  e2eElectron: { api, page },
}) => {
  await page.getByRole('button', { name: 'Oma yritys', exact: true }).click();
  const rate = page.getByRole('textbox', { name: /^Oletusviivästyskorko %/ });
  const save = page.getByRole('button', { name: 'Tallenna maksuehtoasetukset' });
  const saved = page.getByText('Maksuehtoasetukset tallennettu.', { exact: true });
  for (const [value, expected] of [['9,50', 950], ['100,01', 950], ['100', 10000], ['0', 0]] as const) {
    await rate.fill(value);
    await save.click();
    if (value === '100,01') {
      await expect(page.getByText(/Anna viivästyskorko väliltä/)).toBeVisible();
    } else {
      await expect(saved).toBeVisible();
    }
    const response = await api.get('/invoice-payment-settings');
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({
      invoicePaymentSettings: { defaultLatePaymentInterestBasisPoints: expected },
    });
  }
});
