import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import {
  maximumWorkReportReceiptElapsedMs, workReportReceiptRetentionMilliseconds,
} from '../application/workReportReceiptRetention.js';
import type { WorkReportSnapshotSchema, WorkReportSnapshotValidator } from '../application/workReportSnapshotValidator.js';
import { maxWorkReportBytes } from '../domain/workReportV1.js';
import { readStoredWorkReportWorkingCopy } from './readStoredWorkReportWorkingCopy.js';
import { validateStoredWorkReportOriginal } from './sqliteWorkReportOriginals.js';
import {
  boundedTextColumn as textColumn, integerColumn, invalidSnapshot, readActorId, readLocalTime,
  readOptionalText, readOptionalUuid, readText, readUuid,
} from './workReportSnapshotSqliteValues.js';

type Row = Record<string, unknown>;
const maximumReceipts = 100_000;
const maximumReceiptBytes = 1_024;
const maximumWorkingCopyRequestBytes = 384 * 1024;

export class SqliteWorkReportSnapshotValidator implements WorkReportSnapshotValidator {
  constructor(private readonly database: DatabaseConnection) {}

  validate(companyId: string, schema: WorkReportSnapshotSchema): void {
    if (schema === 'absentBeforeWorkReports') return;
    if ((schema !== 'v1' && schema !== 'v2') || !this.database.inTransaction) invalidSnapshot();

    // FK validation has already checked the entire attested schema. Every
    // child then leads back to an original, so one tenant check covers them all.
    if (this.database.prepare('SELECT 1 FROM main.work_reports WHERE company_id IS NOT ? LIMIT 1')
      .get(companyId) !== undefined) invalidSnapshot();
    const observedMs = schema === 'v2' ? this.readReceiptElapsedClock() : undefined;
    this.validateReports(companyId);
    this.validateReceipts(companyId, observedMs);
    this.validateAudit(companyId);
  }

  private readReceiptElapsedClock(): number {
    const [row, extra] = this.database.prepare<[], Row>(`
      SELECT ${integerColumn('singleton_key')}, ${integerColumn('observed_ms')}
      FROM main.work_report_receipt_elapsed_clock LIMIT 2
    `).all();
    const observedMs = row?.observed_ms;
    if (row?.singleton_key !== 1 || extra !== undefined ||
      typeof observedMs !== 'number' || !Number.isSafeInteger(observedMs) ||
      observedMs < 0 || observedMs > maximumWorkReportReceiptElapsedMs) {
      return invalidSnapshot();
    }
    return observedMs;
  }

  private validateReports(companyId: string): void {
    const reports = this.database.prepare<[string], Row>(`
      SELECT ${textColumn('report_id', 36)}, ${integerColumn('report_schema_version')},
        ${textColumn('original_json', maxWorkReportBytes)}, ${textColumn('source_environment_id', 64)},
        ${textColumn('source_cloud_company_id', 128)}, ${textColumn('submitted_by_uid', 512)},
        ${textColumn('cloud_received_at', 27)}, ${textColumn('local_imported_at', 24)},
        ${textColumn('original_title', 600)}, ${textColumn('original_site_name', 1500)},
        ${textColumn('original_site_address', 1500)}, ${textColumn('original_site_organization_name', 1500)}
      FROM main.work_reports WHERE company_id = ?
    `);
    const importAuditCount = this.database.prepare<[string, string], number>(`
      SELECT count(*) FROM (
        SELECT 1 FROM main.work_report_audit_events
        WHERE company_id = ? AND report_id = ? AND action = 'reportImported' LIMIT 2
      )
    `).pluck();
    const state = this.database.prepare<[string, string], Row>(`
      SELECT ${textColumn('handling_state', 9)}, ${textColumn('revision', 36)},
        ${textColumn('updated_by_actor_id', 600)}, ${textColumn('updated_at', 24)}
      FROM main.work_report_local_state WHERE company_id = ? AND report_id = ?
    `);
    const notes = this.database.prepare<[string, string], Row>(`
      SELECT ${textColumn('text', 30000)}, ${textColumn('revision', 36)},
        ${textColumn('updated_by_actor_id', 600)}, ${textColumn('updated_at', 24)}
      FROM main.work_report_office_notes WHERE company_id = ? AND report_id = ?
    `);
    const copy = this.database.prepare<[string, string], Row>(`
      SELECT ${textColumn('title', 600)}, ${textColumn('site_name', 1500)},
        ${textColumn('site_address', 1500)}, ${textColumn('site_organization_name', 1500)},
        ${textColumn('revision', 36)}, ${textColumn('updated_by_actor_id', 600)}, ${textColumn('updated_at', 24)}
      FROM main.work_report_working_copies WHERE company_id = ? AND report_id = ?
    `);
    const descriptions = this.database.prepare<[string, string], Row>(`
      SELECT ${textColumn('description', 15000)}
      FROM main.work_report_working_entries WHERE company_id = ? AND report_id = ? LIMIT 201
    `);
    const materialNames = this.database.prepare<[string, string], Row>(`
      SELECT ${textColumn('name', 15000)}
      FROM main.work_report_working_materials WHERE company_id = ? AND report_id = ? LIMIT 501
    `);

    for (const row of reports.iterate(companyId)) {
      const reportId = readUuid(row.report_id);
      if (row.report_schema_version !== 1) invalidSnapshot();
      validateStoredWorkReportOriginal({
        report_schema_version: row.report_schema_version,
        original_json: readText(row.original_json),
        source_environment_id: readText(row.source_environment_id),
        source_cloud_company_id: readText(row.source_cloud_company_id),
        submitted_by_uid: readText(row.submitted_by_uid),
        cloud_received_at: readText(row.cloud_received_at),
        local_imported_at: readText(row.local_imported_at),
        original_title: readText(row.original_title),
        original_site_name: readOptionalText(row.original_site_name),
        original_site_address: readOptionalText(row.original_site_address),
        original_site_organization_name: readOptionalText(row.original_site_organization_name),
      }, reportId);

      if (importAuditCount.get(companyId, reportId) !== 1) invalidSnapshot();
      const stateRow = state.get(companyId, reportId);
      if (stateRow === undefined) return invalidSnapshot();
      const handlingState = readText(stateRow.handling_state);
      if (handlingState !== 'unhandled' && handlingState !== 'handled') invalidSnapshot();
      validateUpdatedRow(stateRow, companyId);

      const notesRow = notes.get(companyId, reportId);
      if (notesRow !== undefined) {
        if (readText(notesRow.text).length > 10_000) invalidSnapshot();
        validateUpdatedRow(notesRow, companyId);
      }
      const copyRow = copy.get(companyId, reportId);
      if (copyRow !== undefined) {
        validateUpdatedRow(copyRow, companyId);
        // An imported SQLite file can contain malformed raw TEXT. The common
        // detail mapper validates strings, where the driver may already have
        // replaced invalid bytes. Check free text before calling that mapper.
        readText(copyRow.title);
        readOptionalText(copyRow.site_name);
        readOptionalText(copyRow.site_address);
        readOptionalText(copyRow.site_organization_name);
        for (const entry of descriptions.iterate(companyId, reportId)) readOptionalText(entry.description);
        for (const material of materialNames.iterate(companyId, reportId)) readText(material.name);
        const copy = readStoredWorkReportWorkingCopy(this.database, companyId, reportId);
        // The transport envelope is not persisted. The logical content alone
        // cannot exceed the approved size of the entire save request.
        if (copy === undefined ||
          Buffer.byteLength(JSON.stringify(copy.value), 'utf8') > maximumWorkingCopyRequestBytes) invalidSnapshot();
      }
    }
  }

  private validateReceipts(companyId: string, observedMs: number | undefined): void {
    const guardColumn = observedMs === undefined ? '' : ', ' + integerColumn('retention_not_before_ms');
    const receipts = this.database.prepare<[string, number], Row>(`
      SELECT ${textColumn('report_id', 36)}, ${textColumn('mutation_id', 36)}, ${textColumn('section', 13)},
        ${textColumn('actor_id', 600)}, ${integerColumn('comparison_version')}, ${textColumn('request_sha256', 64)},
        ${textColumn('expected_revision', 36)}, ${textColumn('outcome', 9)}, ${textColumn('result_revision', 36)},
        ${textColumn('committed_at', 24)}${guardColumn}
      FROM main.work_report_mutation_receipts WHERE company_id = ? LIMIT ?
    `);
    let count = 0;
    for (const row of receipts.iterate(companyId, maximumReceipts + 1)) {
      if (++count > maximumReceipts) invalidSnapshot();
      if (observedMs !== undefined) {
        const guard = row.retention_not_before_ms;
        // Compare only persisted elapsed time, keeping the arithmetic within safe integers.
        if (guard !== null && (typeof guard !== 'number' || !Number.isSafeInteger(guard) ||
          guard < workReportReceiptRetentionMilliseconds ||
          guard - workReportReceiptRetentionMilliseconds > observedMs)) invalidSnapshot();
      }
      const version = row.comparison_version;
      const section = readText(row.section);
      const hash = readText(row.request_sha256);
      const previous = readOptionalUuid(row.expected_revision);
      const outcome = readText(row.outcome);
      const result = readOptionalUuid(row.result_revision);
      if (version !== 1 || !/^[0-9a-f]{64}$/u.test(hash) ||
        (section !== 'workingCopy' && section !== 'officeNotes' && section !== 'handlingState') ||
        (section === 'handlingState' && (previous === null || result === null)) ||
        !(outcome === 'unchanged' ? previous === result :
          outcome === 'changed' && result !== null && result !== previous)) invalidSnapshot();

      const logicalReceipt = [
        companyId, readUuid(row.report_id), readUuid(row.mutation_id), section, readActorId(row.actor_id, companyId),
        version, hash, previous, outcome, result, readLocalTime(row.committed_at),
      ];
      if (Buffer.byteLength(JSON.stringify(logicalReceipt), 'utf8') > maximumReceiptBytes) invalidSnapshot();
    }
  }

  private validateAudit(companyId: string): void {
    const events = this.database.prepare<[string], Row>(`
      SELECT ${textColumn('event_id', 36)}, ${textColumn('report_id', 36)}, ${textColumn('action', 20)},
        ${textColumn('actor_id', 600)}, ${textColumn('occurred_at', 24)}, ${textColumn('mutation_id', 36)},
        ${textColumn('previous_revision', 36)}, ${textColumn('result_revision', 36)}
      FROM main.work_report_audit_events WHERE company_id = ?
    `);
    for (const row of events.iterate(companyId)) {
      readUuid(row.event_id);
      readUuid(row.report_id);
      readActorId(row.actor_id, companyId);
      readLocalTime(row.occurred_at);
      const action = readText(row.action);
      const mutationId = readOptionalUuid(row.mutation_id);
      const previous = readOptionalUuid(row.previous_revision);
      const result = readUuid(row.result_revision);
      if (action === 'reportImported') {
        if (mutationId !== null || previous !== null) invalidSnapshot();
      } else if ((action !== 'workingCopyChanged' && action !== 'officeNotesChanged' && action !== 'handlingStateChanged') ||
        mutationId === null || previous === result || (action === 'handlingStateChanged' && previous === null)) {
        invalidSnapshot();
      }
    }
  }
}

function validateUpdatedRow(row: Row, companyId: string): void {
  readUuid(row.revision);
  readActorId(row.updated_by_actor_id, companyId);
  readLocalTime(row.updated_at);
}
