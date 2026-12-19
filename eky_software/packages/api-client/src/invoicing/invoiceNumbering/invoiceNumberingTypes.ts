export type InvoiceNumberingSettingsMode =
  | 'calendarYearSequence'
  | 'fiscalYearSequence'
  | 'plainSequence';

export type FiscalYearLabel = 'start' | 'end';

interface InvoiceNumberingFormat {
  mode: InvoiceNumberingSettingsMode;
  fiscalYearStartMonth: number;
  fiscalYearLabel?: FiscalYearLabel;
  sequencePadding: number;
}

export interface InvoiceNumberingSettingsView extends InvoiceNumberingFormat {
  seriesKey: string;
  firstSequenceNumber: number;
  hasUsedNumbering: boolean;
  isPersisted: boolean;
}

export interface UpdateInvoiceNumberingSettingsRequest extends InvoiceNumberingFormat {
  firstSequenceNumber: number;
}

export type InvoiceNumberingSeriesReasonCode =
  | 'legalRequirement'
  | 'accountingRequirement'
  | 'organizationalChange'
  | 'other';

export interface InvoiceNumberingSeriesSettingsView extends InvoiceNumberingFormat {
  firstSequenceNumber: number;
  createdAt: string;
}

export interface InvoiceNumberingSeriesHistoryView {
  previousSeries: InvoiceNumberingSeriesSettingsView;
  replacedAt: string;
}

export interface InvoiceNumberingSeriesOverviewView {
  activeSeries: InvoiceNumberingSeriesSettingsView & {
    activatedAt: string;
  };
  activationConfirmationText: string;
  history: InvoiceNumberingSeriesHistoryView[];
  revision: number;
}

export interface InvoiceNumberingSeriesActivationPreviewQuery extends InvoiceNumberingFormat {
  previewDate: string;
}

export interface InvoiceNumberingSeriesActivationPreviewView {
  capacity: 'available' | 'exhausted';
  maximumSequenceNumber: number;
  minimumFirstSequenceNumber: number | null;
  previewDate: string;
  previewInvoiceNumber: string | null;
}

export interface ActivateInvoiceNumberingSeriesRequest extends InvoiceNumberingFormat {
  confirmation: string;
  currentRevision: number;
  firstSequenceNumber: number;
  reasonCode: InvoiceNumberingSeriesReasonCode;
  reasonNote?: string | null;
}

export interface InvoiceNumberingSettingsApi {
  getInvoiceNumberingSettings(): Promise<InvoiceNumberingSettingsView>;
  updateInvoiceNumberingSettings(
    input: UpdateInvoiceNumberingSettingsRequest,
  ): Promise<InvoiceNumberingSettingsView>;
  getInvoiceNumberingSeriesOverview(): Promise<InvoiceNumberingSeriesOverviewView>;
  previewInvoiceNumberingSeriesActivation(
    query: InvoiceNumberingSeriesActivationPreviewQuery,
  ): Promise<InvoiceNumberingSeriesActivationPreviewView>;
  activateInvoiceNumberingSeries(
    input: ActivateInvoiceNumberingSeriesRequest,
  ): Promise<InvoiceNumberingSeriesOverviewView>;
}
