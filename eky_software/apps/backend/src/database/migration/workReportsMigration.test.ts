import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

import { workReportsMigrationName } from '../../modules/workReports/infrastructure/selectWorkReportSnapshotSchema.js';
import { inspectSqliteProfileDatabase } from '../../runtime/profileSnapshot/inspectSqliteProfileDatabase.js';
import { readMigrationManifest } from './migrationManifest.js';
import { resolveMigrationsDirectory, runMigrations } from './runMigrations.js';

const migrationsDirectory = resolveMigrationsDirectory();
const reportId = '00000000-0000-4000-8000-000000000001';
const rowId = '00000000-0000-4000-8000-000000000002';
const time = '2026-11-24T00:00:00.000Z';

describe('Work Reports migration', () => {
  it('accepts an attested 039 backup and preserves company identity while upgrading in place to 040', async () => {
    const prefix = mkdtempSync(join(tmpdir(), 'eky-wr-migrations-'));
    const path = join(prefix, 'profile.sqlite');
    const database = new Database(path);
    try {
      for (const entry of readMigrationManifest(migrationsDirectory)) {
        if (entry.fileName >= workReportsMigrationName) break;
        copyFileSync(join(migrationsDirectory, entry.fileName), join(prefix, entry.fileName));
      }
      await runMigrations(database, { migrationsDirectory: prefix });
      const history = database.prepare('SELECT * FROM schema_migration_metadata ORDER BY migration_name').all();
      const identity = database.prepare('SELECT * FROM local_runtime_identity').get();
      const before = inspectSqliteProfileDatabase(path, migrationsDirectory, 'restoreCompatible');
      expect(before.appliedMigrationNames.at(-1)).toBe('039_add_invoice_content_revisions.sql');
      expect(() => inspectSqliteProfileDatabase(path, migrationsDirectory)).toThrow('PROFILE_SNAPSHOT_MIGRATIONS_INVALID');

      copyFileSync(join(migrationsDirectory, workReportsMigrationName), join(prefix, workReportsMigrationName));
      await runMigrations(database, { migrationsDirectory: prefix });
      const after = inspectSqliteProfileDatabase(path, migrationsDirectory, 'restoreCompatible');
      expect(after.profileId).toBe(before.profileId);
      expect(after.appliedMigrationNames).toEqual([...before.appliedMigrationNames, workReportsMigrationName]);
      expect(database.prepare('SELECT * FROM local_runtime_identity').get()).toEqual(identity);
      expect(database.prepare('SELECT * FROM schema_migration_metadata WHERE migration_name < ? ORDER BY migration_name')
        .all(workReportsMigrationName)).toEqual(history);
      expect(database.prepare('SELECT count(*) FROM work_reports').pluck().get()).toBe(0);
    } finally {
      database.close();
      rmSync(prefix, { recursive: true, force: true });
    }
  });

  it('guards originals, audit and mutation receipts from replacement with recursive triggers off', async () => {
    const database = new Database(':memory:');
    try {
      await runMigrations(database);
      database.pragma('recursive_triggers = OFF');
      insertOriginal(database);
      database.prepare(`
        INSERT INTO work_report_audit_events (company_id,event_id,report_id,action,actor_id,occurred_at,result_revision)
        VALUES ('mine', ?, ?, 'reportImported', 'local-owner', ?, ?)
      `).run(rowId, reportId, time, rowId);
      database.prepare(`
        INSERT INTO work_report_mutation_receipts (
          company_id, report_id, mutation_id, section, actor_id, comparison_version,
          request_sha256, expected_revision, outcome, result_revision, committed_at
        ) VALUES
          ('mine', ?, ?, 'officeNotes', 'local-owner', 1, ?, NULL, 'unchanged', NULL, ?)
      `).run(reportId, rowId, 'a'.repeat(64), time);

      for (const table of ['work_reports', 'work_report_audit_events', 'work_report_mutation_receipts']) {
        const original = database.prepare(`SELECT * FROM ${table}`).get();
        expect(() => database.exec(`INSERT OR REPLACE INTO ${table} (rowid) VALUES (1)`))
          .toThrow(/no column named rowid/);
        expect(() => database.exec(`INSERT OR REPLACE INTO ${table} SELECT * FROM ${table}`)).toThrow();
        expect(() => database.exec(`UPDATE ${table} SET company_id = company_id`)).toThrow();
        expect(database.prepare(`SELECT * FROM ${table}`).get()).toEqual(original);
      }
      expect(() => database.exec('DELETE FROM work_reports')).toThrow('work_reports_immutable');
      expect(() => database.exec('DELETE FROM work_report_audit_events')).toThrow('work_report_audit_events_append_only');
      expect(database.prepare('DELETE FROM work_report_mutation_receipts').run().changes).toBe(1);
    } finally {
      database.close();
    }
  });

  it('scopes child relationships and ordering, admits a NULL work date, and rejects nonintegral quantities', async () => {
    const database = new Database(':memory:');
    try {
      await runMigrations(database);
      database.pragma('foreign_keys = ON');
      insertOriginal(database);
      const copy = database.prepare(`
        INSERT INTO work_report_working_copies
          (company_id,report_id,title,site_name,revision,updated_by_actor_id,updated_at)
        VALUES (?, ?, 'Draft', 'Site', ?, 'local-owner', ?)
      `);
      expect(() => copy.run('other', reportId, rowId, time)).toThrow('FOREIGN KEY');
      copy.run('mine', reportId, rowId, time);
      const entry = database.prepare('INSERT INTO work_report_working_entries VALUES (?, ?, ?, 0, NULL, NULL, ?)');
      expect(() => entry.run('mine', reportId, rowId, 1.25)).toThrow('wr_entry_work_hours_hundredths_check');
      entry.run('mine', reportId, rowId, 2400);
      expect(() => entry.run('mine', reportId, reportId, null)).toThrow('UNIQUE');
      const material = database.prepare(`
        INSERT INTO work_report_working_materials VALUES (?, ?, ?, ?, 0, 'Supply', ?, 'm')
      `);
      expect(() => material.run('mine', reportId, reportId, reportId, 1)).toThrow('FOREIGN KEY');
      expect(() => material.run('mine', reportId, reportId, rowId, 1.25)).toThrow('wr_material_quantity_hundredths_check');
      material.run('mine', reportId, reportId, rowId, 99999999);
      expect(database.prepare('SELECT work_date, typeof(work_hours_hundredths) AS storage FROM work_report_working_entries')
        .get()).toEqual({ work_date: null, storage: 'integer' });
    } finally {
      database.close();
    }
  });

  it('keeps the first import under a new event ID and allows repeatable non-import actions', async () => {
    const database = new Database(':memory:');
    try {
      await runMigrations(database);
      database.pragma('recursive_triggers = OFF');
      expect(database.pragma('recursive_triggers', { simple: true })).toBe(0);
      insertOriginal(database);
      const importValues = `
        INTO work_report_audit_events (company_id,event_id,report_id,action,actor_id,occurred_at,result_revision)
        VALUES ('mine', ?, ?, 'reportImported', ?, ?, ?)
      `;
      database.prepare('INSERT ' + importValues).run(rowId, reportId, 'local-owner', time, reportId);
      const imports = database.prepare("SELECT * FROM work_report_audit_events WHERE action = 'reportImported'");
      const first = imports.all();
      expect(first).toHaveLength(1);

      for (const statement of ['INSERT', 'INSERT OR REPLACE', 'REPLACE']) {
        expect(() => database.prepare(statement + importValues)
          .run(reportId, reportId, 'other-actor', '2026-11-25T00:00:00.000Z', rowId))
          .toThrow('work_report_audit_events_append_only');
        expect(imports.all()).toEqual(first);
      }

      const insertChange = database.prepare(`
        INSERT INTO work_report_audit_events (
          company_id,event_id,report_id,action,actor_id,occurred_at,mutation_id,previous_revision,result_revision
        ) VALUES ('mine', ?, ?, ?, 'local-owner', ?, ?, ?, ?)
      `);
      const actions = ['workingCopyChanged', 'officeNotesChanged', 'handlingStateChanged'];
      for (const [index, action] of actions.entries()) {
        for (let offset = 0; offset < 2; offset++) {
          const eventId = `00000000-0000-4000-8000-00000000000${3 + index * 2 + offset}`;
          insertChange.run(eventId, reportId, action, time, eventId, reportId, rowId);
        }
      }
      expect(database.prepare(`
        SELECT action, count(*) AS count FROM work_report_audit_events
        WHERE action <> 'reportImported' GROUP BY action ORDER BY action
      `).all()).toEqual([...actions].sort().map(action => ({ action, count: 2 })));
      expect(imports.all()).toEqual(first);

      // A plain INSERT must still collide with the partial index without the trigger.
      database.exec('DROP TRIGGER work_report_audit_events_no_replace');
      expect(() => database.prepare('INSERT ' + importValues)
        .run(reportId, reportId, 'other-actor', time, rowId)).toThrow('UNIQUE constraint failed');
      expect(imports.all()).toEqual(first);
    } finally {
      database.close();
    }
  });

  it('allows the same report ID to be imported independently in two companies', async () => {
    const database = new Database(':memory:');
    try {
      await runMigrations(database);
      database.pragma('foreign_keys = ON');
      const insertAudit = database.prepare(`
        INSERT INTO work_report_audit_events
          (company_id,event_id,report_id,action,actor_id,occurred_at,result_revision)
        VALUES (?, ?, ?, 'reportImported', 'local-owner', ?, ?)
      `);
      for (const [company, eventId] of [['mine', rowId], ['other', reportId]] as const) {
        insertOriginal(database, company);
        expect(insertAudit.run(company, eventId, reportId, time, rowId).changes).toBe(1);
      }
      expect(database.prepare(`
        SELECT company_id, report_id FROM work_report_audit_events WHERE action = 'reportImported' ORDER BY company_id
      `).all()).toEqual(['mine', 'other'].map(company_id => ({ company_id, report_id: reportId })));
    } finally {
      database.close();
    }
  });
});

function insertOriginal(database: Database.Database, companyId = 'mine'): void {
  database.prepare(`
    INSERT INTO work_reports (
      company_id,report_id,report_schema_version,original_json,source_environment_id,source_cloud_company_id,
      submitted_by_uid,cloud_received_at,local_imported_at,original_title
    ) VALUES (?, ?, ?, '{}', 'test', 'cloud', 'worker', '2026-11-24T00:00:00.000000Z', ?, 'Original')
  `).run(companyId, reportId, 1, time);
}
