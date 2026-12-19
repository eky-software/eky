import { isRecord, requestJson } from '../../http.js';
import { invalidApprovedInvoiceResponse } from './approvedInvoiceResponsePrimitives.js';
import type { ApprovedInvoicesApi } from './approvedInvoicesTypes.js';

function readFlag(body: unknown, key: string, expected?: boolean): boolean {
  if (
    !isRecord(body) ||
    Object.keys(body).length !== 1 ||
    typeof body[key] !== 'boolean' ||
    (expected !== undefined && body[key] !== expected)
  ) {
    throw invalidApprovedInvoiceResponse(body);
  }
  return body[key];
}

export function createInvoiceListVisibilityApi(
  fetchImplementation: typeof fetch,
  baseUrl: string,
): Pick<
  ApprovedInvoicesApi,
  'getInvoiceListPreferences' | 'updateInvoiceListPreferences' | 'setInvoiceListVisibility'
> {
  const preferencesPath = '/invoice-list-preferences';
  const headers = { 'Content-Type': 'application/json' };
  return {
    async getInvoiceListPreferences() {
      const body = await requestJson(fetchImplementation, baseUrl, preferencesPath);
      return { showHiddenSentInvoices: readFlag(body, 'showHiddenSentInvoices') };
    },

    async updateInvoiceListPreferences({ showHiddenSentInvoices }) {
      const body = await requestJson(fetchImplementation, baseUrl, preferencesPath, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ showHiddenSentInvoices }),
      });
      return {
        showHiddenSentInvoices: readFlag(body, 'showHiddenSentInvoices', showHiddenSentInvoices),
      };
    },

    async setInvoiceListVisibility(invoiceId, { hidden, confirmationInvoiceNumber }) {
      const body = await requestJson(
        fetchImplementation,
        baseUrl,
        '/invoices/' + encodeURIComponent(invoiceId) + '/list-visibility',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ hidden, confirmationInvoiceNumber }),
        },
      );
      return { hidden: readFlag(body, 'hidden', hidden) };
    },
  };
}
