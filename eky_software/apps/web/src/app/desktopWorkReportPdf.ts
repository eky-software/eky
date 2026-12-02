import { readWorkReportViewContext } from '@eky/api-client';

import type {
  OpenWorkReportPdf, SaveWorkReportPdf, WorkReportPdfExportResult, WorkReportPdfExportTarget,
  WorkReportPdfTarget, WorkReportPdfResult,
} from '../features/workReports/workReportDesktopTypes.js';
import { desktopBusinessUrl } from './desktopWorkReportContext.js';

const formatVersion = 1;
export type DesktopWorkReportPdfRequest = Readonly<WorkReportPdfTarget & { formatVersion: typeof formatVersion }>;
export type DesktopWorkReportPdfExportRequest = Readonly<WorkReportPdfExportTarget & { formatVersion: typeof formatVersion }>;

export function getDesktopWorkReportPdf(
  target: Pick<Window, 'ekyDesktop' | 'location'>,
): OpenWorkReportPdf | undefined {
  if (target.location.href !== desktopBusinessUrl) return undefined;
  const open = target.ekyDesktop?.openWorkReportPdf;
  if (typeof open !== 'function') return undefined;
  return async ({ viewContext, reportId, expected }) => {
    if (target.location.href !== desktopBusinessUrl) return 'contextChanged';
    const reply = await open({ formatVersion, viewContext, reportId, expected });
    return target.location.href === desktopBusinessUrl ? readResult(reply) : 'contextChanged';
  };
}

export function getDesktopSaveWorkReportPdf(
  target: Pick<Window, 'ekyDesktop' | 'location'>,
): SaveWorkReportPdf | undefined {
  if (target.location.href !== desktopBusinessUrl) return undefined;
  const save = target.ekyDesktop?.saveWorkReportPdf;
  if (typeof save !== 'function') return undefined;
  return async ({ viewContext, pdfHandle }) => {
    if (target.location.href !== desktopBusinessUrl) return 'contextChanged';
    if (!readWorkReportViewContext(viewContext) || !readWorkReportViewContext(pdfHandle)) return 'invalidRequest';
    try {
      const reply = await save({ formatVersion, viewContext, pdfHandle });
      return target.location.href === desktopBusinessUrl ? readExportResult(reply) : 'contextChanged';
    } catch {
      // The writer may have published before the reply was lost.
      return 'outcomeUnknown';
    }
  };
}

function readResult(reply: unknown): WorkReportPdfResult {
  if (reply === null || typeof reply !== 'object' || Array.isArray(reply) || Object.keys(reply).length !== 3) return 'failed';
  if (!Object.hasOwn(reply, 'formatVersion') || !Object.hasOwn(reply, 'status')) return 'failed';
  const { formatVersion: version, status, pdfHandle, code } = reply as Record<string, unknown>;
  if (version !== formatVersion) return 'failed';
  if (status === 'opened') {
    const handle = Object.hasOwn(reply, 'pdfHandle') ? readWorkReportViewContext(pdfHandle) : undefined;
    return handle === undefined ? 'failed' : { status, pdfHandle: handle };
  }
  if (status !== 'failed' || !Object.hasOwn(reply, 'code')) return 'failed';
  switch (code) {
    case 'WR_CONTEXT_CHANGED': return 'contextChanged';
    case 'WR_REVISION_CONFLICT': return 'revisionConflict';
    case 'WR_FORBIDDEN': return 'forbidden';
    case 'WR_NOT_FOUND': return 'notFound';
    case 'WR_PDF_UNAVAILABLE': return 'unavailable';
    case 'WR_PDF_FAILED': return 'failed';
    default: return 'failed';
  }
}

function readExportResult(reply: unknown): WorkReportPdfExportResult {
  if (reply === null || typeof reply !== 'object' || Array.isArray(reply) ||
    !Object.hasOwn(reply, 'formatVersion') || !Object.hasOwn(reply, 'status')) return 'outcomeUnknown';
  const { formatVersion: version, status, cleanupPending, code } = reply as Record<string, unknown>;
  if (version !== formatVersion) return 'outcomeUnknown';
  const count = Object.keys(reply).length;
  if (status === 'saved') {
    if (count === 2) return 'saved';
    if (count === 3 && Object.hasOwn(reply, 'cleanupPending') && cleanupPending === true) return 'savedCleanupPending';
  }
  if (status === 'cancelled' && count === 2) return 'cancelled';
  if (status !== 'failed' || count !== 3 || !Object.hasOwn(reply, 'code')) return 'outcomeUnknown';
  switch (code) {
    case 'WR_CONTEXT_CHANGED': return 'contextChanged';
    case 'WR_FORBIDDEN': return 'forbidden';
    case 'WR_INVALID_REQUEST': return 'invalidRequest';
    case 'WR_PDF_HANDLE_INVALID': return 'invalidHandle';
    case 'WR_PDF_UNAVAILABLE': return 'unavailable';
    case 'WR_PDF_EXPORT_EXISTS': return 'exists';
    case 'WR_PDF_EXPORT_UNSUPPORTED_DESTINATION': return 'unsupportedDestination';
    case 'WR_PDF_EXPORT_FAILED': return 'failed';
    case 'WR_PDF_EXPORT_OUTCOME_UNKNOWN': return 'outcomeUnknown';
    default: return 'outcomeUnknown';
  }
}
