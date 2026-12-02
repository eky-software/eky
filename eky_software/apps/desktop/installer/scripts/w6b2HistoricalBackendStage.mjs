import { lstat, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { readMigrationManifest } from '../../../backend/src/database/migration/migrationManifest.ts';
import { workspaceFirstStartProofSeedMigration } from '../../e2e/workspaceFirstStartProofSeedSchema.ts';

export async function prepareW6b2HistoricalBackendStage(backendStage) {
  const migrationsDirectory = join(backendStage, 'dist', 'database', 'migrations');
  const manifest = await readStagedMigrationManifest(migrationsDirectory);
  const cutoff = manifest.findIndex(({ fileName }) => fileName === workspaceFirstStartProofSeedMigration);
  if (cutoff < 0 || cutoff === manifest.length - 1) {
    throw new Error('W6B2_HISTORICAL_MIGRATION_SET_INVALID');
  }

  const removedMigrations = manifest.slice(cutoff + 1).map(({ fileName, sourceSha256 }) =>
    Object.freeze({ fileName, sourceSha256 }),
  );
  for (const { fileName } of removedMigrations) {
    await rm(join(migrationsDirectory, fileName));
  }

  const retained = await readStagedMigrationManifest(migrationsDirectory);
  if (retained.length !== cutoff + 1 || retained.at(-1).chainSha256 !== manifest[cutoff].chainSha256) {
    throw new Error('W6B2_HISTORICAL_MIGRATION_PREFIX_INVALID');
  }
  return Object.freeze({
    remainingMigrationCount: retained.length,
    removedMigrations: Object.freeze(removedMigrations),
  });
}

async function readStagedMigrationManifest(directory) {
  try {
    if (!(await lstat(directory)).isDirectory()) {
      throw new Error('W6B2_HISTORICAL_MIGRATION_SET_INVALID');
    }
    const entries = await readdir(directory, { withFileTypes: true });
    if (entries.some((entry) => entry.name.endsWith('.sql') && !entry.isFile())) {
      throw new Error('W6B2_HISTORICAL_MIGRATION_SET_INVALID');
    }
    return readMigrationManifest(directory);
  } catch {
    throw new Error('W6B2_HISTORICAL_MIGRATION_SET_INVALID');
  }
}
