import { describe, expect, it, vi } from 'vitest';

import { serializeSentInvoiceGroupListQuery } from './approvedInvoiceListSerialization.js';
import { createApprovedInvoicesApi } from './approvedInvoicesClient.js';

describe('invoice list preferences and visibility client', () => {
  it('uses the exact request fields and verifies the returned state', async () => {
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ showHiddenSentInvoices: false }))
      .mockResolvedValueOnce(Response.json({ showHiddenSentInvoices: true }))
      .mockResolvedValueOnce(Response.json({ hidden: true }))
      .mockResolvedValueOnce(Response.json({ hidden: true }))
      .mockResolvedValueOnce(Response.json({ showHiddenSentInvoices: 'false' }));
    const api = createApprovedInvoicesApi(transport, '/api');
    expect(await api.getInvoiceListPreferences()).toEqual({ showHiddenSentInvoices: false });
    expect(await api.updateInvoiceListPreferences({ showHiddenSentInvoices: true }))
      .toEqual({ showHiddenSentInvoices: true });
    const data = { hidden: true, confirmationInvoiceNumber: '20270001' };
    await expect(api.setInvoiceListVisibility('invoice-1', data)).resolves.toEqual({ hidden: true });
    expect(transport).toHaveBeenNthCalledWith(2, '/api/invoice-list-preferences',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ showHiddenSentInvoices: true }) }));
    expect(transport).toHaveBeenNthCalledWith(3, '/api/invoices/invoice-1/list-visibility',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(data) }));
    await expect(api.setInvoiceListVisibility('invoice-1', { ...data, hidden: false }))
      .rejects.toThrow('Invalid approved invoice response');
    await expect(api.getInvoiceListPreferences()).rejects.toThrow('Invalid approved invoice response');
  });

  it('only requests hidden groups when opted in', () => {
    const query = { page: 1, pageSize: 20, sort: 'invoiceDateDesc' } as const;
    expect(serializeSentInvoiceGroupListQuery(query)).not.toContain('hidden');
    expect(serializeSentInvoiceGroupListQuery({ ...query, hidden: false })).not.toContain('hidden');
    expect(serializeSentInvoiceGroupListQuery({ ...query, hidden: true })).toContain('hidden=true');
  });
});
