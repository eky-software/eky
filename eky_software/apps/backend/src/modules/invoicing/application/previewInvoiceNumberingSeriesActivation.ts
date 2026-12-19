import type { ActorContext } from '@eky/auth';
import { requirePermission } from '@eky/permissions';

import {
  formatInvoiceNumber,
  validateInvoiceNumberingSettings,
  type FiscalYearLabel,
  type InvoiceNumberingMode,
} from '../domain/invoiceNumbering.js';
import type { InvoiceNumberingSeriesRepository } from '../ports/invoiceNumberingSeriesRepository.js';
import { InvoiceNumberingSeriesError } from './invoiceNumberingSeriesError.js';

export interface PreviewInvoiceNumberingSeriesActivationInput {
  actorContext: ActorContext;
  fiscalYearStartMonth: number;
  fiscalYearLabel?: FiscalYearLabel;
  mode: InvoiceNumberingMode;
  previewDate: string;
  sequencePadding: number;
}

export interface InvoiceNumberingSeriesActivationPreviewView {
  capacity: 'available' | 'exhausted';
  maximumSequenceNumber: number;
  minimumFirstSequenceNumber: number | null;
  previewDate: string;
  previewInvoiceNumber: string | null;
}

export async function previewInvoiceNumberingSeriesActivation(
  input: PreviewInvoiceNumberingSeriesActivationInput,
  repository: InvoiceNumberingSeriesRepository,
): Promise<InvoiceNumberingSeriesActivationPreviewView> {
  requirePermission(input.actorContext, 'manageInvoiceNumberingSeries');
  const target = {
    fiscalYearStartMonth: input.fiscalYearStartMonth,
    ...(input.fiscalYearLabel === undefined ? {} : { fiscalYearLabel: input.fiscalYearLabel }),
    mode: input.mode,
    sequencePadding: input.sequencePadding,
  };
  validateInvoiceNumberingSettings({ ...target, firstSequenceNumber: 1 });

  const result = await repository.getActivationPreview({
    companyId: input.actorContext.companyId,
    target,
  });

  if (result === undefined) {
    throw new InvoiceNumberingSeriesError(
      'notFound',
      'Invoice numbering series was not found.',
    );
  }

  const minimumFirstSequenceNumber = result.minimumSafeFirstSequenceNumber;

  return {
    capacity: result.capacity,
    maximumSequenceNumber: result.maximumSequenceNumber,
    minimumFirstSequenceNumber,
    previewDate: input.previewDate,
    previewInvoiceNumber:
      result.capacity === 'available' &&
      minimumFirstSequenceNumber !== null
        ? formatInvoiceNumber(
            { ...target, firstSequenceNumber: minimumFirstSequenceNumber },
            input.previewDate,
            minimumFirstSequenceNumber,
          )
        : null,
  };
}
