export type WorkReportHandlingState = 'unhandled' | 'handled';
export type WorkReportContentSource = 'original' | 'workingCopy';
export type WorkReportPageSize = 5 | 20 | 50 | 100;
export type WorkReportSort = 'cloudReceivedAtDesc' | 'cloudReceivedAtAsc' | 'titleAsc' | 'siteAsc';

declare const workReportViewContext: unique symbol;
export type WorkReportViewContext = string & { readonly [workReportViewContext]: true };

export interface WorkReportListQuery {
  handlingState: WorkReportHandlingState;
  search?: string;
  sort?: WorkReportSort;
  page?: number;
  pageSize?: WorkReportPageSize;
}

export interface WorkReportSummary {
  reportId: string;
  title: string;
  site: { name: string | null; address: string | null };
  contentSource: WorkReportContentSource;
  handlingState: WorkReportHandlingState;
  cloudReceivedAt: string;
}

export interface WorkReportPage {
  reports: WorkReportSummary[];
  handlingState: WorkReportHandlingState;
  page: number;
  pageSize: WorkReportPageSize;
  totalCount: number;
  totalPages: number;
}

interface WorkReportMaterial {
  name: string;
  quantityHundredths: number;
  unit: string;
}

interface WorkReportEntryFields {
  description?: string;
  workHoursHundredths?: number;
}

interface OriginalEntry extends WorkReportEntryFields {
  workDate: string;
  materials?: WorkReportMaterial[];
}

export interface WorkingEntry extends WorkReportEntryFields {
  entryId: string;
  workDate?: string;
  materials?: (WorkReportMaterial & { materialId: string })[];
}

export interface WorkReportContent<Entry = OriginalEntry | WorkingEntry> {
  title: string;
  site: { name?: string; address?: string; organizationName?: string };
  entries: Entry[];
}

interface WorkReportReceived {
  cloudReceivedAt: string;
  localImportedAt: string;
}

export interface WorkReportDetail {
  reportId: string;
  canManageWorkReports?: boolean;
  authorName: string | null;
  content:
    | { source: 'original'; revision: null; value: WorkReportContent<OriginalEntry> }
    | { source: 'workingCopy'; revision: string; value: WorkReportContent<WorkingEntry> };
  officeMessage: string | null;
  officeNotes: { text: string; revision: string | null };
  handlingState: { value: WorkReportHandlingState; revision: string };
  received: WorkReportReceived;
}

export interface OriginalWorkReport {
  report: WorkReportContent<OriginalEntry> & {
    reportId: string;
    schemaVersion: 1;
    authorName?: string;
    officeMessage?: string;
  };
  received: WorkReportReceived;
}
