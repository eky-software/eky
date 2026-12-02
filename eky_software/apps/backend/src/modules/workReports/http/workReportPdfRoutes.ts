import { Hono, type Context } from 'hono';

import {
  setHttpRequestFailure, setHttpRequestOperation, type workReportPdfHttpFailureCodes,
} from '../../../http/httpRequestOperationalContext.js';
import type { BackendEnvironment } from '../../../http/runtimeTrust.js';
import type { createWorkReportPdfPreparation, WorkReportPdfExpected } from '../application/prepareWorkReportPdfContent.js';
import type { WorkReportLocalAuthority, WorkReportLocalAuthorityRequest } from '../application/workReportLocalAuthority.js';
import {
  WorkReportPdfRenderError, workReportPdfLimits, type WorkReportPdfRenderer, type WorkReportPdfRenderFailure,
} from '../application/workReportPdfRendering.js';
import { isSaveId, WorkReportSaveFailure } from '../application/workReportSave.js';
import { readWorkReportMutationBody } from './workReportMutationBody.js';

const prefix = '/work-reports/';
const suffix = '/pdf';
export const workReportPdfRoutePath = prefix + ':reportId' + suffix;

type RouteContext = Context<BackendEnvironment>;
type TechnicalCode = (typeof workReportPdfHttpFailureCodes)[number];
const renderFailures = {
  busy: 'WR_PDF_BUSY',
  unsupportedGlyph: 'WR_PDF_UNSUPPORTED_GLYPH',
  timeLimit: 'WR_PDF_TIME_LIMIT',
  cancelled: 'WR_PDF_CANCELLED',
  byteLimit: 'WR_PDF_BYTE_LIMIT',
  renderFailed: 'WR_PDF_RENDER_FAILED',
} as const satisfies Record<WorkReportPdfRenderFailure, TechnicalCode>;

const failures = {
  WR_INVALID_REQUEST: [400, 'Invalid work report request.'],
  WR_REQUEST_TOO_LARGE: [413, 'Work report request is too large.'],
  WR_FORBIDDEN: [403, 'Work report access is forbidden.'],
  WR_NOT_FOUND: [404, 'Work report was not found.'],
  WR_REVISION_CONFLICT: [409, 'Work report revision has changed.'],
  WR_PDF_UNAVAILABLE: [503, 'Work report PDF is temporarily unavailable.'],
  WR_PDF_FAILED: [500, 'Work report PDF could not be prepared.'],
} as const;

export function createWorkReportPdfRoutes({ authorize, prepare, render }: {
  authorize: WorkReportLocalAuthority;
  prepare: ReturnType<typeof createWorkReportPdfPreparation>;
  render: WorkReportPdfRenderer | undefined;
}) {
  const routes = new Hono<BackendEnvironment>();
  let preparing = false;

  routes.post(workReportPdfRoutePath, async context => {
    context.header('Cache-Control', 'no-store');
    setHttpRequestOperation(context, 'workReport.pdf', 'requestValidation');
    const reportId = readReportId(context);
    if (reportId === undefined) return failure(context, 'WR_INVALID_REQUEST');

    const actor = context.get('actorContext');
    const scope: WorkReportLocalAuthorityRequest = {
      ...(actor === undefined ? {} : { actor }),
      verifiedLocalSession: context.get('verifiedLocalSession') === true,
    };
    const mayView = () => authorize(scope, 'view')?.permissions.includes('viewWorkReports') === true;
    try {
      if (!mayView()) return failure(context, 'WR_FORBIDDEN');
    } catch {
      return technicalFailure(context, 'WR_PDF_CONTENT_FAILED');
    }

    const timeout = new AbortController();
    const timeoutError = new WorkReportPdfRenderError('timeLimit');
    const signal = AbortSignal.any([context.req.raw.signal, timeout.signal]);
    const deadline = performance.now() + workReportPdfLimits.preparationMilliseconds;
    const abortReason = () => signal.aborted ? (signal.reason === timeoutError ? 'timeLimit' : 'cancelled') :
      performance.now() >= deadline ? 'timeLimit' : undefined;
    const check = () => {
      const reason = abortReason();
      if (reason !== undefined) throw new WorkReportPdfRenderError(reason);
    };
    let ownsSlot = false;
    const timer = setTimeout(() => timeout.abort(timeoutError), Math.max(0, deadline - performance.now()));
    try {
      check();
      let expected: WorkReportPdfExpected | undefined;
      try {
        expected = readExpected(await readWorkReportMutationBody(context.req.raw, workReportPdfLimits.requestBytes, signal));
      } catch (error) {
        check();
        if (!(error instanceof WorkReportSaveFailure)) throw error;
        return failure(context, error.code === 'WR_REQUEST_TOO_LARGE' ? error.code : 'WR_INVALID_REQUEST');
      }
      check();
      if (expected === undefined) return failure(context, 'WR_INVALID_REQUEST');
      if (render === undefined) return technicalFailure(context, 'WR_PDF_ADMISSION_UNAVAILABLE');
      if (preparing) return technicalFailure(context, 'WR_PDF_BUSY');
      preparing = ownsSlot = true;

      // The use case rechecks authority after body IO and detaches the selected SQLite snapshot.
      const selection = prepare({ ...scope, reportId, expected });
      check();
      switch (selection.status) {
        case 'invalidRequest': return failure(context, 'WR_INVALID_REQUEST');
        case 'denied': return failure(context, 'WR_FORBIDDEN');
        case 'notFound': return failure(context, 'WR_NOT_FOUND');
        case 'revisionConflict': return failure(context, 'WR_REVISION_CONFLICT');
        case 'readFailed': return technicalFailure(context, 'WR_PDF_CONTENT_FAILED');
      }
      const pdf = await render(selection.content, signal);
      check();
      try {
        if (!mayView()) return failure(context, 'WR_FORBIDDEN');
      } catch {
        return technicalFailure(context, 'WR_PDF_CONTENT_FAILED');
      }
      check();
      if (pdf.byteLength > workReportPdfLimits.pdfBytes) return technicalFailure(context, 'WR_PDF_BYTE_LIMIT');
      if (pdf.toString('latin1', 0, 5) !== '%PDF-' || !/%%EOF[\r\n]*$/u.test(pdf.subarray(-8).toString('latin1'))) {
        return technicalFailure(context, 'WR_PDF_RENDER_FAILED');
      }

      // Send only the fully formed buffer; a one-chunk stream avoids a second body buffer in Fetch.
      return context.body(new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(pdf); controller.close(); },
      }), 200, {
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdf.byteLength),
        'Content-Disposition': `inline; filename="Tyoraportti-${reportId}.pdf"`,
        'X-Content-Type-Options': 'nosniff',
      });
    } catch (error) {
      const reason = abortReason() ?? (error instanceof WorkReportPdfRenderError ? error.reason : 'renderFailed');
      return technicalFailure(context, renderFailures[reason]);
    } finally {
      // A timeout or disconnect requests cancellation; only settlement releases admission.
      clearTimeout(timer);
      if (ownsSlot) preparing = false;
    }
  });
  return routes;
}

export function workReportPdfMaintenanceResponse(context: RouteContext): Response | undefined {
  if (context.req.method !== 'POST' || readReportId(context) === undefined) return undefined;
  return technicalFailure(context, 'WR_PDF_ADMISSION_UNAVAILABLE');
}

function readReportId(context: RouteContext): string | undefined {
  const url = context.req.url;
  if (url.includes('?')) return undefined;
  const path = new URL(url).pathname;
  if (!path.startsWith(prefix) || !path.endsWith(suffix)) return undefined;
  const reportId = path.slice(prefix.length, -suffix.length);
  return isSaveId(reportId) ? reportId : undefined;
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function readExpected(body: unknown): WorkReportPdfExpected | undefined {
  if (!fields(body, ['expected']) || !fields(body.expected, ['content', 'officeNotesRevision', 'handlingStateRevision'])) return;
  const { content, officeNotesRevision, handlingStateRevision } = body.expected;
  if (!fields(content, ['source', 'revision']) ||
    !(officeNotesRevision === null || isSaveId(officeNotesRevision)) || !isSaveId(handlingStateRevision)) return;
  const { source, revision } = content;
  if (source === 'original' && revision === null) return { content: { source, revision }, officeNotesRevision, handlingStateRevision };
  if (source === 'workingCopy' && isSaveId(revision)) return { content: { source, revision }, officeNotesRevision, handlingStateRevision };
}

function failure(context: RouteContext, code: keyof typeof failures) {
  const [status, error] = failures[code];
  context.header('Cache-Control', 'no-store');
  return context.json({ code, error }, status);
}

function technicalFailure(context: RouteContext, reason: TechnicalCode) {
  const unavailable = reason === 'WR_PDF_ADMISSION_UNAVAILABLE' || reason === 'WR_PDF_BUSY';
  const stage = unavailable ? 'admission' : reason === 'WR_PDF_CONTENT_FAILED' ? 'read' : 'render';
  setHttpRequestOperation(context, 'workReport.pdf', stage);
  setHttpRequestFailure(context, reason, stage);
  return failure(context, unavailable ? 'WR_PDF_UNAVAILABLE' : 'WR_PDF_FAILED');
}
