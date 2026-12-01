import type { DatabaseConnection } from '../../database/connection/createDatabaseConnection.js';
import { isSqliteMemoryError } from '../../database/connection/isSqliteMemoryError.js';
import { readLocalRuntimeIdentity } from '../../database/localRuntimeIdentityReader.js';
import type { MigrationHistoryInspection } from '../../database/migration/migrationMetadata.js';
import type { WorkReportSnapshotValidator } from '../../modules/workReports/application/workReportSnapshotValidator.js';
import { selectWorkReportSnapshotSchema } from '../../modules/workReports/infrastructure/selectWorkReportSnapshotSchema.js';
import { SqliteWorkReportSnapshotValidator } from '../../modules/workReports/infrastructure/sqliteWorkReportSnapshotValidator.js';
import { profileInspectionSqliteError } from './profileInspectionSqliteError.js';

// Callers supply their existing schema-attestation policy. The module reads
// the same attested snapshot, without taking over the invoice PDF catalog.
export function validateAttestedProfileDatabaseContent<History extends MigrationHistoryInspection>(
  database: DatabaseConnection,
  attestMigrationHistory: () => History,
) {
  return database.transaction(() => {
    const history = attestMigrationHistory();
    const integrity: unknown = database.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok' || database.prepare('PRAGMA foreign_key_check').get() !== undefined) {
      throw new Error('PROFILE_SNAPSHOT_DATABASE_INVALID');
    }
    const identity = readLocalRuntimeIdentity(database);
    const workReports: WorkReportSnapshotValidator = new SqliteWorkReportSnapshotValidator(database);
    try {
      workReports.validate(identity.companyId, selectWorkReportSnapshotSchema(history));
    } catch (error) {
      if (isSqliteMemoryError(error)) throw profileInspectionSqliteError(error);
      throw new Error('PROFILE_SNAPSHOT_DATABASE_INVALID');
    }
    return { history, identity };
  })();
}
