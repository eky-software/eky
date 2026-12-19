import { copyFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, expect, it } from 'vitest';

import {
  oldState, removeDirectories, snapshots, temporaryDirectory,
} from './invoiceContentRevisionMigration.fixture.js';
import { createSnapshotDatabase } from './invoiceContentRevisionMigrationSnapshot.fixture.js';
import { readMigrationManifest } from './migrationManifest.js';
import { resolveMigrationsDirectory, runMigrations } from './runMigrations.js';

const migration = '044_limit_new_late_payment_interest.sql';

afterEach(removeDirectories);

it('preserves legacy rates, credits and revisions while limiting new or changed interest to 10000 basis points', async () => {
  const db = await createSnapshotDatabase(false);
  db.exec(`
    INSERT INTO invoice_payment_settings VALUES ('dev-company', 100000, 14, 'created', 'updated');
    UPDATE invoice_drafts SET late_payment_interest_basis_points = 12345 WHERE id IN ('draft-1', 'other-draft');
    UPDATE invoices SET late_payment_interest_basis_points = 12345 WHERE id IN ('invoice-1', 'other');
  `);
  const directory = temporaryDirectory();
  const source = resolveMigrationsDirectory();
  for (const { fileName } of readMigrationManifest(source)) {
    if (fileName >= migration) break;
    copyFileSync(join(source, fileName), join(directory, fileName));
  }
  await runMigrations(db, { migrationsDirectory: directory });
  const historical = () => ({
    settings: db.prepare('SELECT * FROM invoice_payment_settings').all(),
    drafts: db.prepare('SELECT * FROM invoice_drafts ORDER BY id').all(),
    invoices: oldState(db).invoices,
    revisions: snapshots(db),
  });
  const before = historical();
  expect(before.invoices).toContainEqual(expect.objectContaining({ id: 'credit', invoice_kind: 'credit' }));
  expect(before.invoices).toContainEqual(expect.objectContaining({ id: 'invoice-1', late_payment_interest_basis_points: 12345 }));
  copyFileSync(join(source, migration), join(directory, migration));
  await runMigrations(db, { migrationsDirectory: directory });
  expect(historical()).toEqual(before);

  const upsert = db.prepare(`
    INSERT INTO invoice_payment_settings VALUES (?, ?, ?, 'created', 'updated')
    ON CONFLICT(company_id) DO UPDATE SET
      default_late_payment_interest_basis_points = excluded.default_late_payment_interest_basis_points,
      default_reminder_period_days = excluded.default_reminder_period_days
  `);
  const update = db.prepare(`
    UPDATE invoice_drafts SET late_payment_interest_basis_points = ?, note = ? WHERE id = 'other-draft'
  `);
  const create = db.prepare(`
    INSERT INTO invoice_drafts (
      id, company_id, customer_id, status, invoice_date, due_date, payment_term_days, price_input_mode,
      net_total_cents, vat_total_cents, gross_total_cents, created_at, updated_at, late_payment_interest_basis_points
    ) SELECT ?, company_id, customer_id, status, invoice_date, due_date, payment_term_days, price_input_mode,
      net_total_cents, vat_total_cents, gross_total_cents, created_at, updated_at, ? FROM invoice_drafts WHERE id = 'draft-1'
  `);
  upsert.run('dev-company', 100000, 7);
  expect(db.prepare('SELECT default_reminder_period_days, default_late_payment_interest_basis_points FROM invoice_payment_settings').get())
    .toEqual({ default_reminder_period_days: 7, default_late_payment_interest_basis_points: 100000 });
  expect(update.run(12345, 'Corrected note').changes).toBe(1);
  for (const rate of [-1, 0.5, 10001, 99999]) {
    expect(() => upsert.run('new-company', rate, 14)).toThrow();
    expect(() => upsert.run('dev-company', rate, 14)).toThrow();
    expect(() => create.run('new-draft', rate)).toThrow();
    expect(() => update.run(rate, 'Invalid change')).toThrow();
  }
  expect(db.prepare("SELECT note, late_payment_interest_basis_points FROM invoice_drafts WHERE id = 'other-draft'").get())
    .toEqual({ note: 'Corrected note', late_payment_interest_basis_points: 12345 });
  for (const rate of [10000, 0]) {
    expect(upsert.run('company-' + rate, rate, 14).changes).toBe(1);
    expect(upsert.run('dev-company', rate, 14).changes).toBe(1);
    expect(create.run('draft-' + rate, rate).changes).toBe(1);
    expect(update.run(rate, 'Within range').changes).toBe(1);
  }
  expect(() => upsert.run('dev-company', 100000, 14)).toThrow();
  expect(() => update.run(12345, 'No return to the previous excess')).toThrow();
  await runMigrations(db, { migrationsDirectory: directory });
  expect(oldState(db).invoices).toEqual(before.invoices);
  expect(snapshots(db)).toEqual(before.revisions);
  expect(db.pragma('foreign_key_check')).toEqual([]);
});
