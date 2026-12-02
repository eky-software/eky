import {
  createCompanySettingsApi,
  type CompanySettingsApi,
} from './companySettings/index.js';
import { createActivityApi, type ActivityApi } from './activity/index.js';
import {
  createDiagnosticsApi,
  type DiagnosticsApi,
} from './diagnostics/index.js';
import {
  createApprovedInvoicesApi,
  type ApprovedInvoicesApi,
} from './invoicing/approvedInvoices/index.js';
import {
  createCustomersApi,
  type CustomersApi,
} from './customers/index.js';
import { normalizeBaseUrl, type EkyApiClientOptions } from './http.js';
import {
  createInvoiceDraftsApi,
  type InvoiceDraftsApi,
} from './invoicing/invoiceDrafts/index.js';
import {
  createInvoiceCreditsApi,
  type InvoiceCreditsApi,
} from './invoicing/invoiceCredits/index.js';
import {
  createInvoiceNumberingSettingsApi,
  type InvoiceNumberingSettingsApi,
} from './invoicing/invoiceNumbering/index.js';
import {
  createInvoicePaymentSettingsApi,
  type InvoicePaymentSettingsApi,
} from './invoicing/invoicePaymentSettings/index.js';
import {
  createInvoiceVatRatesApi,
  type InvoiceVatRatesApi,
} from './invoicing/invoiceVatRates/index.js';
import {
  createWorkReportsApi,
  type WorkReportsApi,
} from './workReports/read/workReportsClient.js';
import { createWorkReportFetchApi, type WorkReportFetchApi } from './workReports/fetch/workReportFetchClient.js';
import { createWorkReportSaveApi, type WorkReportSaveApi } from './workReports/workReportSaveClient.js';

export interface EkyApiClient
  extends
    ActivityApi,
    DiagnosticsApi,
    CustomersApi,
    CompanySettingsApi,
    ApprovedInvoicesApi,
    InvoiceCreditsApi,
    InvoiceDraftsApi,
    InvoiceNumberingSettingsApi,
    InvoicePaymentSettingsApi,
    InvoiceVatRatesApi,
    WorkReportsApi,
    WorkReportFetchApi,
    WorkReportSaveApi {}

export function createEkyApiClient(options: EkyApiClientOptions): EkyApiClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const fetchImplementation = options.fetch ?? fetch;

  return {
    ...createActivityApi(fetchImplementation, baseUrl),
    ...createDiagnosticsApi(fetchImplementation, baseUrl),
    ...createCustomersApi(fetchImplementation, baseUrl),
    ...createCompanySettingsApi(fetchImplementation, baseUrl),
    ...createApprovedInvoicesApi(fetchImplementation, baseUrl),
    ...createInvoiceCreditsApi(fetchImplementation, baseUrl),
    ...createInvoiceDraftsApi(fetchImplementation, baseUrl),
    ...createInvoiceNumberingSettingsApi(fetchImplementation, baseUrl),
    ...createInvoicePaymentSettingsApi(fetchImplementation, baseUrl),
    ...createInvoiceVatRatesApi(fetchImplementation, baseUrl),
    ...createWorkReportsApi(fetchImplementation, baseUrl),
    ...createWorkReportFetchApi(fetchImplementation, baseUrl),
    ...createWorkReportSaveApi(fetchImplementation, baseUrl),
  };
}

export type { EkyApiClientOptions } from './http.js';
