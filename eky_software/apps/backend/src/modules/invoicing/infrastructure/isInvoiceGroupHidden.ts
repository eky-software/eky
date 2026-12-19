import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';

// Called in the same transaction as the proposed change, including actions
// submitted from a detail view that predates the move off the list.
export function isInvoiceGroupHidden(
  database: DatabaseConnection,
  companyId: string,
  invoiceId: string,
): boolean {
  return database.prepare(`
    SELECT 1 FROM invoices AS invoice
    JOIN invoice_list_hidden AS hidden
      ON hidden.company_id = invoice.company_id
      AND hidden.invoice_id = COALESCE(invoice.credited_invoice_id, invoice.id)
    WHERE invoice.company_id = ? AND invoice.id = ?
  `).get(companyId, invoiceId) !== undefined;
}
