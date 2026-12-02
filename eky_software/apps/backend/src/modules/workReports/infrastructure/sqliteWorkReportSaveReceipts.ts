import { createHash } from 'node:crypto';

import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import type { WorkReportSaveInput, WorkReportSaveReceipt, WorkReportSaveRequest } from '../application/workReportSave.js';
import {
  boundedTextColumn as textColumn, integerColumn, invalidSnapshot, readActorId, readLocalTime, readOptionalUuid, readText,
} from './workReportSnapshotSqliteValues.js';

export const workReportReceiptComparisonVersion = 1;
export const workReportReceiptCountLimit = 100_000;
const workReportReceiptRecordLimit = 1024;

type Row = Record<string, unknown>;

export function getWorkReportSavePayload(request: WorkReportSaveRequest): object {
  switch (request.section) {
    case 'workingCopy': return { content: request.content };
    case 'officeNotes': return { officeNotes: request.officeNotes };
    case 'handlingState': return { handlingState: request.handlingState };
  }
}

function canonicalFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalFields);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, nested]) => [key, canonicalFields(nested)]));
}

export function hashWorkReportSave({ actor, reportId, request }: WorkReportSaveInput): string {
  const { companyId, actorId } = actor;
  return createHash('sha256').update('eky.work-report-mutation.v1\0').update(JSON.stringify([
    companyId, reportId, actorId, request.section, request.expectedRevision, canonicalFields(getWorkReportSavePayload(request)),
  ])).digest('hex');
}

export const workReportReceiptColumns = [
  textColumn('section', 13), textColumn('actor_id', 600), integerColumn('comparison_version'),
  textColumn('request_sha256', 64), textColumn('expected_revision', 36),
  textColumn('outcome', 9), textColumn('result_revision', 36), textColumn('committed_at', 24),
].join(', ');

interface StoredWorkReportReceipt {
  receipt: WorkReportSaveReceipt;
  comparisonVersion: number;
  expectedRevision: string | null;
  hash: string;
  actorId: string;
  committedAt: string;
}

export function readWorkReportReceiptRow(
  row: Row, companyId: string, reportId: string, mutationId: string,
): StoredWorkReportReceipt {
  const comparisonVersion = row.comparison_version;
  const section = readText(row.section);
  const hash = readText(row.request_sha256);
  const expectedRevision = readOptionalUuid(row.expected_revision);
  const outcome = readText(row.outcome);
  const revision = readOptionalUuid(row.result_revision);
  const actorId = readActorId(row.actor_id, companyId);
  const committedAt = readLocalTime(row.committed_at);
  if (comparisonVersion !== workReportReceiptComparisonVersion || !/^[0-9a-f]{64}$/u.test(hash) ||
    (section !== 'workingCopy' && section !== 'officeNotes' && section !== 'handlingState') ||
    (section === 'handlingState' && (expectedRevision === null || revision === null))) invalidSnapshot();
  const key = { reportId, mutationId };
  let receipt: WorkReportSaveReceipt;
  if (outcome === 'changed' && revision !== null && revision !== expectedRevision) {
    receipt = { ...key, section, outcome, revision };
  } else if (outcome === 'unchanged' && revision === expectedRevision) {
    if (section === 'handlingState') {
      if (revision === null) return invalidSnapshot();
      receipt = { ...key, section, outcome, revision };
    } else {
      receipt = { ...key, section, outcome, revision };
    }
  } else {
    return invalidSnapshot();
  }
  const stored = { receipt, comparisonVersion, expectedRevision, actorId, hash, committedAt };
  if (!fitsWorkReportReceiptRecord(receiptValues(companyId, stored))) invalidSnapshot();
  return stored;
}

function receiptValues(companyId: string, stored: StoredWorkReportReceipt) {
  const { receipt, comparisonVersion, expectedRevision, actorId, hash, committedAt } = stored;
  return [
    companyId, receipt.reportId, receipt.mutationId, receipt.section, actorId, comparisonVersion,
    hash, expectedRevision, receipt.outcome, receipt.revision, committedAt,
  ];
}

function fitsWorkReportReceiptRecord(values: ReturnType<typeof receiptValues>): boolean {
  return Buffer.byteLength(JSON.stringify(values), 'utf8') <= workReportReceiptRecordLimit;
}

export function findWorkReportReceipt(
  database: DatabaseConnection, companyId: string, reportId: string, mutationId: string, actorId?: string,
): StoredWorkReportReceipt | undefined {
  const row = database.prepare<[string, string, string, ...string[]], Row>(`
    SELECT ${workReportReceiptColumns}
    FROM work_report_mutation_receipts WHERE company_id = ? AND report_id = ? AND mutation_id = ?
    ${actorId === undefined ? '' : 'AND actor_id = ?'}
  `).get(companyId, reportId, mutationId, ...(actorId === undefined ? [] : [actorId]));
  return row === undefined ? undefined : readWorkReportReceiptRow(row, companyId, reportId, mutationId);
}

export function insertWorkReportReceipt(
  database: DatabaseConnection, input: WorkReportSaveInput, receipt: WorkReportSaveReceipt, hash: string, committedAt: string,
  retentionNotBeforeMs: number | null,
): void {
  const { actor, request } = input;
  const capacityReached = database.prepare<[string, number]>(`
    SELECT 1 FROM work_report_mutation_receipts WHERE company_id = ? LIMIT 1 OFFSET ?
  `).get(actor.companyId, workReportReceiptCountLimit - 1) !== undefined;
  const values = receiptValues(actor.companyId, {
    receipt, comparisonVersion: workReportReceiptComparisonVersion, expectedRevision: request.expectedRevision,
    actorId: actor.actorId, hash, committedAt,
  });
  if (capacityReached || !fitsWorkReportReceiptRecord(values)) throw new Error('workReportReceiptCapacityExceeded');
  const result = database.prepare(`
    INSERT INTO work_report_mutation_receipts
      (company_id, report_id, mutation_id, section, actor_id, comparison_version, request_sha256,
       expected_revision, outcome, result_revision, committed_at, retention_not_before_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(...values, retentionNotBeforeMs);
  if (result.changes !== 1) throw new Error('workReportReceiptNotWritten');
}
