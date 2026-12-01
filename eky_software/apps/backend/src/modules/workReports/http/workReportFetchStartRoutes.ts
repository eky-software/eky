import { Hono, type Context } from 'hono';
import { setHttpRequestOperation } from '../../../http/httpRequestOperationalContext.js';
import type { createWorkReportFetchOperations, WorkReportFetchStatus } from '../application/workReportFetchOperations.js';
import type { BackendEnvironment } from '../../../http/runtimeTrust.js';
import {
  createWorkReportFetchAdmission, isFetchId, WorkReportFetchAdmissionError, type WorkReportFetchAuthority,
} from '../application/workReportFetchAdmission.js';
import { isWorkReportGrantUnavailable, type WorkReportLocalAuthorityRequest } from '../application/workReportLocalAuthority.js';
import { WorkReportSaveFailure } from '../application/workReportSave.js';
import { readWorkReportMutationBody, requireNoWorkReportBody } from './workReportMutationBody.js';

export const workReportFetchPath = '/work-report-fetches';
const fetchPath = workReportFetchPath;
const requestLimit = 1024;
const responseLimit = 4096;
const failures = {
  WR_INVALID_REQUEST: [400, 'Invalid work report request.'],
  WR_REQUEST_TOO_LARGE: [413, 'Work report request is too large.'],
  WR_FORBIDDEN: [403, 'Work report access is forbidden.'],
  WR_FETCH_BUSY: [409, 'A work report fetch is already in progress.'],
  WR_FETCH_NOT_FOUND: [404, 'Work report fetch is not available.'],
  WR_FETCH_START_PERMIT_INVALID: [409, 'Work report fetch start permit is not valid.'],
  WR_FETCH_ALREADY_REGISTERED: [409, 'Work report fetch is already registered.'],
  WR_FETCH_STATUS_UNAVAILABLE: [503, 'Work report fetch status is temporarily unavailable.'],
  WR_FETCH_UNAVAILABLE: [503, 'Work report fetch is temporarily unavailable.'],
} as const;

type Action = 'prepareStart' | 'start' | 'cancel' | 'read' | 'readCurrent';

export function createWorkReportFetchStartRoutes(options: {
  authorize(request: WorkReportLocalAuthorityRequest, startContext?: Context<BackendEnvironment>): Promise<WorkReportFetchAuthority | undefined>;
  admission: ReturnType<typeof createWorkReportFetchAdmission<WorkReportFetchStatus>>;
  operations: Pick<ReturnType<typeof createWorkReportFetchOperations>, 'cancel' | 'read' | 'current'>;
}) {
  const routes = new Hono<BackendEnvironment>();
  routes.post(fetchPath + '/start-permit', c => handle(c, 'prepareStart'));
  routes.post(fetchPath, c => handle(c, 'start'));
  routes.get(fetchPath + '/current', c => handle(c, 'readCurrent'));
  routes.get(fetchPath + '/:id', c => handle(c, 'read'));
  routes.post(fetchPath + '/:id/cancel', c => handle(c, 'cancel'));

  async function handle(c: Context<BackendEnvironment>, action: Action) {
    const reading = action === 'read' || action === 'readCurrent';
    if (reading && c.req.raw.method !== 'GET') return c.notFound();
    c.header('Cache-Control', 'no-store');
    setHttpRequestOperation(c, `workReportFetch.${action}`, reading ? 'read' : 'admission');
    try {
      const id = c.req.param('id');
      if ((action === 'read' || action === 'cancel') && !isFetchId(id)) throw new WorkReportFetchAdmissionError('WR_INVALID_REQUEST');
      const suffix = { prepareStart: '/start-permit', start: '', read: '/' + id, readCurrent: '/current', cancel: '/' + id + '/cancel' };
      if (c.req.url.includes('?') || c.req.path !== fetchPath + suffix[action]) throw new WorkReportFetchAdmissionError('WR_INVALID_REQUEST');
      const actor = c.get('actorContext');
      if (!actor || actor.authenticationMode !== 'local' || c.get('verifiedLocalSession') !== true) {
        throw new WorkReportFetchAdmissionError('WR_FORBIDDEN');
      }
      const request = { actor, verifiedLocalSession: true };
      const scope = await options.authorize(request);
      if (!scope?.isCurrent()) throw new WorkReportFetchAdmissionError('WR_FORBIDDEN');
      const needsBody = action === 'prepareStart' || action === 'start';
      const body = needsBody
        ? await readWorkReportMutationBody(c.req.raw, requestLimit, c.req.raw.signal)
        : await requireNoWorkReportBody(c.req.raw);
      const live = await options.authorize(request, action === 'start' ? c : undefined);
      if (!scope.isCurrent() || !live?.isCurrent() || live.key !== scope.key || c.req.raw.signal.aborted) {
        throw new WorkReportFetchAdmissionError('WR_FORBIDDEN');
      }
      if (action === 'readCurrent') return statusResponse(c, { operation: options.operations.current(live) }, 200);
      if (action === 'read' || action === 'cancel') {
        if (!isFetchId(id)) throw new WorkReportFetchAdmissionError('WR_INVALID_REQUEST');
        const status = action === 'read' ? options.operations.read(live, id) : options.operations.cancel(live, id);
        return statusResponse(c, status, action === 'cancel' && status.state === 'stopping' ? 202 : 200);
      }
      if (typeof body !== 'object' || !body || Array.isArray(body) || !('operationId' in body) ||
          !isFetchId(body.operationId) || Object.keys(body).length !== (action === 'prepareStart' ? 1 : 2)) {
        throw new WorkReportFetchAdmissionError('WR_INVALID_REQUEST');
      }
      if (action === 'prepareStart') return c.json(options.admission.prepare(live, body.operationId), 200);
      if (!('startPermit' in body) || !isFetchId(body.startPermit)) throw new WorkReportFetchAdmissionError('WR_INVALID_REQUEST');
      const started = options.admission.start(live, body.operationId, body.startPermit);
      return statusResponse(c, started.snapshot, started.created ? 202 : 200);
    } catch (error) {
      const unavailable = action === 'start' || action === 'prepareStart' ? 'WR_FETCH_UNAVAILABLE' : 'WR_FETCH_STATUS_UNAVAILABLE';
      const code = isWorkReportGrantUnavailable(error) ? unavailable : error instanceof WorkReportFetchAdmissionError ? error.code :
        error instanceof WorkReportSaveFailure && (error.code === 'WR_INVALID_REQUEST' || error.code === 'WR_REQUEST_TOO_LARGE')
          ? error.code : undefined;
      if (!code) throw error;
      const [status, message] = failures[code];
      return c.json({ error: message, code }, status);
    }
  }
  return routes;
}

export function workReportFetchMaintenanceResponse(c: Context<BackendEnvironment>): Response | undefined {
  if (c.req.method !== 'POST' || c.req.url.includes('?')) return undefined;
  if (c.req.path === fetchPath || c.req.path === fetchPath + '/start-permit') {
    const [status, error] = failures.WR_FETCH_UNAVAILABLE;
    return c.json({ error, code: 'WR_FETCH_UNAVAILABLE' }, status);
  }
  const [, resource, id, action, ...extra] = c.req.path.split('/');
  if (resource === 'work-report-fetches' && isFetchId(id) && action === 'cancel' && extra.length === 0) {
    return c.json({ error: 'Work report fetch status is temporarily unavailable.', code: 'WR_FETCH_STATUS_UNAVAILABLE' }, 503);
  }
  return undefined;
}

function statusResponse(c: Context<BackendEnvironment>, value: WorkReportFetchStatus | { operation: WorkReportFetchStatus | null }, status: 200 | 202) {
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json) > responseLimit) throw Error('Work report fetch status is too large.');
  return c.body(json, status, { 'Content-Type': 'application/json; charset=UTF-8' });
}
