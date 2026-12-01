import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

import { prepareW6b2HistoricalBackendStage } from './w6b2HistoricalBackendStage.mjs';

const temporaryRoots = [];
const sourceNames = [
  ...Array.from({ length: 37 }, (_, index) => `${String(index + 1).padStart(3, '0')}_fixture.sql`),
  '038_create_invoice_numbering_series_transitions.sql',
];
const targetSuffix = [
  '039_add_invoice_content_revisions.sql',
  '040_create_work_reports.sql',
  '041_work_report_receipt_retention_clock.sql',
];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      rm(root, { force: true, recursive: true }),
    ),
  );
});

test('cuts the source stage at the invoice seed schema for both the original and current target', async () => {
  for (const suffix of [targetSuffix.slice(0, 1), targetSuffix]) {
    const fixture = await createFixture([...sourceNames, ...suffix]);
    const target = await createFixture([...sourceNames, ...suffix]);

    const result = await prepareW6b2HistoricalBackendStage(fixture.root);

    assert.deepEqual(result, {
      remainingMigrationCount: 38,
      removedMigrations: suffix.map((fileName) => ({
        fileName,
        sourceSha256: createHash('sha256').update(`${fileName}\n`).digest('hex'),
      })),
    });
    assert.deepEqual(await readMigrationNames(fixture.migrationsDirectory), sourceNames);
    assert.deepEqual(await readMigrationNames(target.migrationsDirectory), [...sourceNames, ...suffix]);
  }
});

test('rejects a missing cutoff, missing suffix, gap and malformed name before deleting migration files', async () => {
  for (const names of [
    [...sourceNames.slice(0, -1), '038_wrong_cutoff.sql', ...targetSuffix],
    sourceNames,
    [...sourceNames, ...targetSuffix.slice(1)],
    [...sourceNames, targetSuffix[0], 'latest.sql'],
  ]) {
    const fixture = await createFixture(names);
    await assert.rejects(
      () => prepareW6b2HistoricalBackendStage(fixture.root),
      /W6B2_HISTORICAL_MIGRATION_SET_INVALID/u,
    );
    assert.deepEqual(await readMigrationNames(fixture.migrationsDirectory), [
      ...names,
    ].sort());
  }
});

test('rejects a non-file SQL entry before deleting the suffix', async () => {
  const names = [...sourceNames, ...targetSuffix.slice(0, -1)];
  const fixture = await createFixture(names);
  await mkdir(join(fixture.migrationsDirectory, targetSuffix.at(-1)));
  await assert.rejects(
    () => prepareW6b2HistoricalBackendStage(fixture.root),
    /W6B2_HISTORICAL_MIGRATION_SET_INVALID/u,
  );
  assert.deepEqual(await readMigrationNames(fixture.migrationsDirectory), [...sourceNames, ...targetSuffix]);
});

async function createFixture(names) {
  const root = await mkdtemp(join(tmpdir(), 'eky-w6b2-prefix-'));
  temporaryRoots.push(root);
  const migrationsDirectory = join(root, 'dist', 'database', 'migrations');
  await mkdir(migrationsDirectory, { recursive: true });
  for (const name of names) {
    await writeFile(join(migrationsDirectory, name), `${name}\n`, 'utf8');
  }
  return { migrationsDirectory, root };
}

async function readMigrationNames(directory) {
  return (await readdir(directory)).sort();
}
