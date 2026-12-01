import { Hono, type Context } from 'hono';

import { setHttpRequestFailure, setHttpRequestOperation } from '../../../http/httpRequestOperationalContext.js';
import type { BackendEnvironment } from '../../../http/runtimeTrust.js';
import type { WorkReportMutationService } from '../application/workReportMutationService.js';
import {
  isSaveId,
  readSaveRequest,
  WorkReportSaveFailure,
  workReportSaveRequestBytes,
  type WorkReportSaveFailureCode,
  type WorkReportSaveSection,
} from '../application/workReportSave.js';
import { readWorkReportMutationBody, requireNoWorkReportBody } from './workReportMutationBody.js';

const reportPath = '/work-reports/:reportId';
const sections = {
  'working-copy': 'workingCopy', 'office-notes': 'officeNotes', 'handling-state': 'handlingState',
} as const satisfies Record<string, WorkReportSaveSection>;
type RouteContext = Context<BackendEnvironment>;

const failures = {
  WR_INVALID_REQUEST: [400, 'Invalid work report request.'],
  WR_VALIDATION_FAILED: [400, 'Work report request did not pass validation.'],
  WR_REQUEST_TOO_LARGE: [413, 'Work report request is too large.'],
  WR_FORBIDDEN: [403, 'Work report access is forbidden.'],
  WR_NOT_FOUND: [404, 'Work report was not found.'],
  WR_REVISION_CONFLICT: [409, 'Work report revision has changed.'],
  WR_CONTEXT_CHANGED: [409, 'Work report view context changed.'],
  WR_MUTATION_CONFLICT: [409, 'Work report operation identifier is already in use.'],
  WR_WRITE_UNAVAILABLE: [503, 'Work report writing is temporarily unavailable.'],
  WR_STORAGE_FULL: [503, 'Work report storage is full.'],
  WR_SAVE_FAILED: [500, 'Work report save failed.'],
  WR_SAVE_OUTCOME_UNKNOWN: [500, 'Work report save outcome could not be confirmed.'],
} as const satisfies Record<WorkReportSaveFailureCode, readonly [number, string]>;

export function createWorkReportMutationRoutes(service: WorkReportMutationService) {
  const routes = new Hono<BackendEnvironment>();
  for (const [pathSection, section] of Object.entries(sections)) {
    routes.put(reportPath + '/' + pathSection, context => respond(context, async () => {
      const request = readRequest(context, '/' + pathSection);
      service.maySave(request);
      const body = await readWorkReportMutationBody(context.req.raw, workReportSaveRequestBytes[section]);
      setHttpRequestOperation(context, 'workReport.' + section as `workReport.${WorkReportSaveSection}`, 'save');
      return service.save(request, readSaveRequest(section, body));
    }));
  }
  routes.get(reportPath + '/save-results/:mutationId', context => {
    if (context.req.raw.method !== 'GET') return context.notFound();
    return respond(context, async () => {
      const mutationId = readMutationId(context);
      const request = readRequest(context, '/save-results/' + mutationId);
      await requireNoWorkReportBody(context.req.raw);
      setHttpRequestOperation(context, 'workReport.saveResult', 'read');
      try {
        return service.readResult(request, mutationId);
      } catch (error) {
        if (!(error instanceof WorkReportSaveFailure)) setHttpRequestFailure(context, 'WR_LOCAL_READ_FAILED', 'read');
        throw error;
      }
    });
  });
  routes.post(reportPath + '/save-results/:mutationId/close', context => respond(context, async () => {
    const mutationId = readMutationId(context);
    const request = readRequest(context, '/save-results/' + mutationId + '/close');
    await requireNoWorkReportBody(context.req.raw);
    return service.close(request, mutationId);
  }));
  return routes;
}

function readRequest(context: RouteContext, suffix: string) {
  const reportId = context.req.param('reportId');
  if (!isSaveId(reportId) || context.req.path !== '/work-reports/' + reportId + suffix ||
    context.req.url.includes('?')) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
  const actor = context.get('actorContext');
  return {
    reportId,
    ...(actor === undefined ? {} : { actor }),
    verifiedLocalSession: context.get('verifiedLocalSession') === true,
  };
}

function readMutationId(context: RouteContext): string {
  const mutationId = context.req.param('mutationId');
  if (!isSaveId(mutationId)) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
  return mutationId;
}

function failureResponse(context: RouteContext, failure: WorkReportSaveFailure) {
  const [status, error] = failures[failure.code];
  return context.json({
    code: failure.code,
    error,
    ...(failure.code === 'WR_VALIDATION_FAILED'
      ? { fieldErrors: failure.fieldErrors, fieldErrorsTruncated: failure.fieldErrorsTruncated }
      : {}),
  }, status);
}

async function respond(context: RouteContext, action: () => object | Promise<object>) {
  context.header('Cache-Control', 'no-store');
  try {
    const body = JSON.stringify(await action());
    if (Buffer.byteLength(body) > 4 * 1024) throw new Error('Work report mutation response is too large.');
    return context.body(body, 200, { 'Content-Type': 'application/json; charset=UTF-8' });
  } catch (error) {
    if (!(error instanceof WorkReportSaveFailure)) throw error;
    if (error.technicalCode !== undefined) setHttpRequestFailure(context, error.technicalCode, 'save');
    return failureResponse(context, error);
  }
}

export function workReportMaintenanceResponse(context: RouteContext): Response | undefined {
  const [, resource, reportId, operation, mutationId, close, ...rest] = context.req.path.split('/');
  if (resource !== 'work-reports' || !isSaveId(reportId) || context.req.url.includes('?')) return undefined;
  const isSave = context.req.method === 'PUT' && operation !== undefined &&
    Object.hasOwn(sections, operation) && mutationId === undefined;
  const isClose = context.req.method === 'POST' && operation === 'save-results' &&
    isSaveId(mutationId) && close === 'close' && rest.length === 0;
  if (!isSave && !isClose) return undefined;
  context.header('Cache-Control', 'no-store');
  return failureResponse(context, new WorkReportSaveFailure('WR_WRITE_UNAVAILABLE'));
}
