import { AuthorizationError } from '@eky/permissions';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import { readJsonRequestBody } from '../../../http/readJsonRequestBody.js';
import { hasOnlyAllowedFields, isRecord } from '../../../http/requestBody.js';
import type { BackendEnvironment } from '../../../http/runtimeTrust.js';
import type {
  GetInvoiceListPreferencesInput,
  SetInvoiceListPreferencesInput,
  SetInvoiceListVisibilityInput,
} from '../application/invoiceListVisibility.js';
import { InvoiceListVisibilityError } from '../domain/invoiceListVisibilityError.js';

const visibilityFields = new Set(['hidden', 'confirmationInvoiceNumber']);
const preferenceFields = new Set(['showHiddenSentInvoices']);
const limitBody = bodyLimit({
  maxSize: 2 * 1024,
  onError: (context) => context.json({ error: 'Request body is too large.' }, 413),
});

export interface InvoiceListVisibilityRouteDependencies {
  setInvoiceListVisibility(
    input: SetInvoiceListVisibilityInput,
  ): Promise<{ hidden: boolean }>;
  getInvoiceListPreferences(
    input: GetInvoiceListPreferencesInput,
  ): Promise<{ showHiddenSentInvoices: boolean }>;
  setInvoiceListPreferences(
    input: SetInvoiceListPreferencesInput,
  ): Promise<{ showHiddenSentInvoices: boolean }>;
}

export function createInvoiceListVisibilityRoutes(
  dependencies: InvoiceListVisibilityRouteDependencies,
): Hono<BackendEnvironment> {
  const routes = new Hono<BackendEnvironment>();

  routes.post('/invoices/:invoiceId/list-visibility', limitBody, async (context) => {
    const result = await readJsonRequestBody(context.req, 'required');
    if (!result.ok) {
      return context.json({ error: result.message }, result.status);
    }
    const { body } = result;
    if (
      new URL(context.req.url).search ||
      !isRecord(body) ||
      !hasOnlyAllowedFields(body, visibilityFields) ||
      typeof body.hidden !== 'boolean' ||
      typeof body.confirmationInvoiceNumber !== 'string' ||
      !/^[0-9]{1,19}$/.test(body.confirmationInvoiceNumber)
    ) {
      return context.json({ error: 'Invalid invoice list visibility request.' }, 400);
    }

    try {
      const { hidden } = await dependencies.setInvoiceListVisibility({
        actorContext: context.get('actorContext'),
        invoiceId: context.req.param('invoiceId'),
        hidden: body.hidden,
        confirmationInvoiceNumber: body.confirmationInvoiceNumber,
      });
      return context.json({ hidden });
    } catch (error) {
      return handleKnownError(context, error);
    }
  });

  routes.get('/invoice-list-preferences', async (context) => {
    if (new URL(context.req.url).search) {
      return context.json({ error: 'Invalid invoice list preferences request.' }, 400);
    }
    try {
      const { showHiddenSentInvoices } = await dependencies.getInvoiceListPreferences({
        actorContext: context.get('actorContext'),
      });
      return context.json({ showHiddenSentInvoices });
    } catch (error) {
      return handleKnownError(context, error);
    }
  });

  routes.put('/invoice-list-preferences', limitBody, async (context) => {
    const result = await readJsonRequestBody(context.req, 'required');
    if (!result.ok) {
      return context.json({ error: result.message }, result.status);
    }
    const { body } = result;
    if (
      new URL(context.req.url).search ||
      !isRecord(body) ||
      !hasOnlyAllowedFields(body, preferenceFields) ||
      typeof body.showHiddenSentInvoices !== 'boolean'
    ) {
      return context.json({ error: 'Invalid invoice list preferences request.' }, 400);
    }
    try {
      const { showHiddenSentInvoices } = await dependencies.setInvoiceListPreferences({
        actorContext: context.get('actorContext'),
        showHiddenSentInvoices: body.showHiddenSentInvoices,
      });
      return context.json({ showHiddenSentInvoices });
    } catch (error) {
      return handleKnownError(context, error);
    }
  });

  return routes;
}

function handleKnownError(
  context: Context<BackendEnvironment>,
  error: unknown,
) {
  if (error instanceof AuthorizationError) {
    return context.json({ error: 'Access denied.' }, 403);
  }
  if (error instanceof InvoiceListVisibilityError) {
    if (error.code === 'notFound') {
      return context.json({ error: 'Invoice not found.' }, 404);
    }
    if (error.code === 'conflict') {
      return context.json({ error: 'Invoice list visibility conflict.' }, 409);
    }
    return context.json({ error: 'Invalid invoice list request.' }, 400);
  }
  throw error;
}
