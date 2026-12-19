import { describe, expect, it } from 'vitest';

import {
  validateInvoicePaymentSettings,
} from './invoicePaymentSettings.js';
import { InvoicePaymentSettingsError } from './invoicePaymentSettingsError.js';

describe('invoice payment settings domain rules', () => {
  it.each([0, 950, 10_000])('accepts a rate of %i basis points', (rate) => {
    expect(() =>
      validateInvoicePaymentSettings({
        defaultLatePaymentInterestBasisPoints: rate,
        defaultReminderPeriodDays: 8,
      }),
    ).not.toThrow();
  });

  it('rejects negative values', () => {
    expect(() =>
      validateInvoicePaymentSettings({
        defaultLatePaymentInterestBasisPoints: -1,
        defaultReminderPeriodDays: 8,
      }),
    ).toThrow(InvoicePaymentSettingsError);
    expect(() =>
      validateInvoicePaymentSettings({
        defaultLatePaymentInterestBasisPoints: 950,
        defaultReminderPeriodDays: -1,
      }),
    ).toThrow(InvoicePaymentSettingsError);
  });

  it('rejects non-integer values', () => {
    expect(() =>
      validateInvoicePaymentSettings({
        defaultLatePaymentInterestBasisPoints: 950.5,
        defaultReminderPeriodDays: 8,
      }),
    ).toThrow(InvoicePaymentSettingsError);
  });

  it('rejects values above 100 percent or 365 days', () => {
    expect(() =>
      validateInvoicePaymentSettings({
        defaultLatePaymentInterestBasisPoints: 10_001,
        defaultReminderPeriodDays: 8,
      }),
    ).toThrow(InvoicePaymentSettingsError);
    expect(() =>
      validateInvoicePaymentSettings({
        defaultLatePaymentInterestBasisPoints: 950,
        defaultReminderPeriodDays: 366,
      }),
    ).toThrow(InvoicePaymentSettingsError);
  });
});
