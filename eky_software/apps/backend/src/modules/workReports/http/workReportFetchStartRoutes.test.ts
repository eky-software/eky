import { setImmediate } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { createRuntimeTrustMiddleware, type BackendEnvironment } from '../../../http/runtimeTrust.js';
import { createWorkReportFetchAdmission } from '../application/workReportFetchAdmission.js';
import { createWorkReportFetchOperations, type WorkReportFetchRun } from '../application/workReportFetchOperations.js';
import { createWorkReportFetchStartRoutes } from './workReportFetchStartRoutes.js';

const secret = 'a'.repeat(43);
const route = '/work-report-fetches';
function fixture(development = false, run: (operation: WorkReportFetchRun) => Promise<void> = async () => {}) {
  const app = new Hono<BackendEnvironment>();
  app.use('*', createRuntimeTrustMiddleware(development ? { mode: 'development' } :
    { mode: 'localSession', sessionSecret: secret }, { actorId: 'local-owner', companyId: 'A', installationId: '1'.repeat(32) }));
  let revision = 1;
  const authorize = vi.fn(async () => {
    const captured = revision;
    return { key: 'A-' + captured, isCurrent: () => revision === captured };
  });
  const operations = createWorkReportFetchOperations(run);
  const register = vi.spyOn(operations, 'register');
  const admission = createWorkReportFetchAdmission(operations);
  app.route('/', createWorkReportFetchStartRoutes({ authorize, admission, operations }));
  function post(path: string, body: string, session: string | null = secret) {
    return app.request(path, { method: 'POST', headers: {
      'Content-Type': 'application/json', ...(session ? { 'x-eky-local-session': session } : {}),
    }, body });
  }
  return { post, get: (path: string, method = 'GET') => app.request(path, { method, headers: { 'x-eky-local-session': secret } }), authorize, register, change: () => ++revision };
}

describe('local work report fetch start requests', () => {
  it('requires a verified local session and refuses development trust', async () => {
    const data = JSON.stringify({ operationId: randomUUID() });
    const f = fixture();
    for (const token of [null, 'b'.repeat(43)]) expect((await f.post(route + '/start-permit', data, token)).status).toBe(401);
    expect(f.authorize).not.toHaveBeenCalled();
    const dev = fixture(true);
    expect((await dev.post(route + '/start-permit', data)).status).toBe(403);
    expect(dev.authorize).not.toHaveBeenCalled();
  });

  it('issues without running, starts exactly once and returns retained status on duplicate start', async () => {
    const f = fixture(), operationId = randomUUID();
    const response = await f.post(route + '/start-permit', JSON.stringify({ operationId }));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const prepared = await response.json();
    expect(prepared).toEqual({ operationId, startPermit: expect.any(String) });
    expect(f.register).not.toHaveBeenCalled();
    const results = await Promise.all([f.post(route, JSON.stringify(prepared)), f.post(route, JSON.stringify(prepared))]);
    expect(results.map(r => r.status).sort()).toEqual([200, 202]);
    expect(f.register).toHaveBeenCalledTimes(1);
    for (const result of results) expect(await result.json()).toMatchObject({ operationId, writeOutcomePending: false, newReportCount: 0 });
  });

  it('rejects an oversized request, duplicate keys, unknown fields, malformed permit and query parameters', async () => {
    const f = fixture(), id = randomUUID();
    expect((await f.post(route + '/start-permit', ' '.repeat(1025))).status).toBe(413);
    for (const body of ['{"operationId":"' + id + '","operationId":"' + id + '"}',
      JSON.stringify({ operationId: id, actorId: 'local-owner' }), '[]', '{}']) {
      expect((await f.post(route + '/start-permit', body)).status).toBe(400);
    }
    expect((await f.post(route, JSON.stringify({ operationId: id, startPermit: 'bad' }))).status).toBe(400);
    expect((await f.post(route + '?source=other', '{}')).status).toBe(400);
    expect(f.register).not.toHaveBeenCalled();
  });

  it('rechecks the original scope after awaited authorization even when a valid replacement exists', async () => {
    const f = fixture(), operationId = randomUUID();
    const res = await f.post(route + '/start-permit', JSON.stringify({ operationId }));
    const body = await res.json();
    const capture = f.authorize.getMockImplementation()!;
    f.authorize.mockImplementationOnce(capture).mockImplementationOnce(async () => { f.change(); return capture(); });
    const stale = await f.post(route, JSON.stringify(body));
    expect(stale.status).toBe(403);
    expect(await stale.json()).toEqual({ error: 'Work report access is forbidden.', code: 'WR_FORBIDDEN' });
    expect(f.register).not.toHaveBeenCalled();
  });

  it('reads and cancels the exact owned operation, retaining confirmed counts and denying another authority', async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const f = fixture(false, async run => { run.addConfirmed(1, 2); await pending; });
    const operationId = randomUUID();
    const url = route + '/' + operationId;
    expect(await (await f.get(route + '/current')).json()).toEqual({ operation: null });
    const prepared = await (await f.post(route + '/start-permit', JSON.stringify({ operationId }))).json();
    expect((await f.post(route, JSON.stringify(prepared))).status).toBe(202);
    const running = await (await f.get(url)).json();
    expect(running).toMatchObject({ state: 'running', newReportCount: 1, duplicateReportCount: 2 });
    expect((await f.get(url, 'HEAD')).status).toBe(404);
    expect((await f.post(url + '/cancel', '{}')).status).toBe(400);
    expect((await f.post(url + '/cancel', '')).status).toBe(202);
    finish();
    await setImmediate();
    const done = await (await f.get(url)).json();
    expect(done).toMatchObject({ state: 'stopped', reasonCode: 'WR_FETCH_CANCELLED' });
    expect(await (await f.post(url + '/cancel', '')).json()).toEqual(done);
    expect(await (await f.get(route + '/current')).json()).toEqual({ operation: done });
    f.change();
    expect((await f.get(url)).status).toBe(404);
    expect((await f.post(url + '/cancel', '')).status).toBe(404);
    expect(await (await f.get(route + '/current')).json()).toEqual({ operation: null });
  });
});

it('returns 503 when private grant verification is unavailable for each of the five capture/status paths', async () => {
  const f = fixture();
  f.authorize.mockRejectedValue(Object.assign(new Error('private detail'), { code: 'WORK_REPORT_GRANT_UNAVAILABLE' }));
  const id = randomUUID();
  for (const task of [f.post(route + '/start-permit', JSON.stringify({ operationId: id })),
    f.post(route, JSON.stringify({ operationId: id, startPermit: randomUUID() }))]) {
    const result = await task;
    expect(result.status).toBe(503);
    expect(await result.json()).toEqual({ error: 'Work report fetch is temporarily unavailable.', code: 'WR_FETCH_UNAVAILABLE' });
  }
  for (const task of [f.get(route + '/current'), f.get(route + '/' + id), f.post(route + '/' + id + '/cancel', '')]) {
    const result = await task;
    expect(result.status).toBe(503);
    expect(await result.json()).toEqual({ error: 'Work report fetch status is temporarily unavailable.', code: 'WR_FETCH_STATUS_UNAVAILABLE' });
  }
  expect(f.register).not.toHaveBeenCalled();
});
