import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

import { validateWorkReportV1 } from '../../modules/workReports/domain/workReportV1.js';
import { workReportReceiptRetentionClockMigrationName } from '../../modules/workReports/infrastructure/selectWorkReportSnapshotSchema.js';
import { SqliteWorkReportOriginals } from '../../modules/workReports/infrastructure/sqliteWorkReportOriginals.js';
import { inspectSqliteProfileDatabase } from '../../runtime/profileSnapshot/inspectSqliteProfileDatabase.js';
import { readLocalRuntimeIdentity } from '../localRuntimeIdentityReader.js';
import { readMigrationManifest } from './migrationManifest.js';
import { resolveMigrationsDirectory, runMigrations } from './runMigrations.js';

const migrationsDirectory = resolveMigrationsDirectory();
const timestamp = '2026-11-24T10:00:00.000Z';
const mutationId = '00000000-0000-4000-8000-000000000001';

describe('Work Reports receipt clock migration', () => {
  it('preserves attested 040 content and initializes elapsed time without backfilling historical receipts', async () => {
    const root = mkdtempSync(join(tmpdir(), 'eky-wr-clock-migration-'));
    const prefix = join(root, 'historical-migrations');
    const path = join(root, 'profile.sqlite');
    const database = new Database(path);
    try {
      mkdirSync(prefix);
      for (const { fileName } of readMigrationManifest(migrationsDirectory)) {
        if (fileName >= workReportReceiptRetentionClockMigrationName) break;
        copyFileSync(join(migrationsDirectory, fileName), join(prefix, fileName));
      }
      database.pragma('foreign_keys = ON');
      await runMigrations(database, { migrationsDirectory: prefix });
      const actor = readLocalRuntimeIdentity(database);
      const report = validateWorkReportV1(JSON.parse(readFileSync(
        new URL('../../../../work-report-relay/test/fixtures/message.json', import.meta.url), 'utf8',
      )));
      const originals = new SqliteWorkReportOriginals(database, () => new Date(timestamp));
      expect(originals.receive({
        actor, assertCurrent: () => {}, writeScope: originals.writeScope,
        source: { environmentId: 'synthetic', cloudCompanyId: 'test-cloud' },
        item: { report, submittedByUid: 'worker', cloudReceivedAt: '2026-11-24T09:00:00.000000Z' },
      })).toBe('imported');
      database.prepare(`
        INSERT INTO work_report_mutation_receipts VALUES
          (?, ?, ?, 'officeNotes', ?, 1, ?, NULL, 'unchanged', NULL, ?)
      `).run(actor.companyId, report.reportId, mutationId, actor.actorId, 'a'.repeat(64), timestamp);
      const receipt = database.prepare<[], Record<string, unknown>>('SELECT * FROM work_report_mutation_receipts').get();
      expect(receipt).toBeDefined();
      const businessRows = () => ['work_reports', 'work_report_local_state', 'work_report_audit_events']
        .map(table => database.prepare(`SELECT * FROM ${table}`).all());
      const beforeRows = businessRows();
      const before = inspectSqliteProfileDatabase(path, migrationsDirectory, 'restoreCompatible');
      expect(before.appliedMigrationNames.at(-1)).toBe('040_create_work_reports.sql');

      copyFileSync(
        join(migrationsDirectory, workReportReceiptRetentionClockMigrationName),
        join(prefix, workReportReceiptRetentionClockMigrationName),
      );
      await runMigrations(database, { migrationsDirectory: prefix });
      const after = inspectSqliteProfileDatabase(path, migrationsDirectory, 'restoreCompatible');
      expect(after.profileId).toBe(before.profileId);
      expect(after.appliedMigrationNames).toEqual([...before.appliedMigrationNames, workReportReceiptRetentionClockMigrationName]);
      expect(businessRows()).toEqual(beforeRows);
      expect(database.prepare('SELECT * FROM work_report_mutation_receipts').all())
        .toEqual([{ ...receipt, retention_not_before_ms: null }]);
      expect(database.prepare('SELECT * FROM work_report_receipt_elapsed_clock').all())
        .toEqual([{ singleton_key: 1, observed_ms: 0 }]);

      expect(() => database.exec('UPDATE work_report_mutation_receipts SET retention_not_before_ms = 604800000'))
        .toThrow('work_report_mutation_receipts_immutable');
      const insertReceipt = database.prepare(`
        INSERT INTO work_report_mutation_receipts
        SELECT company_id, report_id, ?, section, actor_id, comparison_version, request_sha256,
          expected_revision, outcome, result_revision, committed_at, ?
        FROM work_report_mutation_receipts WHERE mutation_id = ?
      `);
      for (const invalid of [604799999, 604800000.5, 'bad', 9007199254740992n]) {
        expect(() => insertReceipt.run('00000000-0000-4000-8000-000000000002', invalid, mutationId))
          .toThrow('wr_receipt_retention_not_before_ms_check');
      }
      const updateClock = database.prepare('UPDATE work_report_receipt_elapsed_clock SET observed_ms = ?');
      for (const invalid of [-1, 0.5, 'bad', Number.MAX_SAFE_INTEGER, 9007199254740992n]) {
        expect(() => updateClock.run(invalid)).toThrow('wr_receipt_clock_observed_ms_check');
      }
      expect(() => database.exec('INSERT INTO work_report_receipt_elapsed_clock VALUES (2, 0)'))
        .toThrow('CHECK constraint failed');
    } finally {
      database.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
