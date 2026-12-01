import type { WorkReportViewContext } from '@eky/api-client';

export interface WorkReportPdfTarget {
  viewContext: WorkReportViewContext;
  reportId: string;
  expected: {
    content: { source: 'original'; revision: null } | { source: 'workingCopy'; revision: string };
    officeNotesRevision: string | null;
    handlingStateRevision: string;
  };
}

export type WorkReportPdfResult = Readonly<{ status: 'opened'; pdfHandle: string }> |
  'failed' | 'unavailable' | 'contextChanged' |
  'revisionConflict' | 'forbidden' | 'notFound';

export type OpenWorkReportPdf = (target: WorkReportPdfTarget) => Promise<WorkReportPdfResult>;

export interface WorkReportPdfExportTarget {
  viewContext: WorkReportViewContext;
  pdfHandle: string;
}

export type WorkReportPdfExportResult = 'saved' | 'savedCleanupPending' | 'cancelled' | 'contextChanged' |
  'forbidden' | 'invalidRequest' | 'invalidHandle' | 'unavailable' | 'exists' | 'unsupportedDestination' |
  'failed' | 'outcomeUnknown';

export type SaveWorkReportPdf = (target: WorkReportPdfExportTarget) => Promise<WorkReportPdfExportResult>;
