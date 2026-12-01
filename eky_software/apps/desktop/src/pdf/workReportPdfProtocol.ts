export const openWorkReportPdfIpcChannel = 'eky:work-reports:open-pdf';
export const saveWorkReportPdfIpcChannel = 'eky:work-reports:save-pdf';
export const workReportPdfByteLimit = 10 * 1024 * 1024;
export const workReportPdfOpenMilliseconds = 30_000;

export interface OpenWorkReportPdfRequest {
  readonly formatVersion: 1;
  readonly viewContext: string;
  readonly reportId: string;
  readonly expected: {
    readonly content: { readonly source: 'original'; readonly revision: null } |
      { readonly source: 'workingCopy'; readonly revision: string };
    readonly officeNotesRevision: string | null;
    readonly handlingStateRevision: string;
  };
}

export type WorkReportPdfFailure = 'WR_INVALID_REQUEST' | 'WR_CONTEXT_CHANGED' | 'WR_FORBIDDEN' |
  'WR_NOT_FOUND' | 'WR_REVISION_CONFLICT' | 'WR_PDF_UNAVAILABLE' | 'WR_PDF_FAILED';

export type OpenWorkReportPdfReply =
  | { formatVersion: 1; status: 'opened'; pdfHandle: string }
  | { formatVersion: 1; status: 'failed'; code: WorkReportPdfFailure };

export interface SaveWorkReportPdfRequest {
  readonly formatVersion: 1;
  readonly viewContext: string;
  readonly pdfHandle: string;
}

export type WorkReportPdfExportFailure = 'WR_INVALID_REQUEST' | 'WR_CONTEXT_CHANGED' | 'WR_FORBIDDEN' |
  'WR_PDF_HANDLE_INVALID' | 'WR_PDF_UNAVAILABLE' | 'WR_PDF_EXPORT_EXISTS' |
  'WR_PDF_EXPORT_UNSUPPORTED_DESTINATION' | 'WR_PDF_EXPORT_FAILED' | 'WR_PDF_EXPORT_OUTCOME_UNKNOWN';

export type SaveWorkReportPdfReply =
  | { formatVersion: 1; status: 'saved'; cleanupPending?: true }
  | { formatVersion: 1; status: 'cancelled' }
  | { formatVersion: 1; status: 'failed'; code: WorkReportPdfExportFailure };

export function isWorkReportPdfUuid(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
}

function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === null || prototype === Object.prototype) && Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value'));
}

export function readSaveWorkReportPdfRequest(value: unknown): SaveWorkReportPdfRequest | undefined {
  if (!exact(value, ['formatVersion', 'viewContext', 'pdfHandle']) || value.formatVersion !== 1 ||
      !isWorkReportPdfUuid(value.viewContext) || !isWorkReportPdfUuid(value.pdfHandle)) return undefined;
  return { formatVersion: 1, viewContext: value.viewContext, pdfHandle: value.pdfHandle };
}

export function readOpenWorkReportPdfRequest(value: unknown): OpenWorkReportPdfRequest | undefined {
  if (!exact(value, ['formatVersion', 'viewContext', 'reportId', 'expected']) || value.formatVersion !== 1 ||
    !isWorkReportPdfUuid(value.viewContext) || !isWorkReportPdfUuid(value.reportId) ||
    !exact(value.expected, ['content', 'officeNotesRevision', 'handlingStateRevision'])) return undefined;
  const { content, officeNotesRevision, handlingStateRevision } = value.expected;
  if (!exact(content, ['source', 'revision']) || !isWorkReportPdfUuid(handlingStateRevision) ||
    (officeNotesRevision !== null && !isWorkReportPdfUuid(officeNotesRevision))) return undefined;
  const { source, revision } = content;
  const expectedContent = source === 'original' && revision === null ? { source, revision } as const :
    source === 'workingCopy' && isWorkReportPdfUuid(revision) ? { source, revision } as const : undefined;
  if (expectedContent === undefined) return undefined;
  return { formatVersion: 1, viewContext: value.viewContext, reportId: value.reportId,
    expected: { content: expectedContent, officeNotesRevision, handlingStateRevision } };
}
