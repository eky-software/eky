import type {
  ActivateInvoiceNumberingSeriesRequest,
  InvoiceNumberingSeriesActivationPreviewQuery,
  InvoiceNumberingSeriesOverviewView,
  InvoiceNumberingSeriesReasonCode,
  UpdateInvoiceNumberingSettingsRequest,
} from '@eky/api-client';

import {
  invoiceNumberingModeOptions,
  invoiceNumberingYearSelection,
  toInvoiceNumberingSettingsForm,
  type InvoiceNumberingSettingsForm,
} from './invoiceNumberingSettingsFormModel.js';

export const invoiceNumberingSeriesReasonCodeOptions: InvoiceNumberingSeriesReasonCode[] =
  [
    'legalRequirement',
    'accountingRequirement',
    'organizationalChange',
    'other',
  ];

export interface InvoiceNumberingSeriesTransitionForm
  extends InvoiceNumberingSettingsForm {
  confirmation: string;
  previewDate: string;
  reasonCode: InvoiceNumberingSeriesReasonCode;
  reasonNote: string;
}

export interface InvoiceNumberingSeriesTransitionValidationErrors {
  firstSequenceNumber?: string;
  fiscalYearStartMonth?: string;
  mode?: string;
  reasonNote?: string;
  sequencePadding?: string;
}

export function createInvoiceNumberingSeriesTransitionForm(
  overview: InvoiceNumberingSeriesOverviewView,
  previewDate: string,
): InvoiceNumberingSeriesTransitionForm {
  return {
    ...toInvoiceNumberingSettingsForm(overview.activeSeries),
    confirmation: '',
    previewDate,
    reasonCode: 'accountingRequirement',
    reasonNote: '',
  };
}

export function toInvoiceNumberingSeriesActivationPreviewQuery(
  form: InvoiceNumberingSeriesTransitionForm,
): InvoiceNumberingSeriesActivationPreviewQuery {
  return {
    ...toSeriesFormat(form),
    previewDate: form.previewDate,
  };
}

export function toInvoiceNumberingSeriesSettings(
  form: InvoiceNumberingSeriesTransitionForm,
): UpdateInvoiceNumberingSettingsRequest {
  return {
    ...toSeriesFormat(form),
    firstSequenceNumber: Number(form.firstSequenceNumber),
  };
}

function toSeriesFormat(
  form: InvoiceNumberingSeriesTransitionForm,
): Omit<UpdateInvoiceNumberingSettingsRequest, 'firstSequenceNumber'> {
  return {
    fiscalYearStartMonth: Number(form.fiscalYearStartMonth),
    ...invoiceNumberingYearSelection(form),
    mode: form.mode,
    sequencePadding: Number(form.sequencePadding),
  };
}

export function validateInvoiceNumberingSeriesTransitionForm(
  form: InvoiceNumberingSeriesTransitionForm,
  minimumFirstSequenceNumber: number | null,
  messages: {
    firstSequenceNumberInvalid: string;
    fiscalYearStartMonthInvalid: string;
    modeInvalid: string;
    reasonNoteInvalid: string;
    safeFirstSequenceNumberRequired: string;
    sequencePaddingInvalid: string;
  },
): InvoiceNumberingSeriesTransitionValidationErrors {
  const errors: InvoiceNumberingSeriesTransitionValidationErrors = {};
  const fiscalYearStartMonth = Number(form.fiscalYearStartMonth);
  const sequencePadding = Number(form.sequencePadding);
  const firstSequenceNumber = Number(form.firstSequenceNumber);

  if (!invoiceNumberingModeOptions.includes(form.mode)) {
    errors.mode = messages.modeInvalid;
  }

  if (
    !Number.isSafeInteger(fiscalYearStartMonth) ||
    fiscalYearStartMonth < 1 ||
    fiscalYearStartMonth > 12
  ) {
    errors.fiscalYearStartMonth = messages.fiscalYearStartMonthInvalid;
  }

  if (
    !Number.isSafeInteger(sequencePadding) ||
    sequencePadding < 0 ||
    sequencePadding > 12
  ) {
    errors.sequencePadding = messages.sequencePaddingInvalid;
  }

  if (
    !Number.isSafeInteger(firstSequenceNumber) ||
    firstSequenceNumber < 1
  ) {
    errors.firstSequenceNumber = messages.firstSequenceNumberInvalid;
  } else if (
    minimumFirstSequenceNumber === null ||
    firstSequenceNumber < minimumFirstSequenceNumber
  ) {
    errors.firstSequenceNumber = messages.safeFirstSequenceNumberRequired;
  }

  if (
    form.reasonNote.length > 500 ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(form.reasonNote)
  ) {
    errors.reasonNote = messages.reasonNoteInvalid;
  }

  return errors;
}

export function hasInvoiceNumberingSeriesTransitionValidationErrors(
  errors: InvoiceNumberingSeriesTransitionValidationErrors,
): boolean {
  return Object.values(errors).some((message) => message !== undefined);
}

export function toActivateInvoiceNumberingSeriesRequest(
  form: InvoiceNumberingSeriesTransitionForm,
  currentRevision: number,
): ActivateInvoiceNumberingSeriesRequest {
  const reasonNote = form.reasonNote.trim();

  return {
    ...toInvoiceNumberingSeriesSettings(form),
    confirmation: form.confirmation,
    currentRevision,
    reasonCode: form.reasonCode,
    reasonNote: reasonNote.length > 0 ? reasonNote : null,
  };
}
