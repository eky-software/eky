import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ActorContext } from '@eky/auth';
import Database from 'better-sqlite3';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkReportsComposition } from '../../../composition/workReportsComposition.js';
import { createRuntimeTrustMiddleware, type BackendEnvironment } from '../../../http/runtimeTrust.js';
import { ProfileMaintenanceState } from '../../../runtime/profileMaintenance/profileMaintenanceState.js';
import { createWorkReportReceiptRetentionClock, createWorkReportReceiptRetentionSchedule } from '../../../runtime/workReportReceiptRetentionSchedule.js';
import { workReportMutationKey } from '../application/workReportMutationAdmission.js';
import {
  createWorkReportRetiredReceipts, workReportReceiptRetentionMilliseconds,
  type RunWorkReportReceiptRetentionBatch, type WorkReportReceiptKey,
} from '../application/workReportReceiptRetention.js';
import { readSaveRequest } from '../application/workReportSave.js';
import { SqliteWorkReportMutations } from './sqliteWorkReportMutations.js';
import { SqliteWorkReportOriginals } from './sqliteWorkReportOriginals.js';
import { createSqliteWorkReportReceiptElapsedClock } from './sqliteWorkReportReceiptElapsedClock.js';
import {
  SqliteWorkReportReceiptRetention, type WorkReportReceiptRetentionInput,
} from './sqliteWorkReportReceiptRetention.js';

const migration = readFileSync(new URL('../../../database/migrations/040_create_work_reports.sql', import.meta.url), 'utf8');
const clockMigration = readFileSync(new URL('../../../database/migrations/041_work_report_receipt_retention_clock.sql', import.meta.url), 'utf8');
const companyId = 'synthetic-company';
const anotherCompanyId = 'synthetic-other-company';
const actorId = 'local-owner';
const installationId = 'a'.repeat(32);
const otherActorId = 'synthetic-other-actor';
const now = new Date('2026-11-25T09:00:00.000Z');
const cutoff = '2026-11-18T09:00:00.000Z';
const older = '2026-11-18T08:59:59.999Z';
const younger = '2026-11-18T09:00:00.001Z';
const future = '2026-11-25T09:00:00.001Z';
const id = (suffix: number) => '00000000-0000-4000-8000-' + String(suffix).padStart(12, '0');
const reportId = id(1);

describe('WR-02 SQLite receipt retention', () => {
  let db: Database.Database;
  let directory: string;
  let retention: SqliteWorkReportReceiptRetention;

  function setCompany(company: string) {
    db.prepare('UPDATE local_runtime_identity SET company_id = ?').run(company);
  }

  function importReport(company: string, selectedReportId = reportId) {
    const originals = new SqliteWorkReportOriginals(db, () => new Date(older));
    originals.receive({
      actor: { companyId: company, actorId },
      source: { environmentId: 'synthetic', cloudCompanyId: 'fixture-cloud' },
      writeScope: originals.writeScope,
      item: {
        report: { schemaVersion: 1, reportId: selectedReportId, title: 'Fixture', site: { name: 'Unit A' },
          entries: [], officeMessage: 'Fixture message' },
        submittedByUid: 'fixture-worker',
        cloudReceivedAt: '2026-11-18T08:00:00.000000Z',
      },
      assertCurrent() {},
    });
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'eky-work-report-retention-'));
    db = new Database(join(directory, 'fixture.sqlite'));
    db.pragma('foreign_keys = ON');
    db.exec(`
      CREATE TABLE local_runtime_identity (
        singleton_key TEXT PRIMARY KEY, actor_id TEXT NOT NULL, company_id TEXT NOT NULL, installation_id TEXT NOT NULL
      );
    `);
    db.prepare('INSERT INTO local_runtime_identity VALUES (?, ?, ?, ?)').run('local-runtime', actorId, companyId, installationId);
    db.exec(migration);
    db.exec(clockMigration);
    importReport(companyId);
    retention = new SqliteWorkReportReceiptRetention(db, { now: () => now });
  });

  afterEach(() => {
    if (db.open) db.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function addReceipt(mutation: number, options: {
    at?: string; company?: string; report?: string; actor?: string; guard?: number;
  } = {}) {
    db.prepare(`
      INSERT INTO work_report_mutation_receipts
        (company_id, report_id, mutation_id, section, actor_id, comparison_version, request_sha256, outcome,
         committed_at, retention_not_before_ms)
      VALUES (?, ?, ?, 'officeNotes', ?, 1, ?, 'unchanged', ?, ?)
    `).run(options.company ?? companyId, options.report ?? reportId, id(mutation), options.actor ?? actorId,
      'a'.repeat(64), options.at ?? older, options.guard ?? null);
  }

  const prune = (options: Partial<WorkReportReceiptRetentionInput> = {}) => retention.pruneBatch({
    companyId, isCurrent: () => true, isProtected: () => false, reserveRetired: () => true, ...options,
  });
  const receiptIds = (company = companyId) => db.prepare<[string], string>(`
    SELECT mutation_id FROM work_report_mutation_receipts WHERE company_id = ? ORDER BY mutation_id
  `).pluck().all(company);

  it('prunes at seven full UTC days, only in the admitted company and only in the receipt table', () => {
    setCompany(anotherCompanyId);
    importReport(anotherCompanyId);
    addReceipt(40, { company: anotherCompanyId });
    setCompany(companyId);
    addReceipt(41);
    addReceipt(42, { at: cutoff });
    addReceipt(43, { at: younger });
    const businessTables = [
      'work_reports', 'work_report_working_copies', 'work_report_working_entries',
      'work_report_working_materials', 'work_report_office_notes', 'work_report_local_state',
      'work_report_audit_events',
    ];
    const readBusinessRows = () => businessTables.map(table => db.prepare('SELECT * FROM ' + table).all());
    const before = readBusinessRows();

    expect(prune()).toEqual({ status: 'pruned', deleted: 2 });
    expect(receiptIds()).toEqual([id(43)]);
    expect(receiptIds(anotherCompanyId)).toEqual([id(40)]);
    expect(readBusinessRows()).toEqual(before);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('keeps only explicitly protected operation keys, without confusing the same mutation ID on another report', () => {
    const otherReport = id(2);
    importReport(companyId, otherReport);
    addReceipt(40, { actor: otherActorId });
    addReceipt(40, { report: otherReport, actor: otherActorId });
    const isProtected = vi.fn(key => key.reportId === reportId && key.mutationId === id(40) && key.actorId === otherActorId);
    expect(prune({ isProtected })).toEqual({ status: 'pruned', deleted: 1 });
    expect(isProtected.mock.calls).toEqual([
      [{ reportId, mutationId: id(40), actorId: otherActorId }],
      [{ reportId: otherReport, mutationId: id(40), actorId: otherActorId }],
    ]);
    expect(db.prepare('SELECT report_id FROM work_report_mutation_receipts').pluck().all()).toEqual([reportId]);
  });

  it('bounds each batch to 500 candidates and advances past a completely protected batch', () => {
    db.transaction(() => {
      for (let i = 1; i <= 501; ++i) addReceipt(i);
    })();
    const isProtected = vi.fn(key => key.mutationId !== id(501));
    const first = prune({ isProtected });
    expect(first).toEqual({
      status: 'pruned', deleted: 0, next: { guarded: false, committedAt: older, reportId, mutationId: id(500) },
    });
    expect(isProtected).toHaveBeenCalledTimes(500);
    if (first.status !== 'pruned' || first.next === undefined) throw new Error('missing retention cursor');
    expect(prune({ isProtected, after: first.next })).toEqual({ status: 'pruned', deleted: 1 });
    expect(receiptIds()).toHaveLength(500);
    expect(prune()).toEqual({ status: 'pruned', deleted: 500, next: first.next });
    expect(receiptIds()).toEqual([]);
    expect(db.inTransaction).toBe(false);
  });

  it('reserves every key before the first delete and leaves reservations in place on rollback', () => {
    addReceipt(40);
    addReceipt(41);
    const scope = (key: WorkReportReceiptKey) =>
      workReportMutationKey(companyId, key.actorId, key.reportId, key.mutationId);
    const retired = createWorkReportRetiredReceipts(2);
    const reserveRetired = (keys: readonly WorkReportReceiptKey[]) => retired.reserve(keys.map(scope));
    const first = workReportMutationKey(companyId, actorId, reportId, id(40));
    const second = workReportMutationKey(companyId, actorId, reportId, id(41));
    const observed = vi.fn(() => retired.isRetired(first) && retired.isRetired(second) ? 1 : 0);
    db.function('observed_fixture_retirement', observed);
    db.exec(`
      CREATE TRIGGER reject_cleanup BEFORE DELETE ON work_report_mutation_receipts
      WHEN observed_fixture_retirement()
      BEGIN SELECT RAISE(ABORT, 'guard was present before delete'); END;
    `);
    expect(() => prune({ reserveRetired })).toThrow(expect.objectContaining({ reason: 'failed' }));
    expect(observed).toHaveBeenCalledOnce();
    expect(retired.isRetired(first)).toBe(true);
    expect(retired.isRetired(second)).toBe(true);
    expect(receiptIds()).toEqual([id(40), id(41)]);
  });

  it('does not delete any candidate when the whole batch cannot be reserved', () => {
    addReceipt(40);
    addReceipt(41);
    const scope = (key: WorkReportReceiptKey) =>
      workReportMutationKey(companyId, key.actorId, key.reportId, key.mutationId);
    const retired = createWorkReportRetiredReceipts(2);
    expect(retired.reserve(['earlier-deleted-receipt'])).toBe(true);
    const reserveRetired = (keys: readonly WorkReportReceiptKey[]) => retired.reserve(keys.map(scope));
    expect(prune({ reserveRetired })).toEqual({ status: 'guardExhausted', deleted: 0 });
    expect(retired.isRetired('earlier-deleted-receipt')).toBe(true);
    expect(retired.isRetired(workReportMutationKey(companyId, actorId, reportId, id(40)))).toBe(false);
    expect(retired.reserve(['a-single-key-that-would-fit'])).toBe(false);
    expect(receiptIds()).toEqual([id(40), id(41)]);
  });

  it.each(['read', 'reserve'] as const)('leaves every receipt intact when the protection %s fails', where => {
    addReceipt(40);
    addReceipt(41);
    const retained = createWorkReportRetiredReceipts();
    const protectedEarlier = workReportMutationKey(companyId, actorId, reportId, id(39));
    expect(retained.reserve([protectedEarlier])).toBe(true);
    const fail = () => { throw new Error('synthetic protection failure'); };
    const result = prune(where === 'read' ? { isProtected: fail } : { reserveRetired: fail });
    expect(result).toEqual({ status: 'guardUnavailable', deleted: 0 });
    expect(retained.isRetired(protectedEarlier)).toBe(true);
    expect(receiptIds()).toEqual([id(40), id(41)]);
    expect(db.inTransaction).toBe(false);
  });

  it('rechecks the active company between committed batches', () => {
    db.transaction(() => {
      for (let i = 1; i <= 501; ++i) addReceipt(i);
    })();
    const first = prune();
    if (first.status !== 'pruned' || first.next === undefined) throw new Error('missing retention cursor');
    const after = first.next;
    setCompany(anotherCompanyId);
    expect(() => prune({ after })).toThrow(expect.objectContaining({ reason: 'unavailable' }));
    expect(receiptIds()).toEqual([id(501)]);
  });

  it('releases the profile lease between batches and rechecks restore, confirmation and live identity', async () => {
    db.transaction(() => {
      for (let i = 1; i <= 501; ++i) addReceipt(i, { at: '2001-01-01T00:00:00.000Z' });
    })();
    const maintenance = new ProfileMaintenanceState();
    let confirmedCompany: string | undefined;
    let runBatch: RunWorkReportReceiptRetentionBatch | undefined;
    createWorkReportsComposition(db, () => confirmedCompany === undefined ? undefined :
      { companyId: confirmedCompany, databaseFilePath: db.name }, {
      maintenance,
      identity: { companyId, actorId, installationId },
      register(batch) { runBatch = batch; },
    });
    if (runBatch === undefined) throw new Error('missing retention batch');
    const unavailable = { status: 'unavailable', deleted: 0 };
    const isCurrent = () => true;
    expect(runBatch({ isCurrent })).toEqual(unavailable);
    expect(receiptIds()).toHaveLength(501);

    confirmedCompany = companyId;
    const first = runBatch({ isCurrent });
    if (first.status !== 'pruned' || first.next === undefined) throw new Error('missing retention cursor');
    expect(first.deleted).toBe(500);
    const after = first.next;
    await maintenance.beginRestore('fixture-restore', 100, 1000);
    try {
      expect(runBatch({ isCurrent, after })).toEqual(unavailable);
    } finally {
      maintenance.endRestore('fixture-restore');
    }
    confirmedCompany = anotherCompanyId;
    expect(runBatch({ isCurrent, after })).toEqual(unavailable);
    confirmedCompany = companyId;
    setCompany(anotherCompanyId);
    expect(runBatch({ isCurrent, after })).toEqual(unavailable);
    expect(receiptIds()).toEqual([id(501)]);
    db.close();
    expect(runBatch({ isCurrent, after })).toEqual(unavailable);
  });

  it('does not resume a previous sweep after a completed profile transition from A to B and back to A', async () => {
    const expired = '2001-01-01T00:00:00.000Z';
    setCompany(anotherCompanyId);
    importReport(anotherCompanyId);
    addReceipt(502, { company: anotherCompanyId, at: expired });
    setCompany(companyId);
    db.transaction(() => {
      for (let i = 1; i <= 501; ++i) addReceipt(i, { at: expired });
    })();

    const maintenance = new ProfileMaintenanceState();
    let confirmedCompany = companyId;
    let runBatch: RunWorkReportReceiptRetentionBatch | undefined;
    createWorkReportsComposition(db, () => ({ companyId: confirmedCompany, databaseFilePath: db.name }), {
      maintenance, identity: { companyId, actorId, installationId },
      register(batch) { runBatch = batch; },
    });
    if (runBatch === undefined) throw new Error('missing retention batch');
    const isCurrent = () => true;
    const first = runBatch({ isCurrent });
    if (first.status !== 'pruned' || first.next === undefined) throw new Error('missing retention cursor');
    expect(first.deleted).toBe(500);

    // Do not run a batch or sample confirmation while the workspace is B.
    await maintenance.beginRestore('fixture-restore', 100, 1_000);
    confirmedCompany = anotherCompanyId;
    setCompany(anotherCompanyId);
    expect(receiptIds(anotherCompanyId)).toEqual([id(502)]);
    confirmedCompany = companyId;
    setCompany(companyId);
    maintenance.endRestore('fixture-restore');
    expect(maintenance.getStatus()).toBe('normal');

    expect(runBatch({ isCurrent, after: first.next })).toEqual({ status: 'unavailable', deleted: 0 });
    expect(receiptIds()).toEqual([id(501)]);
    expect(receiptIds(anotherCompanyId)).toEqual([id(502)]);
    expect(runBatch({ isCurrent })).toEqual({ status: 'pruned', deleted: 1 });
    expect(receiptIds()).toEqual([]);
    expect(receiptIds(anotherCompanyId)).toEqual([id(502)]);
  });

  it('defers the whole workspace batch when it sees an unguarded future committed timestamp', () => {
    addReceipt(40);
    addReceipt(41, { at: future });
    const isProtected = vi.fn(() => false);
    expect(prune({ isProtected })).toEqual({ status: 'clockUncertain', deleted: 0 });
    expect(receiptIds()).toEqual([id(40), id(41)]);
    expect(isProtected).not.toHaveBeenCalled();
    expect(db.inTransaction).toBe(false);
    retention = new SqliteWorkReportReceiptRetention(db, { now: () => new Date(future) });
    expect(prune()).toEqual({ status: 'pruned', deleted: 1 });
    expect(receiptIds()).toEqual([id(41)]);
  });

  it('isolates a guarded future stamp without using it to date any receipt', () => {
    const day = 86_400_000;
    let wall = now.getTime();
    let elapsed = 0;
    const clock = createWorkReportReceiptRetentionClock(() => wall, () => elapsed);
    const proof = createSqliteWorkReportReceiptElapsedClock(db, () => elapsed);
    const writer = new SqliteWorkReportMutations(db, { receiptClock: {
      recordCommitTime: clock.recordCommitTime, elapsed: proof,
    } });
    addReceipt(40);
    wall += 8 * day;
    expect(writer.save({
      actor: { companyId, actorId, authenticationMode: 'local', permissions: ['manageWorkReports'] },
      reportId, request: readSaveRequest('officeNotes', { mutationId: id(41), expectedRevision: null, officeNotes: '' }),
      allowNewWrite: true, assertCurrent() {},
    })).toMatchObject({ outcome: 'unchanged' });
    const guarded = db.prepare('SELECT committed_at, retention_not_before_ms FROM work_report_mutation_receipts WHERE mutation_id = ?');
    const stamp = new Date(wall).toISOString();
    expect(guarded.get(id(41))).toEqual({ committed_at: stamp, retention_not_before_ms: workReportReceiptRetentionMilliseconds });
    wall = now.getTime() + 1;
    elapsed += 1;
    retention = new SqliteWorkReportReceiptRetention(db, { now: clock.nowForRetention, observeElapsed: proof.observe });
    expect(prune()).toEqual({ status: 'pruned', deleted: 1 });
    expect(receiptIds()).toEqual([id(41)]);

    // A known guarded stamp is not permission to proceed when the elapsed clock fails.
    addReceipt(42);
    elapsed = NaN;
    expect(prune()).toEqual({ status: 'clockUncertain', deleted: 0 });
    expect(receiptIds()).toEqual([id(41), id(42)]);
  });

  it('shares the bounded batch and resumes the guarded lane after time becomes provable', async () => {
    const day = 86_400_000;
    let elapsed = 0;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    db.transaction(() => {
      for (let i = 1; i <= 2_000; ++i) addReceipt(i, { guard: workReportReceiptRetentionMilliseconds });
      addReceipt(2_001, { at: cutoff });
      addReceipt(2_002, { at: cutoff });
    })();
    const reserveRetired = vi.fn(() => true);
    const batch = vi.fn<RunWorkReportReceiptRetentionBatch>(({ isCurrent, after }) => prune({
      isCurrent,
      isProtected: key => key.mutationId === id(2_002),
      reserveRetired,
      ...(after === undefined ? {} : { after }),
    }));
    const schedule = createWorkReportReceiptRetentionSchedule({
      runBatch: batch, elapsed: () => elapsed, observeDeferred: vi.fn(),
    });
    const prepared = vi.spyOn(db, 'prepare');
    try {
      schedule.start();
      await vi.advanceTimersByTimeAsync(10);
      expect(batch).toHaveBeenCalledTimes(4);
      expect(receiptIds()).toHaveLength(2_001);
      expect(receiptIds()).not.toContain(id(2_001));
      expect(reserveRetired).toHaveBeenCalledExactlyOnceWith([{ reportId, mutationId: id(2_001), actorId }]);
      const candidateSql = prepared.mock.calls.map(([sql]) => sql)
        .filter(sql => sql.includes('ORDER BY receipt.committed_at, receipt.report_id, receipt.mutation_id LIMIT ?'));
      for (const [index, limit] of [['unprotected', 500], ['protected', 498]] as const) {
        const sql = candidateSql.shift();
        if (sql === undefined) throw new Error('missing candidate query');
        const plan = db.prepare<[string, string, number], { detail: string }>('EXPLAIN QUERY PLAN ' + sql)
          .all(companyId, cutoff, limit);
        expect(plan).toEqual([expect.objectContaining({
          detail: expect.stringContaining('work_report_receipts_' + index + '_utc'),
        })]);
      }
      expect(batch.mock.results[3]?.value).toMatchObject({ next: { guarded: true, mutationId: id(1_998) } });

      elapsed = workReportReceiptRetentionMilliseconds;
      db.prepare('UPDATE work_report_receipt_elapsed_clock SET observed_ms = ?').run(elapsed);
      await vi.advanceTimersByTimeAsync(day);
      expect(batch).toHaveBeenCalledTimes(5);
      expect(batch.mock.calls[4]?.[0].after).toMatchObject({ guarded: true, mutationId: id(1_998) });
      expect(receiptIds()).toEqual([...Array.from({ length: 1_998 }, (_, i) => id(i + 1)), id(2_002)]);

      elapsed += day;
      await vi.advanceTimersByTimeAsync(day + 10);
      expect(batch.mock.calls[5]?.[0].after).toBeUndefined();
      expect(receiptIds()).toEqual([id(2_002)]);
    } finally {
      try { await schedule.close(); } finally {
        prepared.mockRestore();
        vi.useRealTimers();
      }
    }
  });

  it('keeps the 23h59m backdated no-op receipt through daily retention and removes a genuinely expired receipt', async () => {
    const day = 24 * 60 * 60 * 1000;
    const minute = 60_000;
    let wall = now.getTime();
    let elapsed = 0;
    const identity = { actorId, companyId, installationId };
    const actor: ActorContext = {
      actorId, companyId, authenticationMode: 'local', permissions: ['viewWorkReports', 'manageWorkReports'],
    };
    const body = (mutation: number) => ({
      mutationId: id(mutation), expectedRevision: null, officeNotes: '',
    });
    const historicalWriter = new SqliteWorkReportMutations(db, { now: () => new Date(wall - 6.5 * day) });
    historicalWriter.save({
      actor, reportId, request: readSaveRequest('officeNotes', body(40)), allowNewWrite: true, assertCurrent() {},
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const wallClock = vi.spyOn(Date, 'now').mockImplementation(() => wall);
    const elapsedClock = vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
    let closeSchedule: (() => Promise<void>) | undefined;
    const advance = async (milliseconds: number) => {
      elapsed += milliseconds;
      wall += milliseconds;
      await vi.advanceTimersByTimeAsync(milliseconds);
    };
    try {
      const app = new Hono<BackendEnvironment>();
      const sessionSecret = 's'.repeat(43);
      const session = { 'x-eky-local-session': sessionSecret };
      app.use('*', createRuntimeTrustMiddleware({ mode: 'localSession', sessionSecret }, identity));
      let runBatch: RunWorkReportReceiptRetentionBatch | undefined;
      app.route('/', createWorkReportsComposition(db, () => ({ companyId, databaseFilePath: db.name }), {
        identity,
        maintenance: new ProfileMaintenanceState(),
        register(batch) { runBatch = batch; },
      }));
      if (runBatch === undefined) throw new Error('missing retention batch');
      const run = vi.fn(runBatch);
      const observeDeferred = vi.fn();
      const schedule = createWorkReportReceiptRetentionSchedule({ runBatch: run, observeDeferred });
      closeSchedule = schedule.close;
      schedule.start();
      await advance(0);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveLastReturnedWith({ status: 'pruned', deleted: 0 });
      expect(receiptIds()).toEqual([id(40)]);
      await advance(day - minute);

      const reportRoute = '/work-reports/' + reportId;
      const save = () => app.request(reportRoute + '/office-notes', {
        method: 'PUT', headers: { ...session, 'content-type': 'application/json' }, body: JSON.stringify(body(41)),
      });
      const readResult = (mutation: number) =>
        app.request(reportRoute + '/save-results/' + id(mutation), { headers: session });
      wall -= 8 * day;
      const actualWriteTime = new Date(wall).toISOString();
      const response = await save();
      expect(response.status).toBe(200);
      const recent: unknown = await response.json();
      expect(recent).toEqual({ reportId, mutationId: id(41), section: 'officeNotes', outcome: 'unchanged', revision: null });
      const stored = db.prepare<[string], Record<string, unknown>>(
        'SELECT * FROM work_report_mutation_receipts WHERE mutation_id = ?',
      );
      const before = stored.get(id(41));
      expect(before).toMatchObject({ committed_at: actualWriteTime });
      await advance(minute - 1);
      expect(run).toHaveBeenCalledTimes(1);
      expect(receiptIds()).toEqual([id(40), id(41)]);

      wall = now.getTime() + elapsed;
      await advance(1);
      expect(run).toHaveBeenCalledTimes(2);
      expect(run).toHaveLastReturnedWith({ status: 'pruned', deleted: 1 });
      expect(observeDeferred).not.toHaveBeenCalled();
      expect(receiptIds()).toEqual([id(41)]);
      expect(stored.get(id(41))).toEqual(before);
      expect(await (await readResult(40)).json()).toMatchObject({ status: 'unknown' });
      const result = await readResult(41);
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({ reportId, mutationId: id(41), status: 'committed', receipt: recent });
      const replay = await save();
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(recent);
      expect(stored.get(id(41))).toEqual(before);
      expect(receiptIds()).toEqual([id(41)]);
    } finally {
      try { await closeSchedule?.(); } finally {
        elapsedClock.mockRestore();
        wallClock.mockRestore();
        vi.useRealTimers();
      }
    }
  });

  it('preserves the displaced receipt across cold starts until both clocks prove its age', async () => {
    const day = 86_400_000;
    const minute = 60_000;
    const identity = { actorId, companyId, installationId };
    const reportRoute = '/work-reports/' + reportId;
    let wall = now.getTime();
    let elapsed = 0;
    const wallClock = vi.spyOn(Date, 'now').mockImplementation(() => wall);
    const elapsedClock = vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
    function runtime(sessionSecret: string) {
      const app = new Hono<BackendEnvironment>();
      const headers = { 'x-eky-local-session': sessionSecret };
      app.use('*', createRuntimeTrustMiddleware({ mode: 'localSession', sessionSecret }, identity));
      let run: RunWorkReportReceiptRetentionBatch | undefined;
      const connection = db;
      app.route('/', createWorkReportsComposition(connection, () => ({ companyId, databaseFilePath: connection.name }), {
        identity, maintenance: new ProfileMaintenanceState(),
        register(batch) { run = batch; },
      }));
      return {
        prune: () => run!({ isCurrent: () => true }),
        save: (mutation: number, session = headers, officeNotes = '') => app.request(reportRoute + '/office-notes', {
          method: 'PUT', headers: { ...session, 'content-type': 'application/json' },
          body: JSON.stringify({ mutationId: id(mutation), expectedRevision: null, officeNotes }),
        }),
        read: (mutation: number, session = headers) =>
          app.request(reportRoute + '/save-results/' + id(mutation), { headers: session }),
        headers,
      };
    }
    const openCold = () => {
      db.close();
      elapsed = 0;
      db = new Database(join(directory, 'fixture.sqlite'));
      db.pragma('foreign_keys = ON');
    };
    const stored = (mutation: number) => db.prepare<[string], Record<string, unknown>>(
      'SELECT * FROM work_report_mutation_receipts WHERE mutation_id = ?',
    ).get(id(mutation));
    const watermark = () => db.prepare('SELECT observed_ms FROM work_report_receipt_elapsed_clock').pluck().get();

    try {
      addReceipt(40, { at: younger });
      const first = runtime('s'.repeat(43));
      expect(first.prune()).toEqual({ status: 'pruned', deleted: 0 });
      elapsed = day - minute;
      wall += elapsed - 8 * day;
      const originalTime = new Date(wall).toISOString();
      const saved = await first.save(41);
      expect(saved.status).toBe(200);
      const receipt: unknown = await saved.json();
      const original = stored(41);
      expect(original).toMatchObject({ committed_at: originalTime, retention_not_before_ms: elapsed + 7 * day });
      expect(watermark()).toBe(elapsed);

      db.exec(`CREATE TEMP TRIGGER reject_synthetic_receipt BEFORE INSERT ON work_report_mutation_receipts
        BEGIN SELECT RAISE(ABORT, 'synthetic'); END;`);
      const lastWatermark = elapsed;
      elapsed += 1;
      wall += 1;
      expect((await first.save(42, first.headers, 'synthetic edit')).status).toBe(500);
      expect(watermark()).toBe(lastWatermark);
      expect(stored(42)).toBeUndefined();
      expect(db.prepare('SELECT count(*) FROM work_report_office_notes').pluck().get()).toBe(0);
      expect(db.prepare('SELECT count(*) FROM work_report_audit_events').pluck().get()).toBe(1);

      wall = now.getTime() + day; // The save really happened just one minute ago.
      openCold();
      const second = runtime('t'.repeat(43));
      expect(second.prune()).toEqual({ status: 'pruned', deleted: 1 });
      expect(await (await second.read(40)).json()).toMatchObject({ status: 'unknown' });
      expect(await (await second.read(41)).json()).toEqual({
        reportId, mutationId: id(41), status: 'committed', receipt,
      });
      expect((await second.read(41, first.headers)).status).toBe(401);
      expect((await second.save(42, first.headers)).status).toBe(401);
      const changes = () => db.prepare('SELECT total_changes()').pluck().get();
      const beforeReplay = changes();
      const replay = await second.save(41);
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(receipt);
      expect(changes()).toBe(beforeReplay);
      expect(stored(41)).toEqual(original);

      elapsed = 6 * day;
      wall += elapsed;
      expect(second.prune()).toEqual({ status: 'pruned', deleted: 0 });
      expect(watermark()).toBe(lastWatermark + 6 * day);
      openCold();
      wall += 30 * day; // A far-future cold wall clock cannot prove the missing day.
      const third = runtime('u'.repeat(43));
      expect(third.prune()).toEqual({ status: 'pruned', deleted: 0 });
      elapsed = day - 1;
      wall += elapsed;
      expect(third.prune()).toEqual({ status: 'pruned', deleted: 0 });
      expect(stored(41)).toEqual(original);
      ++elapsed;
      ++wall;
      expect(third.prune()).toEqual({ status: 'pruned', deleted: 1 });
      expect(await (await third.read(41)).json()).toMatchObject({ status: 'unknown' });
      expect(stored(41)).toBeUndefined();
      expect(stored(42)).toBeUndefined();
    } finally {
      elapsedClock.mockRestore();
      wallClock.mockRestore();
    }
  });

  it('rolls back when the clock steps backwards during deletion', () => {
    addReceipt(40, { at: cutoff });
    const clock = vi.fn(() => new Date(now.getTime() - 1)).mockReturnValueOnce(now);
    retention = new SqliteWorkReportReceiptRetention(db, { now: clock });
    expect(prune()).toEqual({ status: 'clockUncertain', deleted: 0 });
    expect(receiptIds()).toEqual([id(40)]);
    expect(db.inTransaction).toBe(false);
  });

  it('requires a current explicit maintenance grant, the persisted company, and ownership of the transaction', () => {
    addReceipt(40);
    expect(() => prune({ isCurrent: () => false })).toThrow(expect.objectContaining({ reason: 'unavailable' }));
    expect(() => prune({ companyId: anotherCompanyId })).toThrow(expect.objectContaining({ reason: 'unavailable' }));
    db.exec('BEGIN');
    try {
      expect(() => prune()).toThrow(expect.objectContaining({ reason: 'unavailable' }));
      expect(db.inTransaction).toBe(true);
    } finally {
      db.exec('ROLLBACK');
    }
    expect(receiptIds()).toEqual([id(40)]);
  });

  it('rechecks admission just before deletes and again before commit', () => {
    addReceipt(40);
    expect(() => prune({
      isCurrent: vi.fn(() => false).mockReturnValueOnce(true),
    })).toThrow(expect.objectContaining({ reason: 'unavailable' }));
    let current = true;
    db.function('revoke_fixture_authority', () => { current = false; });
    db.exec(`
      CREATE TRIGGER revoke_cleanup AFTER DELETE ON work_report_mutation_receipts
      BEGIN SELECT revoke_fixture_authority(); END;
    `);
    expect(() => prune({ isCurrent: () => current })).toThrow(expect.objectContaining({ reason: 'unavailable' }));
    expect(current).toBe(false);
    expect(receiptIds()).toEqual([id(40)]);
    expect(db.inTransaction).toBe(false);
  });

  it('rolls back earlier deletions if a later deletion fails and surfaces only a closed error', () => {
    addReceipt(40);
    addReceipt(41);
    db.exec(`
      CREATE TRIGGER reject_cleanup BEFORE DELETE ON work_report_mutation_receipts
      WHEN OLD.mutation_id = '${id(41)}'
      BEGIN SELECT RAISE(ABORT, 'private fixture SQL detail'); END;
    `);
    expect(() => prune()).toThrow(expect.objectContaining({ reason: 'failed', message: 'workReportReceiptRetention:failed' }));
    expect(receiptIds()).toEqual([id(40), id(41)]);
    expect(db.inTransaction).toBe(false);
  });
});
