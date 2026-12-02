import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';

import { handleUnexpectedHttpError } from '../../../http/handleUnexpectedHttpError.js';
import { createOperationalLoggingMiddleware } from '../../../http/operationalLogging.js';
import type { BackendEnvironment } from '../../../http/runtimeTrust.js';
import type { BackendOperationalEvent } from '../../../observability/operationalEvent.js';
import type { WorkReportReadResult } from '../application/workReportReadService.js';
import { createWorkReportReadRoutes } from './workReportReadRoutes.js';

describe('Work Reports backend safe read failure logging', () => {
  const reportId = '22222222-2222-4222-8222-222222222222';

  it.each([
    ['WR_LOCAL_READ_FAILED', 'read', { status: 'readFailed' }],
    ['WR_LOCAL_RESPONSE_TOO_LARGE', 'serializeResponse',
      { status: 'read', body: { report: 'private synthetic report ' + 'x'.repeat(384 * 1024) } }],
  ] satisfies readonly (readonly [string, string, WorkReportReadResult])[])(
    'records one safe failure for %s', async (errorCode, stage, result) => {
      const events: BackendOperationalEvent[] = [];
      const app = new Hono<BackendEnvironment>();
      app.onError(handleUnexpectedHttpError);
      app.use('*', createOperationalLoggingMiddleware({
        operationalIdentity: {
          appVersion: '0.0.0', buildRevision: '123456789abc',
          runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
        },
        operationalLogger: { write: event => { events.push(event); } },
      }));
      app.route('/', createWorkReportReadRoutes({ read: () => result }));
      const response = await app.request('/work-reports/' + reportId + '/original', {
        headers: { 'x-eky-local-session': 'private synthetic session' },
      });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'Internal server error.' });
      expect(events).toEqual([expect.objectContaining({
        eventName: 'http.requestFailed', operationId: 'workReport.original', errorCode, stage, sideEffectState: 'none',
      })]);
      expect(JSON.stringify(events)).not.toMatch(new RegExp(reportId + '|private synthetic'));
    },
  );
});
