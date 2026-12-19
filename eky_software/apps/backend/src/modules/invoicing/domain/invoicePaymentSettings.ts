import { InvoicePaymentSettingsError } from './invoicePaymentSettingsError.js';

export interface InvoicePaymentSettings {
  defaultLatePaymentInterestBasisPoints: number;
  defaultReminderPeriodDays: number;
}

export interface StoredInvoicePaymentSettings extends InvoicePaymentSettings {
  companyId: string;
  createdAt: string;
  updatedAt: string;
}

export const maxLatePaymentInterestBasisPoints = 10_000;
// Previously persisted defaults may exceed today's limit and must remain correctable.
const legacyMaxLatePaymentInterestBasisPoints = 100_000;
export const maxReminderPeriodDays = 365;

function requireIntegerInRange(
  value: number,
  fieldName: string,
  minimum: number,
  maximum: number,
): void {
  if (!Number.isSafeInteger(value)) {
    throw new InvoicePaymentSettingsError(`${fieldName} must be a safe integer.`);
  }

  if (value < minimum || value > maximum) {
    throw new InvoicePaymentSettingsError(
      `${fieldName} must be between ${minimum} and ${maximum}.`,
    );
  }
}

export function validateInvoicePaymentSettings(
  settings: InvoicePaymentSettings,
): void {
  validatePaymentSettingsRange(settings, maxLatePaymentInterestBasisPoints);
}

export function validateStoredInvoicePaymentSettings(
  settings: StoredInvoicePaymentSettings,
): void {
  validatePaymentSettingsRange(settings, legacyMaxLatePaymentInterestBasisPoints);
}

function validatePaymentSettingsRange(
  settings: InvoicePaymentSettings,
  maximumInterest: number,
): void {
  requireIntegerInRange(
    settings.defaultLatePaymentInterestBasisPoints,
    'Default late payment interest',
    0,
    maximumInterest,
  );
  requireIntegerInRange(
    settings.defaultReminderPeriodDays,
    'Default reminder period days',
    0,
    maxReminderPeriodDays,
  );
}
