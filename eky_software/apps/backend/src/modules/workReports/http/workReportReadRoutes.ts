import { Hono, type Context } from 'hono';

import { setHttpRequestFailure, setHttpRequestOperation } from '../../../http/httpRequestOperationalContext.js';
import type { BackendEnvironment } from '../../../http/runtimeTrust.js';
import type { WorkReportReadOperation, WorkReportReadService } from '../application/workReportReadService.js';

const responseLimits = {
  list: 1024 * 1024,
  detail: 768 * 1024,
  original: 384 * 1024,
} as const;

type ReadContext = Context<BackendEnvironment>;

export function createWorkReportReadRoutes(service: WorkReportReadService): Hono<BackendEnvironment> {
  const routes = new Hono<BackendEnvironment>();

  routes.get('/work-reports', context => {
    const index = context.req.url.indexOf('?');
    const suffix = index === -1 ? '' : context.req.url.slice(index);
    return read(context, service, { kind: 'list', relativeUrl: '/work-reports' + suffix });
  });
  routes.get('/work-reports/:reportId', context => readReport(context, 'detail'));
  routes.get('/work-reports/:reportId/original', context => readReport(context, 'original'));

  function readReport(context: ReadContext, kind: 'detail' | 'original') {
    return read(context, service, {
      kind,
      reportId: context.req.param('reportId') ?? '',
      hasQuery: context.req.url.includes('?'),
    });
  }

  return routes;
}

function read(context: ReadContext, service: WorkReportReadService, operation: WorkReportReadOperation) {
  context.header('Cache-Control', 'no-store');
  if (context.req.raw.method !== 'GET') return context.notFound();
  const result = service.read({
    ...operation,
    actor: context.get('actorContext'),
    verifiedLocalSession: context.get('verifiedLocalSession') === true,
    bodyless: context.req.raw.body === null && context.req.header('transfer-encoding') === undefined &&
      (context.req.header('content-length') ?? '0') === '0',
  });
  switch (result.status) {
    case 'invalidRequest':
      return context.json({ code: 'WR_INVALID_REQUEST', error: 'Invalid work report request.' }, 400);
    case 'notFound':
      return context.json({ code: 'WR_NOT_FOUND', error: 'Work report was not found.' }, 404);
    case 'denied':
      return context.json({ code: 'WR_FORBIDDEN', error: 'Work report access is forbidden.' }, 403);
    case 'read': {
      const body = JSON.stringify(result.body);
      if (Buffer.byteLength(body, 'utf8') <= responseLimits[operation.kind]) {
        return context.body(body, 200, { 'Content-Type': 'application/json; charset=UTF-8' });
      }
      setHttpRequestOperation(context, `workReport.${operation.kind}`, 'serializeResponse');
      setHttpRequestFailure(context, 'WR_LOCAL_RESPONSE_TOO_LARGE', 'serializeResponse');
      break;
    }
    case 'readFailed':
      setHttpRequestOperation(context, `workReport.${operation.kind}`, 'read');
      setHttpRequestFailure(context, 'WR_LOCAL_READ_FAILED', 'read');
      break;
  }
  throw new Error('Work report read failed.');
}
