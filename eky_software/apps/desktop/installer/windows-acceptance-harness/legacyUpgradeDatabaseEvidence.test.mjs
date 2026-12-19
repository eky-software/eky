import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, toNamespacedPath } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createPackageFromStreams } from '@electron/asar';

import { createClosedDirectoryInventory, inventoriesMatch } from './closedDirectoryInventory.mjs';
import { createLegacyDatabaseFixture, createLegacyDatabasePackageFixture, generateLegacyDatabaseContract,
  fixtureTargetIdentity, generateLegacyFiscalYearTarget, generateLegacyVisibilityExtension, generateLegacyInterestExtension,
  generateLegacyWorkReportsExtension, LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH, TARGET_DATABASE_IDENTITY,
  WORK_REPORTS_TARGET_DATABASE_IDENTITY, writeLegacyDatabaseBuildInfoFixture } from './legacyUpgradeDatabaseEvidence.fixture.mjs';
import { isLegacyDatabaseProof, readLegacyDatabaseContract, readLegacyDatabasePackageBinding,
  readLegacyDatabaseTargetContract, verifyLegacyUpgradeDatabaseEvidence } from './legacyUpgradeDatabaseEvidence.mjs';

async function fixture(t, options) {
  const root = await mkdtemp(resolve(tmpdir(), 'eky-legacy-database-proof-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const paths = await createLegacyDatabaseFixture(root, options);
  const count = options?.targetCount ?? 39;
  const { contract, contractSha256 } = await readLegacyDatabaseTargetContract(count);
  const identity = fixtureTargetIdentity(count);
  return { root, paths, contract, input: { ...paths, packageBinding: {
    ...identity, contractSha256, migrationCount: count,
    migrationChainSha256: contract.migrations[count - 1].chainSha256,
  } } };
}

function changeDatabase(path, sql) {
  const database = new DatabaseSync(toNamespacedPath(path));
  try { database.exec('PRAGMA foreign_keys = OFF'); database.exec(sql); }
  finally { database.close(); }
}

function changeWithoutGuard(path, guard, sql) {
  const database = new DatabaseSync(toNamespacedPath(path));
  try {
    database.exec('PRAGMA foreign_keys = OFF');
    const original = database.prepare('SELECT sql FROM sqlite_schema WHERE name = ?').get(guard).sql;
    database.exec(`DROP TRIGGER "${guard}"`);
    database.exec(sql);
    database.exec(original);
  } finally { database.close(); }
}

test('038/039 contract is independently regenerated from the unchanged SQL in an empty database', async () => {
  const { contract } = await readLegacyDatabaseContract();
  assert.deepEqual(generateLegacyDatabaseContract(), contract);
  assert.equal(contract.revisionCopyFields.length, 64);
  assert.ok(contract.targetSchema.some(object => object.name === 'invoice_revision_update_guard'));
});

test('source fixture loading leaves no JavaScript-to-TypeScript resolver behind', async () => {
  const fixtureUrl = new URL('./legacyUpgradeDatabaseEvidence.fixture.mjs', import.meta.url);
  const metadataUrl = new URL('../../../backend/src/database/migration/migrationMetadata.ts', import.meta.url);
  const probe = `
    import assert from 'node:assert/strict';
    const fixture = await import(${JSON.stringify(fixtureUrl.href)});
    assert.equal(fixture.generateLegacyDatabaseContract().migrations.length, 39);
    const { registerHooks } = await import('node:module');
    let resolutions = 0;
    const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
      if (specifier === 'synthetic-metadata-import') {
        resolutions += 1;
        return nextResolve('../connection/isSqliteMemoryError.js', {
          ...context, parentURL: ${JSON.stringify(metadataUrl.href)},
        });
      }
      return nextResolve(specifier, context);
    } });
    try {
      await assert.rejects(import('synthetic-metadata-import'), { code: 'ERR_MODULE_NOT_FOUND' });
      assert.equal(resolutions, 1);
    } finally { hooks.deregister(); }
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    encoding: 'utf8', timeout: 10_000, maxBuffer: 4096, windowsHide: true,
  });
  assert.equal(child.error?.code ?? null, null);
  assert.equal(child.signal, null);
  assert.equal(child.status, 0, 'isolated source fixture resolution failed');
});

test('real 039 SQL fails the old byte condition but passes complete readonly content proof', async t => {
  const value = await fixture(t);
  const beforeSource = await createClosedDirectoryInventory(value.paths.sourceDataRoot);
  const beforeTarget = await createClosedDirectoryInventory(value.paths.targetDataRoot);
  const beforeStorage = await Promise.all([value.paths.sourceStorageRoot, value.paths.targetStorageRoot]
    .map(root => createClosedDirectoryInventory(root)));
  assert.equal(inventoriesMatch(beforeSource, beforeTarget), false);
  const proof = await verifyLegacyUpgradeDatabaseEvidence(value.input);
  assert.equal(proof.mode, 'migration038To039');
  assert.equal(proof.buildRevision, TARGET_DATABASE_IDENTITY.buildRevision);
  assert.deepEqual(await createClosedDirectoryInventory(value.paths.sourceDataRoot), beforeSource);
  assert.deepEqual(await createClosedDirectoryInventory(value.paths.targetDataRoot), beforeTarget);
  assert.deepEqual(await Promise.all([value.paths.sourceStorageRoot, value.paths.targetStorageRoot]
    .map(root => createClosedDirectoryInventory(root))), beforeStorage);
});

test('same-chain proof preserves the whole database byte condition', async t => {
  const value = await fixture(t, { targetCount: 38 });
  assert.equal((await verifyLegacyUpgradeDatabaseEvidence(value.input)).mode, 'sameChain');
  changeDatabase(resolve(value.paths.targetDataRoot, 'eky.sqlite'), 'PRAGMA user_version = 99');
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseOriginalContentChanged/);
});

test('the 040/041 extension independently reproduces the exact schema additions', async () => {
  const pinned = JSON.parse(await readFile(new URL('./legacyUpgradeDatabase040To041.extension.json', import.meta.url), 'utf8'));
  assert.deepEqual(generateLegacyWorkReportsExtension(), pinned);
  const historic = await readLegacyDatabaseContract();
  const current = await readLegacyDatabaseTargetContract(41);
  assert.deepEqual(current.contract.migrations.slice(0, 39), historic.contract.migrations);
  assert.deepEqual(current.contract.sourceSchema, historic.contract.sourceSchema);
  assert.notEqual(current.contractSha256, historic.contractSha256);
});

test('the 042 extension independently reproduces the full target schema and migration chain', async () => {
  const pinned = JSON.parse(await readFile(new URL('./legacyUpgradeDatabase042.extension.json', import.meta.url), 'utf8'));
  const generated = generateLegacyFiscalYearTarget();
  assert.deepEqual(generated.extension, pinned);
  const previous = await readLegacyDatabaseTargetContract(41);
  const current = await readLegacyDatabaseTargetContract(42);
  assert.deepEqual(current.contract.targetSchema, generated.targetSchema);
  assert.deepEqual(current.contract.migrations, generated.migrations);
  assert.deepEqual(current.contract.migrations.slice(0, 41), previous.contract.migrations);
  assert.deepEqual(current.contract.sourceSchema, previous.contract.sourceSchema);
  assert.notEqual(current.contractSha256, previous.contractSha256);
});

test('the 043 extension preserves 042 and independently reproduces all additions', async () => {
  const pinned = JSON.parse(await readFile(new URL('./legacyUpgradeDatabase043.extension.json', import.meta.url), 'utf8'));
  assert.deepEqual(generateLegacyVisibilityExtension(), pinned);
  const previous = await readLegacyDatabaseTargetContract(42);
  const current = await readLegacyDatabaseTargetContract(43);
  assert.deepEqual(current.contract.migrations, [...previous.contract.migrations, ...pinned.migrations]);
  assert.deepEqual(current.contract.sourceSchema, previous.contract.sourceSchema);
  assert.deepEqual(current.contract.targetSchema.filter(entry => !entry.table.startsWith('invoice_list_')),
    previous.contract.targetSchema);
  assert.deepEqual(current.contract.targetSchema.filter(entry => entry.table.startsWith('invoice_list_')), pinned.addedSchema);
  assert.notEqual(current.contractSha256, previous.contractSha256);
});

test('the 044 extension adds only the new interest guards to the exact 043 schema', async () => {
  const pinned = JSON.parse(await readFile(new URL('./legacyUpgradeDatabase044.extension.json', import.meta.url), 'utf8'));
  assert.deepEqual(generateLegacyInterestExtension(), pinned);
  const previous = await readLegacyDatabaseTargetContract(43);
  const current = await readLegacyDatabaseTargetContract(44);
  assert.deepEqual(current.contract.migrations, [...previous.contract.migrations, ...pinned.migrations]);
  assert.deepEqual(current.contract.sourceSchema, previous.contract.sourceSchema);
  assert.deepEqual(current.addedTables, previous.addedTables);
  assert.deepEqual(current.contract.targetSchema.filter(entry => !entry.name.includes('_limit_interest_')),
    previous.contract.targetSchema);
  assert.deepEqual(current.contract.targetSchema.filter(entry => entry.name.includes('_limit_interest_')), pinned.addedSchema);
  assert.notEqual(current.contractSha256, previous.contractSha256);
});

for (const [targetCount, expectedMode] of [
  [42, 'migration038To042'], [43, 'migration038To043'], [44, 'migration038To044'],
]) {
  test(`the package binds the exact 038 to 0${targetCount} proof and rejects altered SQL and unknown successors`, async t => {
    const value = await fixture(t, { targetCount });
    const installRoot = resolve(value.root, 'package');
    await createLegacyDatabasePackageFixture(installRoot, { targetCount });
    const identity = { ...fixtureTargetIdentity(targetCount), buildRevision: 'b'.repeat(40) };
    const packageBinding = await readLegacyDatabasePackageBinding(installRoot, identity);
    assert.deepEqual(packageBinding, value.input.packageBinding);
    const proof = await verifyLegacyUpgradeDatabaseEvidence({ ...value.input, packageBinding });
    assert.equal(proof.mode, expectedMode);
    assert.equal(proof.targetChainSha256, value.contract.migrations[targetCount - 1].chainSha256);
    assert.ok(isLegacyDatabaseProof(proof));
    const sqlRoot = resolve(installRoot, 'resources/backend/dist/database/migrations');
    const file = resolve(sqlRoot, value.contract.migrations[targetCount - 1].fileName);
    const sql = await readFile(file);
    const reject = () => assert.rejects(readLegacyDatabasePackageBinding(installRoot, identity),
      { message: 'legacyDatabasePackageBindingInvalid' });
    await writeFile(file, Buffer.concat([sql, Buffer.from('\n-- synthetic change\n')]));
    await reject();
    await writeFile(file, sql);
    await writeFile(resolve(sqlRoot, `0${targetCount + 1}_unknown.sql`), 'SELECT 1;');
    await reject();
  });
}

for (const [description, sql, code] of [
  ['missing interest guard', 'DROP TRIGGER invoice_drafts_limit_interest_update', 'legacyDatabaseSchemaInvalid'],
  ['changed historical default', 'UPDATE invoice_payment_settings SET default_late_payment_interest_basis_points = 10000',
    'legacyDatabaseOriginalContentChanged'],
  ['changed historical draft', "UPDATE invoice_drafts SET late_payment_interest_basis_points = 10000 WHERE id = 'draft-invoice-one'",
    'legacyDatabaseOriginalContentChanged'],
  ['unexpected visibility data', "INSERT INTO invoice_list_hidden VALUES ('synthetic-company', 'invoice-one', 'created', 'owner')",
    'legacyDatabaseOriginalContentChanged'],
  ['044 metadata from another build', "UPDATE schema_migration_metadata SET recorded_build_revision = 'cccccccccccc' WHERE migration_name LIKE '044_%'",
    'legacyDatabaseLedgerInvalid'],
]) {
  test(`the 038 to 044 proof rejects ${description}`, async t => {
    const value = await fixture(t, { targetCount: 44 });
    changeDatabase(resolve(value.paths.targetDataRoot, 'eky.sqlite'), sql);
    await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), { message: code });
  });
}

for (const [description, sql, code] of [
  ['a hidden invoice', "INSERT INTO invoice_list_hidden VALUES ('synthetic-company', 'invoice-one', 'created', 'owner')",
    'legacyDatabaseOriginalContentChanged'],
  ['an unexpected preference', "INSERT INTO invoice_list_preferences VALUES ('synthetic-company', 0, 'created', 'owner')",
    'legacyDatabaseOriginalContentChanged'],
  ['an unexpected audit event', "INSERT INTO invoice_list_visibility_events VALUES ('event', 'synthetic-company', 'invoice-one', 'owner', 'created', 1)",
    'legacyDatabaseOriginalContentChanged'],
  ['missing audit guard', 'DROP TRIGGER invoice_list_visibility_events_prevent_delete', 'legacyDatabaseSchemaInvalid'],
  ['changed fiscal year label', "UPDATE invoice_numbering_settings SET fiscal_year_label = 'end' WHERE series_key = 'december'",
    'legacyDatabaseOriginalContentChanged'],
  ['changed work report clock', 'UPDATE work_report_receipt_elapsed_clock SET observed_ms = 1', 'legacyDatabaseOriginalContentChanged'],
  ['043 metadata from another build', "UPDATE schema_migration_metadata SET recorded_build_revision = 'cccccccccccc' WHERE migration_name LIKE '043_%'",
    'legacyDatabaseLedgerInvalid'],
]) {
  test(`the 038 to 043 proof rejects ${description}`, async t => {
    const value = await fixture(t, { targetCount: 43 });
    changeDatabase(resolve(value.paths.targetDataRoot, 'eky.sqlite'), sql);
    await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), { message: code });
  });
}

for (const [description, sql, code] of [
  ['changed fiscal year label', "UPDATE invoice_numbering_settings SET fiscal_year_label = 'end' WHERE series_key = 'december'", 'legacyDatabaseOriginalContentChanged'],
  ['changed original fiscal year month', "UPDATE invoice_numbering_settings SET fiscal_year_start_month = 2 WHERE series_key = 'december'", 'legacyDatabaseOriginalContentChanged'],
  ['removed series', "DELETE FROM invoice_numbering_settings WHERE series_key = 'december'", 'legacyDatabaseOriginalContentChanged'],
  ['missing series guard', 'DROP TRIGGER invoice_numbering_settings_immutable_update', 'legacyDatabaseSchemaInvalid'],
  ['changed work report clock', 'UPDATE work_report_receipt_elapsed_clock SET observed_ms = 1', 'legacyDatabaseOriginalContentChanged'],
  ['042 metadata from another build', "UPDATE schema_migration_metadata SET recorded_build_revision = 'cccccccccccc' WHERE migration_name LIKE '042_%'", 'legacyDatabaseLedgerInvalid'],
]) {
  test(`the 038 to 042 proof rejects ${description}`, async t => {
    const value = await fixture(t, { targetCount: 42 });
    changeDatabase(resolve(value.paths.targetDataRoot, 'eky.sqlite'), sql);
    await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), { message: code });
  });
}

test('the package binds the exact 038 to 041 readonly proof', async t => {
  const value = await fixture(t, { targetCount: 41 });
  const installRoot = resolve(value.root, 'package');
  await createLegacyDatabasePackageFixture(installRoot, { targetCount: 41 });
  const identity = { ...WORK_REPORTS_TARGET_DATABASE_IDENTITY, buildRevision: 'b'.repeat(40) };
  const packageBinding = await readLegacyDatabasePackageBinding(installRoot, identity);
  assert.deepEqual(packageBinding, value.input.packageBinding);
  const proof = await verifyLegacyUpgradeDatabaseEvidence({ ...value.input, packageBinding });
  assert.equal(proof.mode, 'migration038To041');
  assert.equal(proof.targetChainSha256, value.contract.migrations[40].chainSha256);
  assert.ok(isLegacyDatabaseProof(proof));
});

test('the 041 package rejects 040-only, modified or unknown migration chains', async t => {
  const value = await fixture(t, { targetCount: 41 });
  const installRoot = resolve(value.root, 'package');
  await createLegacyDatabasePackageFixture(installRoot, { targetCount: 41 });
  const sqlRoot = resolve(installRoot, 'resources/backend/dist/database/migrations');
  const [workReports, clock] = value.contract.migrations.slice(39).map(entry => resolve(sqlRoot, entry.fileName));
  const reject = () => assert.rejects(readLegacyDatabasePackageBinding(installRoot, WORK_REPORTS_TARGET_DATABASE_IDENTITY),
    { message: 'legacyDatabasePackageBindingInvalid' });
  const clockSql = await readFile(clock);
  await rm(clock);
  await reject();
  await writeFile(clock, clockSql);
  for (const file of [workReports, clock]) {
    const sql = await readFile(file);
    await writeFile(file, Buffer.concat([sql, Buffer.from('\n-- synthetic change\n')]));
    await reject();
    await writeFile(file, sql);
  }
  await writeFile(resolve(sqlRoot, '042_unknown.sql'), 'SELECT 1;');
  await reject();
});

for (const [description, sql, code] of [
  ['modified invoice data', "UPDATE invoice_drafts SET note = 'synthetic change'", 'legacyDatabaseOriginalContentChanged'],
  ['unrecognized schema', 'CREATE TABLE synthetic_extra(id INTEGER)', 'legacyDatabaseSchemaInvalid'],
  ['work report contents', `INSERT INTO work_reports(company_id, report_id, report_schema_version, original_json,
    source_environment_id, source_cloud_company_id, submitted_by_uid, cloud_received_at, local_imported_at, original_title)
    VALUES ('synthetic', '00000000-0000-4000-8000-000000000000', 1, '{}', 'synthetic', 'synthetic', 'synthetic',
      '2026-09-04T08:00:00.000000Z', '2026-09-04T08:00:00.000Z', 'Synthetic report')`, 'legacyDatabaseOriginalContentChanged'],
  ['deleted clock singleton', 'DELETE FROM work_report_receipt_elapsed_clock', 'legacyDatabaseOriginalContentChanged'],
  ['changed clock singleton', 'UPDATE work_report_receipt_elapsed_clock SET observed_ms = 1', 'legacyDatabaseOriginalContentChanged'],
  ['040 metadata from another build', "UPDATE schema_migration_metadata SET recorded_build_revision = 'cccccccccccc' WHERE migration_name LIKE '040_%'", 'legacyDatabaseLedgerInvalid'],
  ['041 metadata from another release', "UPDATE schema_migration_metadata SET recorded_app_version = '0.2.7' WHERE migration_name LIKE '041_%'", 'legacyDatabaseLedgerInvalid'],
]) {
  test(`the 038 to 041 proof rejects ${description}`, async t => {
    const value = await fixture(t, { targetCount: 41 });
    changeDatabase(resolve(value.paths.targetDataRoot, 'eky.sqlite'), sql);
    await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), { message: code });
  });
}

for (const [name, sql, cause] of [
  ['changed old draft value', "UPDATE invoice_drafts SET note = 'changed old value'", 'legacyDatabaseOriginalContentChanged'],
  ['changed old value storage type', "UPDATE invoice_drafts SET note = CAST(note AS BLOB)", 'legacyDatabaseOriginalContentChanged'],
  ['missing old invoice row', "DELETE FROM invoices WHERE id = 'invoice-reopened'", 'legacyDatabaseSchemaInvalid'],
  ['extra old row', `INSERT INTO invoice_drafts(id,company_id,customer_id,status,invoice_date,due_date,payment_term_days,price_input_mode,subject,order_number,note,net_total_cents,vat_total_cents,gross_total_cents,created_at,updated_at)
    SELECT 'extra-draft',company_id,customer_id,status,invoice_date,due_date,payment_term_days,price_input_mode,subject,order_number,note,net_total_cents,vat_total_cents,gross_total_cents,created_at,updated_at FROM invoice_drafts LIMIT 1`, 'legacyDatabaseOriginalContentChanged'],
  ['extra schema table', 'CREATE TABLE extra_table(id INTEGER)', 'legacyDatabaseSchemaInvalid'],
  ['missing immutable trigger with unchanged rows', 'DROP TRIGGER invoice_revision_update_guard', 'legacyDatabaseSchemaInvalid'],
  ['missing old metadata', "DELETE FROM schema_migration_metadata WHERE migration_name LIKE '001_%'", 'legacyDatabaseLedgerInvalid'],
  ['old ledger changed', "UPDATE schema_migrations SET run_at = '2026-09-05T08:00:00.000Z' WHERE name LIKE '001_%'", 'legacyDatabaseLedgerInvalid'],
  ['wrong target build metadata', "UPDATE schema_migration_metadata SET recorded_build_revision = 'cccccccccccc' WHERE migration_name LIKE '039_%'", 'legacyDatabaseLedgerInvalid'],
  ['wrong target release metadata', "UPDATE schema_migration_metadata SET recorded_app_version = '0.2.8' WHERE migration_name LIKE '039_%'", 'legacyDatabaseLedgerInvalid'],
  ['wrong new SQL checksum', "UPDATE schema_migration_metadata SET source_sha256 = printf('%064d',0) WHERE migration_name LIKE '039_%'", 'legacyDatabaseLedgerInvalid'],
  ['wrong new ledger timestamp', "UPDATE schema_migrations SET run_at = '2026-09-05T08:00:00.000Z' WHERE name LIKE '039_%'", 'legacyDatabaseLedgerInvalid'],
  ['noncanonical new timestamp', "UPDATE schema_migrations SET run_at = '2026-09-04T08:00:00Z' WHERE name LIKE '039_%'", 'legacyDatabaseLedgerInvalid'],
  ['missing current revision', "DELETE FROM invoice_current_revisions WHERE invoice_id = 'invoice-one'", 'legacyDatabaseRevisionBindingInvalid'],
  ['current pointer on reopened invoice', `INSERT INTO invoice_current_revisions SELECT company_id,invoice_id,id FROM invoice_content_revisions WHERE invoice_id = 'invoice-reopened'`, 'legacyDatabaseRevisionBindingInvalid'],
  ['valid foreign key pointing at wrong invoice revision', `UPDATE invoice_current_revisions SET revision_id = (SELECT id FROM invoice_content_revisions WHERE invoice_id = 'invoice-reopened') WHERE invoice_id = 'invoice-one'`, 'legacyDatabaseSchemaInvalid'],
]) {
  test(`content proof rejects ${name}`, async t => {
    const value = await fixture(t);
    changeDatabase(resolve(value.paths.targetDataRoot, 'eky.sqlite'), sql);
    await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), error => error.message === cause);
  });
}

for (const [name, guard, sql] of [
  ['snapshot field', 'invoice_revision_update_guard', "UPDATE invoice_content_revisions SET customer_name_snapshot = 'changed snapshot' WHERE invoice_id = 'invoice-one'"],
  ['line content', 'invoice_revision_lines_update_guard', "UPDATE invoice_revision_lines SET description = 'changed line' WHERE line_id = 'line-one'"],
  ['credit origin binding', 'invoice_revision_update_guard', `UPDATE invoice_content_revisions SET credited_invoice_id = 'invoice-reopened',
    credited_revision_id = (SELECT id FROM invoice_content_revisions WHERE invoice_id = 'invoice-reopened'),
    credited_invoice_number_snapshot = '20260002' WHERE invoice_id = 'invoice-credit'`],
  ['missing reopened revision', 'invoice_revision_delete_guard', "DELETE FROM invoice_content_revisions WHERE invoice_id = 'invoice-reopened'"],
  ['unexpected historical VAT', 'invoice_revision_vat_insert_guard', `INSERT INTO invoice_revision_vat_breakdown
    SELECT company_id,invoice_id,id,2500,100,25,125 FROM invoice_content_revisions WHERE invoice_id = 'invoice-one'`],
  ['unproved delivery purpose', 'invoice_delivery_events_binding_no_update', `PRAGMA ignore_check_constraints = ON;
    UPDATE invoice_delivery_events SET send_mode = 'smtpTest'`],
  ['unproved document revision', 'invoice_documents_no_update', `PRAGMA ignore_check_constraints = ON;
    UPDATE invoice_documents SET revision_id = (SELECT id FROM invoice_content_revisions WHERE invoice_id = 'invoice-one')`],
]) {
  test(`content proof rejects ${name} even when the immutable guard is restored`, async t => {
    const value = await fixture(t);
    changeWithoutGuard(resolve(value.paths.targetDataRoot, 'eky.sqlite'), guard, sql);
    await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseRevisionBindingInvalid/);
  });
}

test('every one of the 64 copied header fields is checked without recomputing money', async t => {
  const value = await fixture(t);
  const file = resolve(value.paths.targetDataRoot, 'eky.sqlite');
  const original = await readFile(file);
  for (const field of value.contract.revisionCopyFields) {
    await t.test(field, async () => {
      try {
        const database = new DatabaseSync(toNamespacedPath(file));
        try {
          database.exec('PRAGMA foreign_keys = OFF; PRAGMA ignore_check_constraints = ON');
          const trigger = database.prepare("SELECT sql FROM sqlite_schema WHERE name = 'invoice_revision_update_guard'").get().sql;
          database.exec('DROP TRIGGER invoice_revision_update_guard');
          database.exec(`UPDATE invoice_content_revisions SET "${field}" = CASE typeof("${field}")
            WHEN 'integer' THEN "${field}" + 1 WHEN 'real' THEN "${field}" + 0.5
            WHEN 'null' THEN 'synthetic-change' ELSE 'synthetic-change' END WHERE invoice_id = 'invoice-one'`);
          database.exec(trigger);
        } finally { database.close(); }
        await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input));
      }
      finally { await writeFile(file, original); }
    });
  }
});

test('extra revision for an existing invoice is rejected even with valid foreign keys', async t => {
  const value = await fixture(t);
  const columns = value.contract.targetSchema.find(object => object.name === 'invoice_content_revisions').columns.map(column => column.name);
  changeWithoutGuard(resolve(value.paths.targetDataRoot, 'eky.sqlite'), 'invoice_revision_legacy_insert_guard',
    `INSERT INTO invoice_content_revisions (${columns.map(column => `"${column}"`).join(',')})
    SELECT ${columns.map(column => column === 'id' ? `'${'c'.repeat(32)}'` : `"${column}"`).join(',')}
    FROM invoice_content_revisions WHERE invoice_id = 'invoice-one'`);
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseRevisionBindingInvalid/);
});

for (const suffix of ['-wal', '-shm', '-journal']) {
  test(`unresolved ${suffix} is rejected before SQLite opens it`, async t => {
    const value = await fixture(t);
    await writeFile(resolve(value.paths.targetDataRoot, `eky.sqlite${suffix}`), 'synthetic-sidecar');
    await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseReadOnlyInvalid/);
  });
}

test('PDF bytes, size and database catalog closure are required', async t => {
  const value = await fixture(t);
  await writeFile(resolve(value.paths.targetStorageRoot, 'invoices', LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH), '%PDF-changed');
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseCatalogInvalid/);
});

test('unregistered PDF is not silently ignored', async t => {
  const value = await fixture(t);
  await writeFile(resolve(value.paths.targetStorageRoot, 'unregistered.pdf'), '%PDF-extra');
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseCatalogInvalid/);
});

test('catalog paths are relative to the module root, not the whole runtime storage', async t => {
  const value = await fixture(t);
  for (const dataRoot of [value.paths.sourceDataRoot, value.paths.targetDataRoot]) {
    const database = new DatabaseSync(toNamespacedPath(resolve(dataRoot, 'eky.sqlite')), { readOnly: true });
    try {
      assert.equal(database.prepare('SELECT storage_path FROM invoice_documents').get().storage_path,
        LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH);
    } finally { database.close(); }
  }
  const files = await createClosedDirectoryInventory(value.paths.targetStorageRoot);
  assert.ok(files.some(entry => entry.relativePath === `invoices/${LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH}`));
  assert.equal((await verifyLegacyUpgradeDatabaseEvidence(value.input)).mode, 'migration038To039');
});

test('matching PDF outside the module root does not satisfy its catalog reference', async t => {
  const value = await fixture(t);
  const outside = resolve(value.paths.targetStorageRoot, LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH);
  await mkdir(resolve(outside, '..'), { recursive: true });
  await rename(resolve(value.paths.targetStorageRoot, 'invoices', LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH), outside);
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseCatalogInvalid/);
});

test('unregistered PDF inside the module root is not silently ignored', async t => {
  const value = await fixture(t);
  await writeFile(resolve(value.paths.targetStorageRoot, 'invoices', 'unregistered.pdf'), '%PDF-extra');
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseCatalogInvalid/);
});

for (const storagePath of [`invoices/${LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH}`, '../approved-invoice.pdf', '/approved-invoice.pdf']) {
  test(`catalog rejects a non-module-relative reference: ${storagePath}`, async t => {
    const value = await fixture(t);
    const sql = `UPDATE invoice_documents SET storage_path = '${storagePath}'`;
    changeDatabase(resolve(value.paths.sourceDataRoot, 'eky.sqlite'), sql);
    changeWithoutGuard(resolve(value.paths.targetDataRoot, 'eky.sqlite'), 'invoice_documents_no_update', sql);
    await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseCatalogInvalid/);
  });
}

test('missing referenced PDF is rejected without mutating the remaining storage', async t => {
  const value = await fixture(t);
  await rm(resolve(value.paths.targetStorageRoot, 'invoices', LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH));
  const before = await createClosedDirectoryInventory(value.paths.targetStorageRoot);
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseCatalogInvalid/);
  assert.deepEqual(await createClosedDirectoryInventory(value.paths.targetStorageRoot), before);
});

test('same-size PDF with different bytes still fails its checksum', async t => {
  const value = await fixture(t);
  const file = resolve(value.paths.targetStorageRoot, 'invoices', LEGACY_FIXTURE_DOCUMENT_STORAGE_PATH);
  const bytes = await readFile(file);
  bytes[bytes.length - 1] ^= 1;
  await writeFile(file, bytes);
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseCatalogInvalid/);
});

test('matching PDF checksum cannot hide an incorrect catalog size', async t => {
  const value = await fixture(t);
  const sql = 'UPDATE invoice_documents SET size_bytes = size_bytes + 1';
  changeDatabase(resolve(value.paths.sourceDataRoot, 'eky.sqlite'), sql);
  changeWithoutGuard(resolve(value.paths.targetDataRoot, 'eky.sqlite'), 'invoice_documents_no_update', sql);
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseCatalogInvalid/);
});

test('reader-induced file mutation is rejected by the after-close inventory', async t => {
  const value = await fixture(t);
  const close = DatabaseSync.prototype.close;
  let closes = 0;
  t.mock.method(DatabaseSync.prototype, 'close', function () {
    close.call(this);
    if (++closes === 1) appendFileSync(resolve(value.paths.targetDataRoot, 'eky.sqlite'), 'synthetic-mutation');
  });
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence(value.input), /legacyDatabaseReadOnlyInvalid/);
});

test('long Windows database paths use the same readonly proof', async t => {
  const value = await fixture(t, { longPath: true });
  assert.ok(resolve(value.paths.targetDataRoot, 'eky.sqlite').length > 260);
  assert.equal((await verifyLegacyUpgradeDatabaseEvidence(value.input)).mode, 'migration038To039');
});

test('missing or unknown migration package binding fails closed', async t => {
  const value = await fixture(t);
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence({ ...value.input, packageBinding: undefined }), /legacyDatabasePackageBindingInvalid/);
  await assert.rejects(verifyLegacyUpgradeDatabaseEvidence({ ...value.input, packageBinding: { ...value.input.packageBinding, migrationCount: 40 } }), /legacyDatabasePackageBindingInvalid/);
});

test('package binding pins installed SQL and the exact packaged runtime build identity', async t => {
  const value = await fixture(t);
  const installRoot = resolve(value.root, 'package');
  const migrationRoot = resolve(installRoot, 'resources/backend/dist/database/migrations');
  await createLegacyDatabasePackageFixture(installRoot);
  const info = { ...TARGET_DATABASE_IDENTITY, schemaVersion: 1, buildDirty: false, buildCreatedAt: '2026-09-04T08:00:00.000Z' };
  const identity = { ...TARGET_DATABASE_IDENTITY, buildRevision: 'b'.repeat(40) };
  await assert.rejects(readFile(resolve(installRoot, 'resources/app/dist/build-info.json')), error => error.code === 'ENOENT');
  const before = await createClosedDirectoryInventory(installRoot);
  assert.deepEqual(await readLegacyDatabasePackageBinding(installRoot, identity), value.input.packageBinding);
  assert.deepEqual(await createClosedDirectoryInventory(installRoot), before);
  await writeLegacyDatabaseBuildInfoFixture(installRoot, { ...info, buildRevision: 'c'.repeat(12) });
  await assert.rejects(readLegacyDatabasePackageBinding(installRoot, identity), /legacyDatabasePackageBindingInvalid/);
  await writeLegacyDatabaseBuildInfoFixture(installRoot, info);
  await writeFile(resolve(migrationRoot, value.contract.migrations[38].fileName), '-- changed SQL');
  await assert.rejects(readLegacyDatabasePackageBinding(installRoot, identity), /legacyDatabasePackageBindingInvalid/);
});

test('contract imports do not load ASAR, but required package reads fail closed without it', async t => {
  const root = await mkdtemp(resolve(tmpdir(), 'eky-legacy-asar-import-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await createLegacyDatabasePackageFixture(root);
  const before = await createClosedDirectoryInventory(root);
  const moduleUrl = new URL('./legacyUpgradeDatabaseEvidence.mjs', import.meta.url).href;
  const probe = `
    import assert from 'node:assert/strict';
    import { registerHooks } from 'node:module';
    let resolutions = 0;
    registerHooks({ resolve(specifier, context, nextResolve) {
      if (specifier === '@electron/asar') {
        resolutions += 1;
        throw new Error('syntheticAsarUnavailable');
      }
      return nextResolve(specifier, context);
    } });
    const { readLegacyDatabasePackageBinding } = await import(${JSON.stringify(moduleUrl)});
    assert.equal(resolutions, 0);
    await assert.rejects(readLegacyDatabasePackageBinding(${JSON.stringify(root)},
      ${JSON.stringify(TARGET_DATABASE_IDENTITY)}), { message: 'legacyDatabasePackageBindingInvalid' });
    assert.equal(resolutions, 1);
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    encoding: 'utf8', timeout: 10_000, maxBuffer: 4096, windowsHide: true,
  });
  assert.equal(child.error?.code ?? null, null);
  assert.equal(child.signal, null);
  assert.equal(child.status, 0, 'isolated ASAR dependency boundary failed');
  assert.deepEqual(await createClosedDirectoryInventory(root), before);
});

for (const variant of ['missing', 'corrupt', 'oversized']) {
  test(`package binding rejects ${variant} ASAR build-info without unpacked fallback`, async t => {
    const value = await fixture(t);
    const installRoot = resolve(value.root, 'package');
    await createLegacyDatabasePackageFixture(installRoot);
    const info = { ...TARGET_DATABASE_IDENTITY, schemaVersion: 1, buildDirty: false, buildCreatedAt: '2026-09-04T08:00:00.000Z' };
    const fakeRoot = resolve(installRoot, 'resources/app/dist');
    await mkdir(fakeRoot, { recursive: true });
    await writeFile(resolve(fakeRoot, 'build-info.json'), JSON.stringify(info));
    const archive = resolve(installRoot, 'resources/app.asar');
    if (variant === 'missing') await rm(archive);
    if (variant === 'corrupt') await writeFile(archive, 'not-an-asar-archive');
    if (variant === 'oversized') await writeLegacyDatabaseBuildInfoFixture(installRoot, { ...info, padding: 'x'.repeat(128 * 1024) });
    await assert.rejects(readLegacyDatabasePackageBinding(installRoot, TARGET_DATABASE_IDENTITY), /legacyDatabasePackageBindingInvalid/);
  });
}

for (const variant of ['unpacked', 'link', 'directory', 'duplicateKey']) {
  test(`package binding rejects ${variant} ASAR build-info`, async t => {
    const value = await fixture(t);
    const installRoot = resolve(value.root, 'package');
    await createLegacyDatabasePackageFixture(installRoot);
    const info = { ...TARGET_DATABASE_IDENTITY, schemaVersion: 1, buildDirty: false,
      buildCreatedAt: '2026-09-04T08:00:00.000Z' };
    const bytes = Buffer.from(variant === 'duplicateKey'
      ? `{"schemaVersion":1,${JSON.stringify(info).slice(1)}` : JSON.stringify(info));
    const file = { type: 'file', path: 'dist/build-info.json', unpacked: variant === 'unpacked',
      streamGenerator: () => Readable.from([bytes]), stat: { size: bytes.length, mode: 0o100644 } };
    const streams = [{ type: 'directory', path: 'dist', unpacked: false }];
    if (variant === 'directory') streams.push({ type: 'directory', path: file.path, unpacked: false });
    else if (variant === 'link') streams.push({ ...file, path: 'dist/other.json', unpacked: false },
      { type: 'link', path: file.path, symlink: 'other.json', unpacked: false,
        streamGenerator: () => Readable.from([]), stat: { size: 0, mode: 0o120777 } });
    else streams.push(file);
    await createPackageFromStreams(resolve(installRoot, 'resources/app.asar'), streams);
    const before = await createClosedDirectoryInventory(installRoot);
    await assert.rejects(readLegacyDatabasePackageBinding(installRoot, TARGET_DATABASE_IDENTITY),
      /legacyDatabasePackageBindingInvalid/);
    assert.deepEqual(await createClosedDirectoryInventory(installRoot), before);
  });
}
