import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { expect, it } from 'vitest';

import { inspectSqliteProfileDatabase } from '../../runtime/profileSnapshot/inspectSqliteProfileDatabase.js';
import { readMigrationManifest } from './migrationManifest.js';
import { resolveMigrationsDirectory, runMigrations } from './runMigrations.js';

it('upgrades a used December series from 041 without changing its counter or reopening it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eky-invoice-year-'));
  const path = join(root, 'profile.sqlite');
  const migrations = resolveMigrationsDirectory();
  const next = '042_add_invoice_fiscal_year_label.sql';
  let database = new Database(path);
  try {
    for (const { fileName } of readMigrationManifest(migrations)) {
      if (fileName >= next) break;
      copyFileSync(join(migrations, fileName), join(root, fileName));
    }
    await runMigrations(database, { migrationsDirectory: root });
    database.exec("INSERT INTO invoice_numbering_settings VALUES " +
      "('test','default','fiscalYearSequence',12,5,3,'created','updated'); " +
      "INSERT INTO invoice_numbering_active_series VALUES ('test','default',1,'updated','owner'); " +
      "INSERT INTO invoice_number_sequences VALUES ('test','default','fiscal-year:2026',3,'created','updated')");
    const before = inspectSqliteProfileDatabase(path, migrations, 'restoreCompatible');
    const original = database
      .prepare<[], Record<string, unknown>>('SELECT * FROM invoice_numbering_settings')
      .get();
    const sequence = database.prepare('SELECT * FROM invoice_number_sequences').all();
    database.close();
    database = new Database(path);
    copyFileSync(join(migrations, next), join(root, next));
    await runMigrations(database, { migrationsDirectory: root });
    const after = inspectSqliteProfileDatabase(path, root);
    expect(after.profileId).toBe(before.profileId);
    expect(after.appliedMigrationNames).toEqual([...before.appliedMigrationNames, next]);
    database.close();
    database = new Database(path);
    await runMigrations(database, { migrationsDirectory: root });
    expect(database.prepare('SELECT * FROM invoice_numbering_settings').all())
      .toEqual([{ ...original, fiscal_year_label: 'start' }]);
    expect(database.prepare('SELECT * FROM invoice_number_sequences').all()).toEqual(sequence);
    expect(() => database.exec("UPDATE invoice_numbering_settings SET fiscal_year_label = 'end'"))
      .toThrow('Used invoice numbering settings are immutable');
    expect(() => database.exec("INSERT INTO invoice_numbering_settings VALUES " +
      "('test','other','calendarYearSequence',12,5,3,'created','updated','end')"))
      .toThrow('CHECK constraint failed');
  } finally {
    if (database.open) database.close();
    rmSync(root, { recursive: true, force: true });
  }
});
