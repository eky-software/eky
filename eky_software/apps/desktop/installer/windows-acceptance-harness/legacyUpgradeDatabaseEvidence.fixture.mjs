import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve, toNamespacedPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createPackage } from '@electron/asar';

import { readMigrationManifest } from '../../../backend/src/database/migration/migrationManifest.ts';
import { createDesktopProfilePaths } from '../../src/runtime/desktopProfilePaths.ts';
import { readLegacyDatabaseContract, snapshotLegacyDatabaseSchema } from './legacyUpgradeDatabaseEvidence.mjs';

// Native TypeScript stripping does not remap emitted .js imports to source .ts.
const metadataUrl = new URL('../../../backend/src/database/migration/migrationMetadata.ts', import.meta.url);
const sourceHooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === metadataUrl.href && specifier === '../connection/isSqliteMemoryError.js') {
      return nextResolve(new URL('../connection/isSqliteMemoryError.ts', metadataUrl).href, context);
    }
    return nextResolve(specifier, context);
  },
});
let metadata;
try { metadata = await import(metadataUrl.href); }
finally { sourceHooks.deregister(); }
const { prepareMigrationHistoryForRun, recordAppliedMigrationMetadata } = metadata;

export const SOURCE_DATABASE_IDENTITY = Object.freeze({ appVersion: '0.2.6', buildRevision: 'a'.repeat(12) });
export const TARGET_DATABASE_IDENTITY = Object.freeze({ appVersion: '0.2.7', buildRevision: 'b'.repeat(12) });
export const WORK_REPORTS_TARGET_DATABASE_IDENTITY = Object.freeze({ appVersion: '0.4.0', buildRevision: 'b'.repeat(12) });
export const FISCAL_YEAR_TARGET_DATABASE_IDENTITY = Object.freeze({ appVersion: '0.4.4', buildRevision: 'b'.repeat(12) });
export const VISIBILITY_TARGET_DATABASE_IDENTITY = Object.freeze({ appVersion: '0.4.5', buildRevision: 'b'.repeat(12) });
export const LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH = 'id-synthetic-company/id-invoice-one/id-document-one/approved-invoice.pdf';
const migrationRoot = fileURLToPath(new URL('../../../backend/src/database/migrations/', import.meta.url));
const timestamp = '2026-09-04T08:00:00.000Z';

function readLegacyFixtureMigrationPrefix() {
  // Validate ordering with the current manifest reader, then stop at the historical target.
  const manifest = readMigrationManifest(migrationRoot).slice(0, 39);
  assert.equal(manifest.length, 39);
  assert.equal(manifest.at(-1).fileName, '039_add_invoice_content_revisions.sql');
  return manifest;
}

function migrationIdentities(manifest) {
  return manifest.map(({ fileName, sourceSha256, chainSha256 }) =>
    ({ fileName, sourceSha256, chainSha256 }));
}

async function readVerifiedLegacyFixtureMigrationPrefix() {
  const manifest = readLegacyFixtureMigrationPrefix();
  const { contract } = await readLegacyDatabaseContract();
  assert.deepEqual(migrationIdentities(manifest), contract.migrations);
  return manifest;
}

function transaction(database, operation) {
  database.exec('BEGIN');
  try { operation(); database.exec('COMMIT'); }
  catch (error) { database.exec('ROLLBACK'); throw error; }
}

export function applyLegacyFixtureMigrations(database, manifest, identity) {
  // The fixture adapts only the transaction call used by the existing metadata owner.
  database.transaction = operation => () => transaction(database, operation);
  const applied = prepareMigrationHistoryForRun(database, manifest, identity, timestamp);
  for (const entry of manifest) {
    if (applied.has(entry.fileName)) continue;
    transaction(database, () => {
      database.exec(entry.content.toString('utf8'));
      database.prepare('INSERT INTO schema_migrations(name,run_at) VALUES (?,?)').run(entry.fileName, timestamp);
      recordAppliedMigrationMetadata(database, { entry, releaseIdentity: identity, recordedAt: timestamp });
    });
  }
}

export function generateLegacyDatabaseContract() {
  const manifest = readLegacyFixtureMigrationPrefix();
  const database = new DatabaseSync(':memory:');
  try {
    database.exec('PRAGMA foreign_keys = ON');
    applyLegacyFixtureMigrations(database, manifest.slice(0, 38), SOURCE_DATABASE_IDENTITY);
    const sourceSchema = snapshotLegacyDatabaseSchema(database);
    applyLegacyFixtureMigrations(database, manifest, TARGET_DATABASE_IDENTITY);
    const targetSchema = snapshotLegacyDatabaseSchema(database);
    const invoiceColumns = sourceSchema.find(object => object.name === 'invoices').columns.map(column => column.name);
    const revisionCopyFields = targetSchema.find(object => object.name === 'invoice_content_revisions').columns
      .map(column => column.name).filter(name => !['id', 'company_id'].includes(name) && invoiceColumns.includes(name));
    assert.equal(revisionCopyFields.length, 64);
    return { schemaVersion: 1, migrations: migrationIdentities(manifest), sourceSchema, targetSchema, revisionCopyFields };
  } finally { database.close(); }
}

export function generateLegacyWorkReportsExtension() {
  return generateSchemaExtension(generateLegacyDatabaseContract(), 41).extension;
}

export function generateLegacyVisibilityExtension() {
  return generateSchemaExtension(generateLegacyFiscalYearTarget(), 43).extension;
}

export function generateLegacyInterestExtension() {
  const previous = generateSchemaExtension(generateLegacyFiscalYearTarget(), 43);
  return generateSchemaExtension(previous, 44).extension;
}

function generateSchemaExtension(historical, targetCount) {
  const manifest = readMigrationManifest(migrationRoot).slice(0, targetCount);
  assert.equal(manifest.length, targetCount);
  const database = new DatabaseSync(':memory:');
  try {
    database.exec('PRAGMA foreign_keys = ON');
    applyLegacyFixtureMigrations(database, manifest, fixtureTargetIdentity(targetCount));
    const targetSchema = snapshotLegacyDatabaseSchema(database);
    const historicalObjects = new Set(historical.targetSchema.map(entry => `${entry.type}:${entry.name}`));
    const wasPresent = entry => historicalObjects.has(`${entry.type}:${entry.name}`);
    assert.deepEqual(targetSchema.filter(wasPresent), historical.targetSchema);
    const migrations = migrationIdentities(manifest);
    assert.deepEqual(migrations.slice(0, historical.migrations.length), historical.migrations);
    return {
      migrations,
      targetSchema,
      extension: {
        schemaVersion: 1,
        migrations: migrations.slice(historical.migrations.length),
        addedSchema: targetSchema.filter(entry => !wasPresent(entry)),
      },
    };
  } finally { database.close(); }
}

export function generateLegacyFiscalYearTarget() {
  const manifest = readMigrationManifest(migrationRoot).slice(0, 42);
  assert.equal(manifest.length, 42);
  const database = new DatabaseSync(':memory:');
  try {
    database.exec('PRAGMA foreign_keys = ON');
    applyLegacyFixtureMigrations(database, manifest, FISCAL_YEAR_TARGET_DATABASE_IDENTITY);
    const targetSchema = snapshotLegacyDatabaseSchema(database);
    const settings = targetSchema.find(entry => entry.type === 'table' && entry.name === 'invoice_numbering_settings');
    const migrations = migrationIdentities(manifest);
    return {
      extension: { schemaVersion: 1, migration: migrations.at(-1), settingsSqlSha256: settings.sqlSha256 },
      migrations,
      targetSchema,
    };
  } finally { database.close(); }
}

async function fixtureTargetManifest(targetCount) {
  const historical = await readVerifiedLegacyFixtureMigrationPrefix();
  if ([41, 42, 43, 44].includes(targetCount)) return readMigrationManifest(migrationRoot).slice(0, targetCount);
  assert.ok([38, 39].includes(targetCount));
  return historical.slice(0, targetCount);
}

export function fixtureTargetIdentity(targetCount) {
  if (targetCount === 43 || targetCount === 44) return VISIBILITY_TARGET_DATABASE_IDENTITY;
  if (targetCount === 42) return FISCAL_YEAR_TARGET_DATABASE_IDENTITY;
  return targetCount === 41 ? WORK_REPORTS_TARGET_DATABASE_IDENTITY : TARGET_DATABASE_IDENTITY;
}

export async function createLegacyDatabasePackageFixture(installRoot, { targetCount = 39 } = {}) {
  const manifest = await fixtureTargetManifest(targetCount);
  const sqlRoot = resolve(installRoot, 'resources/backend/dist/database/migrations');
  await mkdir(sqlRoot, { recursive: true });
  for (const entry of manifest) {
    await writeFile(resolve(sqlRoot, entry.fileName), entry.content, { flag: 'wx' });
  }
  await writeLegacyDatabaseBuildInfoFixture(installRoot, { ...fixtureTargetIdentity(targetCount),
    schemaVersion: 1, buildDirty: false, buildCreatedAt: timestamp });
}

export async function writeLegacyDatabaseBuildInfoFixture(installRoot, buildInfo) {
  const stage = await mkdtemp(resolve(tmpdir(), 'eky-legacy-build-info-'));
  try {
    await mkdir(resolve(stage, 'dist'));
    await writeFile(resolve(stage, 'dist/build-info.json'), JSON.stringify(buildInfo));
    await mkdir(resolve(installRoot, 'resources'), { recursive: true });
    await createPackage(stage, resolve(installRoot, 'resources/app.asar'));
  } finally { await rm(stage, { recursive: true, force: true }); }
}

function insertFixtureRow(database, table, overrides) {
  const columns = database.prepare(`PRAGMA table_info("${table}")`).all();
  const values = Object.fromEntries(columns.filter(column => column.notnull && column.dflt_value === null)
    .map(column => [column.name, column.type === 'INTEGER' ? 0 : 'synthetic']));
  Object.assign(values, overrides);
  const names = Object.keys(values);
  database.prepare(`INSERT INTO "${table}" (${names.map(name => `"${name}"`).join(',')}) VALUES (${names.map(() => '?').join(',')})`)
    .run(...names.map(name => values[name]));
}

function seedLegacyFixture(database, pdf) {
  const invoice = { company_id: 'synthetic-company', invoice_kind: 'standard',
    credited_invoice_id: null, status: 'sent', customer_id: 'customer-one', customer_type_snapshot: 'company',
    billing_recipient_customer_type_snapshot: 'company', invoice_date: '2026-09-04', due_date: '2026-09-18',
    price_input_mode: 'net', tax_treatment: 'normalVat', tax_treatment_label_snapshot: '', tax_legal_basis_snapshot: '',
    reference_number: null, reference_number_type: null, series_key: 'default', sequence_scope: 'calendar-year:2026',
    numbering_mode: 'calendarYearSequence', total_net_cents: 100, total_vat_cents: 25, total_gross_cents: 125,
    created_at: timestamp, approved_at: timestamp, updated_at: timestamp };
  for (const [id, sequence_number, status, invoice_kind, credited_invoice_id, company_id] of [
    ['invoice-one', 1, 'sent', 'standard', null, 'synthetic-company'],
    ['invoice-reopened', 2, 'reopened_for_edit', 'standard', null, 'synthetic-company'],
    ['invoice-credit', 3, 'approved', 'credit', 'invoice-one', 'synthetic-company'],
    ['invoice-foreign', 4, 'approved', 'standard', null, 'foreign-company'],
  ]) {
    const source_draft_id = `draft-${id}`;
    insertFixtureRow(database, 'invoice_drafts', { id: source_draft_id, company_id, customer_id: 'customer-one',
      status: 'draft', invoice_kind, invoice_date: '2026-09-04', due_date: '2026-09-18', price_input_mode: 'net' });
    insertFixtureRow(database, 'invoices', { ...invoice, id, sequence_number, invoice_number: `2026000${sequence_number}`,
      source_draft_id, status, invoice_kind, credited_invoice_id, company_id });
  }
  const line = { line_order: 1, code: 'SYNTHETIC', description: 'Synthetic item', quantity_hundredths: 100,
    unit: 'h', unit_price_cents: 100, vat_rate_basis_points: 2500, discount_type: 'none', discount_value: 0,
    base_cents: 100, discount_cents: 0, net_cents: 100, vat_cents: 25, gross_cents: 125, created_at: timestamp };
  insertFixtureRow(database, 'invoice_lines', { ...line, id: 'line-one', invoice_id: 'invoice-one', source_invoice_line_id: null });
  insertFixtureRow(database, 'invoice_lines', { ...line, id: 'line-credit', invoice_id: 'invoice-credit', source_invoice_line_id: 'line-one' });
  insertFixtureRow(database, 'invoice_documents', { id: 'document-one', company_id: 'synthetic-company', invoice_id: 'invoice-one',
    document_type: 'approved_invoice_pdf', file_name: 'approved-invoice.pdf', storage_path: LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH,
    mime_type: 'application/pdf', sha256: createHash('sha256').update(pdf).digest('hex'), size_bytes: pdf.length, created_at: timestamp });
  insertFixtureRow(database, 'invoice_delivery_events', { id: 'event-one', company_id: 'synthetic-company', invoice_id: 'invoice-one',
    document_id: 'document-one', delivery_method: 'email', provider: 'smtp', status: 'outcomeUnknown', created_at: timestamp });
}

export async function createLegacyDatabaseFixture(root, { longPath = false, targetCount = 39 } = {}) {
  const manifest = await fixtureTargetManifest(targetCount);
  const sourceRoot = resolve(root, 'source');
  const targetRoot = longPath ? resolve(root, ...Array.from({ length: 12 }, (_, index) => `long-synthetic-component-${index}`), 'target') : resolve(root, 'target');
  const sourceProfile = createDesktopProfilePaths(sourceRoot);
  const targetProfile = createDesktopProfilePaths(targetRoot);
  const paths = { sourceDataRoot: dirname(sourceProfile.databaseFilePath), sourceStorageRoot: resolve(sourceProfile.runtimeRoot, 'storage'),
    targetDataRoot: dirname(targetProfile.databaseFilePath), targetStorageRoot: resolve(targetProfile.runtimeRoot, 'storage') };
  for (const directory of Object.values(paths)) await mkdir(directory, { recursive: true });
  const pdf = Buffer.from('%PDF-synthetic-approved-invoice');
  for (const profile of [sourceProfile, targetProfile]) {
    const file = resolve(profile.invoiceDocumentStorageRoot, LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, pdf);
  }
  let database = new DatabaseSync(toNamespacedPath(resolve(paths.sourceDataRoot, 'eky.sqlite')));
  try {
    database.exec('PRAGMA foreign_keys = ON');
    applyLegacyFixtureMigrations(database, manifest.slice(0, 38), SOURCE_DATABASE_IDENTITY);
    seedLegacyFixture(database, pdf);
    if (targetCount === 44) {
      insertFixtureRow(database, 'invoice_payment_settings', {
        company_id: 'synthetic-company', default_late_payment_interest_basis_points: 100000,
        default_reminder_period_days: 14, created_at: timestamp, updated_at: timestamp,
      });
      database.exec("UPDATE invoice_drafts SET late_payment_interest_basis_points = 12345 WHERE id = 'draft-invoice-one'");
      database.exec("UPDATE invoices SET late_payment_interest_basis_points = 12345 WHERE id = 'invoice-one'");
    }
    if (targetCount >= 42) {
      const settings = { company_id: 'synthetic-company', fiscal_year_start_month: 1, sequence_padding: 4,
        first_sequence_number: 1, created_at: timestamp, updated_at: timestamp };
      insertFixtureRow(database, 'invoice_numbering_settings', {
        ...settings, series_key: 'default', mode: 'calendarYearSequence',
      });
      insertFixtureRow(database, 'invoice_numbering_settings', {
        ...settings, series_key: 'december', mode: 'fiscalYearSequence', fiscal_year_start_month: 12,
      });
    }
  } finally { database.close(); }
  await copyFile(resolve(paths.sourceDataRoot, 'eky.sqlite'), resolve(paths.targetDataRoot, 'eky.sqlite'));
  if (targetCount > 38) {
    database = new DatabaseSync(toNamespacedPath(resolve(paths.targetDataRoot, 'eky.sqlite')));
    try {
      database.exec('PRAGMA foreign_keys = ON');
      applyLegacyFixtureMigrations(database, manifest, fixtureTargetIdentity(targetCount));
    } finally { database.close(); }
  }
  return paths;
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--write-contract') {
  await writeFile(new URL('./legacyUpgradeDatabase038To039.contract.json', import.meta.url),
    `${JSON.stringify(generateLegacyDatabaseContract(), null, 2)}\n`, { flag: 'wx' });
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--write-work-reports-extension') {
  await writeFile(new URL('./legacyUpgradeDatabase040To041.extension.json', import.meta.url),
    `${JSON.stringify(generateLegacyWorkReportsExtension(), null, 2)}\n`, { flag: 'wx' });
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--write-fiscal-year-extension') {
  await writeFile(new URL('./legacyUpgradeDatabase042.extension.json', import.meta.url),
    `${JSON.stringify(generateLegacyFiscalYearTarget().extension, null, 2)}\n`, { flag: 'wx' });
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--write-visibility-extension') {
  await writeFile(new URL('./legacyUpgradeDatabase043.extension.json', import.meta.url),
    `${JSON.stringify(generateLegacyVisibilityExtension(), null, 2)}\n`, { flag: 'wx' });
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--write-interest-extension') {
  await writeFile(new URL('./legacyUpgradeDatabase044.extension.json', import.meta.url),
    `${JSON.stringify(generateLegacyInterestExtension(), null, 2)}\n`, { flag: 'wx' });
}
