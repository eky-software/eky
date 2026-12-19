import { createActorContext } from '@eky/auth';
import { AuthorizationError } from '@eky/permissions';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';

import type { BackendEnvironment } from '../../../http/runtimeTrust.js';
import { InvoiceListVisibilityError } from '../domain/invoiceListVisibilityError.js';
import { createInvoiceListVisibilityRoutes } from './invoiceListVisibilityRoutes.js';

const visibilityPath = '/invoices/invoice-1/list-visibility';
const preferencesPath = '/invoice-list-preferences';
const confirmationInvoiceNumber = '0001234567890123456';
const actorContext = createActorContext({
  actorId: 'local-owner',
  companyId: 'dev-company',
  authenticationMode: 'local',
  permissions: ['manageInvoiceCorrections', 'manageInvoiceSettings'],
});

describe('invoice list visibility routes', () => {
  it.each([true, false])('sets hidden=%s with the exact number and trusted actor', async (hidden) => {
    const { app, setInvoiceListVisibility } = createTestApp();
    setInvoiceListVisibility.mockResolvedValueOnce({ hidden });
    const response = await app.request(
      visibilityPath,
      jsonRequest('POST', { hidden, confirmationInvoiceNumber }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ hidden });
    expect(setInvoiceListVisibility).toHaveBeenCalledWith({
      actorContext,
      invoiceId: 'invoice-1',
      hidden,
      confirmationInvoiceNumber,
    });
  });

  it.each([
    {},
    { hidden: true },
    { hidden: 1, confirmationInvoiceNumber },
    { hidden: false, confirmationInvoiceNumber: 123 },
    { hidden: true, confirmationInvoiceNumber: '' },
    { hidden: true, confirmationInvoiceNumber: ' 123' },
    { hidden: true, confirmationInvoiceNumber: '123 ' },
    { hidden: true, confirmationInvoiceNumber: 'ABC' },
    { hidden: true, confirmationInvoiceNumber: '1'.repeat(20) },
    { hidden: true, confirmationInvoiceNumber, companyId: 'other' },
    { hidden: true, confirmationInvoiceNumber, invoiceId: 'other' },
  ])('rejects invalid confirmation or untrusted fields', async (body) => {
    const { app, setInvoiceListVisibility } = createTestApp();
    const response = await app.request(visibilityPath, jsonRequest('POST', body));
    expect(response.status).toBe(400);
    expect(setInvoiceListVisibility).not.toHaveBeenCalled();
  });

  it('reads and updates only the current company preference', async () => {
    const { app, getInvoiceListPreferences, setInvoiceListPreferences } = createTestApp();
    const initial = await app.request(preferencesPath);
    expect(initial.status).toBe(200);
    await expect(initial.json()).resolves.toEqual({ showHiddenSentInvoices: false });
    expect(getInvoiceListPreferences).toHaveBeenCalledWith({ actorContext });

    const updated = await app.request(
      preferencesPath,
      jsonRequest('PUT', { showHiddenSentInvoices: true }),
    );
    expect(updated.status).toBe(200);
    await expect(updated.json()).resolves.toEqual({ showHiddenSentInvoices: true });
    expect(setInvoiceListPreferences).toHaveBeenCalledWith({
      actorContext,
      showHiddenSentInvoices: true,
    });
  });

  it('rejects preference overrides in the URL or body and non-booleans', async () => {
    const { app, getInvoiceListPreferences, setInvoiceListPreferences } = createTestApp();
    expect((await app.request(preferencesPath + '?companyId=other')).status).toBe(400);
    for (const body of [
      {},
      { showHiddenSentInvoices: 'false' },
      { showHiddenSentInvoices: false, actorContext: {} },
    ]) {
      expect((await app.request(preferencesPath, jsonRequest('PUT', body))).status).toBe(400);
    }
    expect(getInvoiceListPreferences).not.toHaveBeenCalled();
    expect(setInvoiceListPreferences).not.toHaveBeenCalled();
  });

  it.each([
    [visibilityPath, 'POST'],
    [preferencesPath, 'PUT'],
  ] as const)('requires bounded JSON for %s', async (path, method) => {
    const { app } = createTestApp();
    expect((await app.request(path, { method, body: '{}' })).status).toBe(415);
    const malformed = { ...jsonRequest(method, {}), body: '{' };
    expect((await app.request(path, malformed)).status).toBe(400);
    const oversized = jsonRequest(method, { value: 'x'.repeat(3_000) });
    expect((await app.request(path, oversized)).status).toBe(413);
  });

  it.each([
    [new AuthorizationError(), 403],
    [new InvoiceListVisibilityError('notFound'), 404],
    [new InvoiceListVisibilityError('conflict'), 409],
    [new InvoiceListVisibilityError('invalid'), 400],
  ] as const)('maps known errors without exposing invoice data', async (error, status) => {
    const { app, setInvoiceListVisibility } = createTestApp();
    setInvoiceListVisibility.mockRejectedValueOnce(error);
    const response = await app.request(
      visibilityPath,
      jsonRequest('POST', { hidden: true, confirmationInvoiceNumber }),
    );
    expect(response.status).toBe(status);
    const body = await response.text();
    expect(body).not.toContain(confirmationInvoiceNumber);
    expect(body).not.toContain(actorContext.companyId);
  });
});

function jsonRequest(method: 'POST' | 'PUT', body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function createTestApp() {
  const dependencies = {
    setInvoiceListVisibility: vi.fn(),
    getInvoiceListPreferences: vi.fn().mockResolvedValue({ showHiddenSentInvoices: false }),
    setInvoiceListPreferences: vi.fn().mockResolvedValue({ showHiddenSentInvoices: true }),
  };
  const app = new Hono<BackendEnvironment>();
  app.use('*', async (context, next) => {
    context.set('actorContext', actorContext);
    await next();
  });
  app.route('/', createInvoiceListVisibilityRoutes(dependencies));
  return { app, ...dependencies };
}
