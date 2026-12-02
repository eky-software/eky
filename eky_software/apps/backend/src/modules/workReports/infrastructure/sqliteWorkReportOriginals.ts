import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import type { OriginalWorkReportView, WorkReportOriginalReader } from '../application/readWorkReportOriginal.js';
import { WorkReportReceptionError, type WorkReportOriginals } from '../application/receiveWorkReportPage.js';
import { isWorkReportReceipt, isWorkReportSource } from '../domain/workReportSource.js';
import { maxWorkReportBytes, stringifyWorkReportV1, validateWorkReportV1 } from '../domain/workReportV1.js';
import { parseBoundedWorkReportJson } from './workReportJson.js';
import { boundedTextColumn, readOptionalText, readText } from './workReportSnapshotSqliteValues.js';

export interface OriginalRow {
  report_schema_version: number;
  original_json: string | Buffer | null;
  source_environment_id: string;
  source_cloud_company_id: string;
  submitted_by_uid: string;
  cloud_received_at: string;
  local_imported_at: string;
  original_title: string;
  original_site_name: string | null;
  original_site_address: string | null;
  original_site_organization_name: string | null;
}

type Input = Parameters<WorkReportOriginals['receive']>[0];
const unresolvedConnections = new WeakSet<DatabaseConnection>();

export function markWorkReportConnectionUnresolved(database: DatabaseConnection): void {
  unresolvedConnections.add(database);
}

export function assertWorkReportLocalReadAvailable(database: DatabaseConnection): void {
  if (unresolvedConnections.has(database) || database.inTransaction) throw new Error('workReportReadUnavailable');
}

function writeFailure(error?: unknown): WorkReportReceptionError {
  return error instanceof WorkReportReceptionError ? error : new WorkReportReceptionError({
    stage: 'persistReport', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_LOCAL_WRITE_FAILED',
  });
}

export function validateStoredWorkReportOriginal(row: OriginalRow, reportId: string): OriginalWorkReportView {
  const original = typeof row.original_json === 'string' ? new TextEncoder().encode(row.original_json) : row.original_json;
  if (original === null) throw new Error('workReportOriginalInvalid');
  const report = validateWorkReportV1(
    parseBoundedWorkReportJson(original, maxWorkReportBytes),
  );
  const source = { environmentId: row.source_environment_id, cloudCompanyId: row.source_cloud_company_id };
  const localImportedAt = row.local_imported_at;
  if (report.reportId !== reportId || report.schemaVersion !== row.report_schema_version ||
    report.title !== row.original_title || (report.site.name ?? null) !== row.original_site_name ||
    (report.site.address ?? null) !== row.original_site_address ||
    (report.site.organizationName ?? null) !== row.original_site_organization_name ||
    !isWorkReportSource(source) || !isWorkReportReceipt(row.submitted_by_uid, row.cloud_received_at) ||
    typeof localImportedAt !== 'string' || localImportedAt.length !== 24 ||
    new Date(localImportedAt).toISOString() !== localImportedAt) throw new Error('workReportOriginalInvalid');
  return { report, received: { cloudReceivedAt: row.cloud_received_at, localImportedAt } };
}

function invalidStoredOriginal(): WorkReportReceptionError {
  return new WorkReportReceptionError({
    stage: 'compareOriginal', reasonCode: 'WR_FETCH_INTERNAL_ERROR', errorCode: 'WR_FETCH_LOCAL_ORIGINAL_INVALID',
  });
}

function compare(row: OriginalRow, input: Input): 'alreadyReceived' {
  let original: OriginalWorkReportView;
  try {
    original = validateStoredWorkReportOriginal(row, input.item.report.reportId);
  } catch {
    throw invalidStoredOriginal();
  }
  if (row.source_environment_id !== input.source.environmentId || row.source_cloud_company_id !== input.source.cloudCompanyId ||
    row.submitted_by_uid !== input.item.submittedByUid || row.cloud_received_at !== input.item.cloudReceivedAt ||
    !isDeepStrictEqual(original.report, input.item.report)) {
    throw new WorkReportReceptionError({ stage: 'compareOriginal', reasonCode: 'WR_FETCH_ORIGINAL_CONFLICT' });
  }
  return 'alreadyReceived';
}

export function findStoredWorkReportOriginal(database: DatabaseConnection, actor: Input['actor'], reportId: string):
  OriginalRow | undefined {
  const row = database.prepare<[string, string, string], Record<string, unknown>>(`
    SELECT report_schema_version, ${boundedTextColumn('original_json', maxWorkReportBytes)},
           ${boundedTextColumn('source_environment_id', 64)}, ${boundedTextColumn('source_cloud_company_id', 128)},
           ${boundedTextColumn('submitted_by_uid', 512)}, ${boundedTextColumn('cloud_received_at', 27)},
           ${boundedTextColumn('local_imported_at', 24)}, ${boundedTextColumn('original_title', 600)},
           ${boundedTextColumn('original_site_name', 1_500)}, ${boundedTextColumn('original_site_address', 1_500)},
           ${boundedTextColumn('original_site_organization_name', 1_500)}
    FROM work_reports
    WHERE company_id = ? AND report_id = ? AND EXISTS (
      SELECT 1 FROM local_runtime_identity
      WHERE singleton_key = 'local-runtime' AND actor_id = ? AND company_id = work_reports.company_id
    )
  `).get(actor.companyId, reportId, actor.actorId);
  if (row === undefined) return undefined;
  try {
    if (!Buffer.isBuffer(row.original_json) || typeof row.report_schema_version !== 'number') throw new Error();
    return {
      report_schema_version: row.report_schema_version, original_json: row.original_json,
      source_environment_id: readText(row.source_environment_id), source_cloud_company_id: readText(row.source_cloud_company_id),
      submitted_by_uid: readText(row.submitted_by_uid), cloud_received_at: readText(row.cloud_received_at),
      local_imported_at: readText(row.local_imported_at), original_title: readText(row.original_title),
      original_site_name: readOptionalText(row.original_site_name), original_site_address: readOptionalText(row.original_site_address),
      original_site_organization_name: readOptionalText(row.original_site_organization_name),
    };
  } catch {
    throw invalidStoredOriginal();
  }
}

export class SqliteWorkReportOriginals implements WorkReportOriginals, WorkReportOriginalReader {
  readonly writeScope = Symbol('work report writer');

  constructor(
    private readonly database: DatabaseConnection,
    private readonly now: () => Date = () => new Date(),
  ) {}

  readOriginal(actor: Input['actor'], reportId: string): OriginalWorkReportView | undefined {
    assertWorkReportLocalReadAvailable(this.database);
    const row = findStoredWorkReportOriginal(this.database, actor, reportId);
    return row === undefined ? undefined : validateStoredWorkReportOriginal(row, reportId);
  }

  receive(input: Input): 'imported' | 'alreadyReceived' {
    if (input.writeScope !== this.writeScope) {
      throw new WorkReportReceptionError({ stage: 'persistReport', reasonCode: 'WR_FETCH_CONTEXT_ENDED' });
    }
    if (unresolvedConnections.has(this.database)) throw this.unresolved();
    try {
      if (this.database.inTransaction || this.database.pragma('foreign_keys', { simple: true }) !== 1) {
        throw writeFailure();
      }
    } catch (error) {
      throw writeFailure(error);
    }
    try {
      this.database.exec('BEGIN IMMEDIATE');
    } catch (error) {
      const firstFailure = writeFailure(error);
      if (this.database.inTransaction) this.rollbackOrStop(firstFailure);
      throw firstFailure;
    }

    let outcome: 'imported' | 'alreadyReceived';
    try {
      outcome = this.receiveInTransaction(input);
    } catch (error) {
      const firstFailure = writeFailure(error);
      if (this.database.inTransaction) this.rollbackOrStop(firstFailure);
      throw firstFailure;
    }
    try {
      this.database.exec('COMMIT');
    } catch (error) {
      const firstFailure = writeFailure(error);
      // A failed COMMIT with no open transaction does not prove rollback.
      if (!this.database.inTransaction) throw this.unresolved(firstFailure);
      this.rollbackOrStop(firstFailure);
      throw firstFailure;
    }
    if (this.database.inTransaction) throw this.unresolved();
    return outcome;
  }

  private rollbackOrStop(firstFailure: WorkReportReceptionError): void {
    try {
      this.database.exec('ROLLBACK');
      if (!this.database.inTransaction) return;
    } catch {
      // The connection owner must resolve or dispose of it before reuse.
    }
    throw this.unresolved(firstFailure);
  }

  private unresolved(firstFailure?: WorkReportReceptionError): WorkReportReceptionError {
    markWorkReportConnectionUnresolved(this.database);
    return new WorkReportReceptionError({
      stage: 'resolveWrite', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_WRITE_OUTCOME_UNKNOWN',
    }, firstFailure?.detail);
  }

  private receiveInTransaction(input: Input): 'imported' | 'alreadyReceived' {
    input.assertCurrent();
    const { companyId, actorId } = input.actor;
    const identity = this.database.prepare<[], { company_id: string; actor_id: string }>(
      "SELECT company_id, actor_id FROM local_runtime_identity WHERE singleton_key = 'local-runtime'",
    ).get();
    if (identity === undefined || identity.company_id !== companyId || identity.actor_id !== actorId) {
      throw new WorkReportReceptionError({ stage: 'persistReport', reasonCode: 'WR_FETCH_CONTEXT_ENDED' });
    }
    const { report, submittedByUid, cloudReceivedAt } = input.item;
    const current = findStoredWorkReportOriginal(this.database, input.actor, report.reportId);
    if (current !== undefined) {
      const outcome = compare(current, input);
      input.assertCurrent();
      return outcome;
    }

    const now = this.now().toISOString();
    const revision = randomUUID();
    this.database.prepare(`
      INSERT INTO work_reports (
        company_id, report_id, report_schema_version, original_json, source_environment_id,
        source_cloud_company_id, submitted_by_uid, cloud_received_at, local_imported_at, original_title,
        original_site_name, original_site_address, original_site_organization_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(companyId, report.reportId, report.schemaVersion, stringifyWorkReportV1(report), input.source.environmentId,
      input.source.cloudCompanyId, submittedByUid, cloudReceivedAt, now, report.title,
      report.site.name ?? null, report.site.address ?? null, report.site.organizationName ?? null);
    this.database.prepare(`
      INSERT INTO work_report_local_state (
        company_id, report_id, handling_state, revision, updated_by_actor_id, updated_at
      ) VALUES (?, ?, 'unhandled', ?, ?, ?)
    `).run(companyId, report.reportId, revision, actorId, now);
    try {
      this.database.prepare(`
        INSERT INTO work_report_audit_events (
          company_id, event_id, report_id, action, actor_id, occurred_at, result_revision
        ) VALUES (?, ?, ?, 'reportImported', ?, ?, ?)
      `).run(companyId, randomUUID(), report.reportId, actorId, now, revision);
    } catch {
      throw new WorkReportReceptionError({
        stage: 'persistReport', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_AUDIT_WRITE_FAILED',
      });
    }
    input.assertCurrent();
    return 'imported';
  }
}
