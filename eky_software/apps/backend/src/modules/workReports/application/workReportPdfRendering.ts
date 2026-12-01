import type { WorkReportPdfContent } from './prepareWorkReportPdfContent.js';

export const workReportPdfLimits = {
  requestBytes: 1024,
  pdfBytes: 10 * 1024 * 1024,
  preparationMilliseconds: 30_000,
} as const;

export type WorkReportPdfRenderer = (content: WorkReportPdfContent, signal: AbortSignal) => Promise<Buffer>;

export type WorkReportPdfRenderFailure = 'busy' | 'unsupportedGlyph' | 'timeLimit' | 'cancelled' | 'byteLimit' | 'renderFailed';

export class WorkReportPdfRenderError extends Error {
  constructor(readonly reason: WorkReportPdfRenderFailure) {
    super('workReportPdf:' + reason);
  }
}
