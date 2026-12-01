import { EkyApiError, isRecord } from '../http.js';
import { isWorkReportUuid } from './read/workReportsRequest.js';
import type { WorkReportSaveClose, WorkReportSaveReceipt, WorkReportSaveResult, WorkReportSaveSection } from './workReportSaveTypes.js';

export interface SaveBinding {
  reportId: string;
  mutationId: string;
  section?: WorkReportSaveSection;
}

export function invalidSaveResponse(status?: number): EkyApiError {
  return new EkyApiError('Invalid work report save response.', {
    ...(status === undefined ? {} : { status }),
    responseBody: { code: 'WR_CLIENT_RESPONSE_INVALID' },
  });
}

export function hasExactFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function matchesSaveBinding(value: Record<string, unknown>, expected: SaveBinding): boolean {
  return value.reportId === expected.reportId && value.mutationId === expected.mutationId;
}

export function isSaveSection(value: unknown): value is WorkReportSaveSection {
  return value === 'workingCopy' || value === 'officeNotes' || value === 'handlingState';
}

export function parseSaveReceipt(value: unknown, expected: SaveBinding): WorkReportSaveReceipt {
  if (!hasExactFields(value, ['reportId', 'mutationId', 'section', 'outcome', 'revision']) ||
    !matchesSaveBinding(value, expected) ||
    !isSaveSection(value.section) || (expected.section !== undefined && value.section !== expected.section) ||
    (value.outcome !== 'changed' && value.outcome !== 'unchanged') ||
    !(isWorkReportUuid(value.revision) ||
      (value.revision === null && value.outcome === 'unchanged' && value.section !== 'handlingState'))) {
    throw invalidSaveResponse(200);
  }
  return value as unknown as WorkReportSaveReceipt;
}

export function parseSaveResult(value: unknown, expected: SaveBinding): WorkReportSaveResult {
  if (!isRecord(value) || !matchesSaveBinding(value, expected)) throw invalidSaveResponse(200);
  if (value.status === 'committed' && hasExactFields(value, ['reportId', 'mutationId', 'status', 'receipt'])) {
    return { reportId: expected.reportId, mutationId: expected.mutationId, status: 'committed',
      receipt: parseSaveReceipt(value.receipt, expected) };
  }
  if ((value.status === 'running' || value.status === 'unknown') &&
    hasExactFields(value, ['reportId', 'mutationId', 'status'])) {
    return { reportId: expected.reportId, mutationId: expected.mutationId, status: value.status };
  }
  throw invalidSaveResponse(200);
}

export function parseSaveClose(value: unknown, expected: SaveBinding): WorkReportSaveClose {
  if (!hasExactFields(value, ['reportId', 'mutationId', 'closed']) ||
    !matchesSaveBinding(value, expected) || value.closed !== true) throw invalidSaveResponse(200);
  return { reportId: expected.reportId, mutationId: expected.mutationId, closed: true };
}
