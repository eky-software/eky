import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ActorContext } from '@eky/auth';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readWorkReportOriginal } from '../application/readWorkReportOriginal.js';
import {
  receiveWorkReportPage,
  WorkReportReceptionError,
  type ReceiveWorkReportPageDependencies,
} from '../application/receiveWorkReportPage.js';
import { SqliteWorkReportOriginals } from './sqliteWorkReportOriginals.js';
import { parseBoundedWorkReportJson } from './workReportJson.js';

const bathroom = loadReport('bathroom.json');
const message = loadReport('message.json');
const source = { environmentId: 'synthetic', cloudCompanyId: 'office-test' };
const actor: ActorContext = {
  authenticationMode: 'local', actorId: 'office-fixture', companyId: 'local-company-A', permissions: [],
};
const encoder = new TextEncoder();
const now = new Date('2026-11-25T10:00:00.000Z');

function loadReport(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(`../../../../../work-report-relay/test/fixtures/${name}`, import.meta.url), 'utf8'));
}

function envelope(reports: readonly unknown[] = [bathroom, message]) {
  return {
    responseVersion: 1,
    source,
    items: reports.map((report, index) => ({
      report,
      receipt: { submittedByUid: 'synthetic-worker', cloudReceivedAt: `2026-11-25T09:00:00.00000${index}Z` },
    })),
    nextCursor: null,
  };
}

function initializeFixture(database: Database.Database) {
  // This fixture exercises the adapter without modifying the shared migration prefix.
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE local_runtime_identity (
      singleton_key TEXT PRIMARY KEY, actor_id TEXT NOT NULL, company_id TEXT NOT NULL
    );
    CREATE TABLE work_reports (
      company_id TEXT NOT NULL, report_id TEXT NOT NULL, report_schema_version INTEGER NOT NULL,
      original_json TEXT NOT NULL, source_environment_id TEXT NOT NULL, source_cloud_company_id TEXT NOT NULL,
      submitted_by_uid TEXT NOT NULL, cloud_received_at TEXT NOT NULL, local_imported_at TEXT NOT NULL,
      original_title TEXT NOT NULL, original_site_name TEXT, original_site_address TEXT,
      original_site_organization_name TEXT, PRIMARY KEY (company_id, report_id)
    );
    CREATE TABLE work_report_local_state (
      company_id TEXT NOT NULL, report_id TEXT NOT NULL, handling_state TEXT NOT NULL,
      revision TEXT NOT NULL, updated_by_actor_id TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (company_id, report_id),
      FOREIGN KEY (company_id, report_id) REFERENCES work_reports(company_id, report_id)
    );
    CREATE TABLE work_report_audit_events (
      company_id TEXT NOT NULL, event_id TEXT NOT NULL, report_id TEXT NOT NULL,
      action TEXT NOT NULL, actor_id TEXT NOT NULL, occurred_at TEXT NOT NULL, result_revision TEXT NOT NULL,
      PRIMARY KEY (company_id, event_id),
      FOREIGN KEY (company_id, report_id) REFERENCES work_reports(company_id, report_id)
    );
  `);
  database.prepare('INSERT INTO local_runtime_identity VALUES (?, ?, ?)').run('local-runtime', actor.actorId, actor.companyId);
}

describe('local work report reception', () => {
  let directory: string;
  let path: string;
  let database: Database.Database;
  let originals: SqliteWorkReportOriginals;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'eky-work-reports-'));
    path = join(directory, 'work-reports.sqlite');
    database = new Database(path);
    initializeFixture(database);
    originals = new SqliteWorkReportOriginals(database, () => now);
  });

  afterEach(() => {
    if (database.open) database.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function grant(isCurrent = () => true, writer = originals) {
    return { companyId: actor.companyId, source, isCurrent, writeScope: writer.writeScope };
  }

  function receive(
    load: () => unknown = envelope,
    overrides: Partial<ReceiveWorkReportPageDependencies> = {},
    receivedActor = actor,
  ) {
    return receiveWorkReportPage(receivedActor, {
      authorizeReception: () => grant(),
      readPage: async () => encoder.encode(JSON.stringify(load())),
      parseJson: parseBoundedWorkReportJson,
      originals,
      ...overrides,
    });
  }

  function storedReports() {
    return database.prepare<[], { original_json: string; local_imported_at: string; company_id: string }>(
      'SELECT original_json, local_imported_at, company_id FROM work_reports ORDER BY cloud_received_at',
    ).all();
  }

  it('imports both synthetic reports, survives reopen, and never rewrites a replay', async () => {
    expect(await receive()).toEqual({ status: 'acceptedPage', imported: 2, alreadyReceived: 0, nextCursor: null });
    const first = storedReports();
    expect(first.map(row => JSON.parse(row.original_json))).toEqual([bathroom, message]);
    expect(first.map(row => row.company_id)).toEqual([actor.companyId, actor.companyId]);
    expect(first.map(row => row.local_imported_at)).toEqual([now.toISOString(), now.toISOString()]);
    database.prepare("UPDATE work_report_local_state SET handling_state = 'handled'").run();
    const state = database.prepare('SELECT * FROM work_report_local_state').all();
    const audits = database.prepare('SELECT * FROM work_report_audit_events').all();
    expect(audits).toHaveLength(2);
    database.close();
    database = new Database(path);
    originals = new SqliteWorkReportOriginals(database, () => now);
    expect(await receive(() => envelope([Object.fromEntries(Object.entries(bathroom).reverse()), message]))).toEqual({
      status: 'acceptedPage', imported: 0, alreadyReceived: 2, nextCursor: null,
    });
    expect(storedReports()).toEqual(first);
    expect(database.prepare('SELECT * FROM work_report_local_state').all()).toEqual(state);
    expect(database.prepare('SELECT * FROM work_report_audit_events').all()).toEqual(audits);
    [bathroom, message].forEach((report, index) => {
      expect(readWorkReportOriginal(actor, String(report.reportId), originals, () => grant())).toEqual({
        status: 'read',
        originalWorkReport: {
          report,
          received: {
            cloudReceivedAt: `2026-11-25T09:00:00.00000${index}Z`,
            localImportedAt: now.toISOString(),
          },
        },
      });
    });
  });

  it('stores V1 in the agreed key order regardless of incoming key order at every level', async () => {
    function reverseKeys(value: unknown): unknown {
      if (Array.isArray(value)) return value.map(reverseKeys);
      if (value !== null && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, reverseKeys(child)]));
      }
      return value;
    }
    expect(await receive(() => envelope([reverseKeys(bathroom), reverseKeys(message)]))).toMatchObject({ imported: 2 });
    expect(storedReports().map(row => row.original_json)).toEqual([JSON.stringify(bathroom), JSON.stringify(message)]);
  });

  it('stops at conflicting content without replacing original or importing later records', async () => {
    await receive(() => envelope([bathroom]));
    const first = storedReports();
    expect(await receive(() => envelope([{ ...bathroom, officeMessage: 'Synthetic change' }, message]))).toMatchObject({
      status: 'rejectedPage', imported: 0, alreadyReceived: 0,
      failure: { stage: 'compareOriginal', reasonCode: 'WR_FETCH_ORIGINAL_CONFLICT' },
    });
    expect(storedReports()).toEqual(first);
  });

  it('treats changed first receipt metadata as an original conflict', async () => {
    const firstPage = envelope([bathroom]);
    await receive(() => firstPage);
    const first = storedReports();
    const replacement = envelope([bathroom]);
    replacement.items[0]!.receipt.cloudReceivedAt = '2026-11-25T09:00:00.000001Z';
    expect(await receive(() => replacement)).toMatchObject({
      status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_ORIGINAL_CONFLICT' },
    });
    expect(storedReports()).toEqual(first);
  });

  it('does not use a fresh report to replace a malformed stored original', async () => {
    await receive(() => envelope([bathroom]));
    database.prepare('UPDATE work_reports SET original_title = ?').run('corrupt fixture projection');
    const first = storedReports();
    expect(await receive(() => envelope([bathroom]))).toMatchObject({
      failure: { stage: 'compareOriginal', reasonCode: 'WR_FETCH_INTERNAL_ERROR', errorCode: 'WR_FETCH_LOCAL_ORIGINAL_INVALID' },
    });
    expect(storedReports()).toEqual(first);
    expect(database.prepare('SELECT original_title FROM work_reports').pluck().get()).toBe('corrupt fixture projection');
  });

  it('does not normalize invalid stored original text or receipt bytes to the replacement character', async () => {
    const page = envelope([bathroom]);
    page.items[0]!.receipt.submittedByUid = '\uFFFD(';
    expect(await receive(() => page)).toMatchObject({ imported: 1 });
    database.exec("UPDATE work_reports SET submitted_by_uid = CAST(X'C328' AS TEXT)");
    expect(await receive(() => page)).toMatchObject({
      failure: { stage: 'compareOriginal', errorCode: 'WR_FETCH_LOCAL_ORIGINAL_INVALID' }, imported: 0, alreadyReceived: 0,
    });
    expect(readWorkReportOriginal(actor, String(bathroom.reportId), originals, () => grant())).toEqual({ status: 'readFailed' });
    expect(database.prepare('SELECT hex(submitted_by_uid) FROM work_reports').pluck().get()).toBe('C328');
  });

  it('preserves earlier commits when a subsequent content record is invalid', async () => {
    expect(await receive(() => envelope([bathroom, { ...message, schemaVersion: 98 }]))).toMatchObject({
      status: 'rejectedPage', imported: 1, failure: { reasonCode: 'WR_FETCH_VERSION_UNSUPPORTED' },
    });
    expect(storedReports()).toHaveLength(1);
  });

  it('does not fetch without a grant or with a grant for another local company', async () => {
    const readPage = vi.fn(async () => encoder.encode(JSON.stringify(envelope())));
    expect(await receive(envelope, { readPage, authorizeReception: () => null })).toMatchObject({
      failure: { stage: 'admission', reasonCode: 'WR_FETCH_ACCESS_DENIED' },
    });
    expect(await receive(envelope, { readPage }, { ...actor, companyId: 'local-company-B' })).toMatchObject({
      failure: { stage: 'admission', reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
    });
    expect(readPage).not.toHaveBeenCalled();
    expect(storedReports()).toEqual([]);
  });

  it('rejects wrong cloud source, stale grant and an adapter attached to the wrong database', async () => {
    expect(await receive(() => ({ ...envelope(), source: { ...source, cloudCompanyId: 'other-cloud' } }))).toMatchObject({
      failure: { reasonCode: 'WR_FETCH_SOURCE_MISMATCH' },
    });
    let current = true;
    expect(await receive(envelope, {
      authorizeReception: () => grant(() => current),
      readPage: async () => { current = false; return encoder.encode(JSON.stringify(envelope())); },
    })).toMatchObject({ failure: { stage: 'fetchPage', reasonCode: 'WR_FETCH_CONTEXT_ENDED' } });
    database.prepare('UPDATE local_runtime_identity SET company_id = ?').run('local-company-B');
    expect(await receive()).toMatchObject({ failure: { stage: 'persistReport', reasonCode: 'WR_FETCH_CONTEXT_ENDED' } });
    expect(storedReports()).toEqual([]);
  });

  it('does not accept a grant from another writer even when its SQLite identity is identical', async () => {
    const otherDatabase = new Database(join(directory, 'other-work-reports.sqlite'));
    try {
      initializeFixture(otherDatabase);
      const readPage = vi.fn(async () => encoder.encode(JSON.stringify(envelope())));
      expect(await receive(envelope, { originals: new SqliteWorkReportOriginals(otherDatabase), readPage })).toMatchObject({
        failure: { stage: 'admission', reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
      });
      expect(readPage).not.toHaveBeenCalled();
      expect(otherDatabase.prepare('SELECT * FROM work_reports').all()).toEqual([]);
      expect(storedReports()).toEqual([]);
    } finally {
      otherDatabase.close();
    }
  });

  it('requires separate current view authority and hides rows from another company', async () => {
    const reportId = String(bathroom.reportId);
    await receive(() => envelope([bathroom]));
    const read = vi.spyOn(originals, 'readOriginal');
    expect(readWorkReportOriginal(actor, reportId, originals, () => null)).toEqual({ status: 'denied' });
    expect(readWorkReportOriginal({ ...actor, authenticationMode: 'firebase' }, reportId, originals, () => grant()))
      .toEqual({ status: 'denied' });
    expect(readWorkReportOriginal(actor, reportId, originals, () => grant(() => false)))
      .toEqual({ status: 'denied' });
    expect(readWorkReportOriginal(actor, 'invalid-id', originals, () => grant())).toEqual({ status: 'invalidRequest' });
    expect(read).not.toHaveBeenCalled();
    const current = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    expect(readWorkReportOriginal(actor, reportId, originals, () => grant(current))).toEqual({ status: 'denied' });
    const otherActor = { ...actor, companyId: 'local-company-B' };
    database.prepare('UPDATE local_runtime_identity SET company_id = ?').run(otherActor.companyId);
    const otherGrant = () => ({ ...grant(), companyId: otherActor.companyId });
    expect(readWorkReportOriginal(otherActor, reportId, originals, otherGrant)).toEqual({ status: 'notFound' });
    expect(readWorkReportOriginal(otherActor, '00000000-0000-4000-8000-000000000000', originals, otherGrant))
      .toEqual({ status: 'notFound' });
    expect(storedReports()).toHaveLength(1);
  });

  it('rejects malformed stored original, missing receipt fields and oversized snapshots without fallback', async () => {
    const reportId = String(bathroom.reportId);
    await receive(() => envelope([bathroom]));
    database.prepare('UPDATE work_reports SET local_imported_at = ?').run('private-invalid-time');
    const open = () => readWorkReportOriginal(actor, reportId, originals, () => grant());
    expect(open()).toEqual({ status: 'readFailed' });
    database.prepare('UPDATE work_reports SET local_imported_at = ?, original_json = ?')
      .run(now.toISOString(), 'x'.repeat(256 * 1024 + 1));
    expect(open()).toEqual({ status: 'readFailed' });
    expect(storedReports()).toHaveLength(1);
  });

  it.each([
    ['duplicate field', (text: string) => text.replace('"responseVersion":1', '"responseVersion":1,"response\\u0056ersion":1')],
    ['noninteger token', (text: string) => text.replace('"responseVersion":1', '"responseVersion":1e0')],
    ['invalid Unicode', (text: string) => text.replace('"responseVersion":1', '"responseVersion":"\\ud800"')],
  ])('rejects %s before the first write', async (_name, tamper) => {
    const readPage = async () => encoder.encode(tamper(JSON.stringify(envelope())));
    expect(await receive(envelope, { readPage })).toMatchObject({
      failure: { stage: 'validatePage', reasonCode: 'WR_FETCH_RESPONSE_INVALID' },
    });
    expect(storedReports()).toEqual([]);
  });

  it('rolls back original and handling state on audit failure and reports only closed codes', async () => {
    database.exec(`
      CREATE TRIGGER reject_import_audit BEFORE INSERT ON work_report_audit_events
      BEGIN SELECT RAISE(ABORT, 'private-fixture-sql-detail'); END;
    `);
    const observeFailure = vi.fn();
    const result = await receive(envelope, { observeFailure });
    expect(result).toMatchObject({
      status: 'rejectedPage', imported: 0,
      failure: { stage: 'persistReport', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_AUDIT_WRITE_FAILED' },
    });
    expect(observeFailure).toHaveBeenCalledExactlyOnceWith({
      stage: 'persistReport', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_AUDIT_WRITE_FAILED',
    });
    expect(storedReports()).toEqual([]);
    expect(database.prepare('SELECT * FROM work_report_local_state').all()).toEqual([]);
    expect(database.inTransaction).toBe(false);
  });

  it('rolls back all three writes if the grant ends before commit', async () => {
    let current = true;
    database.function('revoke_fixture_grant', () => { current = false; return 1; });
    database.exec(`
      CREATE TRIGGER revoke_import_grant AFTER INSERT ON work_report_audit_events
      BEGIN SELECT revoke_fixture_grant(); END;
    `);
    expect(await receive(envelope, {
      authorizeReception: () => grant(() => current),
    })).toMatchObject({
      status: 'rejectedPage', imported: 0, failure: { stage: 'persistReport', reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
    });
    expect(storedReports()).toEqual([]);
    expect(database.prepare('SELECT * FROM work_report_local_state').all()).toEqual([]);
    expect(database.prepare('SELECT * FROM work_report_audit_events').all()).toEqual([]);
  });

  it('preserves an audit first failure and blocks further writes on a connection with unproved rollback', async () => {
    database.exec("CREATE TRIGGER reject_audit BEFORE INSERT ON work_report_audit_events " +
      "BEGIN SELECT RAISE(ABORT, 'private-audit-error'); END");
    const exec = database.exec.bind(database);
    const injected = vi.spyOn(database, 'exec').mockImplementation(sql => {
      if (sql === 'ROLLBACK') throw new Error('private-rollback-error');
      return exec(sql);
    });
    try {
      const observeFailure = vi.fn();
      expect(await receive(envelope, { observeFailure })).toMatchObject({
        status: 'rejectedPage', imported: 0, failure: { errorCode: 'WR_FETCH_WRITE_OUTCOME_UNKNOWN' },
      });
      expect(observeFailure.mock.calls.map(([failure]) => failure)).toEqual([
        { stage: 'persistReport', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_AUDIT_WRITE_FAILED' },
        { stage: 'resolveWrite', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_WRITE_OUTCOME_UNKNOWN' },
      ]);
      expect(database.inTransaction).toBe(true);
      expect(readWorkReportOriginal(actor, String(bathroom.reportId), originals, () => grant()))
        .toEqual({ status: 'readFailed' });
      const nextWriter = new SqliteWorkReportOriginals(database);
      expect(await receive(envelope, { originals: nextWriter, authorizeReception: () => grant(undefined, nextWriter) }))
        .toMatchObject({ imported: 0, failure: { errorCode: 'WR_FETCH_WRITE_OUTCOME_UNKNOWN' } });
      expect(injected.mock.calls).toEqual([['BEGIN IMMEDIATE'], ['ROLLBACK']]);
    } finally {
      injected.mockRestore();
      if (database.inTransaction) database.exec('ROLLBACK');
    }
    expect(storedReports()).toEqual([]);
  });

  it('does not count or retry a commit whose acknowledgement is lost', async () => {
    const exec = database.exec.bind(database);
    const injected = vi.spyOn(database, 'exec').mockImplementation(sql => {
      const result = exec(sql);
      if (sql === 'COMMIT') throw new Error('private-commit-acknowledgement');
      return result;
    });
    try {
      expect(await receive()).toMatchObject({
        status: 'rejectedPage', imported: 0, alreadyReceived: 0,
        failure: { errorCode: 'WR_FETCH_WRITE_OUTCOME_UNKNOWN' },
      });
      expect(await receive()).toMatchObject({ imported: 0, failure: { errorCode: 'WR_FETCH_WRITE_OUTCOME_UNKNOWN' } });
      expect(injected.mock.calls).toEqual([['BEGIN IMMEDIATE'], ['COMMIT']]);
    } finally {
      injected.mockRestore();
    }
    expect(database.inTransaction).toBe(false);
    expect(storedReports()).toHaveLength(1);
    expect(database.prepare('SELECT * FROM work_report_audit_events').all()).toHaveLength(1);
  });

  it('projects diagnostic fields and isolates the returned failure from observer mutation', async () => {
    const detail = {
      stage: 'compareOriginal', reasonCode: 'WR_FETCH_ORIGINAL_CONFLICT', privateContent: 'fixture-secret',
    } as const;
    const observeFailure = vi.fn(failure => {
      expect(failure).toEqual({ stage: detail.stage, reasonCode: detail.reasonCode });
      Object.assign(failure, { reasonCode: 'observer-mutation' });
    });
    expect(await receive(envelope, {
      originals: { writeScope: originals.writeScope, receive: () => { throw new WorkReportReceptionError(detail); } },
      observeFailure,
    })).toMatchObject({ failure: { stage: detail.stage, reasonCode: detail.reasonCode } });
    expect(observeFailure).toHaveBeenCalledOnce();
    // Observer exceptions are intentionally ignored, so assert its actual payload outside the callback.
    expect(observeFailure.mock.calls[0]?.[0]).toEqual({ stage: detail.stage, reasonCode: 'observer-mutation' });
  });

  it('does not count a savepoint release as a committed import', async () => {
    database.exec('BEGIN');
    try {
      expect(await receive()).toMatchObject({
        status: 'rejectedPage', imported: 0, failure: { errorCode: 'WR_FETCH_LOCAL_WRITE_FAILED' },
      });
      expect(storedReports()).toEqual([]);
    } finally {
      database.exec('ROLLBACK');
    }
  });

  it('stores code-like text as content with bound parameters', async () => {
    const title = "Placeholder'); DROP TABLE work_reports; -- <script>";
    expect(await receive(() => envelope([{ ...bathroom, title }]))).toMatchObject({ imported: 1 });
    expect(database.prepare('SELECT original_title FROM work_reports').pluck().get()).toBe(title);
  });
});
