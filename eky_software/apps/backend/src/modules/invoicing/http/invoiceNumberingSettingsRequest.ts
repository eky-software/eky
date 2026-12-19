import {
  hasOnlyAllowedFields,
  isRecord,
} from '../../../http/requestBody.js';
import {
  isFiscalYearLabel,
  type InvoiceNumberingSettings,
} from '../domain/invoiceNumbering.js';

export type UpdateInvoiceNumberingSettingsRequest = InvoiceNumberingSettings;

const allowedInvoiceNumberingSettingsFields = new Set([
  'mode',
  'fiscalYearStartMonth',
  'fiscalYearLabel',
  'sequencePadding',
  'firstSequenceNumber',
]);

export class InvoiceNumberingSettingsRequestValidationError extends Error {
  constructor() {
    super('Invalid invoice numbering settings body.');
    this.name = 'InvoiceNumberingSettingsRequestValidationError';
  }
}

function assertAllowedFields(value: Record<string, unknown>): void {
  if (!hasOnlyAllowedFields(value, allowedInvoiceNumberingSettingsFields)) {
    throw new InvoiceNumberingSettingsRequestValidationError();
  }
}

export function readInvoiceNumberingMode(
  mode: unknown,
  fiscalYearLabel: unknown,
): Pick<InvoiceNumberingSettings, 'mode' | 'fiscalYearLabel'> | undefined {
  if (
    mode !== 'calendarYearSequence' &&
    mode !== 'fiscalYearSequence' &&
    mode !== 'plainSequence'
  ) {
    return undefined;
  }

  if (fiscalYearLabel === undefined) {
    return { mode };
  }
  if (
    !isFiscalYearLabel(fiscalYearLabel) ||
    (fiscalYearLabel === 'end' && mode !== 'fiscalYearSequence')
  ) {
    return undefined;
  }

  return { mode, fiscalYearLabel };
}

function readSafeInteger(
  value: Record<string, unknown>,
  fieldName: string,
): number {
  const fieldValue = value[fieldName];

  if (typeof fieldValue === 'number' && Number.isSafeInteger(fieldValue)) {
    return fieldValue;
  }

  throw new InvoiceNumberingSettingsRequestValidationError();
}

export function parseUpdateInvoiceNumberingSettingsRequest(
  body: unknown,
): UpdateInvoiceNumberingSettingsRequest {
  if (!isRecord(body)) {
    throw new InvoiceNumberingSettingsRequestValidationError();
  }

  assertAllowedFields(body);
  const numberingMode = readInvoiceNumberingMode(body.mode, body.fiscalYearLabel);
  if (numberingMode === undefined) {
    throw new InvoiceNumberingSettingsRequestValidationError();
  }

  return {
    ...numberingMode,
    fiscalYearStartMonth: readSafeInteger(body, 'fiscalYearStartMonth'),
    sequencePadding: readSafeInteger(body, 'sequencePadding'),
    firstSequenceNumber: readSafeInteger(body, 'firstSequenceNumber'),
  };
}
