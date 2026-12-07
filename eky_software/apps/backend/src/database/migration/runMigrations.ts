import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DatabaseConnection } from '../connection/createDatabaseConnection.js';
import {
  readMigrationManifest,
  type MigrationManifestEntry,
} from './migrationManifest.js';
import { MigrationRunError } from './migrationRunError.js';
import { inspectAttestedMigrationHistory } from './inspectAttestedMigrationHistory.js';
import {
  observeMigrationStartupStep,
  type MigrationStartupObserver,
} from './migrationStartupObservation.js';
import {
  prepareMigrationHistoryForRun,
  recordAppliedMigrationMetadata,
  type MigrationReleaseIdentity,
} from './migrationMetadata.js';

const defaultMigrationsDirectory = fileURLToPath(
  new URL('../migrations/', import.meta.url),
);

export interface RunMigrationsOptions {
  migrationsDirectory?: string;
  now?: () => Date;
  releaseIdentity?: MigrationReleaseIdentity;
  observeStartup?: MigrationStartupObserver;
}

const developmentReleaseIdentity: MigrationReleaseIdentity = {
  appVersion: '0.0.0',
  buildRevision: 'development',
};

export function resolveMigrationsDirectory(directory?: string): string {
  return resolve(directory ?? defaultMigrationsDirectory);
}

export async function runMigrations(
  database: DatabaseConnection,
  options: RunMigrationsOptions = {},
): Promise<void> {
  const migrationsDirectory = resolveMigrationsDirectory(options.migrationsDirectory);
  let manifest: MigrationManifestEntry[];
  try {
    manifest = observeMigrationStartupStep(options.observeStartup, 'manifestRead', () =>
      readMigrationManifest(migrationsDirectory),
    );
  } catch {
    throw new MigrationRunError({
      completedMigrationCount: 0,
      errorCode: 'MIGRATION_MANIFEST_FAILED',
      failureStage: 'manifest',
    });
  }
  const releaseIdentity =
    options.releaseIdentity ?? developmentReleaseIdentity;
  const now = options.now ?? (() => new Date());
  let appliedMigrationNames: Set<string>;
  try {
    const initialRecordedAt = readRecordedAt(now);
    observeMigrationStartupStep(options.observeStartup, 'initialAttestation', () =>
      inspectAttestedMigrationHistory(database, manifest, {
        allowEmpty: true,
        legacyPolicy: 'runnerBaseline',
      }),
    );
    appliedMigrationNames = observeMigrationStartupStep(options.observeStartup, 'historyPreparation', () =>
      prepareMigrationHistoryForRun(database, manifest, releaseIdentity, initialRecordedAt),
    );
  } catch {
    throw new MigrationRunError({
      completedMigrationCount: 0,
      errorCode: 'MIGRATION_HISTORY_PREPARATION_FAILED',
      failureStage: 'historyPreparation',
    });
  }
  let completedMigrationCount = 0;

  observeMigrationStartupStep(options.observeStartup, 'migrationExecution', () => {
    for (const [index, migration] of manifest.entries()) {
      if (appliedMigrationNames.has(migration.fileName)) {
        continue;
      }

      try {
        observeMigrationStartupStep(options.observeStartup, 'migrationExecution', () => {
          const recordedAt = readRecordedAt(now);

          const runMigration = database.transaction(() => {
            database.exec(migration.content.toString('utf8'));
            database
              .prepare<[string, string]>(
                'INSERT INTO schema_migrations (name, run_at) VALUES (?, ?)',
              )
              .run(migration.fileName, recordedAt);
            recordAppliedMigrationMetadata(database, {
              entry: migration,
              recordedAt,
              releaseIdentity,
            });
          });

          runMigration();
        }, index + 1);
        completedMigrationCount += 1;
      } catch {
        throw new MigrationRunError({
          completedMigrationCount,
          errorCode: 'MIGRATION_EXECUTION_FAILED',
          failureStage: 'migrationExecution',
        });
      }
    }
  });

  try {
    observeMigrationStartupStep(options.observeStartup, 'finalAttestation', () =>
      inspectAttestedMigrationHistory(database, manifest),
    );
  } catch {
    // Earlier migrations are already committed; never report a zero-count failure here.
    throw new MigrationRunError({
      completedMigrationCount,
      errorCode: 'MIGRATION_EXECUTION_FAILED',
      failureStage: 'migrationExecution',
    });
  }
}

function readRecordedAt(now: () => Date): string {
  try {
    return now().toISOString();
  } catch {
    throw new Error('MIGRATION_RECORDED_AT_INVALID');
  }
}
