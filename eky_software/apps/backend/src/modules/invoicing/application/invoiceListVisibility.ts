import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@eky/auth';
import { requirePermission } from '@eky/permissions';

import { requireIdentifier } from '../domain/invoiceDraftRules.js';
import { InvoiceDraftValidationError } from '../domain/invoiceDraftValidationError.js';
import { InvoiceListVisibilityError } from '../domain/invoiceListVisibilityError.js';
import type { InvoiceListVisibilityRepository } from '../ports/invoiceListVisibilityRepository.js';

export interface GetInvoiceListPreferencesInput {
  actorContext: ActorContext;
}

export interface SetInvoiceListPreferencesInput extends GetInvoiceListPreferencesInput {
  showHiddenSentInvoices: boolean;
}

export interface SetInvoiceListVisibilityInput extends GetInvoiceListPreferencesInput {
  invoiceId: string;
  confirmationInvoiceNumber: string;
  hidden: boolean;
}

function change(actor: ActorContext) {
  return {
    actorUserId: actor.actorId,
    companyId: actor.companyId,
    createdAt: new Date().toISOString(),
  };
}

export async function setInvoiceListVisibility(
  input: SetInvoiceListVisibilityInput,
  repository: InvoiceListVisibilityRepository,
): Promise<{ hidden: boolean }> {
  requirePermission(input.actorContext, 'manageInvoiceCorrections');
  const { invoiceId, hidden, confirmationInvoiceNumber } = input;
  if (
    typeof invoiceId !== 'string' ||
    invoiceId.trim() !== invoiceId ||
    typeof hidden !== 'boolean' ||
    typeof confirmationInvoiceNumber !== 'string' ||
    !/^[0-9]{1,19}$/.test(confirmationInvoiceNumber)
  ) {
    throw new InvoiceListVisibilityError('invalid');
  }
  try {
    requireIdentifier(invoiceId, 'Invoice id');
  } catch (error) {
    if (error instanceof InvoiceDraftValidationError) {
      throw new InvoiceListVisibilityError('invalid');
    }
    throw error;
  }
  await repository.setVisibility({
    ...change(input.actorContext),
    eventId: randomUUID(),
    invoiceId,
    confirmationInvoiceNumber,
    hidden,
  });
  return { hidden };
}

export async function getInvoiceListPreferences(
  input: GetInvoiceListPreferencesInput,
  repository: InvoiceListVisibilityRepository,
): Promise<{ showHiddenSentInvoices: boolean }> {
  requirePermission(input.actorContext, 'manageInvoiceSettings');
  return {
    showHiddenSentInvoices: await repository.getShowHidden(input.actorContext.companyId),
  };
}

export async function setInvoiceListPreferences(
  input: SetInvoiceListPreferencesInput,
  repository: InvoiceListVisibilityRepository,
): Promise<{ showHiddenSentInvoices: boolean }> {
  requirePermission(input.actorContext, 'manageInvoiceSettings');
  const { showHiddenSentInvoices } = input;
  if (typeof showHiddenSentInvoices !== 'boolean') {
    throw new InvoiceListVisibilityError('invalid');
  }
  await repository.setShowHidden(change(input.actorContext), showHiddenSentInvoices);
  return { showHiddenSentInvoices };
}
