import { createActorContext } from '@eky/auth';
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import type {
  InvoiceAuditEventRow,
  InvoiceDraftTable,
  InvoiceLineRow,
  InvoiceNumberSequenceRow,
  InvoiceRow,
} from '../../../database/schema.js';
import { ApproveInvoiceDraftError } from '../application/approveInvoiceDraftError.js';
import { activateInvoiceNumberingSeries } from '../application/activateInvoiceNumberingSeries.js';
import { previewInvoiceNumberingSeriesActivation } from '../application/previewInvoiceNumberingSeriesActivation.js';
import { activateInvoiceNumberingSeriesConfirmation } from '../domain/invoiceNumberingSeries.js';
import { calculateInvoiceLine } from '../domain/calculateInvoiceLine.js';
import { calculateInvoiceTotals } from '../domain/calculateInvoiceTotals.js';
import { calculateReverseChargeInvoice } from '../domain/calculateReverseChargeInvoice.js';
import type {
  InvoiceDraft,
  InvoiceDraftLine,
} from '../domain/invoiceDraft.js';
import { InvoiceDraftValidationError } from '../domain/invoiceDraftValidationError.js';
import type {
  InvoiceLineDiscount,
  PriceInputMode,
} from '../domain/invoiceCalculation.js';
import type { ApproveInvoiceDraftPersistenceInput } from '../ports/invoiceApprovalRepository.js';
import { SqliteInvoiceCorrectionRepository } from './sqliteInvoiceCorrectionRepository.js';
import { SqliteInvoiceNumberingSeriesRepository } from './sqliteInvoiceNumberingSeriesRepository.js';
import { SqliteInvoiceDraftRepository } from './sqliteInvoiceDraftRepository.js';
import { SqliteInvoiceApprovalRepository } from './sqliteInvoiceApprovalRepository.js';

const migrationNames = [
  '001_create_customers.sql',
  '002_expand_customers_for_card_mvp.sql',
  '003_add_customer_property_manager_link.sql',
  '004_create_company_settings.sql',
  '005_add_customer_hourly_rate_override.sql',
  '006_create_invoice_drafts.sql',
  '007_add_company_settings_hourly_rate_shortcut.sql',
  '008_create_invoice_numbering.sql',
  '009_create_approved_invoices.sql',
  '010_add_invoice_reference_number.sql',
  '011_add_company_settings_bank_details.sql',
  '012_create_invoice_payment_settings.sql',
  '013_add_invoice_draft_late_payment_interest.sql',
  '014_add_company_settings_vat_number.sql',
  '015_add_invoice_draft_print_foundation_fields.sql',
  '016_add_approved_invoice_print_snapshot_fields.sql',
  '017_allow_reopened_invoice_corrections.sql',
  '018_create_invoice_documents.sql',
  '019_add_company_website.sql',
  '020_relax_invoice_line_unit_checks.sql',
  '021_allow_sent_approved_invoices.sql',
  '022_create_invoice_delivery_events.sql',
  '023_add_company_email_settings.sql',
  '024_create_company_email_secret_audit_events.sql',
  '025_create_local_runtime_identity.sql',
  '026_harden_company_email_secret_audit.sql',
  '027_use_email_secret_audit_lifecycle.sql',
  '028_allow_unknown_invoice_delivery_outcome.sql',
  '029_create_invoice_vat_rates.sql',
  '030_add_invoice_list_index.sql',
  '031_add_invoice_corrections.sql',
  '032_add_credit_refund_iban.sql',
  '033_add_invoice_tax_treatments.sql',
  '034_create_customer_audit_events.sql',
  '035_create_company_settings_audit_events.sql',
  '036_create_invoice_settings_audit_events.sql',
  '037_add_invoice_payment_tracking.sql',
  '038_create_invoice_numbering_series_transitions.sql',
  '039_add_invoice_content_revisions.sql',
  '040_create_work_reports.sql',
  '041_work_report_receipt_retention_clock.sql',
  '042_add_invoice_fiscal_year_label.sql',
];

const migrationSql = migrationNames.map((migrationName) =>
  readFileSync(
    new URL(
      `../../../database/migrations/${migrationName}`,
      import.meta.url,
    ),
    'utf8',
  ),
);

function runMigrations(database: DatabaseConnection): void {
  for (const sql of migrationSql) {
    database.exec(sql);
  }
}

function createLine(
  id: string,
  position: number,
  overrides: {
    discount?: InvoiceLineDiscount;
    priceInputMode?: PriceInputMode;
    quantityHundredths?: number;
    unitPriceCents?: number;
    vatRateBasisPoints?: number;
  } = {},
): InvoiceDraftLine {
  const priceInputMode = overrides.priceInputMode ?? 'net';
  const discount = overrides.discount ?? { type: 'none' };
  const calculatedLine = calculateInvoiceLine({
    quantityHundredths: overrides.quantityHundredths ?? 100,
    unitPriceCents: overrides.unitPriceCents ?? 10_000,
    vatRateBasisPoints: overrides.vatRateBasisPoints ?? 2550,
    priceInputMode,
    discount,
  });

  return {
    ...calculatedLine,
    id,
    position,
    code: position === 1 ? 'WORK' : '',
    description: position === 1 ? 'Installation work' : 'Travel',
    unit: position === 1 ? 'h' : 'km',
    discount,
    sourceInvoiceLineId: null,
  };
}

function createDraft(
  overrides: Partial<Omit<InvoiceDraft, 'lines' | 'totals'>> = {},
  lines: InvoiceDraftLine[] = [
    createLine('line-1', 1, {
      quantityHundredths: 150,
      vatRateBasisPoints: 2550,
    }),
    createLine('line-2', 2, {
      discount: { type: 'percentage', basisPoints: 500 },
      unitPriceCents: 2000,
      vatRateBasisPoints: 1350,
    }),
    createLine('line-3', 3, {
      discount: { type: 'fixed', amountCents: 1000 },
      unitPriceCents: 5000,
      vatRateBasisPoints: 1000,
    }),
  ],
): InvoiceDraft {
  return {
    id: 'draft-1',
    companyId: 'dev-company',
    customerId: 'customer-1',
    billingRecipientCustomerId: null,
    status: 'draft',
    invoiceKind: 'standard',
    creditedInvoiceId: null,
    invoiceDate: '2027-01-15',
    dueDate: '2027-01-29',
    paymentTermDays: 14,
    reminderPeriodDays: 8,
    latePaymentInterestBasisPoints: 950,
    priceInputMode: 'net',
    taxTreatment: 'normalVat',
    performancePeriod: { type: 'invoiceDate' },
    subject: 'Test invoice',
    orderNumber: 'ORDER-1',
    note: 'Invoice note',
    deliveryAddressText: '',
    refundIban: '',
    createdAt: '2027-01-15T08:00:00.000Z',
    updatedAt: '2027-01-15T08:00:00.000Z',
    ...overrides,
    lines,
    totals: calculateInvoiceTotals(
      lines.map((line) => {
        if (line.vatRateBasisPoints === null) {
          throw new Error('Normal VAT test line requires a VAT rate.');
        }
        return {
          ...line,
          vatRateBasisPoints: line.vatRateBasisPoints,
        };
      }),
    ),
  };
}

function createReverseChargeDraft(): InvoiceDraft {
  const calculated = calculateReverseChargeInvoice([
    {
      quantityHundredths: 150,
      unitPriceCents: 10_000,
      priceInputMode: 'net',
      discount: { type: 'percentage', basisPoints: 500 },
    },
  ]);
  const calculatedLine = calculated.lines[0];

  if (calculatedLine === undefined) {
    throw new Error('Reverse charge test line was not calculated.');
  }

  return {
    ...createDraft(),
    taxTreatment: 'reverseChargeConstruction',
    performancePeriod: {
      type: 'dateRange',
      startDate: '2027-01-01',
      endDate: '2027-01-15',
    },
    lines: [
      {
        ...calculatedLine,
        id: 'reverse-line-1',
        sourceInvoiceLineId: null,
        position: 1,
        code: 'WORK',
        description: 'Construction service',
        unit: 'h',
        discount: { type: 'percentage', basisPoints: 500 },
      },
    ],
    totals: calculated.totals,
  };
}

function createApprovalInput(
  overrides: Partial<ApproveInvoiceDraftPersistenceInput> = {},
): ApproveInvoiceDraftPersistenceInput {
  return {
    actorUserId: 'user-1',
    approvedAt: '2027-01-15T12:00:00.000Z',
    auditEventId: 'audit-1',
    companyId: 'dev-company',
    draftId: 'draft-1',
    invoiceId: 'invoice-1',
    reverseChargeEligibilityConfirmed: false,
    ...overrides,
  };
}

async function saveDraft(
  database: DatabaseConnection,
  draft: InvoiceDraft,
): Promise<void> {
  const draftRepository = new SqliteInvoiceDraftRepository(database);
  await draftRepository.saveDraft(draft);
}

function insertCustomer(
  database: DatabaseConnection,
  overrides: {
    businessId?: string;
    city?: string;
    companyId?: string;
    customerId?: string;
    customerNumber?: string;
    customerType?: string;
    email?: string;
    name?: string;
    phone?: string;
    postalCode?: string;
    streetAddress?: string;
  } = {},
): void {
  database
    .prepare(
      `
        INSERT INTO customers (
          id,
          company_id,
          name,
          created_at,
          updated_at,
          customer_number,
          customer_type,
          business_id,
          street_address,
          postal_code,
          city,
          email,
          phone,
          comment,
          status,
          managed_by_customer_id,
          hourly_rate_override_cents
        )
        VALUES (
          ?,
          ?,
          ?,
          'created',
          'updated',
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          '',
          'active',
          '',
          NULL
        )
      `,
    )
    .run(
      overrides.customerId ?? 'customer-1',
      overrides.companyId ?? 'dev-company',
      overrides.name ?? 'Test Customer Oy',
      overrides.customerNumber ?? '1001',
      overrides.customerType ?? 'company',
      overrides.businessId ?? '1234567-8',
      overrides.streetAddress ?? 'Customer Street 1',
      overrides.postalCode ?? '00100',
      overrides.city ?? 'Helsinki',
      overrides.email ?? 'customer@example.fi',
      overrides.phone ?? '040 111 2222',
    );
}

function insertCompanySettings(database: DatabaseConnection): void {
  database
    .prepare(
      `
        INSERT INTO company_settings (
          id,
          company_id,
          company_name,
          business_id,
          vat_number,
          street_address,
          postal_code,
          city,
          email,
          phone,
          iban,
          bic,
          bank_name,
          default_hourly_rate_cents,
          created_at,
          updated_at,
          hourly_rate_shortcut
        )
        VALUES (
          'settings-1',
          'dev-company',
          'Example Builder Oy',
          '7654321-0',
          'FI76543210',
          'Builder Street 2',
          '33100',
          'Tampere',
          'billing@example.fi',
          '03 123 4567',
          'FI2112345600000785',
          'NDEAFIHH',
          'Example Bank',
          6500,
          'created',
          'updated',
          'työ'
        )
      `,
    )
    .run();
}

function insertNumberingSettings(
  database: DatabaseConnection,
  overrides: {
    companyId?: string;
    firstSequenceNumber?: number;
    mode?: string;
    seriesKey?: string;
  } = {},
): void {
  database
    .prepare(
      `
        INSERT INTO invoice_numbering_settings (
          company_id,
          series_key,
          mode,
          fiscal_year_start_month,
          sequence_padding,
          first_sequence_number,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, 1, 4, ?, 'created', 'updated')
      `,
    )
    .run(
      overrides.companyId ?? 'dev-company',
      overrides.seriesKey ?? 'default',
      overrides.mode ?? 'calendarYearSequence',
      overrides.firstSequenceNumber ?? 1,
    );

  if ((overrides.seriesKey ?? 'default') === 'default') {
    database
      .prepare(
        `
          INSERT INTO invoice_numbering_active_series (
            company_id,
            active_series_key,
            revision,
            updated_at,
            updated_by
          )
          VALUES (?, 'default', 1, 'updated', 'user-1')
          ON CONFLICT (company_id) DO NOTHING
        `,
      )
      .run(overrides.companyId ?? 'dev-company');
  }
}

function activateNumberingSeries(
  database: DatabaseConnection,
  seriesKey: string,
): void {
  database
    .prepare(
      `
        UPDATE invoice_numbering_active_series
        SET
          active_series_key = ?,
          revision = revision + 1,
          updated_at = 'series-changed',
          updated_by = 'user-1'
        WHERE company_id = 'dev-company'
      `,
    )
    .run(seriesKey);
}

function getInvoice(
  database: DatabaseConnection,
  invoiceId: string,
): InvoiceRow | undefined {
  return database
    .prepare<[string], InvoiceRow>('SELECT * FROM invoices WHERE id = ?')
    .get(invoiceId);
}

function getInvoiceLines(
  database: DatabaseConnection,
  invoiceId: string,
): InvoiceLineRow[] {
  return database
    .prepare<[string], InvoiceLineRow>(
      'SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY line_order',
    )
    .all(invoiceId);
}

function getAuditEvents(database: DatabaseConnection): InvoiceAuditEventRow[] {
  return database
    .prepare<[], InvoiceAuditEventRow>(
      'SELECT * FROM invoice_audit_events ORDER BY created_at',
    )
    .all();
}

function insertInvoiceDocument(
  database: DatabaseConnection,
  input: { invoiceId: string; storagePath: string },
): void {
  database
    .prepare(
      `
        INSERT INTO invoice_documents (
          id,
          company_id,
          invoice_id,
          document_type,
          file_name,
          storage_path,
          mime_type,
          sha256,
          size_bytes,
          created_at,
          binding_kind,
          revision_id,
          source_document_id
        )
        VALUES (
          'document-1',
          'dev-company',
          ?,
          'approved_invoice_pdf',
          'lasku-20270001.pdf',
          ?,
          'application/pdf',
          ?,
          8,
          '2027-01-15T12:00:00.000Z',
          'revision',
          (SELECT revision_id FROM invoice_current_revisions
            WHERE company_id = 'dev-company' AND invoice_id = ?),
          NULL
        )
      `,
    )
    .run(input.invoiceId, input.storagePath, '0123456789abcdef'.repeat(4), input.invoiceId);
}

function getSequence(
  database: DatabaseConnection,
): InvoiceNumberSequenceRow | undefined {
  return database
    .prepare<[], InvoiceNumberSequenceRow>(
      'SELECT * FROM invoice_number_sequences',
    )
    .get();
}

describe('SqliteInvoiceApprovalRepository', () => {
  let database: DatabaseConnection;

  beforeEach(() => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    runMigrations(database);
    insertCustomer(database);
    insertCompanySettings(database);
    insertNumberingSettings(database);
  });

  afterEach(() => {
    database.close();
  });

  it('approves a draft by reserving a number, creating snapshots, audit event, and draft link in one transaction', async () => {
    insertCustomer(database, {
      businessId: '8765432-1',
      city: 'Espoo',
      customerId: 'billing-recipient-1',
      customerNumber: '2001',
      customerType: 'propertyManager',
      email: 'recipient@example.fi',
      name: 'Billing Recipient Oy',
      phone: '040 333 4444',
      postalCode: '02100',
      streetAddress: 'Recipient Street 3',
    });
    const draft = createDraft({
      billingRecipientCustomerId: 'billing-recipient-1',
      deliveryAddressText: 'Worksite Street 4, 00100 Helsinki',
    });
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, draft);

    await expect(repository.approveDraft(createApprovalInput())).resolves.toEqual({
      revisionKey: { companyId: 'dev-company', invoiceId: 'invoice-1', revisionId: expect.any(String) },
      draftId: 'draft-1',
      invoiceId: 'invoice-1',
      invoiceNumber: '20270001',
      numberingMode: 'calendarYearSequence',
      referenceNumber: '202700014',
      referenceNumberType: 'finnishDomestic',
      sequenceNumber: 1,
      sequenceScope: 'calendar-year:2027',
      status: 'approved',
    });

    const invoice = getInvoice(database, 'invoice-1');
    const lines = getInvoiceLines(database, 'invoice-1');
    const auditEvents = getAuditEvents(database);
    const draftRow = database
      .prepare<[string], { approved_at: string | null; approved_invoice_id: string | null }>(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-1');

    expect(invoice).toMatchObject({
      id: 'invoice-1',
      company_id: 'dev-company',
      source_draft_id: 'draft-1',
      invoice_number: '20270001',
      reference_number: '202700014',
      reference_number_type: 'finnishDomestic',
      customer_id: 'customer-1',
      customer_number_snapshot: '1001',
      customer_name_snapshot: 'Test Customer Oy',
      customer_business_id_snapshot: '1234567-8',
      customer_type_snapshot: 'company',
      customer_email_snapshot: 'customer@example.fi',
      customer_phone_snapshot: '040 111 2222',
      customer_street_address_snapshot: 'Customer Street 1',
      customer_postal_code_snapshot: '00100',
      customer_city_snapshot: 'Helsinki',
      company_name_snapshot: 'Example Builder Oy',
      company_business_id_snapshot: '7654321-0',
      company_vat_number_snapshot: 'FI76543210',
      company_street_address_snapshot: 'Builder Street 2',
      company_postal_code_snapshot: '33100',
      company_city_snapshot: 'Tampere',
      company_email_snapshot: 'billing@example.fi',
      company_phone_snapshot: '03 123 4567',
      company_iban_snapshot: 'FI2112345600000785',
      company_bic_snapshot: 'NDEAFIHH',
      company_bank_name_snapshot: 'Example Bank',
      billing_recipient_customer_id: 'billing-recipient-1',
      billing_recipient_customer_number_snapshot: '2001',
      billing_recipient_name_snapshot: 'Billing Recipient Oy',
      billing_recipient_business_id_snapshot: '8765432-1',
      billing_recipient_customer_type_snapshot: 'propertyManager',
      billing_recipient_email_snapshot: 'recipient@example.fi',
      billing_recipient_phone_snapshot: '040 333 4444',
      billing_recipient_street_address_snapshot: 'Recipient Street 3',
      billing_recipient_postal_code_snapshot: '02100',
      billing_recipient_city_snapshot: 'Espoo',
      late_payment_interest_basis_points: 950,
      reminder_period_days: 8,
      delivery_address_text: 'Worksite Street 4, 00100 Helsinki',
      total_net_cents: draft.totals.netTotalCents,
      total_vat_cents: draft.totals.vatTotalCents,
      total_gross_cents: draft.totals.grossTotalCents,
      status: 'approved',
    });
    expect(lines.map((line) => line.line_order)).toEqual([1, 2, 3]);
    expect(lines.map((line) => line.vat_rate_basis_points)).toEqual([
      2550,
      1350,
      1000,
    ]);
    expect(lines.map((line) => [line.discount_type, line.discount_value])).toEqual([
      ['none', 0],
      ['percentage', 500],
      ['fixed', 1000],
    ]);
    expect(auditEvents).toEqual([
      expect.objectContaining({
        action: 'invoice.approved',
        actor_user_id: 'user-1',
        company_id: 'dev-company',
        draft_id: 'draft-1',
        invoice_id: 'invoice-1',
        invoice_number: '20270001',
      }),
    ]);
    expect(draftRow).toEqual({
      approved_at: '2027-01-15T12:00:00.000Z',
      approved_invoice_id: 'invoice-1',
    });
    expect(getSequence(database)).toMatchObject({
      company_id: 'dev-company',
      last_sequence_number: 1,
      sequence_scope: 'calendar-year:2027',
      series_key: 'default',
    });
  });

  it.each([
    ['seller identity', 'company_settings', 'company_name'],
    ['seller business id', 'company_settings', 'business_id'],
    ['seller VAT number', 'company_settings', 'vat_number'],
    ['seller address', 'company_settings', 'street_address'],
    ['seller payment account', 'company_settings', 'iban'],
    ['customer identity', 'customers', 'name'],
    ['customer address', 'customers', 'postal_code'],
  ] as const)(
    'rejects approval without complete %s before reserving a number',
    async (_boundary, tableName, columnName) => {
      const repository = new SqliteInvoiceApprovalRepository(database);
      await saveDraft(database, createDraft());
      database
        .prepare(
          `UPDATE ${tableName} SET ${columnName} = '' WHERE company_id = ?`,
        )
        .run('dev-company');

      await expect(
        repository.approveDraft(createApprovalInput()),
      ).rejects.toEqual(
        new ApproveInvoiceDraftError('Invoice information is incomplete.'),
      );

      expect(getSequence(database)).toBeUndefined();
      expect(getInvoice(database, 'invoice-1')).toBeUndefined();
      expect(getInvoiceLines(database, 'invoice-1')).toEqual([]);
      expect(getAuditEvents(database)).toEqual([]);
      expect(
        database
          .prepare<
            [string],
            {
              approved_at: string | null;
              approved_invoice_id: string | null;
              status: string;
            }
          >(
            `
              SELECT approved_at, approved_invoice_id, status
              FROM invoice_drafts
              WHERE id = ?
            `,
          )
          .get('draft-1'),
      ).toEqual({
        approved_at: null,
        approved_invoice_id: null,
        status: 'draft',
      });
    },
  );

  it('keeps cancelled numbers reserved when switching December to the fiscal end year', async () => {
    database.exec("UPDATE invoice_numbering_settings SET mode = 'fiscalYearSequence', " +
      "fiscal_year_start_month = 12, sequence_padding = 5, first_sequence_number = 127");
    const approval = new SqliteInvoiceApprovalRepository(database);
    const repository = new SqliteInvoiceNumberingSeriesRepository(database);
    const actorContext = createActorContext({
      actorId: 'user-1', companyId: 'dev-company', authenticationMode: 'local',
      permissions: ['manageInvoiceNumberingSeries'],
    });
    async function approve(id: string, invoiceDate: string) {
      await saveDraft(database, createDraft({
        id, invoiceDate, dueDate: invoiceDate, paymentTermDays: 0,
      }, [createLine('line-' + id, 1)]));
      return approval.approveDraft(createApprovalInput({
        draftId: id, invoiceId: 'invoice-' + id, auditEventId: 'audit-' + id,
        approvedAt: invoiceDate + 'T09:00:00.000Z',
      }));
    }

    await expect(approve('old', '2026-12-01')).resolves.toMatchObject({
      invoiceNumber: '202600127', sequenceScope: 'fiscal-year:2026',
    });
    await expect(new SqliteInvoiceCorrectionRepository(database).cancelApprovedInvoice({
      actorUserId: 'user-1', auditEventId: 'cancel-old', companyId: 'dev-company',
      invoiceId: 'invoice-old', confirmationInvoiceNumber: '202600127',
      cancelledAt: '2026-12-01T10:00:00.000Z', cancellationReason: 'Test',
    })).resolves.toMatchObject({ outcome: 'cancelled' });
    const target = {
      actorContext, mode: 'fiscalYearSequence' as const, fiscalYearStartMonth: 12,
      fiscalYearLabel: 'end' as const, sequencePadding: 5,
    };
    await expect(previewInvoiceNumberingSeriesActivation({
      ...target, previewDate: '2026-12-01',
    }, repository)).resolves.toMatchObject({
      minimumFirstSequenceNumber: 128, previewInvoiceNumber: '202700128',
    });
    const result = await activateInvoiceNumberingSeries({
      ...target, confirmation: activateInvoiceNumberingSeriesConfirmation,
      currentRevision: 1, firstSequenceNumber: 128, now: '2026-12-01T11:00:00.000Z',
      reasonCode: 'accountingRequirement',
    }, { repository, createEventId: () => 'transition', createSeriesKey: () => 'ending' });
    expect(result.activeSeries).toMatchObject({ fiscalYearStartMonth: 12, fiscalYearLabel: 'end' });
    expect(result.history[0]?.previousSeries).not.toHaveProperty('fiscalYearLabel');
    await expect(approve('dec', '2026-12-02')).resolves.toMatchObject({
      invoiceNumber: '202700128', sequenceScope: 'fiscal-year:2027', referenceNumber: '2027001284',
    });
    await expect(approve('jan', '2027-01-01')).resolves.toMatchObject({
      invoiceNumber: '202700129', sequenceScope: 'fiscal-year:2027',
    });
    await expect(approve('next', '2027-12-01')).resolves.toMatchObject({
      invoiceNumber: '202800128', sequenceScope: 'fiscal-year:2028',
    });
    expect(getInvoice(database, 'invoice-old')).toMatchObject({
      status: 'cancelled', invoice_number: '202600127', series_key: 'default',
    });
  });

  it('uses the active numbering series for a new approval', async () => {
    insertNumberingSettings(database, {
      firstSequenceNumber: 100,
      seriesKey: 'series-2',
    });
    activateNumberingSeries(database, 'series-2');
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());

    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceNumber: '20270100',
      sequenceNumber: 100,
      sequenceScope: 'calendar-year:2027',
    });

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      invoice_number: '20270100',
      sequence_number: 100,
      sequence_scope: 'calendar-year:2027',
      series_key: 'series-2',
    });
    expect(
      database
        .prepare<
          [string, string],
          InvoiceNumberSequenceRow
        >(
          `
            SELECT *
            FROM invoice_number_sequences
            WHERE company_id = ? AND series_key = ?
          `,
        )
        .get('dev-company', 'series-2'),
    ).toMatchObject({
      last_sequence_number: 100,
      sequence_scope: 'calendar-year:2027',
    });
    expect(
      database
        .prepare<[string, string], InvoiceNumberSequenceRow>(
          `
            SELECT *
            FROM invoice_number_sequences
            WHERE company_id = ? AND series_key = ?
          `,
        )
        .get('dev-company', 'default'),
    ).toBeUndefined();
  });

  it('serializes two approvals without duplicate numbers or sequence gaps', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);
    await saveDraft(database, createDraft());
    await saveDraft(
      database,
      createDraft(
        {
          id: 'draft-2',
          createdAt: '2027-01-15T08:01:00.000Z',
          updatedAt: '2027-01-15T08:01:00.000Z',
        },
        [createLine('draft-2-line-1', 1)],
      ),
    );

    const results = await Promise.all([
      repository.approveDraft(createApprovalInput()),
      repository.approveDraft(
        createApprovalInput({
          approvedAt: '2027-01-15T12:00:01.000Z',
          auditEventId: 'audit-2',
          draftId: 'draft-2',
          invoiceId: 'invoice-2',
        }),
      ),
    ]);

    expect(results.map((result) => result?.invoiceNumber)).toEqual([
      '20270001',
      '20270002',
    ]);
    expect(new Set(results.map((result) => result?.invoiceNumber)).size).toBe(2);
    expect(getSequence(database)).toMatchObject({
      last_sequence_number: 2,
      sequence_scope: 'calendar-year:2027',
      series_key: 'default',
    });
    expect(getAuditEvents(database)).toHaveLength(2);
  });

  it('requires explicit confirmation before approving reverse charge', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createReverseChargeDraft());

    await expect(
      repository.approveDraft(createApprovalInput()),
    ).rejects.toThrow(
      'Reverse charge eligibility must be confirmed before approval.',
    );

    expect(getInvoice(database, 'invoice-1')).toBeUndefined();
    expect(getSequence(database)).toBeUndefined();
    expect(getAuditEvents(database)).toEqual([]);
    expect(
      database
        .prepare<[string], InvoiceDraftTable>(
          'SELECT * FROM invoice_drafts WHERE id = ?',
        )
        .get('draft-1'),
    ).toMatchObject({
      approved_at: null,
      approved_invoice_id: null,
      status: 'draft',
    });
  });

  it('approves reverse charge with immutable legal and performance snapshots', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);
    const draft = createReverseChargeDraft();

    await saveDraft(database, draft);

    await expect(
      repository.approveDraft(
        createApprovalInput({
          reverseChargeEligibilityConfirmed: true,
        }),
      ),
    ).resolves.toMatchObject({
      invoiceId: 'invoice-1',
      invoiceNumber: '20270001',
    });

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      tax_treatment: 'reverseChargeConstruction',
      tax_treatment_label_snapshot: 'Käännetty verovelvollisuus',
      tax_legal_basis_snapshot: 'AVL 8 c §',
      performance_date: null,
      performance_period_start: '2027-01-01',
      performance_period_end: '2027-01-15',
      total_net_cents: 14_250,
      total_vat_cents: 0,
      total_gross_cents: 14_250,
    });
    expect(getInvoiceLines(database, 'invoice-1')).toEqual([
      expect.objectContaining({
        vat_rate_basis_points: null,
        net_cents: 14_250,
        vat_cents: 0,
        gross_cents: 14_250,
      }),
    ]);
  });

  it('rechecks reverse charge customer eligibility before consuming a number', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createReverseChargeDraft());
    database
      .prepare(
        `
          UPDATE customers
          SET business_id = ''
          WHERE company_id = 'dev-company' AND id = 'customer-1'
        `,
      )
      .run();

    await expect(
      repository.approveDraft(
        createApprovalInput({
          reverseChargeEligibilityConfirmed: true,
        }),
      ),
    ).rejects.toThrow(
      'Reverse charge invoice customer is not eligible.',
    );

    expect(getInvoice(database, 'invoice-1')).toBeUndefined();
    expect(getSequence(database)).toBeUndefined();
    expect(getAuditEvents(database)).toEqual([]);
  });

  it('keeps package and short custom units when a draft is approved', async () => {
    const draft = createDraft({}, [
      {
        ...createLine('line-1', 1),
        unit: 'pak',
      },
      {
        ...createLine('line-2', 2),
        unit: 'ltk',
      },
    ]);
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, draft);

    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceId: 'invoice-1',
    });

    expect(getInvoiceLines(database, 'invoice-1').map((line) => line.unit)).toEqual([
      'pak',
      'ltk',
    ]);
  });

  it('recalculates invoice header totals from draft lines during approval', async () => {
    const lines = [
      createLine('line-1', 1, { unitPriceCents: 5_500 }),
      ...Array.from({ length: 25 }, (_value, index) =>
        createLine(`line-small-${index + 1}`, index + 2, {
          unitPriceCents: 100,
        }),
      ),
      ...Array.from({ length: 4 }, (_value, index) =>
        createLine(`line-medium-${index + 1}`, index + 27, {
          unitPriceCents: 1_100,
        }),
      ),
    ];
    const draft = createDraft({}, lines);
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, draft);
    database
      .prepare(
        `
          UPDATE invoice_drafts
          SET
            net_total_cents = 12400,
            vat_total_cents = 3177,
            gross_total_cents = 15577
          WHERE id = 'draft-1'
        `,
      )
      .run();

    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceId: 'invoice-1',
    });

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      total_net_cents: 12_400,
      total_vat_cents: 3_162,
      total_gross_cents: 15_562,
    });
  });

  it('uses the invoice customer as billing recipient when no separate recipient is selected', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft({ billingRecipientCustomerId: null }));

    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceNumber: '20270001',
    });

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      billing_recipient_customer_id: 'customer-1',
      billing_recipient_customer_number_snapshot: '1001',
      billing_recipient_name_snapshot: 'Test Customer Oy',
      billing_recipient_email_snapshot: 'customer@example.fi',
      billing_recipient_phone_snapshot: '040 111 2222',
      billing_recipient_street_address_snapshot: 'Customer Street 1',
      billing_recipient_postal_code_snapshot: '00100',
      billing_recipient_city_snapshot: 'Helsinki',
    });
  });

  it('keeps approved invoice print snapshots stable when master data changes later', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceNumber: '20270001',
    });

    database
      .prepare(
        `
          UPDATE customers
          SET
            name = 'Changed Customer Oy',
            email = 'changed-customer@example.fi'
          WHERE id = 'customer-1'
        `,
      )
      .run();
    database
      .prepare(
        `
          UPDATE company_settings
          SET
            company_name = 'Changed Builder Oy',
            iban = 'FI4412345600000785'
          WHERE company_id = 'dev-company'
        `,
      )
      .run();

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      customer_name_snapshot: 'Test Customer Oy',
      customer_email_snapshot: 'customer@example.fi',
      company_name_snapshot: 'Example Builder Oy',
      company_iban_snapshot: 'FI2112345600000785',
    });
  });

  it('rolls back approval if a separate billing recipient cannot be snapshotted', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(
      database,
      createDraft({ billingRecipientCustomerId: 'missing-recipient' }),
    );

    await expect(repository.approveDraft(createApprovalInput())).rejects.toThrow(
      ApproveInvoiceDraftError,
    );

    expect(getInvoice(database, 'invoice-1')).toBeUndefined();
    expect(getSequence(database)).toBeUndefined();
    expect(getAuditEvents(database)).toEqual([]);
  });

  it('rejects an old excessive rate before numbering or reapproving an invoice', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);
    await saveDraft(database, createDraft());
    // This fixture represents the schema before the tighter limit.
    const setRate = database.prepare(
      "UPDATE invoice_drafts SET late_payment_interest_basis_points = ? WHERE id = 'draft-1'",
    );
    setRate.run(10_001);
    await expect(repository.approveDraft(createApprovalInput()))
      .rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(getSequence(database)).toBeUndefined();
    expect(getInvoice(database, 'invoice-1')).toBeUndefined();
    expect(getAuditEvents(database)).toEqual([]);

    setRate.run(10_000);
    await repository.approveDraft(createApprovalInput());
    expect(getInvoice(database, 'invoice-1')?.late_payment_interest_basis_points).toBe(10_000);
    await repository.reopenApprovedInvoiceForEditing({
      actorUserId: 'user-1',
      auditEventId: 'audit-reopen-1',
      companyId: 'dev-company',
      invoiceId: 'invoice-1',
      reopenedAt: '2027-01-15T13:00:00.000Z',
    });
    const before = getInvoice(database, 'invoice-1');
    const sequence = getSequence(database);
    const audit = getAuditEvents(database);
    setRate.run(10_001);
    await expect(repository.approveDraft(createApprovalInput({ auditEventId: 'audit-2' })))
      .rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(getInvoice(database, 'invoice-1')).toEqual(before);
    expect(getSequence(database)).toEqual(sequence);
    expect(getAuditEvents(database)).toEqual(audit);
  });

  it('does not approve a draft outside the company scope', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());

    await expect(
      repository.approveDraft(
        createApprovalInput({
          companyId: 'other-company',
          invoiceId: 'invoice-other',
        }),
      ),
    ).resolves.toBeUndefined();

    expect(getInvoice(database, 'invoice-other')).toBeUndefined();
    expect(getSequence(database)).toBeUndefined();
  });

  it('does not approve a credit draft through the standard approval repository', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    await saveDraft(
      database,
      createDraft(
        {
          creditedInvoiceId: 'invoice-1',
          id: 'credit-draft-1',
          invoiceKind: 'credit',
          updatedAt: '2027-01-15T13:00:00.000Z',
        },
        [createLine('credit-draft-line-1', 1)],
      ),
    );

    const invoiceBeforeAttempt = getInvoice(database, 'invoice-1');
    const linesBeforeAttempt = getInvoiceLines(database, 'invoice-1');
    const sequenceBeforeAttempt = getSequence(database);
    const auditEventsBeforeAttempt = getAuditEvents(database);
    const draftBeforeAttempt = database
      .prepare<[string], InvoiceDraftTable>(
        'SELECT * FROM invoice_drafts WHERE id = ?',
      )
      .get('credit-draft-1');

    await expect(
      repository.approveDraft(
        createApprovalInput({
          auditEventId: 'audit-standard-credit-guard',
          draftId: 'credit-draft-1',
          invoiceId: 'credit-invoice-through-standard-route',
        }),
      ),
    ).resolves.toBeUndefined();

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeAttempt);
    expect(
      getInvoice(database, 'credit-invoice-through-standard-route'),
    ).toBeUndefined();
    expect(getInvoiceLines(database, 'invoice-1')).toEqual(linesBeforeAttempt);
    expect(getSequence(database)).toEqual(sequenceBeforeAttempt);
    expect(getAuditEvents(database)).toEqual(auditEventsBeforeAttempt);
    expect(
      database
        .prepare<[string], InvoiceDraftTable>(
          'SELECT * FROM invoice_drafts WHERE id = ?',
        )
        .get('credit-draft-1'),
    ).toEqual(draftBeforeAttempt);
  });

  it('does not approve the same draft twice', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());

    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceNumber: '20270001',
      referenceNumber: '202700014',
      referenceNumberType: 'finnishDomestic',
    });
    await expect(
      repository.approveDraft(
        createApprovalInput({
          auditEventId: 'audit-2',
          invoiceId: 'invoice-2',
        }),
      ),
    ).resolves.toBeUndefined();

    const invoiceCount = database
      .prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM invoices')
      .get();

    expect(invoiceCount?.count).toBe(1);
  });

  it('reopens an approved invoice for editing and unlocks its source draft in one transaction', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceId: 'invoice-1',
      invoiceNumber: '20270001',
    });

    await expect(
      repository.reopenApprovedInvoiceForEditing({
        actorUserId: 'user-1',
        auditEventId: 'audit-reopen-1',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        reopenedAt: '2027-01-15T13:00:00.000Z',
      }),
    ).resolves.toEqual({
      draftId: 'draft-1',
      invoiceId: 'invoice-1',
    });

    const draftRow = database
      .prepare<
        [string],
        { approved_at: string | null; approved_invoice_id: string | null }
      >(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-1');

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      status: 'reopened_for_edit',
      updated_at: '2027-01-15T13:00:00.000Z',
    });
    expect(draftRow).toEqual({
      approved_at: null,
      approved_invoice_id: null,
    });
    expect(getAuditEvents(database).map((event) => event.action)).toEqual([
      'invoice.approved',
      'invoice.reopened_for_edit',
    ]);
  });

  it('retains approved invoice PDF metadata and detaches the current revision when reopened', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    insertInvoiceDocument(database, {
      invoiceId: 'invoice-1',
      storagePath: 'dev-company/invoice-1/approved-invoice.pdf',
    });

    await expect(
      repository.reopenApprovedInvoiceForEditing({
        actorUserId: 'user-1',
        auditEventId: 'audit-reopen-1',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        reopenedAt: '2027-01-15T13:00:00.000Z',
      }),
    ).resolves.toMatchObject({
      invoiceId: 'invoice-1',
      draftId: 'draft-1',
    });

    const documentCount = database
      .prepare<[], { count: number }>(
        'SELECT COUNT(*) AS count FROM invoice_documents',
      )
      .get();

    expect(documentCount?.count).toBe(1);
    expect(database.prepare('SELECT * FROM invoice_current_revisions').all()).toEqual([]);
  });

  it('does not reopen an approved invoice outside the company scope', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    insertInvoiceDocument(database, {
      invoiceId: 'invoice-1',
      storagePath: 'dev-company/invoice-1/approved-invoice.pdf',
    });

    const invoiceBeforeReopen = getInvoice(database, 'invoice-1');
    const auditEventsBeforeReopen = getAuditEvents(database);

    await expect(
      repository.reopenApprovedInvoiceForEditing({
        actorUserId: 'other-user',
        auditEventId: 'audit-other-company-reopen',
        companyId: 'other-company',
        invoiceId: 'invoice-1',
        reopenedAt: '2027-01-15T13:00:00.000Z',
      }),
    ).resolves.toBeUndefined();

    const draftRow = database
      .prepare<
        [string],
        { approved_at: string | null; approved_invoice_id: string | null }
      >(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-1');
    const documentRow = database
      .prepare<[string], { invoice_id: string; storage_path: string }>(
        `
          SELECT invoice_id, storage_path
          FROM invoice_documents
          WHERE invoice_id = ?
        `,
      )
      .get('invoice-1');

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeReopen);
    expect(draftRow).toEqual({
      approved_at: '2027-01-15T12:00:00.000Z',
      approved_invoice_id: 'invoice-1',
    });
    expect(documentRow).toEqual({
      invoice_id: 'invoice-1',
      storage_path: 'dev-company/invoice-1/approved-invoice.pdf',
    });
    expect(getAuditEvents(database)).toEqual(auditEventsBeforeReopen);
  });

  it('does not reopen an approved credit invoice through the standard reopen repository', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    await saveDraft(
      database,
      createDraft(
        {
          id: 'draft-2',
          updatedAt: '2027-01-15T13:00:00.000Z',
        },
        [createLine('draft-2-line-1', 1)],
      ),
    );
    await repository.approveDraft(
      createApprovalInput({
        approvedAt: '2027-01-15T13:00:00.000Z',
        auditEventId: 'audit-2',
        draftId: 'draft-2',
        invoiceId: 'invoice-2',
      }),
    );
    database
      .prepare(
        `
          UPDATE invoices
          SET invoice_kind = 'credit', credited_invoice_id = 'invoice-2'
          WHERE id = 'invoice-1'
        `,
      )
      .run();
    insertInvoiceDocument(database, {
      invoiceId: 'invoice-1',
      storagePath: 'dev-company/invoice-1/approved-invoice.pdf',
    });

    const invoiceBeforeReopen = getInvoice(database, 'invoice-1');
    const draftBeforeReopen = database
      .prepare<[string], InvoiceDraftTable>(
        'SELECT * FROM invoice_drafts WHERE id = ?',
      )
      .get('draft-1');
    const documentBeforeReopen = database
      .prepare<[string], { invoice_id: string; storage_path: string }>(
        `
          SELECT invoice_id, storage_path
          FROM invoice_documents
          WHERE invoice_id = ?
        `,
      )
      .get('invoice-1');
    const auditEventsBeforeReopen = getAuditEvents(database);

    await expect(
      repository.reopenApprovedInvoiceForEditing({
        actorUserId: 'user-1',
        auditEventId: 'audit-credit-reopen-guard',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        reopenedAt: '2027-01-15T14:00:00.000Z',
      }),
    ).resolves.toBeUndefined();

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeReopen);
    expect(
      database
        .prepare<[string], InvoiceDraftTable>(
          'SELECT * FROM invoice_drafts WHERE id = ?',
        )
        .get('draft-1'),
    ).toEqual(draftBeforeReopen);
    expect(
      database
        .prepare<[string], { invoice_id: string; storage_path: string }>(
          `
            SELECT invoice_id, storage_path
            FROM invoice_documents
            WHERE invoice_id = ?
          `,
        )
        .get('invoice-1'),
    ).toEqual(documentBeforeReopen);
    expect(getAuditEvents(database)).toEqual(auditEventsBeforeReopen);
  });

  it('rolls back invoice, draft, and PDF metadata changes when reopen audit insertion fails', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    insertInvoiceDocument(database, {
      invoiceId: 'invoice-1',
      storagePath: 'dev-company/invoice-1/approved-invoice.pdf',
    });

    const invoiceBeforeReopen = getInvoice(database, 'invoice-1');

    await expect(
      repository.reopenApprovedInvoiceForEditing({
        actorUserId: 'user-1',
        // Reuse the approval event id to fail after all reopen writes.
        auditEventId: 'audit-1',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        reopenedAt: '2027-01-15T13:00:00.000Z',
      }),
    ).rejects.toThrow();

    const draftRow = database
      .prepare<
        [string],
        { approved_at: string | null; approved_invoice_id: string | null }
      >(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-1');
    const documentRow = database
      .prepare<
        [string],
        { invoice_id: string; storage_path: string }
      >(
        `
          SELECT invoice_id, storage_path
          FROM invoice_documents
          WHERE invoice_id = ?
        `,
      )
      .get('invoice-1');

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeReopen);
    expect(draftRow).toEqual({
      approved_at: '2027-01-15T12:00:00.000Z',
      approved_invoice_id: 'invoice-1',
    });
    expect(documentRow).toEqual({
      invoice_id: 'invoice-1',
      storage_path: 'dev-company/invoice-1/approved-invoice.pdf',
    });
    expect(getAuditEvents(database).map((event) => event.action)).toEqual([
      'invoice.approved',
    ]);
  });

  it('marks an approved invoice as sent and records a manual sent audit event', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());

    await expect(
      repository.markApprovedInvoiceSent({
        actorUserId: 'user-1',
        auditEventId: 'audit-sent-1',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        markedSentAt: '2027-01-15T16:00:00.000Z',
      }),
    ).resolves.toEqual({
      invoiceId: 'invoice-1',
      status: 'sent',
    });

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      status: 'sent',
      updated_at: '2027-01-15T16:00:00.000Z',
    });
    expect(getAuditEvents(database).map((event) => event.action)).toEqual([
      'invoice.approved',
      'invoice.marked_sent_manually',
    ]);
  });

  it('keeps an already sent invoice unchanged when mark sent is repeated', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    await repository.markApprovedInvoiceSent({
      actorUserId: 'user-1',
      auditEventId: 'audit-sent-1',
      companyId: 'dev-company',
      invoiceId: 'invoice-1',
      markedSentAt: '2027-01-15T16:00:00.000Z',
    });

    const sentInvoice = getInvoice(database, 'invoice-1');
    const auditEvents = getAuditEvents(database);

    await expect(
      repository.markApprovedInvoiceSent({
        actorUserId: 'user-2',
        auditEventId: 'audit-sent-2',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        markedSentAt: '2027-01-16T09:00:00.000Z',
      }),
    ).resolves.toEqual({
      invoiceId: 'invoice-1',
      status: 'sent',
    });

    expect(getInvoice(database, 'invoice-1')).toEqual(sentInvoice);
    expect(getAuditEvents(database)).toEqual(auditEvents);
  });

  it('does not mark an approved invoice sent outside the company scope', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());

    const invoiceBeforeMarkSent = getInvoice(database, 'invoice-1');
    const auditEventsBeforeMarkSent = getAuditEvents(database);

    await expect(
      repository.markApprovedInvoiceSent({
        actorUserId: 'other-user',
        auditEventId: 'audit-other-company-sent',
        companyId: 'other-company',
        invoiceId: 'invoice-1',
        markedSentAt: '2027-01-15T16:00:00.000Z',
      }),
    ).resolves.toBeUndefined();

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeMarkSent);
    expect(getAuditEvents(database)).toEqual(auditEventsBeforeMarkSent);
  });

  it('rolls back sent status and updated timestamp when sent audit insertion fails', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    const invoiceBeforeMarkSent = getInvoice(database, 'invoice-1');

    await expect(
      repository.markApprovedInvoiceSent({
        actorUserId: 'user-1',
        // Reuse the approval event id to fail after the sent status update.
        auditEventId: 'audit-1',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        markedSentAt: '2027-01-15T16:00:00.000Z',
      }),
    ).rejects.toThrow();

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeMarkSent);
    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      status: 'approved',
      updated_at: '2027-01-15T12:00:00.000Z',
    });
    expect(getAuditEvents(database).map((event) => event.action)).toEqual([
      'invoice.approved',
    ]);
  });

  it('does not reopen a sent invoice for editing', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    await repository.markApprovedInvoiceSent({
      actorUserId: 'user-1',
      auditEventId: 'audit-sent-1',
      companyId: 'dev-company',
      invoiceId: 'invoice-1',
      markedSentAt: '2027-01-15T16:00:00.000Z',
    });

    await expect(
      repository.reopenApprovedInvoiceForEditing({
        actorUserId: 'user-1',
        auditEventId: 'audit-reopen-1',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        reopenedAt: '2027-01-15T17:00:00.000Z',
      }),
    ).resolves.toBeUndefined();

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      status: 'sent',
      updated_at: '2027-01-15T16:00:00.000Z',
    });
    expect(getAuditEvents(database).map((event) => event.action)).toEqual([
      'invoice.approved',
      'invoice.marked_sent_manually',
    ]);
  });

  it('reapproves a reopened draft by keeping the invoice number and replacing snapshot lines', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceId: 'invoice-1',
      invoiceNumber: '20270001',
      referenceNumber: '202700014',
    });
    await expect(
      repository.reopenApprovedInvoiceForEditing({
        actorUserId: 'user-1',
        auditEventId: 'audit-reopen-1',
        companyId: 'dev-company',
        invoiceId: 'invoice-1',
        reopenedAt: '2027-01-15T13:00:00.000Z',
      }),
    ).resolves.toMatchObject({ draftId: 'draft-1' });

    const sequenceRowsBeforeReapproval = database
      .prepare<[], InvoiceNumberSequenceRow>(
        `
          SELECT *
          FROM invoice_number_sequences
          ORDER BY company_id, series_key, sequence_scope
        `,
      )
      .all();
    insertNumberingSettings(database, {
      firstSequenceNumber: 100,
      seriesKey: 'series-2',
    });
    database.exec("UPDATE invoice_numbering_settings SET mode = 'fiscalYearSequence', " +
      "fiscal_year_start_month = 12, fiscal_year_label = 'end' WHERE series_key = 'series-2'");
    activateNumberingSeries(database, 'series-2');

    const updatedDraft = createDraft(
      {
        note: 'Updated invoice note',
        updatedAt: '2027-01-15T14:00:00.000Z',
      },
      [
        createLine('line-1', 1, {
          quantityHundredths: 200,
          unitPriceCents: 12_000,
          vatRateBasisPoints: 2550,
        }),
      ],
    );
    await new SqliteInvoiceDraftRepository(database).updateDraft(updatedDraft);

    await expect(
      repository.approveDraft(
        createApprovalInput({
          approvedAt: '2027-01-15T15:00:00.000Z',
          auditEventId: 'audit-reapproved-1',
          invoiceId: 'unused-new-invoice-id',
        }),
      ),
    ).resolves.toEqual({
      revisionKey: { companyId: 'dev-company', invoiceId: 'invoice-1', revisionId: expect.any(String) },
      draftId: 'draft-1',
      invoiceId: 'invoice-1',
      invoiceNumber: '20270001',
      numberingMode: 'calendarYearSequence',
      referenceNumber: '202700014',
      referenceNumberType: 'finnishDomestic',
      sequenceNumber: 1,
      sequenceScope: 'calendar-year:2027',
      status: 'approved',
    });

    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      approved_at: '2027-01-15T15:00:00.000Z',
      invoice_number: '20270001',
      note: 'Updated invoice note',
      reference_number: '202700014',
      sequence_number: 1,
      sequence_scope: 'calendar-year:2027',
      series_key: 'default',
      status: 'approved',
      total_gross_cents: updatedDraft.totals.grossTotalCents,
    });
    expect(getInvoiceLines(database, 'invoice-1')).toHaveLength(1);
    expect(getInvoiceLines(database, 'invoice-1')[0]).toMatchObject({
      gross_cents: updatedDraft.lines[0]?.grossCents,
      line_order: 1,
      quantity_hundredths: 200,
      unit_price_cents: 12_000,
    });
    expect(
      database
        .prepare<[], InvoiceNumberSequenceRow>(
          `
            SELECT *
            FROM invoice_number_sequences
            ORDER BY company_id, series_key, sequence_scope
          `,
        )
        .all(),
    ).toEqual(sequenceRowsBeforeReapproval);
    expect(getAuditEvents(database).map((event) => event.action)).toEqual([
      'invoice.approved',
      'invoice.reopened_for_edit',
      'invoice.reapproved',
    ]);
  });

  it('keeps a reopened invoice untouched when current issuance data is incomplete', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    await repository.reopenApprovedInvoiceForEditing({
      actorUserId: 'user-1',
      auditEventId: 'audit-reopen-1',
      companyId: 'dev-company',
      invoiceId: 'invoice-1',
      reopenedAt: '2027-01-15T13:00:00.000Z',
    });
    const invoiceBefore = getInvoice(database, 'invoice-1');
    const linesBefore = getInvoiceLines(database, 'invoice-1');
    const sequenceBefore = getSequence(database);
    const auditBefore = getAuditEvents(database);
    database
      .prepare(
        `UPDATE company_settings SET iban = '' WHERE company_id = ?`,
      )
      .run('dev-company');

    await expect(
      repository.approveDraft(
        createApprovalInput({
          approvedAt: '2027-01-15T15:00:00.000Z',
          auditEventId: 'audit-reapproved-1',
          invoiceId: 'unused-new-invoice-id',
        }),
      ),
    ).rejects.toEqual(
      new ApproveInvoiceDraftError('Invoice information is incomplete.'),
    );

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBefore);
    expect(getInvoiceLines(database, 'invoice-1')).toEqual(linesBefore);
    expect(getSequence(database)).toEqual(sequenceBefore);
    expect(getAuditEvents(database)).toEqual(auditBefore);
    expect(
      database
        .prepare<
          [string],
          { approved_at: string | null; status: string }
        >(
          'SELECT approved_at, status FROM invoice_drafts WHERE id = ?',
        )
        .get('draft-1'),
    ).toEqual({ approved_at: null, status: 'draft' });
  });

  it('does not reapprove a draft when its existing invoice is no longer reopened for editing', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    await repository.reopenApprovedInvoiceForEditing({
      actorUserId: 'user-1',
      auditEventId: 'audit-reopen-1',
      companyId: 'dev-company',
      invoiceId: 'invoice-1',
      reopenedAt: '2027-01-15T13:00:00.000Z',
    });
    database
      .prepare(
        `
          UPDATE invoices
          SET status = 'approved'
          WHERE id = 'invoice-1'
        `,
      )
      .run();

    const invoiceBeforeAttempt = getInvoice(database, 'invoice-1');
    const linesBeforeAttempt = getInvoiceLines(database, 'invoice-1');
    const sequenceBeforeAttempt = getSequence(database);
    const auditEventsBeforeAttempt = getAuditEvents(database);

    await expect(
      repository.approveDraft(
        createApprovalInput({
          approvedAt: '2027-01-15T15:00:00.000Z',
          auditEventId: 'audit-invalid-reapproval',
          invoiceId: 'invoice-2',
        }),
      ),
    ).rejects.toThrow();

    const draftRow = database
      .prepare<
        [string],
        { approved_at: string | null; approved_invoice_id: string | null }
      >(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-1');

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeAttempt);
    expect(getInvoice(database, 'invoice-2')).toBeUndefined();
    expect(getInvoiceLines(database, 'invoice-1')).toEqual(linesBeforeAttempt);
    expect(getSequence(database)).toEqual(sequenceBeforeAttempt);
    expect(getAuditEvents(database)).toEqual(auditEventsBeforeAttempt);
    expect(draftRow).toEqual({
      approved_at: null,
      approved_invoice_id: null,
    });
  });

  it('keeps the previous snapshot and lines when the reapproval update changes no row', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    await repository.reopenApprovedInvoiceForEditing({
      actorUserId: 'user-1',
      auditEventId: 'audit-reopen-1',
      companyId: 'dev-company',
      invoiceId: 'invoice-1',
      reopenedAt: '2027-01-15T13:00:00.000Z',
    });

    const invoiceBeforeReapproval = getInvoice(database, 'invoice-1');
    const linesBeforeReapproval = getInvoiceLines(database, 'invoice-1');
    const sequenceBeforeReapproval = getSequence(database);
    const auditEventsBeforeReapproval = getAuditEvents(database);
    await new SqliteInvoiceDraftRepository(database).updateDraft(
      createDraft(
        {
          note: 'This guarded update must not replace the snapshot',
          updatedAt: '2027-01-15T14:00:00.000Z',
        },
        [
          createLine('line-1', 1, {
            quantityHundredths: 400,
            unitPriceCents: 20_000,
          }),
        ],
      ),
    );
    database.exec(`
      CREATE TRIGGER ignore_reapproval_invoice_update
      BEFORE UPDATE ON invoices
      WHEN OLD.id = 'invoice-1' AND OLD.status = 'reopened_for_edit'
      BEGIN
        SELECT RAISE(IGNORE);
      END;
    `);

    await expect(
      repository.approveDraft(
        createApprovalInput({
          approvedAt: '2027-01-15T15:00:00.000Z',
          auditEventId: 'audit-reapproved-guarded',
          invoiceId: 'unused-new-invoice-id',
        }),
      ),
    ).rejects.toThrow('Reopened invoice could not be reapproved.');

    const draftRow = database
      .prepare<
        [string],
        { approved_at: string | null; approved_invoice_id: string | null }
      >(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-1');

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeReapproval);
    expect(getInvoiceLines(database, 'invoice-1')).toEqual(linesBeforeReapproval);
    expect(getSequence(database)).toEqual(sequenceBeforeReapproval);
    expect(getAuditEvents(database)).toEqual(auditEventsBeforeReapproval);
    expect(draftRow).toEqual({
      approved_at: null,
      approved_invoice_id: null,
    });
  });

  it('rolls back reapproval snapshot and lines when reapproval audit insertion fails', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await repository.approveDraft(createApprovalInput());
    await repository.reopenApprovedInvoiceForEditing({
      actorUserId: 'user-1',
      auditEventId: 'audit-reopen-1',
      companyId: 'dev-company',
      invoiceId: 'invoice-1',
      reopenedAt: '2027-01-15T13:00:00.000Z',
    });

    const invoiceBeforeReapproval = getInvoice(database, 'invoice-1');
    const linesBeforeReapproval = getInvoiceLines(database, 'invoice-1');
    const sequenceBeforeReapproval = getSequence(database);
    const updatedDraft = createDraft(
      {
        note: 'This update must roll back',
        updatedAt: '2027-01-15T14:00:00.000Z',
      },
      [
        createLine('line-1', 1, {
          quantityHundredths: 300,
          unitPriceCents: 15_000,
          vatRateBasisPoints: 2550,
        }),
      ],
    );
    await new SqliteInvoiceDraftRepository(database).updateDraft(updatedDraft);

    await expect(
      repository.approveDraft(
        createApprovalInput({
          approvedAt: '2027-01-15T15:00:00.000Z',
          // Reuse the first event id to fail after snapshot and line writes.
          auditEventId: 'audit-1',
          invoiceId: 'unused-new-invoice-id',
        }),
      ),
    ).rejects.toThrow();

    const draftRow = database
      .prepare<
        [string],
        { approved_at: string | null; approved_invoice_id: string | null }
      >(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-1');

    expect(getInvoice(database, 'invoice-1')).toEqual(invoiceBeforeReapproval);
    expect(getInvoice(database, 'invoice-1')).toMatchObject({
      status: 'reopened_for_edit',
    });
    expect(getInvoiceLines(database, 'invoice-1')).toEqual(linesBeforeReapproval);
    expect(getSequence(database)).toEqual(sequenceBeforeReapproval);
    expect(draftRow).toEqual({
      approved_at: null,
      approved_invoice_id: null,
    });
    expect(getAuditEvents(database).map((event) => event.action)).toEqual([
      'invoice.approved',
      'invoice.reopened_for_edit',
    ]);
  });

  it('rolls back sequence and invoice writes when audit insertion fails', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    await expect(repository.approveDraft(createApprovalInput())).resolves.toMatchObject({
      invoiceNumber: '20270001',
      referenceNumber: '202700014',
    });
    await saveDraft(
      database,
      createDraft(
        { id: 'draft-2', updatedAt: '2027-01-16T08:00:00.000Z' },
        [createLine('line-4', 1)],
      ),
    );

    await expect(
      repository.approveDraft(
        createApprovalInput({
          draftId: 'draft-2',
          invoiceId: 'invoice-2',
          // Reuse the first audit id to fail after sequence, invoice, and lines.
          auditEventId: 'audit-1',
        }),
      ),
    ).rejects.toThrow();

    const draftTwo = database
      .prepare<
        [string],
        { approved_at: string | null; approved_invoice_id: string | null }
      >(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-2');

    expect(getInvoice(database, 'invoice-2')).toBeUndefined();
    expect(getSequence(database)).toMatchObject({
      last_sequence_number: 1,
    });
    expect(draftTwo).toEqual({
      approved_at: null,
      approved_invoice_id: null,
    });
  });

  it('rolls back sequence, invoice, lines, and audit when the draft approval guard changes no row', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    database.exec(`
      CREATE TRIGGER ignore_draft_approval_update
      BEFORE UPDATE OF approved_invoice_id ON invoice_drafts
      WHEN NEW.approved_invoice_id IS NOT NULL
      BEGIN
        SELECT RAISE(IGNORE);
      END;
    `);

    await expect(
      repository.approveDraft(createApprovalInput()),
    ).rejects.toThrow('Invoice draft could not be marked as approved.');

    const draftRow = database
      .prepare<
        [string],
        { approved_at: string | null; approved_invoice_id: string | null }
      >(
        `
          SELECT approved_invoice_id, approved_at
          FROM invoice_drafts
          WHERE id = ?
        `,
      )
      .get('draft-1');
    const invoiceLineCount = database
      .prepare<[], { count: number }>(
        'SELECT COUNT(*) AS count FROM invoice_lines',
      )
      .get();

    expect(getInvoice(database, 'invoice-1')).toBeUndefined();
    expect(invoiceLineCount?.count).toBe(0);
    expect(getSequence(database)).toBeUndefined();
    expect(getAuditEvents(database)).toEqual([]);
    expect(draftRow).toEqual({
      approved_at: null,
      approved_invoice_id: null,
    });
  });

  it('requires valid active numbering settings before approving a draft', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    await saveDraft(database, createDraft());
    database.pragma('foreign_keys = OFF');
    database
      .prepare(
        `
          UPDATE invoice_numbering_active_series
          SET active_series_key = 'missing-series'
          WHERE company_id = 'dev-company'
        `,
      )
      .run();
    database.pragma('foreign_keys = ON');

    await expect(
      repository.approveDraft(createApprovalInput()),
    ).rejects.toThrow(ApproveInvoiceDraftError);

    expect(getInvoice(database, 'invoice-1')).toBeUndefined();
    expect(getSequence(database)).toBeUndefined();
  });

  it('requires persisted draft lines before approving a draft', async () => {
    const repository = new SqliteInvoiceApprovalRepository(database);

    database
      .prepare(
        `
          INSERT INTO invoice_drafts (
            id,
            company_id,
            customer_id,
            status,
            invoice_date,
            due_date,
            payment_term_days,
            price_input_mode,
            subject,
            order_number,
            note,
            net_total_cents,
            vat_total_cents,
            gross_total_cents,
            created_at,
            updated_at
          )
          VALUES (
            'draft-empty',
            'dev-company',
            'customer-1',
            'draft',
            '2027-01-15',
            '2027-01-29',
            14,
            'net',
            '',
            '',
            '',
            0,
            0,
            0,
            'created',
            'updated'
          )
        `,
      )
      .run();

    await expect(
      repository.approveDraft(
        createApprovalInput({
          draftId: 'draft-empty',
        }),
      ),
    ).rejects.toThrow(ApproveInvoiceDraftError);

    expect(getInvoice(database, 'invoice-1')).toBeUndefined();
    expect(getSequence(database)).toBeUndefined();
  });
});
