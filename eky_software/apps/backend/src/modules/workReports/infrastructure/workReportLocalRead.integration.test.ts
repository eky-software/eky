import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as requestHttp, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ActorContext } from '@eky/auth';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkReportsComposition, type ReadConfirmedWorkReportRecipient } from '../../../composition/workReportsComposition.js';
import * as databaseConnections from '../../../database/connection/createDatabaseConnection.js';
import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import { readLocalRuntimeIdentity } from '../../../database/localRuntimeIdentityReader.js';
import { runMigrations } from '../../../database/migration/runMigrations.js';
import { handleUnexpectedHttpError } from '../../../http/handleUnexpectedHttpError.js';
import { createOperationalLoggingMiddleware } from '../../../http/operationalLogging.js';
import { createProfileMaintenanceMiddleware } from '../../../http/profileMaintenance.js';
import { createRuntimeTrustMiddleware, type BackendEnvironment, type RuntimeTrust } from '../../../http/runtimeTrust.js';
import { startServer, type StartedServer } from '../../../http/server.js';
import type { BackendOperationalEvent } from '../../../observability/operationalEvent.js';
import { ProfileMaintenanceState } from '../../../runtime/profileMaintenance/profileMaintenanceState.js';
import { inspectSqliteProfileDatabase } from '../../../runtime/profileSnapshot/inspectSqliteProfileDatabase.js';
import { listWorkReports } from '../application/listWorkReports.js';
import { receiveWorkReportPage } from '../application/receiveWorkReportPage.js';
import { createWorkReportLocalAuthority, type WorkReportLocalAuthority } from '../application/workReportLocalAuthority.js';
import { createWorkReportReadService } from '../application/workReportReadService.js';
import {
  maximumWorkReportReceiptElapsedMs, workReportReceiptRetentionMilliseconds, type RunWorkReportReceiptRetentionBatch,
} from '../application/workReportReceiptRetention.js';
import { parseWorkReportListQuery } from '../domain/workReportListQuery.js';
import { workReportMaintenanceResponse } from '../http/workReportMutationRoutes.js';
import { SqliteWorkReportDetails } from './sqliteWorkReportDetails.js';
import { SqliteWorkReportList } from './sqliteWorkReportList.js';
import { SqliteWorkReportMutations } from './sqliteWorkReportMutations.js';
import { SqliteWorkReportOriginals } from './sqliteWorkReportOriginals.js';
import { parseBoundedWorkReportJson } from './workReportJson.js';

const source = { environmentId: 'synthetic', cloudCompanyId: 'office-fixture' };
const version = '11111111-1111-4111-8111-111111111111';
const now = new Date('2026-11-25T09:00:00.000Z');
const cloudReceivedAt = '2026-11-25T08:00:00.123456Z';
const sessionSecret = 'a'.repeat(43);
const localTrust = { mode: 'localSession', sessionSecret } as const;
const headers = { 'x-eky-local-session': sessionSecret };
const bathroom = load('bathroom.json');
const message = load('message.json');

function load(name: string) {
  return JSON.parse(readFileSync(new URL(`../../../../../work-report-relay/test/fixtures/${name}`, import.meta.url), 'utf8'));
}

async function readHttpReply(response: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of response) chunks.push(Buffer.from(chunk));
  return { status: response.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown };
}

async function withNodeHttp(app: Hono<BackendEnvironment>, run: (origin: string) => Promise<void>) {
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
  try {
    const port = await new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.once('listening', () => {
        const address = server.address();
        if (typeof address === 'object' && address !== null) resolve(address.port);
        else reject(new Error('WORK_REPORT_TEST_LOOPBACK_MISSING'));
      });
    });
    await run('http://127.0.0.1:' + port);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

function readWorkReportTables(db: DatabaseConnection) {
  return {
    originals: db.prepare('SELECT * FROM work_reports ORDER BY company_id, report_id').all(),
    states: db.prepare('SELECT * FROM work_report_local_state ORDER BY company_id, report_id').all(),
    audits: db.prepare('SELECT * FROM work_report_audit_events ORDER BY company_id, report_id, event_id').all(),
    copies: db.prepare('SELECT * FROM work_report_working_copies ORDER BY company_id, report_id').all(),
    entries: db.prepare('SELECT * FROM work_report_working_entries ORDER BY company_id, report_id, position').all(),
    materials: db.prepare('SELECT * FROM work_report_working_materials ORDER BY company_id, report_id, entry_id, position').all(),
    notes: db.prepare('SELECT * FROM work_report_office_notes ORDER BY company_id, report_id').all(),
    receipts: db.prepare('SELECT * FROM work_report_mutation_receipts ORDER BY company_id, report_id, mutation_id').all(),
  };
}

describe('WR-01 approved SQLite local read', () => {
  let root: string;
  let file: string;
  let db: DatabaseConnection;
  let actor: ActorContext;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'eky-work-report-read-'));
    file = join(root, 'fixture.sqlite');
    db = databaseConnections.createDatabaseConnection({ databaseFilePath: file });
    await runMigrations(db);
    const identity = readLocalRuntimeIdentity(db);
    actor = { actorId: identity.actorId, companyId: identity.companyId, authenticationMode: 'local', permissions: [] };
  });

  afterEach(() => {
    if (db.open) db.close();
    rmSync(root, { recursive: true, force: true });
  });

  async function receive(reports: readonly object[]) {
    // Feed the shared synthetic fixtures through the real receiver, not through a production endpoint.
    const originals = new SqliteWorkReportOriginals(db, () => now);
    return receiveWorkReportPage(actor, {
      authorizeReception: () => ({ companyId: actor.companyId, source, writeScope: originals.writeScope, isCurrent: () => true }),
      readPage: async () => Buffer.from(JSON.stringify({
        source,
        responseVersion: 1,
        nextCursor: null,
        items: reports.map(report => ({ report, receipt: { submittedByUid: 'fixture-worker', cloudReceivedAt } })),
      }), 'utf8'),
      parseJson: parseBoundedWorkReportJson,
      originals,
    });
  }

  function list(params = '', selected = actor) {
    const query = parseWorkReportListQuery('/work-reports?handlingState=unhandled' + params);
    if (query === undefined) throw new Error('invalid fixture query');
    return listWorkReports(selected, query, new SqliteWorkReportList(db));
  }

  function readRoutes(
    readRecipient?: ReadConfirmedWorkReportRecipient,
    trust: RuntimeTrust = localTrust,
    maintenance?: ProfileMaintenanceState,
  ) {
    const app = new Hono<BackendEnvironment>();
    app.use('*', createRuntimeTrustMiddleware(trust, readLocalRuntimeIdentity(db)));
    if (maintenance !== undefined) app.use('*', createProfileMaintenanceMiddleware(maintenance, workReportMaintenanceResponse));
    return app.route('/', createWorkReportsComposition(db, readRecipient));
  }

  function notes(mutationId = version, officeNotes = 'Synthetic office notes'): RequestInit {
    return {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mutationId, expectedRevision: null, officeNotes }),
    };
  }

  it('binds office work and its receipt to the verified session, company and report', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const recipient = () => ({ databaseFilePath: file, companyId: actor.companyId });
    const app = readRoutes(recipient);
    const path = '/work-reports/' + bathroom.reportId;
    const resultPath = path + '/save-results/' + version;
    const body = notes();
    for (const [appWithoutAuthority, request, status] of [
      [readRoutes(), body, 403],
      [readRoutes(() => ({ ...recipient(), companyId: 'synthetic-other-company' })), body, 403],
      [readRoutes(() => ({ ...recipient(), databaseFilePath: join(root, 'unknown.sqlite') })), body, 403],
      [readRoutes(recipient, { mode: 'development' }), body, 403],
      [app, { ...body, headers: { 'Content-Type': 'application/json' } }, 401],
      [app, { ...body, headers: { 'x-eky-local-session': 'b'.repeat(43), 'Content-Type': 'application/json' } }, 401],
      [app, { ...body, headers: { Authorization: 'Bearer synthetic-cloud', 'Content-Type': 'application/json' } }, 401],
    ] as const) {
      expect((await appWithoutAuthority.request(path + '/office-notes', request)).status).toBe(status);
    }
    expect((await app.request('/work-reports/' + version + '/office-notes', body)).status).toBe(404);
    expect(await (await app.request(resultPath, { headers })).json()).toEqual({
      reportId: bathroom.reportId, mutationId: version, status: 'unknown',
    });

    const response = await app.request(path + '/office-notes', body);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const receipt = await response.json();
    expect(receipt).toEqual({
      reportId: bathroom.reportId, mutationId: version, section: 'officeNotes',
      outcome: 'changed', revision: expect.any(String),
    });
    expect(await (await app.request(resultPath, { headers })).json()).toEqual({
      reportId: bathroom.reportId, mutationId: version, status: 'committed', receipt,
    });
    expect(await (await app.request(resultPath + '/close', { method: 'POST', headers })).json()).toEqual({
      reportId: bathroom.reportId, mutationId: version, closed: true,
    });
    expect(await (await app.request(path + '/office-notes', body)).json()).toEqual(receipt);
    expect((await app.request(path + '/office-notes', notes(version, 'Another synthetic note'))).status).toBe(409);
    expect(db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get()).toBe(1);
    expect(db.prepare('SELECT count(*) FROM work_report_audit_events').pluck().get()).toBe(2);
  });

  it('keeps late writes, invalid envelopes and maintenance refusals out of durable state', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    let active = true;
    const maintenance = new ProfileMaintenanceState();
    const app = readRoutes(() => active ? { databaseFilePath: file, companyId: actor.companyId } : undefined,
      localTrust, maintenance);
    const path = '/work-reports/' + bathroom.reportId;
    const resultPath = path + '/save-results/' + version;
    const body = notes();
    const wrongBody = (text: string) => ({ ...body, body: text });
    for (const raw of [
      '{',
      '{"mutationId":"' + version + '","expectedRevision":null,"officeNotes":"a","officeNotes":"b"}',
    ]) {
      expect(await (await app.request(path + '/office-notes', wrongBody(raw))).json()).toMatchObject({ code: 'WR_INVALID_REQUEST' });
    }
    expect((await app.request(path + '/office-notes?companyId=foreign', body)).status).toBe(400);
    const oversized = await app.request(path + '/office-notes', wrongBody('x'.repeat(64 * 1024 + 1)));
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toMatchObject({ code: 'WR_REQUEST_TOO_LARGE' });
    expect((await app.request(resultPath + '/close', { ...body, method: 'POST' })).status).toBe(400);
    await maintenance.begin('synthetic-maintenance', 1000);
    const held = await app.request(path + '/office-notes', body);
    expect(held.status).toBe(503);
    expect(await held.json()).toMatchObject({ code: 'WR_WRITE_UNAVAILABLE' });
    maintenance.end('synthetic-maintenance');
    expect((await app.request(resultPath + '/close', { method: 'POST', headers })).status).toBe(200);
    const late = await app.request(path + '/office-notes', body);
    expect(late.status).toBe(503);
    expect(await late.json()).toMatchObject({ code: 'WR_WRITE_UNAVAILABLE' });
    expect(await (await app.request(resultPath, { headers })).json()).toMatchObject({ status: 'unknown' });

    active = false;
    expect((await app.request(resultPath, { headers })).status).toBe(403);
    expect((await app.request(resultPath + '/close', { method: 'POST', headers })).status).toBe(403);
    expect(db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get()).toBe(0);
    expect(db.prepare('SELECT count(*) FROM work_report_audit_events').pluck().get()).toBe(1);
  });

  it.each(['close', 'workspaceChange'] as const)(
    'rechecks admission after a pending request body: %s', async action => {
      expect(await receive([bathroom])).toMatchObject({ imported: 1 });
      let confirmed = true;
      const app = readRoutes(() => confirmed ? { databaseFilePath: file, companyId: actor.companyId } : undefined);
      const path = '/work-reports/' + bathroom.reportId;
      const input = new TextEncoder().encode(JSON.stringify({
        mutationId: version, expectedRevision: null, officeNotes: 'Synthetic delayed note',
      }));
      let reading!: () => void;
      const bodyRead = new Promise<void>(resolve => { reading = resolve; });
      let send!: () => void;
      const bodyAvailable = new Promise<void>(resolve => { send = resolve; });
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          reading();
          await bodyAvailable;
          controller.enqueue(input);
          controller.close();
        },
      }, { highWaterMark: 0 });
      const saving = app.request(new Request('http://localhost' + path + '/office-notes', {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: stream,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' }));
      const resultPath = path + '/save-results/' + version;
      try {
        await bodyRead;
        if (action === 'close') {
          expect((await app.request(resultPath + '/close', { method: 'POST', headers })).status).toBe(200);
        } else {
          confirmed = false;
        }
      } finally {
        send();
      }
      const denied = await saving;
      expect(denied.status).toBe(action === 'close' ? 503 : 403);
      expect(db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get()).toBe(0);
      expect(db.prepare('SELECT count(*) FROM work_report_office_notes').pluck().get()).toBe(0);
    },
  );

  it('fences a PUT with received headers and delayed body over actual Node HTTP', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    let receivedHeaders!: () => void;
    const pendingPutAdmitted = new Promise<void>(resolve => { receivedHeaders = resolve; });
    const recipient = vi.fn(() => {
      receivedHeaders();
      return { databaseFilePath: file, companyId: actor.companyId };
    });
    await withNodeHttp(readRoutes(recipient), async origin => {
      const path = origin + '/work-reports/' + bathroom.reportId;
      const resultPath = path + '/save-results/' + version;
      const closePath = resultPath + '/close';
      const payload = JSON.stringify({ mutationId: version, expectedRevision: null, officeNotes: 'Delayed office note' });
      const delayed = requestHttp(path + '/office-notes', { method: 'PUT', headers: {
        ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), Connection: 'close',
      } });
      const delayedReply = new Promise<IncomingMessage>((resolve, reject) => {
        delayed.once('response', resolve).once('error', reject);
      }).then(readHttpReply);
      // Own the pending promise even if a preflight assertion fails.
      void delayedReply.catch(() => undefined);
      try {
        delayed.flushHeaders();
        await pendingPutAdmitted;
        const withBody = await fetch(closePath, { method: 'POST', headers, body: '{}' });
        expect(withBody.status).toBe(400);
        expect(await withBody.json()).toMatchObject({ code: 'WR_INVALID_REQUEST' });
        const chunked = await new Promise<IncomingMessage>((resolve, reject) => {
          const request = requestHttp(closePath, { method: 'POST', headers: {
            ...headers, 'Transfer-Encoding': 'chunked', Connection: 'close',
          } }, resolve);
          request.once('error', reject).end();
        }).then(readHttpReply);
        expect(chunked).toMatchObject({ status: 400, body: { code: 'WR_INVALID_REQUEST' } });

        const close = await fetch(closePath, { method: 'POST', headers });
        expect(close.status).toBe(200);
        expect(await close.json()).toEqual({ reportId: bathroom.reportId, mutationId: version, closed: true });
      } finally {
        delayed.end(payload);
        await delayedReply;
      }
      expect(await delayedReply).toMatchObject({ status: 503, body: { code: 'WR_WRITE_UNAVAILABLE' } });
      expect(db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get()).toBe(0);
    });
  });

  it('rejects HEAD before the result service checks the workspace, while GET reads a durable receipt', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const recipient = vi.fn(() => ({ databaseFilePath: file, companyId: actor.companyId }));
    await withNodeHttp(readRoutes(recipient), async origin => {
      const path = origin + '/work-reports/' + bathroom.reportId;
      const resultPath = path + '/save-results/' + version;
      const put = await fetch(path + '/office-notes', notes());
      expect(put.status).toBe(200);
      const receipt: unknown = await put.json();
      recipient.mockClear();

      const head = await fetch(resultPath, { method: 'HEAD', headers });
      expect(head.status).toBe(404);
      expect(await head.text()).toBe('');
      // The result service's first step is the recipient-specific authorization.
      expect(recipient).not.toHaveBeenCalled();
      const get = await fetch(resultPath, { headers });
      expect(get.status).toBe(200);
      expect(await get.json()).toEqual({ reportId: bathroom.reportId, mutationId: version, status: 'committed', receipt });
      expect(recipient).toHaveBeenCalled();
    });
  });

  it('validates the original hundredths tokens before JSON numbers can lose fractional precision', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const app = readRoutes(() => ({ databaseFilePath: file, companyId: actor.companyId }));
    const entryId = '22222222-2222-4222-8222-222222222222';
    const materialId = '33333333-3333-4333-8333-333333333333';
    const path = '/work-reports/' + bathroom.reportId + '/working-copy';
    const body = JSON.stringify({ mutationId: version, expectedRevision: null, content: {
      title: 'Synthetic precision check', site: { name: 'Synthetic site' },
      entries: [{ entryId, workHoursHundredths: 725, materials: [{ materialId, name: 'Synthetic material', quantityHundredths: 123, unit: 'kg' }] }],
    } });
    const before = readWorkReportTables(db);
    await withNodeHttp(app, async origin => {
      const save = (text: string) => fetch(origin + path, { method: 'PUT', headers: {
        ...headers, 'Content-Type': 'application/json',
      }, body: text });
      for (const [input, field] of [
        [body.replace('"workHoursHundredths":725', '"workHoursHundredths":725.000000000000000001'),
          { field: 'entry.workHoursHundredths', entryId, code: 'INVALID_PRECISION' }],
        [body.replace('"quantityHundredths":123', '"quantityHundredths":122.999999999999999999'),
          { field: 'material.quantityHundredths', entryId, materialId, code: 'INVALID_PRECISION' }],
      ] as const) {
        const invalid = await save(input);
        expect(invalid.status).toBe(400);
        expect(await invalid.json()).toMatchObject({ code: 'WR_VALIDATION_FAILED', fieldErrors: [field] });
        expect(readWorkReportTables(db)).toEqual(before);
      }
      const accepted = await save(body);
      expect(accepted.status).toBe(200);
      expect(await accepted.json()).toMatchObject({ mutationId: version, outcome: 'changed' });
      const after = readWorkReportTables(db);
      expect(after.entries).toEqual([expect.objectContaining({ work_hours_hundredths: 725 })]);
      expect(after.materials).toEqual([expect.objectContaining({ quantity_hundredths: 123 })]);
      expect(after.receipts).toHaveLength(1);
    });
  });

  it('retires an expired no-op before a pending PUT body can recreate its receipt', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const protectedId = '22222222-2222-4222-8222-222222222222';
    const reportId: string = bathroom.reportId;
    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    const store = new SqliteWorkReportMutations(db, { now: () => old });
    for (const mutationId of [version, protectedId]) {
      expect(store.save({
        actor: { ...actor, permissions: ['manageWorkReports'] },
        reportId, request: { section: 'officeNotes', mutationId, expectedRevision: null, officeNotes: '' },
        allowNewWrite: true, assertCurrent: () => undefined,
      })).toMatchObject({ outcome: 'unchanged', revision: null });
    }
    const identity = readLocalRuntimeIdentity(db);
    const maintenance = new ProfileMaintenanceState();
    let runBatch!: RunWorkReportReceiptRetentionBatch;
    const app = new Hono<BackendEnvironment>();
    app.use('*', createRuntimeTrustMiddleware(localTrust, identity));
    app.use('*', createProfileMaintenanceMiddleware(maintenance, workReportMaintenanceResponse));
    app.route('/', createWorkReportsComposition(db, () => ({ databaseFilePath: file, companyId: actor.companyId }), {
      identity, maintenance, register: batch => { runBatch = batch; },
    }));
    const path = '/work-reports/' + reportId;
    const protectedPath = path + '/save-results/' + protectedId;
    const replay = await app.request(path + '/office-notes', notes(version, ''));
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({
      reportId, mutationId: version, section: 'officeNotes', outcome: 'unchanged', revision: null,
    });
    expect(db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get()).toBe(2);
    expect((await app.request(protectedPath + '/close', { method: 'POST', headers })).status).toBe(200);
    let reading!: () => void;
    const bodyRead = new Promise<void>(resolve => { reading = resolve; });
    let send!: () => void;
    const bodyAvailable = new Promise<void>(resolve => { send = resolve; });
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        reading();
        await bodyAvailable;
        controller.enqueue(new TextEncoder().encode(String(notes(version, '').body)));
        controller.close();
      },
    }, { highWaterMark: 0 });
    const pending = app.request(new Request('http://localhost' + path + '/office-notes', {
      ...notes(version, ''), body: stream, duplex: 'half',
    } as RequestInit & { duplex: 'half' }));
    try {
      await bodyRead;
      expect(runBatch({ isCurrent: () => true })).toEqual({ status: 'pruned', deleted: 1 });
    } finally {
      send();
      await pending;
    }
    const denied = await pending;
    expect(denied.status).toBe(503);
    expect(await denied.json()).toMatchObject({ code: 'WR_WRITE_UNAVAILABLE' });
    expect(await (await app.request(path + '/save-results/' + version, { headers })).json())
      .toMatchObject({ status: 'unknown' });
    expect(await (await app.request(protectedPath, { headers })).json())
      .toMatchObject({ status: 'committed', receipt: { mutationId: protectedId, revision: null } });
    const newSecret = 'b'.repeat(43);
    const restartedA = readRoutes(() => ({ databaseFilePath: file, companyId: actor.companyId }), {
      mode: 'localSession', sessionSecret: newSecret,
    });
    expect((await restartedA.request(path + '/office-notes', notes(version, ''))).status).toBe(401);
    const newRead = await restartedA.request(path + '/save-results/' + version, {
      headers: { 'x-eky-local-session': newSecret },
    });
    expect(newRead.status).toBe(200);
    expect(await newRead.json()).toMatchObject({ status: 'unknown' });
    expect(db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get()).toBe(1);
    expect(db.prepare('SELECT count(*) FROM work_report_office_notes').pluck().get()).toBe(0);
    expect(db.prepare('SELECT count(*) FROM work_report_audit_events').pluck().get()).toBe(1);
  });

  it.each([true, false])('prunes only in the confirmed backend runtime (confirmed at startup: %s)', async initiallyConfirmed => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const day = 24 * 60 * 60 * 1_000;
    const wall = Date.now();
    const reportId: string = bathroom.reportId;
    const nextId = '22222222-2222-4222-8222-222222222222';
    for (const [mutationId, age] of [[version, 8 * day], [nextId, 6.5 * day]] as const) {
      const store = new SqliteWorkReportMutations(db, { now: () => new Date(wall - age) });
      expect(store.save({
        actor: { ...actor, permissions: ['manageWorkReports'] },
        reportId, request: { section: 'officeNotes', mutationId, expectedRevision: null, officeNotes: '' },
        allowNewWrite: true, assertCurrent: () => undefined,
      })).toMatchObject({ outcome: 'unchanged', revision: null });
    }
    const before = readWorkReportTables(db);
    const opened: DatabaseConnection[] = [];
    const open = databaseConnections.createDatabaseConnection;
    const trackOpen = vi.spyOn(databaseConnections, 'createDatabaseConnection').mockImplementation(options => {
      const connection = open(options);
      opened.push(connection);
      return connection;
    });
    let confirmed = initiallyConfirmed;
    let server: StartedServer | undefined;
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(wall);
    try {
      server = await startServer({
        port: 0, runtimeTrust: localTrust,
        appOptions: {
          databaseFilePath: file,
          invoiceDocumentStorageRoot: join(root, 'documents'),
          confirmedWorkReportRecipient: () => confirmed ? { databaseFilePath: file, companyId: actor.companyId } : undefined,
        },
      });
      expect(readWorkReportTables(db)).toEqual(before);
      await vi.advanceTimersByTimeAsync(0);
      const receipts = () => readWorkReportTables(db).receipts;
      const expectedAfterStartup = initiallyConfirmed ?
        [expect.objectContaining({ mutation_id: nextId })] : before.receipts;
      expect(receipts()).toEqual(expectedAfterStartup);
      confirmed = true;
      await vi.advanceTimersByTimeAsync(day - 1);
      expect(receipts()).toEqual(expectedAfterStartup);
      await vi.advanceTimersByTimeAsync(1);
      expect(readWorkReportTables(db)).toEqual({ ...before, receipts: [] });
      const closing = server.close();
      server = undefined;
      await closing;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
      try { await server?.close(); } finally {
        trackOpen.mockRestore();
        for (const connection of opened) if (connection.open) connection.close();
      }
    }
  });

  it('keeps an attested profile writable at the elapsed proof ceiling with ordinary and displaced PUTs', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    db.prepare('UPDATE work_report_receipt_elapsed_clock SET observed_ms = ?').run(maximumWorkReportReceiptElapsedMs);
    const migrations = fileURLToPath(new URL('../../../database/migrations/', import.meta.url));
    expect(inspectSqliteProfileDatabase(file, migrations, 'restoreCompatible').appliedMigrationNames)
      .toContain('041_work_report_receipt_retention_clock.sql');
    let wall = now.getTime();
    let elapsed = 0;
    const wallClock = vi.spyOn(Date, 'now').mockImplementation(() => wall);
    const elapsedClock = vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
    try {
      const app = readRoutes(() => ({ databaseFilePath: file, companyId: actor.companyId }));
      const path = '/work-reports/' + bathroom.reportId + '/office-notes';
      const ordinary = '22222222-2222-4222-8222-222222222222';
      const guarded = '33333333-3333-4333-8333-333333333333';
      expect((await app.request(path, notes(version, ''))).status).toBe(200);
      ++wall;
      ++elapsed;
      expect((await app.request(path, notes(ordinary, ''))).status).toBe(200);
      const ordinaryTime = new Date(wall).toISOString();
      wall += 8 * 86_400_000;
      expect((await app.request(path, notes(guarded, ''))).status).toBe(200);
      expect(db.prepare('SELECT observed_ms FROM work_report_receipt_elapsed_clock').pluck().get())
        .toBe(maximumWorkReportReceiptElapsedMs);
      expect(db.prepare(`SELECT mutation_id, committed_at, retention_not_before_ms
        FROM work_report_mutation_receipts WHERE mutation_id IN (?, ?) ORDER BY mutation_id`).all(ordinary, guarded))
        .toEqual([
          { mutation_id: ordinary, committed_at: ordinaryTime, retention_not_before_ms: null },
          { mutation_id: guarded, committed_at: new Date(wall).toISOString(), retention_not_before_ms: Number.MAX_SAFE_INTEGER },
        ]);
      expect(inspectSqliteProfileDatabase(file, migrations, 'restoreCompatible').appliedMigrationNames)
        .toContain('041_work_report_receipt_retention_clock.sql');
    } finally {
      elapsedClock.mockRestore();
      wallClock.mockRestore();
    }
  });

  it('reclaims ordinary receipts past a guarded prefix across three short SQLite reopen sessions', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const id = (value: number) => '00000000-0000-4000-8000-' + String(value).padStart(12, '0');
    const insert = db.prepare(`
      INSERT INTO work_report_mutation_receipts
        (company_id, report_id, mutation_id, section, actor_id, comparison_version, request_sha256,
         outcome, committed_at, retention_not_before_ms)
      VALUES (?, ?, ?, 'officeNotes', ?, 1, ?, 'unchanged', ?, ?)
    `);
    const seed = (value: number, at: string, guard: number | null) => {
      insert.run(actor.companyId, bathroom.reportId, id(value), actor.actorId, 'a'.repeat(64), at, guard);
    };
    db.transaction(() => {
      for (let i = 1; i <= 2_000; ++i) seed(i, '2026-11-15T09:00:00.000Z', workReportReceiptRetentionMilliseconds);
      seed(2_001, '2026-11-16T09:00:00.000Z', null);
      seed(2_002, '2026-11-14T09:00:00.000Z', null);
    })();
    db.close();
    const connections: DatabaseConnection[] = [];
    const open = databaseConnections.createDatabaseConnection;
    const trackOpen = vi.spyOn(databaseConnections, 'createDatabaseConnection').mockImplementation(options => {
      const connection = open(options);
      connections.push(connection);
      return connection;
    });
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
    let server: StartedServer | undefined;
    let observed = 0;
    try {
      const duration = 60_000;
      for (let index = 0; index < 3; ++index) {
        vi.setSystemTime(now.getTime() + index * 86_400_000);
        server = await startServer({
          port: 0, runtimeTrust: { mode: 'localSession', sessionSecret: String(index).repeat(43) },
          appOptions: {
            databaseFilePath: file,
            invoiceDocumentStorageRoot: join(root, 'documents'),
            confirmedWorkReportRecipient: () => ({ databaseFilePath: file, companyId: actor.companyId }),
          },
        });
        await vi.advanceTimersByTimeAsync(0);
        const connection = connections.at(-1)!;
        const readElapsed = connection.prepare('SELECT observed_ms FROM work_report_receipt_elapsed_clock').pluck();
        expect(readElapsed.get()).toBe(observed);
        await vi.advanceTimersByTimeAsync(duration);
        expect(readElapsed.get()).toBeGreaterThanOrEqual(observed);
        expect(readElapsed.get()).toBeLessThan(observed + duration);
        await server.close();
        server = undefined;
        observed += duration;
        expect(readElapsed.get()).toBe(observed);
        expect(connection.prepare('SELECT mutation_id FROM work_report_mutation_receipts ORDER BY mutation_id').pluck().all())
          .toEqual(Array.from({ length: 2_000 }, (_, i) => id(i + 1)));
        expect(connection.prepare('SELECT count(*) FROM work_report_mutation_receipts WHERE retention_not_before_ms = ?')
          .pluck().get(workReportReceiptRetentionMilliseconds)).toBe(2_000);
        expect(vi.getTimerCount()).toBe(0);
        connection.close();
      }
      expect(observed).toBe(180_000);
    } finally {
      vi.useRealTimers();
      try { await server?.close(); } finally {
        trackOpen.mockRestore();
        for (const connection of connections) if (connection.open) connection.close();
      }
    }
  });

  it('reports an uncertain COMMIT only for the bound operation and denies new writes on that connection', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const before = readWorkReportTables(db);
    const events: BackendOperationalEvent[] = [];
    let company = actor.companyId;
    const confirmed = () => ({ databaseFilePath: file, companyId: company });
    let differentActor = false;
    const app = new Hono<BackendEnvironment>();
    app.onError(handleUnexpectedHttpError);
    app.use('*', createOperationalLoggingMiddleware({
      operationalIdentity: {
        appVersion: '0.0.0', buildRevision: '123456789abc',
        runtimeInstanceId: '44444444-4444-4444-8444-444444444444',
      },
      operationalLogger: { write: event => { events.push(event); } },
    }));
    app.use('*', createRuntimeTrustMiddleware(localTrust, readLocalRuntimeIdentity(db)));
    app.use('*', async (context, next) => {
      if (differentActor) context.set('actorContext', { ...context.get('actorContext'), actorId: 'not-the-office-owner' });
      await next();
    });
    app.route('/', createWorkReportsComposition(db, confirmed));
    const exec = db.exec.bind(db);
    const injected = vi.spyOn(db, 'exec').mockImplementation(sql => {
      const result = exec(sql);
      if (sql === 'COMMIT') throw new Error('Synthetic lost COMMIT acknowledgement');
      return result;
    });
    const other = '22222222-2222-4222-8222-222222222222';
    try {
      await withNodeHttp(app, async origin => {
        const path = origin + '/work-reports/' + bathroom.reportId;
        const mutationPath = path + '/save-results/' + version;
        const uncertain = await fetch(path + '/office-notes', notes());
        expect(uncertain.status).toBe(500);
        expect(await uncertain.json()).toEqual({ code: 'WR_SAVE_OUTCOME_UNKNOWN', error: 'Work report save outcome could not be confirmed.' });
        // The transaction committed; the injected failure lost only its acknowledgement.
        const committed = readWorkReportTables(db);
        expect(committed.audits).toHaveLength(before.audits.length + 1);
        expect(committed.notes).toEqual([expect.objectContaining({ text: 'Synthetic office notes' })]);
        expect(committed.receipts).toEqual([expect.objectContaining({ mutation_id: version, outcome: 'changed' })]);
        expect({ ...committed, audits: before.audits, notes: before.notes, receipts: before.receipts }).toEqual(before);
        injected.mockClear();

        const unreadable = await fetch(mutationPath, { headers });
        expect(unreadable.status).toBe(500);
        expect(await unreadable.json()).toEqual({ error: 'Internal server error.' });
        expect(events).toContainEqual(expect.objectContaining({
          eventName: 'http.requestFailed', operationId: 'workReport.saveResult',
          errorCode: 'WR_LOCAL_READ_FAILED', stage: 'read', sideEffectState: 'none',
        }));
        const close = { method: 'POST', headers };
        const owner = await fetch(mutationPath + '/close', close);
        expect(owner.status).toBe(500);
        expect(await owner.json()).toMatchObject({ code: 'WR_SAVE_OUTCOME_UNKNOWN' });
        const next = await fetch(path + '/office-notes', notes(other, 'Synthetic new note'));
        expect(next.status).toBe(503);
        expect(await next.json()).toMatchObject({ code: 'WR_WRITE_UNAVAILABLE' });

        for (const unrelated of [path + '/save-results/' + other, origin + '/work-reports/' + other + '/save-results/' + version]) {
          const result = await fetch(unrelated + '/close', close);
          expect(result.status).toBe(503);
          expect(await result.json()).toMatchObject({ code: 'WR_WRITE_UNAVAILABLE' });
        }
        const unauthorized = await fetch(mutationPath + '/close', { method: 'POST', headers: {
          'x-eky-local-session': 'b'.repeat(43),
        } });
        expect(unauthorized.status).toBe(401);
        differentActor = true;
        const wrongActor = await fetch(mutationPath + '/close', close);
        expect(wrongActor.status).toBe(403);
        expect(await wrongActor.json()).toMatchObject({ code: 'WR_FORBIDDEN' });
        differentActor = false;
        company = 'unconfirmed-company';
        const unconfirmed = await fetch(mutationPath + '/close', close);
        expect(unconfirmed.status).toBe(403);
        expect(await unconfirmed.json()).toMatchObject({ code: 'WR_FORBIDDEN' });
        expect(injected).not.toHaveBeenCalled();
        expect(readWorkReportTables(db)).toEqual(committed);
        const projection = JSON.stringify(events);
        for (const privateInput of ['Synthetic lost COMMIT acknowledgement', file, actor.companyId,
          bathroom.reportId, version, sessionSecret]) expect(projection).not.toContain(privateInput);
      });
    } finally {
      injected.mockRestore();
    }
  });

  it('serves only the bounded local list, detail and original for the authorized ActorContext', async () => {
    const fixtures = [bathroom, message].sort((a, b) => a.reportId < b.reportId ? -1 : 1);
    expect(await receive(fixtures)).toMatchObject({ imported: 2 });
    expect(await receive(fixtures)).toMatchObject({ imported: 0, alreadyReceived: 2 });
    const app = readRoutes(() => ({ databaseFilePath: file, companyId: actor.companyId }));
    const listResponse = await app.request('/work-reports?handlingState=unhandled', { headers });
    expect(listResponse.status).toBe(200);
    expect(listResponse.headers.get('Cache-Control')).toBe('no-store');
    expect(await listResponse.json()).toMatchObject({
      workReportPage: { totalCount: 2, reports: expect.arrayContaining(fixtures.map(({ reportId, title }) =>
        expect.objectContaining({ reportId, title }))) },
    });

    for (const report of fixtures) {
      const path = '/work-reports/' + report.reportId;
      const detail = await app.request(path, { headers });
      expect(detail.status).toBe(200);
      expect(await detail.json()).toMatchObject({ workReport: {
        reportId: report.reportId, officeMessage: report.officeMessage, canManageWorkReports: true,
      } });
      const original = await app.request(path + '/original', { headers });
      expect(original.status).toBe(200);
      const originalBody = await original.json();
      expect(originalBody).toMatchObject({ originalWorkReport: { report } });
      expect(originalBody).not.toHaveProperty('originalWorkReport.canManageWorkReports');
      const targetInjection = await app.request(path + '/original?companyId=' + actor.companyId, { headers });
      expect(targetInjection.status).toBe(400);
      expect(await targetInjection.json()).toMatchObject({ code: 'WR_INVALID_REQUEST' });
      expect((await app.request(path, { method: 'PATCH', headers })).status).toBe(404);
    }
    expect((await app.request('/work-reports?handlingState=unhandled&companyId=foreign', { headers })).status).toBe(400);
    expect((await app.request('/work-reports?handlingState=unhandled&handlingState=handled', { headers })).status).toBe(400);
    expect(db.prepare('SELECT count(*) FROM work_reports WHERE company_id = ?').pluck().get(actor.companyId)).toBe(2);
    expect(db.prepare('SELECT count(*) FROM work_report_audit_events WHERE company_id = ?').pluck().get(actor.companyId)).toBe(2);
  });

  it('does not infer the detail capability from a view-only grant', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const resolveLocalAuthority = createWorkReportLocalAuthority(() => true);
    const authorize = vi.fn<WorkReportLocalAuthority>((request, access) =>
      access === 'view' ? resolveLocalAuthority(request, access) : undefined);
    const details = new SqliteWorkReportDetails(db);
    const service = createWorkReportReadService({
      authorize, list: new SqliteWorkReportList(db), originals: new SqliteWorkReportOriginals(db),
      readDetail: (reader, id) => details.read(reader, id),
    });
    const request = {
      kind: 'detail', reportId: bathroom.reportId, actor, verifiedLocalSession: true, bodyless: true, hasQuery: false,
    } as const;
    expect(service.read(request)).toMatchObject({
      status: 'read', body: { workReport: { reportId: bathroom.reportId, canManageWorkReports: false } },
    });
    expect(authorize.mock.calls).toEqual([[request, 'view'], [request, 'manage']]);
  });

  it('does not let an earlier detail capability authorize a write after workspace or session change', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const path = '/work-reports/' + bathroom.reportId;
    const confirmed = { databaseFilePath: file, companyId: actor.companyId };
    let active = confirmed;
    const app = readRoutes(() => active);
    const result = await app.request(path, { headers });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ workReport: { canManageWorkReports: true } });
    const listing = await (await app.request('/work-reports?handlingState=unhandled', { headers })).json();
    expect(listing.workReportPage.reports[0]).not.toHaveProperty('canManageWorkReports');
    active = { ...confirmed, companyId: 'synthetic-other-company' };
    const wrongWorkspace = await app.request(path + '/office-notes', notes());
    expect(wrongWorkspace.status).toBe(403);
    expect(await wrongWorkspace.json()).toMatchObject({ code: 'WR_FORBIDDEN' });
    const reopened = readRoutes(() => confirmed, { mode: 'localSession', sessionSecret: 'b'.repeat(43) });
    expect((await reopened.request(path, { headers })).status).toBe(401);
    expect((await reopened.request(path + '/office-notes', notes())).status).toBe(401);
    expect(db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get()).toBe(0);
    expect(db.prepare('SELECT count(*) FROM work_report_office_notes').pluck().get()).toBe(0);
  });

  it('returns 404 for missing or foreign report IDs even in the confirmed company', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const foreignId = '22222222-2222-4222-8222-222222222222';
    db.prepare(`
      INSERT INTO work_reports SELECT ?, ?, report_schema_version, ?, source_environment_id,
        source_cloud_company_id, submitted_by_uid, cloud_received_at, local_imported_at, original_title,
        original_site_name, original_site_address, original_site_organization_name
      FROM work_reports WHERE company_id = ? AND report_id = ?
    `).run('synthetic-other-company', foreignId, JSON.stringify({ ...bathroom, reportId: foreignId }),
      actor.companyId, bathroom.reportId);
    const app = readRoutes(() => ({ databaseFilePath: file, companyId: actor.companyId }));
    const listResponse = await app.request('/work-reports?handlingState=unhandled', { headers });
    expect(await listResponse.json()).toMatchObject({ workReportPage: { totalCount: 1 } });
    for (const id of [version, foreignId]) {
      const deniedWrite = await app.request('/work-reports/' + id + '/office-notes', notes());
      expect(deniedWrite.status).toBe(404);
      expect(await deniedWrite.json()).toMatchObject({ code: 'WR_NOT_FOUND' });
      for (const suffix of ['', '/original']) {
        const response = await app.request('/work-reports/' + id + suffix, {
          headers: { ...headers, 'x-eky-company-id': 'synthetic-other-company' },
        });
        expect(response.status).toBe(404);
        expect(await response.json()).toMatchObject({ code: 'WR_NOT_FOUND' });
      }
    }
  });

  it('denies development trust, missing and wrong sessions, and an unconfirmed local session', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const confirmed = () => ({ databaseFilePath: file, companyId: actor.companyId });
    const development = readRoutes(confirmed, { mode: 'development' });
    const local = readRoutes();
    const confirmedApp = readRoutes(confirmed);
    for (const path of ['/work-reports?handlingState=unhandled', '/work-reports/' + bathroom.reportId,
      '/work-reports/' + bathroom.reportId + '/original']) {
      const header = { 'x-eky-local-session': sessionSecret, 'x-eky-company-id': actor.companyId };
      expect((await development.request(path, { headers: header })).status).toBe(403);
      expect((await confirmedApp.request(path)).status).toBe(401);
      expect((await confirmedApp.request(path, { headers: { ...header, 'x-eky-local-session': 'b'.repeat(43) } })).status).toBe(401);
      expect((await confirmedApp.request(path, { headers: { Authorization: 'Bearer synthetic-cloud' } })).status).toBe(401);
      const unconfirmed = await local.request(path, { headers: header });
      expect(unconfirmed.status).toBe(403);
      expect(await unconfirmed.json()).toMatchObject({ code: 'WR_FORBIDDEN' });
    }
  });

  it('checks the confirmed workspace and freshly reads the selected company on both report reads', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const initial = { databaseFilePath: file, companyId: actor.companyId };
    let proof: typeof initial | undefined = initial;
    const app = readRoutes(() => proof);
    const paths = ['/work-reports?handlingState=unhandled', '/work-reports/' + bathroom.reportId,
      '/work-reports/' + bathroom.reportId + '/original'];
    async function expectStatus(status: number) {
      for (const path of paths) expect((await app.request(path, { headers })).status).toBe(status);
    }
    await expectStatus(200);
    proof = undefined;
    await expectStatus(403);
    proof = { ...initial, databaseFilePath: join(root, 'other.sqlite') };
    await expectStatus(403);
    proof = { ...initial, companyId: 'synthetic-other-company' };
    await expectStatus(403);
    proof = initial;
    db.prepare('UPDATE local_runtime_identity SET company_id = ?').run('synthetic-other-company');
    await expectStatus(403);
    db.prepare('UPDATE local_runtime_identity SET company_id = ?, actor_id = ?').run(actor.companyId, 'another-actor');
    await expectStatus(403);
    const otherActor = readRoutes(() => initial);
    expect((await otherActor.request(paths[0]!, { headers })).status).toBe(403);
    const cloud = new Hono<BackendEnvironment>();
    cloud.use('*', async (context, next) => {
      context.set('verifiedLocalSession', true);
      context.set('actorContext', { ...actor, authenticationMode: 'firebase', permissions: ['viewWorkReports'] });
      await next();
    });
    cloud.route('/', createWorkReportsComposition(db, () => initial));
    expect((await cloud.request(paths[0]!)).status).toBe(403);
    db.prepare('DELETE FROM local_runtime_identity').run();
    await expectStatus(403);
  });

  it('reports a technical workspace identity read failure without disclosing identifiers', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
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
    app.use('*', createRuntimeTrustMiddleware(localTrust, readLocalRuntimeIdentity(db)));
    app.route('/', createWorkReportsComposition(db, () => ({ databaseFilePath: file, companyId: actor.companyId })));
    db.close();

    const response = await app.request('/work-reports/' + bathroom.reportId + '/original', { headers });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Internal server error.' });
    expect(events).toEqual([expect.objectContaining({
      eventName: 'http.requestFailed', operationId: 'workReport.original',
      errorCode: 'WR_LOCAL_READ_FAILED', stage: 'read', sideEffectState: 'none',
    })]);
    const logged = JSON.stringify(events);
    for (const secret of [file, actor.companyId, bathroom.reportId, sessionSecret]) expect(logged).not.toContain(secret);
  });

  it('projects a rolled-back save failure without leaking input, identity or the SQLite cause', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    const events: BackendOperationalEvent[] = [];
    const app = new Hono<BackendEnvironment>();
    app.onError(handleUnexpectedHttpError);
    app.use('*', createOperationalLoggingMiddleware({
      operationalIdentity: {
        appVersion: '0.0.0', buildRevision: '123456789abc',
        runtimeInstanceId: '33333333-3333-4333-8333-333333333333',
      },
      operationalLogger: { write: event => { events.push(event); } },
    }));
    app.use('*', createRuntimeTrustMiddleware(localTrust, readLocalRuntimeIdentity(db)));
    app.route('/', createWorkReportsComposition(db, () => ({ databaseFilePath: file, companyId: actor.companyId })));
    db.exec(`
      CREATE TEMP TRIGGER fail_wr_notes_audit BEFORE INSERT ON work_report_audit_events
      BEGIN SELECT RAISE(ABORT, 'synthetic raw SQLite detail'); END;
    `);

    const response = await app.request('/work-reports/' + bathroom.reportId + '/office-notes',
      notes(version, 'synthetic confidential office input'));
    expect(response.status).toBe(500);
    const payload = await response.json();
    expect(payload).toEqual({ code: 'WR_SAVE_FAILED', error: 'Work report save failed.' });
    expect(events).toEqual([expect.objectContaining({
      eventName: 'http.requestFailed', operationId: 'workReport.officeNotes',
      errorCode: 'WR_SAVE_AUDIT_WRITE_FAILED', stage: 'save', sideEffectState: 'rolledBack',
    })]);
    const projection = JSON.stringify([payload, ...events]);
    for (const privateInput of [file, actor.companyId, bathroom.reportId, version, sessionSecret,
      'synthetic raw SQLite detail', 'synthetic confidential office input']) {
      expect(projection).not.toContain(privateInput);
    }
    expect(db.prepare('SELECT count(*) FROM work_report_office_notes').pluck().get()).toBe(0);
    expect(db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get()).toBe(0);
  });

  it('imports both fixtures twice and opens the exact original after reopening the real migrated database', async () => {
    const fixtures = [bathroom, message].sort((a, b) => a.reportId < b.reportId ? -1 : 1);
    expect(await receive(fixtures)).toMatchObject({ status: 'acceptedPage', imported: 2 });
    expect(await receive(fixtures)).toMatchObject({ status: 'acceptedPage', imported: 0, alreadyReceived: 2 });
    db.close();
    db = databaseConnections.createDatabaseConnection({ databaseFilePath: file, fileMustExist: true });
    const listPage = list('&search=kylpp%C3%A4ri%20esimerkkikuja');
    expect(listPage.reports).toEqual([{
      reportId: bathroom.reportId, title: bathroom.title, site: { name: bathroom.site.name, address: bathroom.site.address },
      contentSource: 'original', cloudReceivedAt, handlingState: 'unhandled',
    }]);
    for (const report of fixtures) {
      const view = new SqliteWorkReportDetails(db).read(actor, report.reportId);
      expect(view).toMatchObject({
        reportId: report.reportId, officeMessage: report.officeMessage, authorName: report.authorName ?? null,
        content: { source: 'original', revision: null, value: { title: report.title, site: report.site, entries: report.entries } },
        officeNotes: { text: '', revision: null },
      });
      expect(new SqliteWorkReportOriginals(db).readOriginal(actor, report.reportId)).toEqual({
        report, received: { cloudReceivedAt, localImportedAt: now.toISOString() },
      });
    }
    const otherActor = { ...actor, companyId: 'synthetic-other-company' };
    expect(list('', otherActor).totalCount).toBe(0);
    expect(new SqliteWorkReportDetails(db).read(otherActor, bathroom.reportId)).toBeUndefined();
    expect(new SqliteWorkReportOriginals(db).readOriginal(otherActor, bathroom.reportId)).toBeUndefined();
    expect(db.prepare('SELECT count(*) FROM work_reports').pluck().get()).toBe(2);
    expect(db.prepare('SELECT count(*) FROM work_report_audit_events').pluck().get()).toBe(2);
  });

  it('uses the whole working projection including empty fields and preserves the original', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    db.prepare(`
      INSERT INTO work_report_working_copies (
        company_id, report_id, title, site_name, site_address, site_organization_name, revision, updated_by_actor_id, updated_at
      ) VALUES (?, ?, 'Local title', '', 'Local site', NULL, ?, ?, ?)
    `).run(actor.companyId, bathroom.reportId, version, actor.actorId, now.toISOString());
    db.prepare(`
      INSERT INTO work_report_working_entries (company_id, report_id, entry_id, position, description)
      VALUES (?, ?, ?, 0, '')
    `).run(actor.companyId, bathroom.reportId, version);
    expect(list('&search=esimerkkikuja').reports).toEqual([]);
    expect(list('&search=local').reports[0]).toMatchObject({ contentSource: 'workingCopy', site: { name: '', address: 'Local site' } });
    expect(new SqliteWorkReportDetails(db).read(actor, bathroom.reportId)?.content).toEqual({
      source: 'workingCopy', revision: version,
      value: { title: 'Local title', site: { name: '', address: 'Local site' }, entries: [{ entryId: version, description: '' }] },
    });
    expect(new SqliteWorkReportOriginals(db).readOriginal(actor, bathroom.reportId)?.report).toEqual(bathroom);
    // SQLite can contain TEXT backed by invalid UTF-8. Reads must not silently
    // replace its bytes or fall back to the original instead of the working copy.
    db.exec("UPDATE work_report_working_copies SET title = CAST(X'C328' AS TEXT)");
    expect(() => list()).toThrow();
    expect(() => new SqliteWorkReportDetails(db).read(actor, bathroom.reportId)).toThrow();
    expect(new SqliteWorkReportOriginals(db).readOriginal(actor, bathroom.reportId)?.report).toEqual(bathroom);
  });

  it('sorts the whole result in Finnish before paging and treats search metacharacters literally', async () => {
    const titles = ['Ä hidaste', 'Öljy', 'z', 'A 10', 'A 2', 'A%', 'A 1'];
    const reports = titles.map((title, index) => ({
      ...bathroom, title, reportId: `00000000-0000-4000-8000-00000000000${index}`,
    }));
    expect(await receive(reports)).toMatchObject({ imported: titles.length });
    expect(list('&sort=titleAsc&pageSize=5').reports.map(report => report.title)).toEqual(['A 1', 'A 2', 'A 10', 'A%', 'z']);
    expect(list('&sort=titleAsc&pageSize=5&page=2').reports.map(report => report.title)).toEqual(['Ä hidaste', 'Öljy']);
    expect(list('&search=%25').reports.map(report => report.title)).toEqual(['A%']);
    expect(list('&search=A%CC%88').reports.map(report => report.title)).toEqual(['Ä hidaste']);
  });

  it('does not hide a report with a missing handling state as an empty list', async () => {
    expect(await receive([bathroom])).toMatchObject({ imported: 1 });
    db.prepare('DELETE FROM work_report_local_state WHERE company_id = ? AND report_id = ?')
      .run(actor.companyId, bathroom.reportId);
    const handled = parseWorkReportListQuery('/work-reports?handlingState=handled')!;
    expect(() => list()).toThrow('workReportHandlingStateInvalid');
    expect(() => listWorkReports(actor, handled, new SqliteWorkReportList(db))).toThrow('workReportHandlingStateInvalid');
    expect(() => new SqliteWorkReportDetails(db).read(actor, bathroom.reportId)).toThrow('workReportHandlingStateInvalid');
    expect(new SqliteWorkReportOriginals(db).readOriginal(actor, bathroom.reportId)?.report).toEqual(bathroom);
  });
});
