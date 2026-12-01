import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readLocalRuntimeIdentity } from '../../database/localRuntimeIdentityReader.js';
import { inspectMigrationStartupState } from '../../database/migration/inspectMigrationStartupState.js';
import { resolveMigrationsDirectory, runMigrations } from '../../database/migration/runMigrations.js';
import {
  maximumWorkReportReceiptElapsedMs, workReportReceiptRetentionMilliseconds as guardWindow,
} from '../../modules/workReports/application/workReportReceiptRetention.js';
import { validateWorkReportV1 } from '../../modules/workReports/domain/workReportV1.js';
import { SqliteWorkReportOriginals } from '../../modules/workReports/infrastructure/sqliteWorkReportOriginals.js';
import { SqliteWorkReportSnapshotValidator } from '../../modules/workReports/infrastructure/sqliteWorkReportSnapshotValidator.js';
import { inspectSqliteProfileDatabase } from './inspectSqliteProfileDatabase.js';
import { CurrentActiveProfileValidationService } from './validateActiveProfile.js';

const migrations = resolveMigrationsDirectory();
const timestamp = '2026-11-24T10:00:00.000Z';
const historical = '2026-10-01T00:00:00.000Z';
const receiptColumns = `
  company_id, report_id, mutation_id, section, actor_id, comparison_version, request_sha256,
  expected_revision, outcome, result_revision, committed_at
`;
const id = (suffix: number) => `00000000-0000-4000-8000-${suffix.toString(16).padStart(12, '0')}`;
const reportFixture = (name: string) => validateWorkReportV1(JSON.parse(readFileSync(
  new URL(`../../../../work-report-relay/test/fixtures/${name}.json`, import.meta.url), 'utf8',
)));
const bathroom = reportFixture('bathroom');
const message = reportFixture('message');

describe('Work Reports in attested profile snapshots', () => {
  let root: string;
  let path: string;
  let database: Database.Database;
  let companyId: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'eky-work-report-snapshot-'));
    path = join(root, 'profile.sqlite');
    database = new Database(path);
    database.pragma('foreign_keys = ON');
    await runMigrations(database);
    const actor = readLocalRuntimeIdentity(database);
    companyId = actor.companyId;
    const originals = new SqliteWorkReportOriginals(database, () => new Date(timestamp));
    for (const report of [bathroom, message]) {
      const receive = () => originals.receive({
        actor, assertCurrent: () => {}, writeScope: originals.writeScope,
        source: { environmentId: 'synthetic', cloudCompanyId: 'other-namespace' },
        item: { report, submittedByUid: 'worker', cloudReceivedAt: '2026-11-24T09:00:00.123456Z' },
      });
      expect(receive()).toBe('imported');
      expect(receive()).toBe('alreadyReceived');
    }
    const key = [companyId, bathroom.reportId] as const;
    database.prepare(`
      INSERT INTO work_report_working_copies VALUES (?, ?, 'Office draft', 'Site', '', NULL, ?, 'local-owner', ?)
    `).run(...key, id(1), timestamp);
    database.prepare('INSERT INTO work_report_working_entries VALUES (?, ?, ?, 0, NULL, NULL, 725)')
      .run(...key, id(2));
    database.prepare("INSERT INTO work_report_working_materials VALUES (?, ?, ?, ?, 0, 'Supply', 500, 'm')")
      .run(...key, id(3), id(2));
    database.prepare("INSERT INTO work_report_office_notes VALUES (?, ?, '', ?, 'local-owner', ?)")
      .run(...key, id(4), timestamp);
    database.prepare(`
      INSERT INTO work_report_mutation_receipts (${receiptColumns}) VALUES
        (?, ?, ?, 'workingCopy', 'local-owner', 1, ?, ?, 'changed', ?, ?)
    `).run(...key, id(5), 'a'.repeat(64), id(6), id(7), historical);
    database.prepare(`
      INSERT INTO work_report_audit_events
        (company_id, event_id, report_id, action, actor_id, occurred_at, mutation_id, previous_revision, result_revision)
      VALUES
        (?, ?, ?, 'workingCopyChanged', 'local-owner', ?, ?, ?, ?)
    `).run(companyId, id(8), bathroom.reportId, historical, id(5), id(6), id(7));
  });

  afterEach(() => {
    database.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('accepts a SQLite backup with originals, nullable draft days, cleared notes, and historical audit and receipts', async () => {
    const observedMs = 123;
    const guard = observedMs + guardWindow;
    database.prepare('UPDATE work_report_receipt_elapsed_clock SET observed_ms = ?').run(observedMs);
    insertGuardedReceipt(guard);
    const backup = join(root, 'copy.sqlite');
    await database.backup(backup);
    const source = inspectSqliteProfileDatabase(path, migrations);
    expect(inspectSqliteProfileDatabase(backup, migrations, 'restoreCompatible')).toEqual(source);
    await expect(activeValidation()).resolves.toMatchObject({ profileId: source.profileId, artifactCount: 0 });
    const copy = new Database(backup, { readonly: true });
    try {
      expect(copy.prepare('SELECT count(*) FROM work_reports').pluck().get()).toBe(2);
      expect(copy.prepare(`
        SELECT report_id, count(*) AS count FROM work_report_audit_events
        WHERE action = 'reportImported' GROUP BY report_id ORDER BY report_id
      `).all()).toEqual([bathroom.reportId, message.reportId].sort().map(report_id => ({ report_id, count: 1 })));
      expect(copy.prepare('SELECT work_date FROM work_report_working_entries').pluck().get()).toBeNull();
      expect(copy.prepare('SELECT text FROM work_report_office_notes').pluck().get()).toBe('');
      expect(copy.prepare(`
        SELECT committed_at, retention_not_before_ms FROM work_report_mutation_receipts ORDER BY mutation_id
      `).all()).toEqual([
        { committed_at: historical, retention_not_before_ms: null },
        { committed_at: historical, retention_not_before_ms: guard },
      ]);
      expect(copy.prepare('SELECT * FROM work_report_receipt_elapsed_clock').all())
        .toEqual([{ singleton_key: 1, observed_ms: observedMs }]);
    } finally {
      copy.close();
    }
  });

  it.each([
    [0, guardWindow],
    [guardWindow, guardWindow],
    [Number.MAX_SAFE_INTEGER - guardWindow, Number.MAX_SAFE_INTEGER],
    [maximumWorkReportReceiptElapsedMs, Number.MAX_SAFE_INTEGER],
  ])('accepts observed_ms=%s and retention_not_before_ms=%s', (observedMs, guard) => {
    database.prepare('UPDATE work_report_receipt_elapsed_clock SET observed_ms = ?').run(observedMs);
    insertGuardedReceipt(guard);
    expect(() => inspectSqliteProfileDatabase(path, migrations, 'restoreCompatible')).not.toThrow();
  });

  it.each([
    ['original projection mismatch', () => editOriginal("original_title = 'Hidden mismatch'")],
    ['unknown original version', () => editOriginal("original_json = replace(original_json, '\"schemaVersion\":1', '\"schemaVersion\":2')")],
    ['missing handling state', () => database.exec('DELETE FROM work_report_local_state')],
    ['invalid handling timestamp', () => database.exec("UPDATE work_report_local_state SET updated_at = '2026-02-31T10:00:00.000Z'")],
    ['blank working title', () => database.exec("UPDATE work_report_working_copies SET title = ' '")],
    ['impossible day', () => database.exec("UPDATE work_report_working_entries SET work_date = '2026-02-31'")],
    ['entry position gap', () => database.exec('UPDATE work_report_working_entries SET position = 1')],
    ['material position gap', () => database.exec('UPDATE work_report_working_materials SET position = 1')],
    ['invalid raw material UTF-8', () => database.exec("UPDATE work_report_working_materials SET name = CAST(x'ff' AS TEXT)")],
    ['working content larger than the entire save request limit', () => {
      const insert = database.prepare('INSERT INTO work_report_working_entries VALUES (?, ?, ?, ?, NULL, ?, NULL)');
      database.transaction(() => {
        for (let i = 1; i <= 82; i++) insert.run(companyId, bathroom.reportId, id(100 + i), i, 'a'.repeat(5_000));
      })();
    }],
    ['overlong office notes in UTF-16 units', () => database.prepare('UPDATE work_report_office_notes SET text = ?').run('a'.repeat(10_001))],
    ['foreign company report with valid SQLite references', () => {
      database.prepare(`
        INSERT INTO work_reports SELECT 'foreign-company', report_id, report_schema_version, original_json,
          source_environment_id, source_cloud_company_id, submitted_by_uid, cloud_received_at, local_imported_at,
          original_title, original_site_name, original_site_address, original_site_organization_name
        FROM work_reports WHERE report_id = ?
      `).run(bathroom.reportId);
      database.prepare(`
        INSERT INTO work_report_local_state SELECT 'foreign-company', report_id, handling_state, revision,
          updated_by_actor_id, updated_at FROM work_report_local_state WHERE report_id = ?
      `).run(bathroom.reportId);
    }],
    ['orphaned child', () => {
      database.pragma('foreign_keys = OFF');
      database.prepare('UPDATE work_report_working_materials SET entry_id = ?').run(id(99));
    }],
    ['audit with noncanonical actor', () => {
      database.prepare(`
        INSERT INTO work_report_audit_events
          (company_id, event_id, report_id, action, actor_id, occurred_at, mutation_id, previous_revision, result_revision)
        VALUES
          (?, ?, ?, 'officeNotesChanged', ' local-owner ', ?, ?, NULL, ?)
      `).run(companyId, id(12), bathroom.reportId, timestamp, id(14), id(13));
    }],
    ['receipt with impossible committed_at', () => {
      database.prepare(`
        INSERT INTO work_report_mutation_receipts (${receiptColumns}) VALUES
          (?, ?, ?, 'officeNotes', 'local-owner', 1, ?, NULL, 'unchanged', NULL, '2026-02-31T10:00:00.000Z')
      `).run(companyId, bathroom.reportId, id(12), 'b'.repeat(64));
    }],
    ['missing elapsed clock singleton', () => database.exec('DELETE FROM work_report_receipt_elapsed_clock')],
    ['receipt requiring more than seven days of additional measured time', () => insertGuardedReceipt(guardWindow + 1)],
  ])('rejects %s without changing the SQL schema', async (_name, corrupt) => {
    corrupt();
    expect(database.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(() => inspectSqliteProfileDatabase(path, migrations, 'restoreCompatible'))
      .toThrow('PROFILE_SNAPSHOT_DATABASE_INVALID');
    await expect(activeValidation()).rejects.toThrow('ACTIVE_PROFILE_VALIDATION_FAILED');
  });

  it.each([
    ['unexpected clock key', 'UPDATE work_report_receipt_elapsed_clock SET singleton_key = 2'],
    ['extra clock row', 'INSERT INTO work_report_receipt_elapsed_clock VALUES (2, 0)'],
    ['negative elapsed time', 'UPDATE work_report_receipt_elapsed_clock SET observed_ms = -1'],
    ['fractional elapsed time', 'UPDATE work_report_receipt_elapsed_clock SET observed_ms = 0.5'],
    ['noninteger elapsed time', "UPDATE work_report_receipt_elapsed_clock SET observed_ms = 'bad'"],
    ['elapsed time without headroom for a full guard', 'UPDATE work_report_receipt_elapsed_clock SET observed_ms = 9007199254740991'],
    ['unsafe elapsed time', 'UPDATE work_report_receipt_elapsed_clock SET observed_ms = 9007199254740992'],
  ])('rejects %s in the read-only content layer', (_name, sql) => {
    database.pragma('ignore_check_constraints = ON');
    database.exec(sql);
    expectInvalidCurrentSnapshotContent();
  });

  it.each([
    guardWindow - 1,
    guardWindow + 0.5,
    'bad',
    9007199254740992n,
  ])('rejects malformed receipt guard %s in the read-only content layer', guard => {
    database.pragma('ignore_check_constraints = ON');
    database.prepare('UPDATE work_report_receipt_elapsed_clock SET observed_ms = ?').run(maximumWorkReportReceiptElapsedMs);
    insertGuardedReceipt(guard);
    expectInvalidCurrentSnapshotContent();
  });

  it('rejects a missing import audit on one report without repairing it', async () => {
    withGuardReinstated('work_report_audit_events_no_delete', () => {
      expect(database.prepare(`
        DELETE FROM work_report_audit_events WHERE company_id = ? AND report_id = ? AND action = 'reportImported'
      `).run(companyId, bathroom.reportId).changes).toBe(1);
    });
    const before = importAuditRows();
    expect(before).toEqual([{ report_id: message.reportId, count: 1 }]);
    expect(database.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(() => inspectSqliteProfileDatabase(path, migrations, 'restoreCompatible'))
      .toThrow('PROFILE_SNAPSHOT_DATABASE_INVALID');
    await expect(activeValidation()).rejects.toThrow('ACTIVE_PROFILE_VALIDATION_FAILED');
    expect(importAuditRows()).toEqual(before);
  });

  it('rejects two import audits in the read-only content layer, independently of the schema gate', () => {
    // Build deliberately corrupted fixture content; the attested schema blocks this insert.
    database.exec('DROP INDEX work_report_audit_one_import');
    withGuardReinstated('work_report_audit_events_no_replace', () => {
      database.prepare(`
        INSERT INTO work_report_audit_events
          (company_id, event_id, report_id, action, actor_id, occurred_at, result_revision)
        VALUES (?, ?, ?, 'reportImported', 'local-owner', ?, ?)
      `).run(companyId, id(12), bathroom.reportId, timestamp, id(13));
    });
    const before = importAuditRows();
    expect(before).toEqual([
      { report_id: bathroom.reportId, count: 2 },
      { report_id: message.reportId, count: 1 },
    ].sort((a, b) => a.report_id.localeCompare(b.report_id)));
    expectInvalidCurrentSnapshotContent();
    expect(importAuditRows()).toEqual(before);
  });

  it('rejects a missing partial index at the schema gate even with valid import audit content', () => {
    expect(() => inspectSqliteProfileDatabase(path, migrations, 'restoreCompatible')).not.toThrow();
    const before = importAuditRows();
    database.exec('DROP INDEX work_report_audit_one_import');
    expect(() => inspectSqliteProfileDatabase(path, migrations, 'restoreCompatible'))
      .toThrow('PROFILE_SCHEMA_UNSUPPORTED');
    expect(importAuditRows()).toEqual(before);
  });

  it('rejects a receipt exceeding the approved serialized byte limit', () => {
    const longId = '\u0800'.repeat(200);
    database.transaction(() => {
      database.pragma('defer_foreign_keys = ON');
      for (const table of ['work_report_local_state', 'work_report_office_notes', 'work_report_working_entries',
        'work_report_working_materials', 'work_report_working_copies']) {
        database.prepare(`UPDATE ${table} SET company_id = ?`).run(longId);
      }
      database.exec('DELETE FROM work_report_mutation_receipts');
      withGuardReinstated('work_report_audit_events_no_update', () => {
        database.prepare('UPDATE work_report_audit_events SET company_id = ?').run(longId);
      });
      withGuardReinstated('work_reports_no_update', () => {
        database.prepare('UPDATE work_reports SET company_id = ?').run(longId);
      });
      database.prepare('UPDATE local_runtime_identity SET company_id = ?').run(longId);
    })();
    expect(() => inspectSqliteProfileDatabase(path, migrations)).not.toThrow();
    database.prepare(`
      INSERT INTO work_report_mutation_receipts (${receiptColumns}) VALUES
        (?, ?, ?, 'officeNotes', ?, 1, ?, NULL, 'unchanged', NULL, ?)
    `).run(longId, bathroom.reportId, id(12), longId, 'b'.repeat(64), historical);
    expect(() => inspectSqliteProfileDatabase(path, migrations)).toThrow('PROFILE_SNAPSHOT_DATABASE_INVALID');
  });

  it('accepts 100,000 receipts although old, and rejects an additional row', () => {
    database.prepare(`
      WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM counter WHERE n < 99999)
      INSERT INTO work_report_mutation_receipts (${receiptColumns})
      SELECT ?, ?, printf('00000001-0000-4000-8000-%012x', n), 'officeNotes', 'local-owner',
        1, ?, NULL, 'unchanged', NULL, ? FROM counter
    `).run(companyId, bathroom.reportId, 'b'.repeat(64), historical);
    expect(() => inspectSqliteProfileDatabase(path, migrations)).not.toThrow();
    database.prepare(`
      INSERT INTO work_report_mutation_receipts (${receiptColumns}) VALUES
        (?, ?, ?, 'officeNotes', 'local-owner', 1, ?, NULL, 'unchanged', NULL, ?)
    `).run(companyId, bathroom.reportId, id(12), 'b'.repeat(64), historical);
    expect(() => inspectSqliteProfileDatabase(path, migrations)).toThrow('PROFILE_SNAPSHOT_DATABASE_INVALID');
  }, 15_000);

  function insertGuardedReceipt(guard: number | string | bigint): void {
    database.prepare(`
      INSERT INTO work_report_mutation_receipts (${receiptColumns}, retention_not_before_ms) VALUES
        (?, ?, ?, 'officeNotes', 'local-owner', 1, ?, NULL, 'unchanged', NULL, ?, ?)
    `).run(companyId, bathroom.reportId, id(12), 'b'.repeat(64), historical, guard);
  }

  function expectInvalidCurrentSnapshotContent(): void {
    const readonly = new Database(path, { readonly: true });
    try {
      const validator = new SqliteWorkReportSnapshotValidator(readonly);
      expect(() => readonly.transaction(() => validator.validate(companyId, 'v2')).deferred())
        .toThrow('invalidWorkReportSnapshot');
    } finally {
      readonly.close();
    }
  }

  function activeValidation() {
    return new CurrentActiveProfileValidationService(database, root, () =>
      inspectMigrationStartupState(database, migrations)).validateActiveProfile();
  }

  function importAuditRows(): unknown[] {
    return database.prepare(`
      SELECT report_id, count(*) AS count FROM work_report_audit_events
      WHERE action = 'reportImported' GROUP BY report_id ORDER BY report_id
    `).all();
  }

  function editOriginal(update: string): void {
    withGuardReinstated('work_reports_no_update', () => database.exec(`UPDATE work_reports SET ${update}`));
  }

  function withGuardReinstated(name: string, mutate: () => void): void {
    const sql = database.prepare<[string], string>('SELECT sql FROM sqlite_schema WHERE name = ?').pluck().get(name);
    if (sql === undefined) throw new Error('Fixture guard missing');
    database.exec(`DROP TRIGGER ${name}`);
    mutate();
    database.exec(sql);
  }
});
