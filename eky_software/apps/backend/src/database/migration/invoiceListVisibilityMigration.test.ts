import { copyFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import {
  oldState, removeDirectories, snapshots, temporaryDirectory,
} from './invoiceContentRevisionMigration.fixture.js';
import { createSnapshotDatabase } from './invoiceContentRevisionMigrationSnapshot.fixture.js';
import { readMigrationManifest } from './migrationManifest.js';
import { failMigrationWrite } from './migrationWriteFailure.fixture.js';
import { resolveMigrationsDirectory, runMigrations } from './runMigrations.js';

const migration = '043_add_invoice_list_visibility.sql';
const timestamp = '2026-12-19T10:00:00.000Z';

afterEach(() => {
  vi.restoreAllMocks();
  removeDirectories();
});

async function createVisibilityFixture() {
  const db = await createSnapshotDatabase();
  const directory = temporaryDirectory();
  const source = resolveMigrationsDirectory();
  for (const { fileName } of readMigrationManifest(source)) {
    if (fileName >= migration) break;
    copyFileSync(join(source, fileName), join(directory, fileName));
  }
  await runMigrations(db, { migrationsDirectory: directory });
  expect(oldState(db).schema_migrations).toHaveLength(42);
  copyFileSync(join(source, migration), join(directory, migration));
  return { db, migrate: () => runMigrations(db, { migrationsDirectory: directory }) };
}

it('upgrades 042 without changing historical invoices, revisions, documents or delivery events', async () => {
  const { db, migrate } = await createVisibilityFixture();
  const before = oldState(db);
  const revisions = snapshots(db);
  await migrate();
  const after = oldState(db);
  expect(after.schema_migrations).toHaveLength(43);
  expect(after.schema_migration_metadata).toHaveLength(43);
  expect({ ...after, schema_migrations: after.schema_migrations?.slice(0, 42),
    schema_migration_metadata: after.schema_migration_metadata?.slice(0, 42) }).toEqual(before);
  expect(snapshots(db)).toEqual(revisions);
  for (const table of ['invoice_list_hidden', 'invoice_list_preferences', 'invoice_list_visibility_events']) {
    expect(db.prepare('SELECT * FROM ' + table).all()).toEqual([]);
  }

  db.prepare('INSERT INTO invoice_list_preferences(company_id, updated_at, updated_by) VALUES (?, ?, ?)')
    .run('dev-company', timestamp, 'owner');
  expect(db.prepare('SELECT show_hidden_sent_invoices FROM invoice_list_preferences').get())
    .toEqual({ show_hidden_sent_invoices: 0 });
  expect(() => db.exec('UPDATE invoice_list_preferences SET show_hidden_sent_invoices = 2')).toThrow();
  db.exec('UPDATE invoice_list_preferences SET show_hidden_sent_invoices = 1');
  const hide = db.prepare('INSERT INTO invoice_list_hidden VALUES (?, ?, ?, ?)');
  const record = db.prepare('INSERT INTO invoice_list_visibility_events VALUES (?, ?, ?, ?, ?, ?)');
  db.exec("UPDATE invoices SET status = 'sent' WHERE id = 'credit'");
  for (const id of ['other', 'credit', 'foreign', 'missing']) {
    expect(() => hide.run('dev-company', id, timestamp, 'owner')).toThrow('Only sent standard');
    expect(() => record.run('invalid', 'dev-company', id, 'owner', timestamp, 1)).toThrow('sent standard');
  }
  hide.run('dev-company', 'invoice-1', timestamp, 'owner');
  expect(() => hide.run('dev-company', 'invoice-1', timestamp, 'owner')).toThrow();
  expect(() => db.exec("UPDATE invoice_list_hidden SET invoice_id = 'credit'")).toThrow();
  expect(() => record.run('invalid', 'dev-company', 'invoice-1', 'owner', timestamp, 2)).toThrow();
  record.run('first', 'dev-company', 'invoice-1', 'owner', timestamp, 1);
  await migrate();
  expect(db.prepare('SELECT invoice_id FROM invoice_list_hidden').all()).toEqual([{ invoice_id: 'invoice-1' }]);
  expect(db.prepare('SELECT show_hidden_sent_invoices FROM invoice_list_preferences').get())
    .toEqual({ show_hidden_sent_invoices: 1 });
  const original = db.prepare('SELECT * FROM invoice_list_visibility_events').all();
  expect(() => db.exec('INSERT OR REPLACE INTO invoice_list_visibility_events (rowid) VALUES (1)'))
    .toThrow(/no column named rowid/);
  expect(db.prepare('SELECT * FROM invoice_list_visibility_events').all()).toEqual(original);
  expect(() => db.exec('UPDATE invoice_list_visibility_events SET hidden = 0')).toThrow('append-only');
  expect(() => db.exec('DELETE FROM invoice_list_visibility_events')).toThrow('append-only');
  expect(() => db.exec('INSERT OR REPLACE INTO invoice_list_visibility_events SELECT * FROM invoice_list_visibility_events'))
    .toThrow('append-only');
  db.exec("DELETE FROM invoice_list_hidden WHERE company_id = 'dev-company' AND invoice_id = 'invoice-1'");
  record.run('second', 'dev-company', 'invoice-1', 'owner', timestamp, 0);
  expect(db.prepare('SELECT * FROM invoice_list_hidden').all()).toEqual([]);
  expect(db.prepare('SELECT hidden FROM invoice_list_visibility_events ORDER BY id').all())
    .toEqual([{ hidden: 1 }, { hidden: 0 }]);
  expect(snapshots(db)).toEqual(revisions);
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('rolls back all visibility schema changes if recording 043 fails', async () => {
  const { db, migrate } = await createVisibilityFixture();
  const before = oldState(db);
  const schema = () => db.prepare('SELECT * FROM sqlite_schema ORDER BY type, name').all();
  const previous = schema();
  const seen = failMigrationWrite(db, 'schema_migration_metadata', migration,
    () => db.prepare("SELECT name FROM sqlite_schema WHERE name = 'invoice_list_visibility_events'").get() !== undefined);
  await expect(migrate()).rejects.toMatchObject({ errorCode: 'MIGRATION_EXECUTION_FAILED' });
  expect(seen).toHaveReturnedWith(true);
  expect(schema()).toEqual(previous);
  expect(oldState(db)).toEqual(before);
});
