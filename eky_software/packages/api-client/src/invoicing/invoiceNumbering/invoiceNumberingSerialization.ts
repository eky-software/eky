import { readFiscalYearLabel } from './invoiceNumberingFiscalYearLabel.js';
import type {
  ActivateInvoiceNumberingSeriesRequest,
  InvoiceNumberingSeriesActivationPreviewQuery,
  UpdateInvoiceNumberingSettingsRequest,
} from './invoiceNumberingTypes.js';

export function serializeInvoiceNumberingSettingsInput(
  input: UpdateInvoiceNumberingSettingsRequest,
): UpdateInvoiceNumberingSettingsRequest {
  return {
    mode: input.mode,
    fiscalYearStartMonth: input.fiscalYearStartMonth,
    ...readFiscalYearLabel(input.mode, input.fiscalYearLabel),
    sequencePadding: input.sequencePadding,
    firstSequenceNumber: input.firstSequenceNumber,
  };
}

export function serializeInvoiceNumberingSeriesActivationPreviewQuery(
  query: InvoiceNumberingSeriesActivationPreviewQuery,
): string {
  return new URLSearchParams({
    mode: query.mode,
    fiscalYearStartMonth: String(query.fiscalYearStartMonth),
    ...readFiscalYearLabel(query.mode, query.fiscalYearLabel),
    sequencePadding: String(query.sequencePadding),
    previewDate: query.previewDate,
  }).toString();
}

export function serializeActivateInvoiceNumberingSeriesInput(
  input: ActivateInvoiceNumberingSeriesRequest,
): ActivateInvoiceNumberingSeriesRequest {
  const serialized: ActivateInvoiceNumberingSeriesRequest = {
    confirmation: input.confirmation,
    currentRevision: input.currentRevision,
    ...serializeInvoiceNumberingSettingsInput(input),
    reasonCode: input.reasonCode,
  };

  if (input.reasonNote !== undefined) {
    serialized.reasonNote = input.reasonNote;
  }

  return serialized;
}
