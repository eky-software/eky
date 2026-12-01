import { EkyApiError, isRecord } from '../http.js';
import { isWorkReportUuid } from './read/workReportsRequest.js';
import { hasExactFields, invalidSaveResponse, isSaveSection, matchesSaveBinding, type SaveBinding } from './workReportSaveResponses.js';
import type { WorkReportSaveCommand } from './workReportSaveTypes.js';

const publicStatus = {
  WR_INVALID_REQUEST: 400,
  WR_VALIDATION_FAILED: 400,
  WR_REQUEST_TOO_LARGE: 413,
  WR_FORBIDDEN: 403,
  WR_NOT_FOUND: 404,
  WR_REVISION_CONFLICT: 409,
  WR_CONTEXT_CHANGED: 409,
  WR_MUTATION_CONFLICT: 409,
  WR_WRITE_UNAVAILABLE: 503,
  WR_STORAGE_FULL: 503,
  WR_SAVE_FAILED: 500,
  WR_SAVE_OUTCOME_UNKNOWN: 500,
} as const;

const fieldCodes = {
  form: ['UNEXPECTED_FIELD', 'INVALID_TYPE', 'REQUIRED'],
  title: ['REQUIRED', 'INVALID_TYPE', 'TOO_LONG'],
  site: ['REQUIRED', 'INVALID_TYPE'],
  'site.name': ['INVALID_TYPE', 'TOO_LONG'],
  'site.address': ['INVALID_TYPE', 'TOO_LONG'],
  'site.organizationName': ['INVALID_TYPE', 'TOO_LONG'],
  entries: ['REQUIRED', 'INVALID_TYPE', 'TOO_MANY_ROWS', 'INVALID_ROW_ID', 'DUPLICATE_ROW_ID', 'ROW_OWNERSHIP_INVALID'],
  'entry.workDate': ['INVALID_TYPE', 'INVALID_DATE'],
  'entry.description': ['INVALID_TYPE', 'TOO_LONG'],
  'entry.workHoursHundredths': ['INVALID_TYPE', 'OUT_OF_RANGE', 'INVALID_PRECISION'],
  'entry.materials': ['INVALID_TYPE', 'TOO_MANY_ROWS', 'INVALID_ROW_ID', 'DUPLICATE_ROW_ID', 'ROW_OWNERSHIP_INVALID'],
  'material.name': ['REQUIRED', 'INVALID_TYPE', 'TOO_LONG'],
  'material.quantityHundredths': ['REQUIRED', 'INVALID_TYPE', 'OUT_OF_RANGE', 'INVALID_PRECISION'],
  'material.unit': ['REQUIRED', 'INVALID_TYPE', 'TOO_LONG', 'INVALID_UNIT'],
  officeNotes: ['REQUIRED', 'INVALID_TYPE', 'TOO_LONG', 'INVALID_TEXT'],
  handlingState: ['REQUIRED', 'INVALID_TYPE', 'INVALID_VALUE'],
} as const;

export type WorkReportField = keyof typeof fieldCodes;
export interface WorkReportFieldError {
  field: WorkReportField;
  code: typeof fieldCodes[WorkReportField][number];
  entryId?: string;
  materialId?: string;
}

export type WorkReportSaveErrorCode = keyof typeof publicStatus |
  'WR_CLIENT_RESPONSE_INVALID' | 'WR_CLIENT_RESPONSE_TOO_LARGE' | 'WR_CLIENT_REQUEST_TOO_LARGE';

export class WorkReportSaveRejected extends EkyApiError {
  constructor(
    readonly code: keyof typeof publicStatus,
    readonly fieldErrors: readonly WorkReportFieldError[] = [],
    readonly fieldErrorsTruncated = false,
  ) {
    super('Work report request rejected.', { status: publicStatus[code], responseBody: { code } });
  }
}

export function getWorkReportSaveErrorCode(error: unknown): WorkReportSaveErrorCode | undefined {
  if (error instanceof WorkReportSaveRejected) return error.code;
  const code = error instanceof EkyApiError && isRecord(error.responseBody) ? error.responseBody.code : undefined;
  return code === 'WR_CLIENT_RESPONSE_INVALID' || code === 'WR_CLIENT_RESPONSE_TOO_LARGE' ||
    code === 'WR_CLIENT_REQUEST_TOO_LARGE' ? code : undefined;
}

export function parseSaveError(
  body: unknown, status: number, expected: SaveBinding, command?: WorkReportSaveCommand,
): EkyApiError {
  const invalid = () => invalidSaveResponse(status);
  if (!isRecord(body) || typeof body.error !== 'string' || !/^[\x20-\x7e]{1,160}$/u.test(body.error)) return invalid();
  if (Object.keys(body).length === 1 && Object.hasOwn(body, 'error')) {
    return new EkyApiError('Work report request failed.', { status });
  }
  if (typeof body.code !== 'string' || !Object.hasOwn(publicStatus, body.code)) return invalid();
  const code = body.code as keyof typeof publicStatus;
  if (publicStatus[code] !== status) return invalid();
  const keys = ['error', 'code'];
  if (Object.hasOwn(body, 'context')) {
    if (code === 'WR_CONTEXT_CHANGED' || code === 'WR_NOT_FOUND' || code === 'WR_FORBIDDEN' ||
      !hasExactFields(body.context, ['reportId', 'mutationId', 'section']) ||
      !matchesSaveBinding(body.context, expected) || !isSaveSection(body.context.section) ||
      (expected.section !== undefined && body.context.section !== expected.section)) return invalid();
    keys.push('context');
  }
  if (code !== 'WR_VALIDATION_FAILED') {
    return hasExactFields(body, keys) ? new WorkReportSaveRejected(code) : invalid();
  }
  if (command === undefined || !hasExactFields(body, [...keys, 'fieldErrors', 'fieldErrorsTruncated']) ||
    typeof body.fieldErrorsTruncated !== 'boolean' || !Array.isArray(body.fieldErrors) ||
    body.fieldErrors.length < 1 || body.fieldErrors.length > 20) return invalid();
  const errors: WorkReportFieldError[] = [];
  for (const descriptor of body.fieldErrors) {
    const error = parseFieldError(descriptor, command);
    if (error === undefined) return invalid();
    errors.push(error);
  }
  return new WorkReportSaveRejected(code, errors, body.fieldErrorsTruncated);
}

function parseFieldError(value: unknown, command: WorkReportSaveCommand): WorkReportFieldError | undefined {
  if (!isRecord(value) || typeof value.field !== 'string' || !Object.hasOwn(fieldCodes, value.field) ||
    typeof value.code !== 'string' || new TextEncoder().encode(JSON.stringify(value)).length > 256) return undefined;
  const field = value.field as WorkReportField;
  if (!(fieldCodes[field] as readonly string[]).includes(value.code)) return undefined;
  const code = value.code as WorkReportFieldError['code'];
  if (command.section !== 'workingCopy') {
    return (field === command.section || field === 'form' && code === 'UNEXPECTED_FIELD') &&
      hasExactFields(value, ['field', 'code']) ? { field, code } : undefined;
  }
  if (field === 'officeNotes' || field === 'handlingState') return undefined;
  const materialField = field.startsWith('material.');
  const rowField = materialField || field.startsWith('entry.');
  const keys = ['field', 'code', ...(rowField ? ['entryId'] : []), ...(materialField ? ['materialId'] : [])];
  if (!hasExactFields(value, keys)) return undefined;
  if (!rowField) return { field, code };
  const entryId = value.entryId;
  const entry = isWorkReportUuid(entryId) && command.content.entries.find(item => item.entryId === entryId);
  if (!entry || command.content.entries.filter(item => item.entryId === entryId).length !== 1) {
    return { field: 'entries', code };
  }
  if (!materialField) return { field, code, entryId: entry.entryId };
  const materialId = value.materialId;
  if (!isWorkReportUuid(materialId) || !entry.materials?.some(item => item.materialId === materialId) ||
    command.content.entries.flatMap(item => item.materials ?? []).filter(item => item.materialId === materialId).length !== 1) {
    return { field: 'entries', code };
  }
  return { field, code, entryId: entry.entryId, materialId };
}
