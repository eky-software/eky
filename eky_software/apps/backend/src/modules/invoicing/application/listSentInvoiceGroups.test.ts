import { createActorContext } from '@eky/auth';
import { AuthorizationError } from '@eky/permissions';
import { describe, expect, it, vi } from 'vitest';

import { InvoiceDraftValidationError } from '../domain/invoiceDraftValidationError.js';
import type { SentInvoiceGroupReader } from '../ports/sentInvoiceGroupReader.js';
import { listSentInvoiceGroups } from './listSentInvoiceGroups.js';

describe('listSentInvoiceGroups', () => {
  it('requires a correction permission in the same company for hidden groups', async () => {
    const reader = createReader();
    const input = {
      companyId: 'dev-company',
      hidden: true,
      page: 1,
      pageSize: 20,
      sort: 'invoiceDateDesc',
    } as const;
    const actorContext = createActorContext({
      actorId: 'local-owner',
      authenticationMode: 'local',
      companyId: input.companyId,
      permissions: ['manageInvoiceCorrections'],
    });

    await expect(listSentInvoiceGroups(input, reader)).rejects.toBeInstanceOf(
      AuthorizationError,
    );
    await expect(
      listSentInvoiceGroups({ ...input, actorContext, companyId: 'other' }, reader),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      listSentInvoiceGroups({
        ...input,
        actorContext: createActorContext({ ...actorContext, permissions: [] }),
      }, reader),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      listSentInvoiceGroups({ ...input, hidden: 'true' as unknown as boolean }, reader),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(reader.listSentInvoiceGroups).not.toHaveBeenCalled();

    await listSentInvoiceGroups({ ...input, actorContext }, reader);
    expect(reader.listSentInvoiceGroups).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: input.companyId, hidden: true }),
    );
  });

  it('passes a company-scoped root pagination query to the reader', async () => {
    const reader = createReader();
    vi.mocked(reader.listSentInvoiceGroups).mockResolvedValue({
      groups: [],
      totalCount: 41,
    });

    await expect(
      listSentInvoiceGroups(
        {
          companyId: 'dev-company',
          customerId: ' customer-1 ',
          dateFrom: '2026-01-01',
          dateTo: '2026-12-31',
          page: 2,
          pageSize: 20,
          sort: 'invoiceDateDesc',
        },
        reader,
      ),
    ).resolves.toEqual({
      groups: [],
      page: 2,
      pageSize: 20,
      totalCount: 41,
      totalPages: 3,
    });
    expect(reader.listSentInvoiceGroups).toHaveBeenCalledWith({
      companyId: 'dev-company',
      customerId: 'customer-1',
      billingRecipientCustomerId: null,
      creditState: 'all',
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      limit: 20,
      offset: 20,
      paymentState: 'all',
      sort: 'invoiceDateDesc',
    });
  });

  it('passes a normalized billing-recipient filter to the grouped reader', async () => {
    const reader = createReader();

    await listSentInvoiceGroups(
      {
        companyId: 'dev-company',
        billingRecipientCustomerId: ' property-manager-1 ',
        page: 1,
        pageSize: 20,
        sort: 'invoiceDateDesc',
      },
      reader,
    );

    expect(reader.listSentInvoiceGroups).toHaveBeenCalledWith(
      expect.objectContaining({
        billingRecipientCustomerId: 'property-manager-1',
        customerId: null,
      }),
    );
  });

  it('rejects combined customer and billing-recipient filters before reading', async () => {
    const reader = createReader();

    await expect(
      listSentInvoiceGroups(
        {
          companyId: 'dev-company',
          customerId: 'customer-1',
          billingRecipientCustomerId: 'property-manager-1',
          page: 1,
          pageSize: 20,
          sort: 'invoiceDateDesc',
        },
        reader,
      ),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(reader.listSentInvoiceGroups).not.toHaveBeenCalled();
  });

  it('passes the requested credit-state filter to the reader', async () => {
    const reader = createReader();

    await listSentInvoiceGroups(
      {
        companyId: 'dev-company',
        creditState: 'credited',
        page: 1,
        pageSize: 20,
        sort: 'invoiceDateDesc',
      },
      reader,
    );

    expect(reader.listSentInvoiceGroups).toHaveBeenCalledWith(
      expect.objectContaining({ creditState: 'credited' }),
    );
  });

  it('passes the requested payment-state filter to the reader', async () => {
    const reader = createReader();

    await listSentInvoiceGroups(
      {
        companyId: 'dev-company',
        page: 1,
        pageSize: 20,
        paymentState: 'paid',
        sort: 'invoiceDateDesc',
      },
      reader,
    );

    expect(reader.listSentInvoiceGroups).toHaveBeenCalledWith(
      expect.objectContaining({ paymentState: 'paid' }),
    );
  });

  it('rejects an unsupported credit-state filter before calling the reader', async () => {
    const reader = createReader();

    await expect(
      listSentInvoiceGroups(
        {
          companyId: 'dev-company',
          creditState: 'other' as 'credited',
          page: 1,
          pageSize: 20,
          sort: 'invoiceDateDesc',
        },
        reader,
      ),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(reader.listSentInvoiceGroups).not.toHaveBeenCalled();
  });

  it('rejects an unsupported payment-state filter before calling the reader', async () => {
    const reader = createReader();

    await expect(
      listSentInvoiceGroups(
        {
          companyId: 'dev-company',
          page: 1,
          pageSize: 20,
          paymentState: 'other' as 'paid',
          sort: 'invoiceDateDesc',
        },
        reader,
      ),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(reader.listSentInvoiceGroups).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination before calling the reader', async () => {
    const reader = createReader();

    await expect(
      listSentInvoiceGroups(
        {
          companyId: 'dev-company',
          page: 0,
          pageSize: 20,
          sort: 'invoiceDateDesc',
        },
        reader,
      ),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(reader.listSentInvoiceGroups).not.toHaveBeenCalled();
  });

  it('rejects an invalid customer filter before calling the reader', async () => {
    const reader = createReader();

    await expect(
      listSentInvoiceGroups(
        {
          companyId: 'dev-company',
          customerId: 'x'.repeat(201),
          page: 1,
          pageSize: 20,
          sort: 'invoiceDateDesc',
        },
        reader,
      ),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(reader.listSentInvoiceGroups).not.toHaveBeenCalled();
  });
});

function createReader(): SentInvoiceGroupReader {
  return {
    listSentInvoiceGroups: vi.fn(async () => ({
      groups: [],
      totalCount: 0,
    })),
  };
}
