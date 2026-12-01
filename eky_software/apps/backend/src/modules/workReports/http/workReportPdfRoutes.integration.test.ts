import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ActorContext } from '@eky/auth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as databaseConnections from '../../../database/connection/createDatabaseConnection.js';
import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import { readLocalRuntimeIdentity } from '../../../database/localRuntimeIdentityReader.js';
import { runMigrations } from '../../../database/migration/runMigrations.js';
import { createApp, type CreateAppOptions } from '../../../http/app.js';
import type { BackendOperationalEvent } from '../../../observability/operationalEvent.js';
import { ProfileMaintenanceState } from '../../../runtime/profileMaintenance/profileMaintenanceState.js';
import type { WorkReportPdfExpected } from '../application/prepareWorkReportPdfContent.js';
import { WorkReportPdfRenderError, workReportPdfLimits, type WorkReportPdfRenderer } from '../application/workReportPdfRendering.js';
import { validateWorkReportV1 } from '../domain/workReportV1.js';
import { SqliteWorkReportDetails } from '../infrastructure/sqliteWorkReportDetails.js';
import { SqliteWorkReportOriginals } from '../infrastructure/sqliteWorkReportOriginals.js';

const report = validateWorkReportV1(JSON.parse(readFileSync(
  new URL('../../../../../work-report-relay/test/fixtures/bathroom.json', import.meta.url), 'utf8',
)));
const path = `/work-reports/${report.reportId}/pdf`;
const sessionSecret = 'a'.repeat(43);
const headers = { 'Content-Type': 'application/json', 'x-eky-local-session': sessionSecret };
const synthetic = { mode: 'synthetic' } as const;
const templatePdf = Buffer.from('%PDF-1.7\n%%EOF\n');

describe('Work Reports PDF HTTP composition', () => {
  let root: string;
  let file: string;
  let db: DatabaseConnection;
  let actor: ActorContext;
  let expected: WorkReportPdfExpected;
  let opened: DatabaseConnection[];
  let events: BackendOperationalEvent[];
  let closeReaders: (() => Promise<void>)[];

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'eky-work-report-pdf-http-'));
    file = join(root, 'fixture.sqlite');
    const open = databaseConnections.createDatabaseConnection;
    db = open({ databaseFilePath: file });
    opened = [];
    events = [];
    closeReaders = [];
    vi.spyOn(databaseConnections, 'createDatabaseConnection').mockImplementation(options => {
      const connection = open(options);
      opened.push(connection);
      return connection;
    });
    await runMigrations(db);
    const { companyId, actorId } = readLocalRuntimeIdentity(db);
    actor = { companyId, actorId, authenticationMode: 'local', permissions: [] };
    const originals = new SqliteWorkReportOriginals(db);
    originals.receive({
      actor, source: { environmentId: 'synthetic', cloudCompanyId: 'fixture-office' }, writeScope: originals.writeScope,
      item: { report, submittedByUid: 'fixture-worker', cloudReceivedAt: '2026-11-27T08:00:00.000000Z' },
      assertCurrent() {},
    });
    const detail = new SqliteWorkReportDetails(db).read(actor, report.reportId)!;
    expected = { content: { source: 'original', revision: null }, officeNotesRevision: null,
      handlingStateRevision: detail.handlingState.revision };
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const close of closeReaders ?? []) await close();
    for (const connection of opened ?? []) if (connection.open) connection.close();
    if (db?.open) db.close();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  });

  function compose(options: Partial<CreateAppOptions> = {}, { bindFixture = true } = {}) {
    return createApp({
      databaseFilePath: file, invoiceDocumentStorageRoot: join(root, 'invoice-documents'),
      ...(options.operationalLogsRoot === undefined ? { operationalLogger: { write: event => events.push(event) } } : {}),
      registerDiagnosticShutdown: close => closeReaders.push(close),
      runtimeTrust: { mode: 'localSession', sessionSecret },
      ...(bindFixture ? { confirmedWorkReportRecipient: () => ({ databaseFilePath: file, companyId: actor.companyId }) } : {}),
      ...options,
    });
  }

  function post(body: unknown = { expected }, overrides: RequestInit = {}): RequestInit {
    return { method: 'POST', headers, body: JSON.stringify(body), ...overrides };
  }

  async function assertFailure(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Disposition')).toBeNull();
    expect(response.headers.get('Content-Type')).toMatch(/^application\/json\b/u);
    const body = await response.text();
    expect(Buffer.byteLength(body)).toBeLessThan(8 * 1024);
    expect(JSON.parse(body)).toEqual({ code, error: expect.any(String) });
    return body;
  }

  it('serves a real PDF from actual SQLite over POST without a synthetic renderer opt-in', async () => {
    const app = await compose();
    const database = opened.at(-1)!;
    const totalChanges = database.prepare('SELECT total_changes()').pluck();
    const before = totalChanges.get();
    expect((await app.request(path, { headers })).status).toBe(404);
    expect((await app.request(path, { method: 'HEAD', headers })).status).toBe(404);
    expect((await app.request(`/work-reports/${report.reportId}`, { headers })).status).toBe(200);
    const response = await app.request(path, post(undefined, { headers: { ...headers, 'Accept-Encoding': 'gzip' } }));
    expect(response.status).toBe(200);
    const pdf = Buffer.from(await response.arrayBuffer());
    expect(pdf.toString('latin1', 0, 5)).toBe('%PDF-');
    expect(pdf.toString('latin1')).toMatch(/startxref\n\d+\n%%EOF\n$/u);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'content-type': 'application/pdf', 'content-length': String(pdf.byteLength),
      'content-disposition': `inline; filename="Tyoraportti-${report.reportId}.pdf"`,
    });
    expect(response.headers.has('Content-Encoding')).toBe(false);
    expect(totalChanges.get()).toBe(before);
  });

  it('keeps the normal renderer unavailable outside the confirmed local company and database', async () => {
    const unbound = await compose({}, { bindFixture: false });
    await assertFailure(await unbound.request(path, post()), 403, 'WR_FORBIDDEN');

    let confirmation: ReturnType<NonNullable<CreateAppOptions['confirmedWorkReportRecipient']>>;
    const app = await compose({ confirmedWorkReportRecipient: () => confirmation });
    await assertFailure(await app.request(path, post()), 403, 'WR_FORBIDDEN');
    confirmation = { databaseFilePath: file, companyId: 'fixture-foreign' };
    await assertFailure(await app.request(path, post()), 403, 'WR_FORBIDDEN');
    confirmation = { databaseFilePath: join(root, 'foreign.sqlite'), companyId: actor.companyId };
    await assertFailure(await app.request(path, post()), 403, 'WR_FORBIDDEN');
    confirmation = { databaseFilePath: file, companyId: actor.companyId };
    const unauthorized = await app.request(path, post(undefined, {
      headers: { ...headers, 'x-eky-local-session': 'b'.repeat(43) },
    }));
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get('Content-Disposition')).toBeNull();

    const development = await compose({
      runtimeTrust: { mode: 'development' }, confirmedWorkReportRecipient: () => confirmation,
    });
    await assertFailure(await development.request(path, post()), 403, 'WR_FORBIDDEN');

    db.prepare('UPDATE local_runtime_identity SET actor_id = ?').run('fixture-non-owner');
    await assertFailure(await app.request(path, post()), 403, 'WR_FORBIDDEN');
    const nonOwnerApp = await compose();
    await assertFailure(await nonOwnerApp.request(path, post()), 403, 'WR_FORBIDDEN');
  });

  it('rejects malformed envelopes, paths and queries and enforces the actual UTF-8 byte limit', async () => {
    const render = vi.fn<WorkReportPdfRenderer>(async () => templatePdf);
    const app = await compose({ workReportPdf: { ...synthetic, createRenderer: () => render } });
    for (const invalid of [
      null, [], { expected, companyId: actor.companyId }, { expected, path: 'fixture' },
      { expected: { ...expected, extra: true } }, { expected: { ...expected, handlingStateRevision: null } },
      { expected: { ...expected, officeNotesRevision: false } }, { expected: { ...expected, officeNotesRevision: randomUUID() + '\n' } },
      { expected: { ...expected, content: { source: 'original', revision: randomUUID() } } },
      { expected: { ...expected, content: { source: 'workingCopy', revision: null } } },
      { expected: { ...expected, content: { ...expected.content, text: 'fixture' } } },
    ]) await assertFailure(await app.request(path, post(invalid)), 400, 'WR_INVALID_REQUEST');
    const encodedPath = path.replace(report.reportId, `%${report.reportId.charCodeAt(0).toString(16)}${report.reportId.slice(1)}`);
    for (const invalidPath of [path + '?', path + '?companyId=fixture', encodedPath, '/work-reports/not-a-uuid/pdf']) {
      await assertFailure(await app.request(invalidPath, post()), 400, 'WR_INVALID_REQUEST');
    }
    const raw = JSON.stringify({ expected });
    for (const overrides of [
      { body: `{"expected":null,${raw.slice(1)}` },
      { headers: { ...headers, 'Content-Type': 'text/plain' } },
      { headers: { ...headers, 'Content-Encoding': 'gzip' } },
      { headers: { ...headers, 'Content-Length': '5' } },
    ]) await assertFailure(await app.request(path, post(undefined, overrides)), 400, 'WR_INVALID_REQUEST');
    await assertFailure(await app.request(path, post(undefined, {
      headers: { ...headers, 'Content-Length': String(workReportPdfLimits.requestBytes + 1) },
    })), 413, 'WR_REQUEST_TOO_LARGE');
    const boundary = raw.padEnd(workReportPdfLimits.requestBytes, ' ');
    await assertFailure(await app.request(path, post(undefined, { body: boundary + ' ' })), 413, 'WR_REQUEST_TOO_LARGE');
    expect(render).not.toHaveBeenCalled();
    expect((await app.request(path, post(undefined, { body: boundary }))).status).toBe(200);
  });

  it('requires verified local trust and the confirmed company and database before report lookup', async () => {
    let confirmation: { databaseFilePath: string; companyId: string } | undefined;
    const render = vi.fn<WorkReportPdfRenderer>(async () => templatePdf);
    const createRenderer = vi.fn(() => render);
    const options: Partial<CreateAppOptions> = { workReportPdf: { ...synthetic, createRenderer },
      confirmedWorkReportRecipient: () => confirmation };
    const development = await compose({ ...options, runtimeTrust: { mode: 'development' } });
    await assertFailure(await development.request(path, post()), 403, 'WR_FORBIDDEN');
    expect(createRenderer).not.toHaveBeenCalled();
    const app = await compose(options);
    for (const session of [undefined, 'b'.repeat(43)]) {
      const response = await app.request(path, post(undefined, { headers: { 'Content-Type': 'application/json',
        ...(session === undefined ? {} : { 'x-eky-local-session': session }) } }));
      expect(response.status).toBe(401);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    await assertFailure(await app.request(path, post()), 403, 'WR_FORBIDDEN');
    confirmation = { databaseFilePath: file, companyId: 'fixture-foreign' };
    await assertFailure(await app.request(path, post()), 403, 'WR_FORBIDDEN');
    confirmation = { databaseFilePath: join(root, 'other.sqlite'), companyId: actor.companyId };
    await assertFailure(await app.request(path, post()), 403, 'WR_FORBIDDEN');
    const foreignId = randomUUID();
    db.prepare(`
      INSERT INTO work_reports SELECT ?, ?, report_schema_version, ?, source_environment_id,
        source_cloud_company_id, submitted_by_uid, cloud_received_at, local_imported_at, original_title,
        original_site_name, original_site_address, original_site_organization_name
      FROM work_reports WHERE company_id = ? AND report_id = ?
    `).run('fixture-foreign', foreignId, JSON.stringify({ ...report, reportId: foreignId }), actor.companyId, report.reportId);
    confirmation = { databaseFilePath: file, companyId: actor.companyId };
    for (const id of [randomUUID(), foreignId]) {
      await assertFailure(await app.request(`/work-reports/${id}/pdf`, post()), 404, 'WR_NOT_FOUND');
    }
    expect(render).not.toHaveBeenCalled();
  });

  it('distinguishes each revision conflict and malformed stored content without calling renderer', async () => {
    const render = vi.fn<WorkReportPdfRenderer>(async () => templatePdf);
    const app = await compose({ workReportPdf: { ...synthetic, createRenderer: () => render } });
    for (const conflict of [
      { ...expected, content: { source: 'workingCopy', revision: randomUUID() } },
      { ...expected, officeNotesRevision: randomUUID() },
      { ...expected, handlingStateRevision: randomUUID() },
    ]) await assertFailure(await app.request(path, post({ expected: conflict })), 409, 'WR_REVISION_CONFLICT');
    db.prepare('DELETE FROM work_report_local_state WHERE company_id = ? AND report_id = ?').run(actor.companyId, report.reportId);
    await assertFailure(await app.request(path, post()), 500, 'WR_PDF_FAILED');
    expect(render).not.toHaveBeenCalled();
    expect(events).toContainEqual(expect.objectContaining({ eventName: 'http.requestFailed', operationId: 'workReport.pdf',
      errorCode: 'WR_PDF_CONTENT_FAILED', stage: 'read', sideEffectState: 'none' }));
  });

  it('does not send a late PDF if the confirmed scope is withdrawn during rendering', async () => {
    let confirmed = true;
    const app = await compose({
      confirmedWorkReportRecipient: () => confirmed ? { databaseFilePath: file, companyId: actor.companyId } : undefined,
      workReportPdf: { ...synthetic, createRenderer: () => async content => {
        expect(opened.at(-1)!.inTransaction).toBe(false);
        expect(content.title).toBe(report.title);
        confirmed = false;
        return templatePdf;
      } },
    });
    await assertFailure(await app.request(path, post()), 403, 'WR_FORBIDDEN');
  });

  it('holds busy and maintenance admission through timeout until the renderer settles', async () => {
    const maintenance = new ProfileMaintenanceState();
    let began!: (signal: AbortSignal) => void;
    let settle!: () => void;
    const rendering = new Promise<AbortSignal>(resolve => { began = resolve; });
    const rendererResult = new Promise<Buffer>(resolve => { settle = () => resolve(templatePdf); });
    const render = vi.fn<WorkReportPdfRenderer>(async (_content, signal) => { began(signal); return rendererResult; });
    const app = await compose({ profileMaintenanceState: maintenance, workReportPdf: { ...synthetic, createRenderer: () => render } });
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const first = app.request(path, post());
    try {
      const signal = await rendering;
      await assertFailure(await app.request(path, post()), 503, 'WR_PDF_UNAVAILABLE');
      await vi.advanceTimersByTimeAsync(workReportPdfLimits.preparationMilliseconds);
      expect(signal.aborted).toBe(true);
      await assertFailure(await app.request(path, post()), 503, 'WR_PDF_UNAVAILABLE');
      let drained = false;
      const drain = maintenance.begin('fixture-drain', 1_000).then(() => { drained = true; });
      await assertFailure(await app.request(path, post()), 503, 'WR_PDF_UNAVAILABLE');
      expect(drained).toBe(false);
      expect(render).toHaveBeenCalledTimes(1);
      settle();
      await assertFailure(await first, 500, 'WR_PDF_FAILED');
      await drain;
      maintenance.end('fixture-drain');
      expect(events).toContainEqual(expect.objectContaining({ errorCode: 'WR_PDF_TIME_LIMIT', stage: 'render' }));
      expect((await app.request(path, post())).status).toBe(200);
    } finally {
      settle();
      await first;
    }
  });

  it('cancels a stalled request body at the deadline and releases the maintenance lease without rendering', async () => {
    const maintenance = new ProfileMaintenanceState();
    const render = vi.fn<WorkReportPdfRenderer>(async () => templatePdf);
    const app = await compose({ profileMaintenanceState: maintenance, workReportPdf: { ...synthetic, createRenderer: () => render } });
    let cancelBody!: () => void;
    const bodyCancelled = new Promise<void>(resolve => { cancelBody = resolve; });
    const body = new ReadableStream<Uint8Array>({ cancel: cancelBody });
    const init = { ...post(), body, duplex: 'half' };
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const pending = app.request(path, init);
    await vi.advanceTimersByTimeAsync(0);
    let drained = false;
    const drain = maintenance.begin('fixture-drain', workReportPdfLimits.preparationMilliseconds + 1000)
      .then(() => { drained = true; });
    expect(drained).toBe(false);
    await vi.advanceTimersByTimeAsync(workReportPdfLimits.preparationMilliseconds);
    await bodyCancelled;
    await assertFailure(await pending, 500, 'WR_PDF_FAILED');
    await drain;
    maintenance.end('fixture-drain');
    expect(render).not.toHaveBeenCalled();
  });

  it('distinguishes renderer errors internally and never returns raw errors or incomplete/oversized bytes', async () => {
    const privateMarker = 'PRIVATE_FIXTURE_RENDERER_FAILURE';
    const render = vi.fn<WorkReportPdfRenderer>()
      .mockRejectedValueOnce(new WorkReportPdfRenderError('unsupportedGlyph'))
      .mockResolvedValueOnce(Buffer.alloc(workReportPdfLimits.pdfBytes + 1))
      .mockRejectedValueOnce(new Error(privateMarker))
      .mockResolvedValueOnce(Buffer.from('%PDF-1.7\n' + privateMarker));
    const app = await compose({ workReportPdf: { ...synthetic, createRenderer: () => render } });
    for (const errorCode of ['WR_PDF_UNSUPPORTED_GLYPH', 'WR_PDF_BYTE_LIMIT', 'WR_PDF_RENDER_FAILED', 'WR_PDF_RENDER_FAILED']) {
      const body = await assertFailure(await app.request(path, post()), 500, 'WR_PDF_FAILED');
      expect(body).not.toContain(privateMarker);
      expect(events.at(-1)).toMatchObject({ eventName: 'http.requestFailed', operationId: 'workReport.pdf', errorCode,
        stage: 'render', sideEffectState: 'none' });
    }
    expect(JSON.stringify(events)).not.toContain(privateMarker);
  });

  it('projects the safe renderer failure through the real operational logger and support bundle', async () => {
    const privateMarker = 'PRIVATE_FIXTURE_RENDERER_FAILURE';
    const app = await compose({
      operationalLogsRoot: join(root, 'diagnostic-logs'),
      workReportPdf: { ...synthetic, createRenderer: () => async () => { throw new Error(privateMarker); } },
    });
    const failure = await app.request(path, post());
    const correlationId = failure.headers.get('x-eky-correlation-id');
    await assertFailure(failure, 500, 'WR_PDF_FAILED');
    const support = await app.request('/diagnostics/support-bundle-data', { headers });
    expect(support.status).toBe(200);
    const data = await support.text();
    expect(JSON.parse(data)).toMatchObject({ diagnosticEvents: expect.arrayContaining([expect.objectContaining({
      correlationId, eventName: 'http.requestFailed', operationId: 'workReport.pdf', stage: 'render',
      errorCode: 'WR_PDF_RENDER_FAILED', sideEffectState: 'none',
    })]) });
    for (const privateValue of [privateMarker, report.reportId, root, sessionSecret]) expect(data).not.toContain(privateValue);
  });
});
