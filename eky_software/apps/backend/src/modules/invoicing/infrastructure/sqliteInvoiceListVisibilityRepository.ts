import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import { InvoiceListVisibilityError } from '../domain/invoiceListVisibilityError.js';
import type {
  InvoiceListChange,
  InvoiceListVisibilityRepository,
  InvoiceVisibilityChange,
} from '../ports/invoiceListVisibilityRepository.js';

interface VisibilityTarget {
  invoice_number: string;
  status: string;
  invoice_kind: string;
  credited_invoice_id: string | null;
  hidden: number;
}

export class SqliteInvoiceListVisibilityRepository implements InvoiceListVisibilityRepository {
  constructor(private readonly database: DatabaseConnection) {}

  async getShowHidden(companyId: string): Promise<boolean> {
    const row = this.database
      .prepare<[string], { show_hidden_sent_invoices: number }>(
        'SELECT show_hidden_sent_invoices FROM invoice_list_preferences WHERE company_id = ?',
      )
      .get(companyId);
    return row?.show_hidden_sent_invoices === 1;
  }

  async setShowHidden(change: InvoiceListChange, show: boolean): Promise<void> {
    this.database.prepare(`
      INSERT INTO invoice_list_preferences (
        company_id, show_hidden_sent_invoices, updated_at, updated_by
      ) VALUES (?, ?, ?, ?)
      ON CONFLICT(company_id) DO UPDATE SET
        show_hidden_sent_invoices = excluded.show_hidden_sent_invoices,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
    `).run(change.companyId, Number(show), change.createdAt, change.actorUserId);
  }

  async setVisibility(change: InvoiceVisibilityChange): Promise<void> {
    const { companyId, invoiceId, hidden, actorUserId, createdAt } = change;
    this.database.transaction(() => {
      const target = this.database
        .prepare<[string, string], VisibilityTarget>(`
          SELECT i.invoice_number, i.status, i.invoice_kind, i.credited_invoice_id,
                 h.invoice_id IS NOT NULL AS hidden
          FROM invoices AS i
          LEFT JOIN invoice_list_hidden AS h
            ON h.company_id = i.company_id AND h.invoice_id = i.id
          WHERE i.company_id = ? AND i.id = ?
        `)
        .get(companyId, invoiceId);
      if (!target) {
        throw new InvoiceListVisibilityError('notFound');
      }
      if (
        target.status !== 'sent' ||
        target.invoice_kind !== 'standard' ||
        target.credited_invoice_id !== null ||
        target.invoice_number !== change.confirmationInvoiceNumber
      ) {
        throw new InvoiceListVisibilityError('conflict');
      }
      if (target.hidden === Number(hidden)) {
        return;
      }

      if (hidden) {
        if (this.hasPendingWork(companyId, invoiceId)) {
          throw new InvoiceListVisibilityError('conflict');
        }
        this.database.prepare(`
          INSERT INTO invoice_list_hidden (company_id, invoice_id, hidden_at, hidden_by)
          VALUES (?, ?, ?, ?)
        `).run(companyId, invoiceId, createdAt, actorUserId);
      } else {
        this.database.prepare(
          'DELETE FROM invoice_list_hidden WHERE company_id = ? AND invoice_id = ?',
        ).run(companyId, invoiceId);
      }
      this.database.prepare(`
        INSERT INTO invoice_list_visibility_events (
          id, company_id, invoice_id, actor_user_id, created_at, hidden
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(change.eventId, companyId, invoiceId, actorUserId, createdAt, Number(hidden));
    }).immediate();
  }

  private hasPendingWork(companyId: string, invoiceId: string): boolean {
    const row = this.database.prepare(`
      SELECT 1 FROM invoice_drafts
      WHERE company_id = @companyId AND credited_invoice_id = @invoiceId
        AND invoice_kind = 'credit' AND status = 'draft' AND approved_invoice_id IS NULL
      UNION ALL
      SELECT 1 FROM invoices
      WHERE company_id = @companyId AND credited_invoice_id = @invoiceId
        AND invoice_kind = 'credit' AND status = 'approved'
      UNION ALL
      SELECT 1 FROM invoices AS i
      JOIN invoice_delivery_events AS event
        ON event.company_id = i.company_id AND event.invoice_id = i.id
      WHERE i.company_id = @companyId AND (i.id = @invoiceId OR i.credited_invoice_id = @invoiceId)
        AND event.status IN ('attempted', 'outcomeUnknown')
      LIMIT 1
    `).get({ companyId, invoiceId });
    return row !== undefined;
  }
}
