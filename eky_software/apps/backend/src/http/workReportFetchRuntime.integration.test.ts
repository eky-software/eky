import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import * as connections from '../database/connection/createDatabaseConnection.js';
import type { WorkReportV1 } from '../modules/workReports/domain/workReportV1.js';
import { ProfileMaintenanceState } from '../runtime/profileMaintenance/profileMaintenanceState.js';
import { startServer, type StartedServer } from './server.js';

const report = JSON.parse(readFileSync(new URL('../../../work-report-relay/test/fixtures/bathroom.json', import.meta.url), 'utf8')) as WorkReportV1;
const source = { environmentId: 'synthetic-pilot', firebaseProjectId: 'synthetic-project', cloudCompanyId: 'synthetic-A' };
const received = '2026-11-25T09:00:00.123456Z';
const page = Buffer.from(JSON.stringify({ responseVersion: 1, source: { environmentId: source.environmentId, cloudCompanyId: source.cloudCompanyId },
  items: [{ report, receipt: { submittedByUid: 'synthetic-worker', cloudReceivedAt: received } }], nextCursor: null }));

function runtimeFixture(openFailure?: 'WR_FETCH_RESPONSE_INVALID' | 'WR_FETCH_AUTH_REQUIRED') {
  const root = mkdtempSync(join(tmpdir(), 'eky-fetch-runtime-'));
  const workspaceId = randomUUID();
  const bindingRevision = randomUUID();
  let grantRevision = randomUUID();
  let grantAllowed = true;
  const dbs: ReturnType<typeof connections.createDatabaseConnection>[] = [];
  const open = connections.createDatabaseConnection;
  const track = vi.spyOn(connections, 'createDatabaseConnection').mockImplementation(options => {
    const db = open(options);
    dbs.push(db);
    return db;
  });
  let server: StartedServer | undefined;
  let session = 'a'.repeat(43);
  let allowed = true;
  const readPage = vi.fn(async (_signal: AbortSignal) => page);
  const releaseWrite = vi.fn();
  const observeGrant = vi.fn();
  const maintenance = new ProfileMaintenanceState();
  const reportPath = '/work-reports/' + report.reportId;
  const fetchPath = '/work-report-fetches';
  async function boot() {
    const generationId = randomUUID(), revision = randomUUID();
    let identity: { companyId: string; profileId: string };
    server = await startServer({ hostname: '127.0.0.1', port: 0, runtimeTrust: { mode: 'localSession', sessionSecret: session }, appOptions: {
      profileMaintenanceState: maintenance,
      ...(openFailure ? { operationalLogsRoot: join(root, 'logs') } : {}),
      databaseFilePath: join(root, 'workspace.sqlite'), invoiceDocumentStorageRoot: join(root, 'documents'),
      operationalIdentity: { runtimeInstanceId: generationId, buildRevision: 'development', appVersion: '0.0.0' },
      registerWorkReportWorkspaceIdentity(value) { identity = value; },
      readDesktopWorkReportConfirmedView: () => allowed ? { ...identity, revision, workspaceId } : undefined,
      readDesktopWorkReportFetchGrant: async (scope, expected) => {
        observeGrant();
        return grantAllowed && allowed && scope.workspaceId === workspaceId &&
        scope.generationId === generationId && scope.companyId === identity.companyId && scope.actorId === 'local-owner'
        ? { bindingRevision, revision: grantRevision, ...(expected?.revision === grantRevision && expected.bindingRevision === bindingRevision ? { releaseWrite } : {}) }
        : undefined;
      },
      openDesktopWorkReportOffice: async () => openFailure ? { openFailure } : ({
        runtime: { workspaceId, generationId }, readFailure: () => undefined, close() {},
        readCurrentOfficeScope: (_cursor, signal) => ({
          runtime: { workspaceId, generationId },
          binding: { workspaceId, revision: bindingRevision, localCompanyId: identity.companyId, profileId: identity.profileId, cloud: source },
          session: { uid: 'synthetic-office', generationId: 'office-session' },
          officeAccess: { uid: 'synthetic-office', source, actions: ['readCompany'] }, readPage: () => readPage(signal),
        }),
      }),
    } });
  }
  function request(path: string, method = 'GET', body?: object, secret = session) {
    return fetch('http://127.0.0.1:' + server!.port + path, { method, headers: {
      'x-eky-local-session': secret, ...(body ? { 'content-type': 'application/json' } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }
  async function receive(newReportCount: number, duplicateReportCount: number) {
    const operationId = randomUUID();
    const prepared = await request(fetchPath + '/start-permit', 'POST', { operationId });
    expect(prepared.status).toBe(200);
    const body = await prepared.json();
    const registered = await request(fetchPath, 'POST', body);
    expect(registered.status).toBe(202);
    await vi.waitFor(async () => {
      const reply = await request(fetchPath + '/' + operationId);
      expect(reply.status).toBe(200);
      expect(await reply.json()).toMatchObject({ state: 'completed', reasonCode: null, newReportCount, duplicateReportCount });
    });
    expect((await request(fetchPath, 'POST', body)).status).toBe(200);
    return operationId;
  }
  async function close() {
    await server?.close();
    server = undefined;
    for (const db of dbs.splice(0)) if (db.open) db.close();
  }
  onTestFinished(async () => {
    try { await close(); }
    finally {
      track.mockRestore();
      rmSync(root, { force: true, recursive: true });
    }
  });
  return {
    boot, close, request, receive, readPage, releaseWrite, fetchPath, reportPath, observeGrant, maintenance,
    base: () => 'http://127.0.0.1:' + server!.port,
    secret: () => session,
    revokeGrant() { grantAllowed = false; },
    restoreGrant() { grantRevision = randomUUID(); grantAllowed = true; },
    setAllowed(value: boolean) { allowed = value; },
    async restart() { await close(); session = 'b'.repeat(43); allowed = true; await boot(); },
  };
}

it('imports through the real local start permit and retains the independent office edit after a new runtime opens the profile', async () => {
  const { boot, request, receive, readPage, releaseWrite, fetchPath, reportPath, setAllowed, restart } = runtimeFixture();
  await boot();
  const old = await receive(1, 0);
  await receive(0, 1);
  expect(readPage).toHaveBeenCalledTimes(2);
  const list = await (await request('/work-reports?handlingState=unhandled')).json();
  expect(list.workReportPage.totalCount).toBe(1);
  const firstOriginal = (await (await request(reportPath + '/original')).json()).originalWorkReport;
  expect(firstOriginal.report).toEqual(report);
  const edited = report.entries.map((entry, index) => ({ ...entry, entryId: randomUUID(),
    workHoursHundredths: index === 1 ? 725 : entry.workHoursHundredths,
    materials: entry.materials?.map(item => ({ ...item, materialId: randomUUID() })),
  }));
  const saved = await request(reportPath + '/working-copy', 'PUT', { expectedRevision: null, mutationId: randomUUID(),
    content: { title: report.title, site: report.site, entries: edited } });
  expect(saved.status).toBe(200);
  setAllowed(false);
  expect((await request(fetchPath + '/start-permit', 'POST', { operationId: randomUUID() })).status).toBe(403);
  expect((await request(reportPath + '/original')).status).toBe(403);
  await restart();
  expect((await request(reportPath, 'GET', undefined, 'a'.repeat(43))).status).toBe(401);
  expect((await request(fetchPath + '/' + old)).status).toBe(404);
  const original = (await (await request(reportPath + '/original')).json()).originalWorkReport;
  const working = (await (await request(reportPath)).json()).workReport.content;
  expect(original).toEqual(firstOriginal);
  expect(working.source).toBe('workingCopy');
  const hours = (entries: { workHoursHundredths: number }[]) => entries.map(e => e.workHoursHundredths);
  const originalHours = hours(original.report.entries), workingHours = hours(working.value.entries);
  expect(originalHours).toEqual([400, 800, 800]);
  expect(workingHours).toEqual([400, 725, 800]);
  expect(originalHours.reduce((a, b) => a + b, 0)).toBe(2000);
  expect(workingHours.reduce((a, b) => a + b, 0)).toBe(1925);
  expect(readPage).toHaveBeenCalledTimes(2);
  expect(releaseWrite).toHaveBeenCalled();
});

it('rejects a start already admitted to HTTP when its delayed body arrives after a newer completed fetch', async () => {
  const f = runtimeFixture();
  await f.boot();
  const stale = randomUUID();
  const permit = await (await f.request(f.fetchPath + '/start-permit', 'POST', { operationId: stale })).json();
  const data = JSON.stringify(permit);
  let sawHeaders!: () => void;
  const authorizedBeforeBody = new Promise<void>(resolve => { sawHeaders = resolve; });
  f.observeGrant.mockImplementationOnce(sawHeaders);
  const req = httpRequest(f.base() + f.fetchPath, { method: 'POST', headers: {
    'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-eky-local-session': f.secret(),
  } });
  const response = new Promise<{ status?: number; body: string }>((resolve, reject) => {
    req.once('error', reject);
    req.once('response', res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.once('error', reject);
      res.once('end', () => resolve({ ...(res.statusCode === undefined ? {} : { status: res.statusCode }), body: Buffer.concat(chunks).toString() }));
    });
  });
  try {
    req.write(data.slice(0, 1));
    await authorizedBeforeBody;
    await f.receive(1, 0);
    req.end(data.slice(1));
    const late = await response;
    expect(late.status).toBe(409);
    expect(JSON.parse(late.body).code).toBe('WR_FETCH_START_PERMIT_INVALID');
    expect((await f.request(f.fetchPath + '/' + stale)).status).toBe(404);
    expect(f.readPage).toHaveBeenCalledTimes(1);
  } finally {
    req.destroy();
    await response.catch(() => undefined);
  }
});


it('blocks a new start during maintenance and treats the outcome of cancellation as unavailable', async () => {
  const f = runtimeFixture();
  await f.boot();
  const id = randomUUID();
  const permit = await (await f.request(f.fetchPath + '/start-permit', 'POST', { operationId: id })).json();
  await f.maintenance.begin('synthetic-maintenance', 1000);
  try {
    const denied = await f.request(f.fetchPath, 'POST', permit);
    expect(denied.status).toBe(503);
    expect(denied.headers.get('Cache-Control')).toBe('no-store');
    expect((await denied.json()).code).toBe('WR_FETCH_UNAVAILABLE');
    const cancel = await f.request(f.fetchPath + '/' + id + '/cancel', 'POST');
    expect(cancel.status).toBe(503);
    expect((await cancel.json()).code).toBe('WR_FETCH_STATUS_UNAVAILABLE');
    const wrongSession = await f.request(f.fetchPath, 'POST', permit, 'z'.repeat(43));
    expect(wrongSession.status).toBe(401);
    expect(wrongSession.headers.get('Cache-Control')).toBe('no-store');
  } finally { f.maintenance.end('synthetic-maintenance'); }
  const late = await f.request(f.fetchPath, 'POST', permit);
  expect(late.status).toBe(409);
  expect((await late.json()).code).toBe('WR_FETCH_START_PERMIT_INVALID');
  expect(f.readPage).not.toHaveBeenCalled();
});

it('issues a new permit immediately after regrant and rejects the old one in the same workspace', async () => {
  const f = runtimeFixture();
  await f.boot();
  const id = randomUUID();
  const prepare = () => f.request(f.fetchPath + '/start-permit', 'POST', { operationId: id });
  const original = await (await prepare()).json();
  f.revokeGrant();
  expect((await prepare()).status).toBe(403);
  f.restoreGrant();
  const prepared = await prepare();
  expect(prepared.status).toBe(200);
  const current = await prepared.json();
  expect(current.startPermit).not.toBe(original.startPermit);
  expect((await f.request(f.fetchPath, 'POST', original)).status).toBe(409);
  expect(f.readPage).not.toHaveBeenCalled();
  expect((await f.request(f.fetchPath, 'POST', current)).status).toBe(202);
  await vi.waitFor(async () => {
    expect(await (await f.request(f.fetchPath + '/' + id)).json()).toMatchObject({ state: 'completed', newReportCount: 1 });
  });
});

it('waits during shutdown for the owned page operation and prevents a late page from reaching SQLite', async () => {
  const f = runtimeFixture();
  await f.boot();
  let pageStarted!: (value: AbortSignal) => void;
  const signal = new Promise<AbortSignal>(resolve => { pageStarted = resolve; });
  let releasePage!: () => void;
  const late = new Promise<void>(resolve => { releasePage = resolve; });
  f.readPage.mockImplementationOnce(async pageSignal => { pageStarted(pageSignal); await late; return page; });
  const operationId = randomUUID();
  const prepared = await (await f.request(f.fetchPath + '/start-permit', 'POST', { operationId })).json();
  const start = await f.request(f.fetchPath, 'POST', prepared);
  expect(start.status).toBe(202);
  const active = await signal;
  let closed = false;
  const closing = f.close().then(() => { closed = true; });
  try {
    await vi.waitFor(() => expect(active.aborted).toBe(true));
    expect(closed).toBe(false);
  } finally {
    releasePage();
    await closing;
  }
  await f.restart();
  const list = await (await f.request('/work-reports?handlingState=unhandled')).json();
  expect(list.workReportPage.totalCount).toBe(0);
  expect(f.releaseWrite).not.toHaveBeenCalled();
  expect(f.readPage).toHaveBeenCalledTimes(1);
});

it.each([
  ['WR_FETCH_RESPONSE_INVALID', 'workReportFetch.failed'],
  ['WR_FETCH_AUTH_REQUIRED', 'workReportFetch.interrupted'],
] as const)('reports a classified office open failure once through the diagnostics endpoint: %s', async (reason, eventName) => {
  const f = runtimeFixture(reason);
  await f.boot();
  const operationId = randomUUID();
  const permit = await f.request(f.fetchPath + '/start-permit', 'POST', { operationId });
  expect(permit.status).toBe(200);
  const input = await permit.json();
  expect((await f.request(f.fetchPath, 'POST', input)).status).toBe(202);
  await vi.waitFor(async () => {
    const status = await f.request(f.fetchPath + '/' + operationId);
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ state: 'failed', reasonCode: reason, newReportCount: 0 });
  });
  expect((await f.request(f.fetchPath, 'POST', input)).status).toBe(200);
  let path = '/diagnostics/events?limit=100';
  let diagnosticEvents: { eventName: string; correlationId?: string }[] = [];
  await vi.waitFor(async () => {
    const response = await f.request(path);
    expect(response.status).toBe(200);
    const page = await response.json();
    if (page.state === 'scanning') path = '/diagnostics/events?cursor=' + encodeURIComponent(page.cursor);
    expect(page.state).toBe('ready');
    diagnosticEvents = page.diagnosticEvents;
  });
  const events = diagnosticEvents.filter((event: { eventName: string }) => event.eventName === eventName);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ stage: 'cloudSession', errorCode: reason, primaryReasonCode: reason,
    sideEffectState: 'none', correlationId: expect.any(String) });
  expect(events[0]?.correlationId).not.toBe(operationId);
  expect(JSON.stringify(events)).not.toContain(operationId);
  const supportResponse = await f.request('/diagnostics/support-bundle-data');
  expect(supportResponse.status).toBe(200);
  const support = await supportResponse.json();
  const exported = support.diagnosticEvents.filter((row: { eventName: string }) => row.eventName === eventName);
  expect(exported).toHaveLength(1);
  expect(exported[0]).toMatchObject({ stage: 'cloudSession', errorCode: reason, primaryReasonCode: reason });
  expect(exported[0]).not.toHaveProperty('correlationId');
  expect(exported[0]).not.toHaveProperty('runtimeInstanceId');
  expect(support.incidentSummaries.some((row: { eventName: string }) => row.eventName === eventName)).toBe(false);
  expect(f.readPage).not.toHaveBeenCalled();
  expect(f.releaseWrite).not.toHaveBeenCalled();
});
