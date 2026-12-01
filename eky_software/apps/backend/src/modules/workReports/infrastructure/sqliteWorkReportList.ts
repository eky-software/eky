import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import type { WorkReportListMetadata, WorkReportListReader } from '../application/listWorkReports.js';
import type { WorkReportHandlingState } from '../domain/workReportListQuery.js';
import { isCloudReceivedAt } from '../domain/workReportSource.js';
import { isWellFormedWorkReportText, workReportIdPattern } from '../domain/workReportV1.js';
import { assertWorkReportLocalReadAvailable } from './sqliteWorkReportOriginals.js';
import { boundedTextColumn, readOptionalText, readText } from './workReportSnapshotSqliteValues.js';

const metadataRowLimit = 10_000;
const metadataByteLimit = 32 * 1024 * 1024;

// Only fixed SQL column aliases flow through this projection.
const metadataCells = [
  ['report_id', 36], ['title', 600], ['site_name', 1_500],
  ['site_address', 1_500], ['organization_name', 1_500], ['cloud_received_at', 27],
] as const;
type MetadataRow = Record<(typeof metadataCells)[number][0], unknown> & {
  content_source: 'original' | 'workingCopy';
  valid_handling_state: 0 | 1;
};
const boundedCells = metadataCells.map(([field, maximum]) => boundedTextColumn(field, maximum)).join(', ');
const metadataQuery = `
  WITH metadata AS (
    SELECT r.report_id, r.cloud_received_at,
      CASE WHEN w.report_id IS NOT NULL THEN w.title ELSE r.original_title END AS title,
      CASE WHEN w.report_id IS NOT NULL THEN w.site_name ELSE r.original_site_name END AS site_name,
      CASE WHEN w.report_id IS NOT NULL THEN w.site_address ELSE r.original_site_address END AS site_address,
      CASE WHEN w.report_id IS NOT NULL THEN w.site_organization_name
        ELSE r.original_site_organization_name END AS organization_name,
      CASE WHEN w.report_id IS NOT NULL THEN 'workingCopy' ELSE 'original' END AS content_source,
      CASE WHEN s.handling_state IN ('unhandled', 'handled') THEN 1 ELSE 0 END AS valid_handling_state
    FROM local_runtime_identity i
    JOIN work_reports r ON r.company_id = i.company_id
    LEFT JOIN work_report_local_state s ON r.company_id = s.company_id AND r.report_id = s.report_id
    LEFT JOIN work_report_working_copies w ON w.company_id = r.company_id AND w.report_id = r.report_id
    WHERE i.singleton_key = 'local-runtime' AND i.company_id = ? AND i.actor_id = ?
      AND (s.handling_state = ? OR s.handling_state IS NULL OR s.handling_state NOT IN ('unhandled', 'handled'))
    LIMIT ?
  )
  SELECT ${boundedCells}, content_source, valid_handling_state FROM metadata
`;

function hasText(value: string | null): boolean {
  return value !== null && /[^\p{White_Space}\uFEFF]/u.test(value);
}

function validText(value: string | null, maximum: number): boolean {
  return value === null || (value.length <= maximum && isWellFormedWorkReportText(value));
}

export class SqliteWorkReportList implements WorkReportListReader {
  constructor(private readonly database: DatabaseConnection) {}

  readListMetadata(actor: Parameters<WorkReportListReader['readListMetadata']>[0], handlingState: WorkReportHandlingState):
    readonly WorkReportListMetadata[] {
    assertWorkReportLocalReadAvailable(this.database);
    const list: WorkReportListMetadata[] = [];
    let bytes = 0;
    const rows = this.database.prepare<[string, string, string, number], MetadataRow>(metadataQuery)
      .iterate(actor.companyId, actor.actorId, handlingState, metadataRowLimit + 1);
    for (const row of rows) {
      if (row.valid_handling_state !== 1) throw new Error('workReportHandlingStateInvalid');
      if (list.length === metadataRowLimit) throw new Error('workReportListLimitExceeded');
      const reportId = readText(row.report_id);
      const title = readText(row.title);
      const name = readOptionalText(row.site_name);
      const address = readOptionalText(row.site_address);
      const organizationName = readOptionalText(row.organization_name);
      const cloudReceivedAt = readText(row.cloud_received_at);
      if (!workReportIdPattern.test(reportId) || !isCloudReceivedAt(cloudReceivedAt) || !hasText(title) ||
        !validText(title, 200) || (!hasText(name) && !hasText(address)) ||
        ![name, address, organizationName].every(value => validText(value, 500))) {
        throw new Error('workReportListMetadataInvalid');
      }
      bytes += metadataCells.reduce((sum, [field]) => {
        const value = row[field];
        return sum + (Buffer.isBuffer(value) ? value.byteLength : 0);
      }, 0);
      bytes += Buffer.byteLength(row.content_source) + Buffer.byteLength(handlingState);
      if (bytes > metadataByteLimit) throw new Error('workReportListLimitExceeded');
      list.push({
        reportId, title, site: { name, address }, organizationName, contentSource: row.content_source,
        handlingState, cloudReceivedAt,
      });
    }
    return list;
  }
}
