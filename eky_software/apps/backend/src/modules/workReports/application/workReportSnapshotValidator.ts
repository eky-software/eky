export type WorkReportSnapshotSchema = 'absentBeforeWorkReports' | 'v1' | 'v2';

export interface WorkReportSnapshotValidator {
  validate(companyId: string, schema: WorkReportSnapshotSchema): void;
}
