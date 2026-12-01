import type { MigrationHistoryInspection } from '../../../database/migration/migrationMetadata.js';
import type { WorkReportSnapshotSchema } from '../application/workReportSnapshotValidator.js';

export const workReportsMigrationName = '040_create_work_reports.sql';
export const workReportReceiptRetentionClockMigrationName = '041_work_report_receipt_retention_clock.sql';

// The caller owns attestation of the applied prefix.
export function selectWorkReportSnapshotSchema(
  history: Pick<MigrationHistoryInspection, 'appliedMigrationNames'>,
): WorkReportSnapshotSchema {
  if (history.appliedMigrationNames.includes(workReportReceiptRetentionClockMigrationName)) return 'v2';
  return history.appliedMigrationNames.includes(workReportsMigrationName) ? 'v1' : 'absentBeforeWorkReports';
}
