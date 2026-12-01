import { isRecord } from '../../http.js';
import { isWorkReportUuid } from '../read/workReportsRequest.js';

const stopReasons = ['WR_FETCH_CANCELLED', 'WR_FETCH_TIME_LIMIT', 'WR_FETCH_REPORT_LIMIT', 'WR_FETCH_REQUEST_LIMIT', 'WR_FETCH_CONTEXT_ENDED'] as const;
const completionErrors = ['WR_FETCH_STORAGE_FULL', 'WR_FETCH_LOCAL_SAVE_FAILED', 'WR_FETCH_INTERNAL_ERROR'] as const;
const failures = [
  'WR_FETCH_AUTH_REQUIRED', 'WR_FETCH_ACCESS_DENIED', 'WR_FETCH_SOURCE_MISMATCH', 'WR_FETCH_VERSION_UNSUPPORTED',
  'WR_FETCH_RESPONSE_INVALID', 'WR_FETCH_REPORT_INVALID', 'WR_FETCH_RATE_LIMITED', 'WR_FETCH_NETWORK_FAILED',
  'WR_FETCH_PAGE_TIMEOUT', 'WR_FETCH_SERVICE_UNAVAILABLE', 'WR_FETCH_CURSOR_INVALID', 'WR_FETCH_ORIGINAL_CONFLICT', ...completionErrors,
] as const;

export interface WorkReportFetchStatus {
  readonly operationId: string;
  readonly statusVersion: number;
  readonly state: 'running' | 'stopping' | 'stopped' | 'completed' | 'failed';
  readonly newReportCount: number;
  readonly duplicateReportCount: number;
  readonly reasonCode: (typeof stopReasons)[number] | (typeof failures)[number] | null;
  readonly writeOutcomePending: boolean;
  readonly completionErrorCode: (typeof completionErrors)[number] | null;
}

export function exactFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function contains<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && values.some(item => item === value);
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000;
}

export function readFetchStatus(value: unknown, expectedId?: string): WorkReportFetchStatus | undefined {
  if (!exactFields(value, ['operationId', 'statusVersion', 'state', 'newReportCount', 'duplicateReportCount', 'reasonCode',
    'writeOutcomePending', 'completionErrorCode'])) return undefined;
  const { operationId, statusVersion, state, newReportCount, duplicateReportCount, reasonCode, writeOutcomePending, completionErrorCode } = value;
  if (!isWorkReportUuid(operationId) || (expectedId !== undefined && operationId !== expectedId) ||
      typeof statusVersion !== 'number' || !Number.isSafeInteger(statusVersion) || statusVersion < 1 ||
      !count(newReportCount) || !count(duplicateReportCount) || newReportCount + duplicateReportCount > 1000 ||
      typeof writeOutcomePending !== 'boolean' || (writeOutcomePending && state !== 'stopping') ||
      (completionErrorCode !== null && (!contains(completionErrors, completionErrorCode) || (state !== 'stopping' && state !== 'failed'))) ||
      (reasonCode !== null && !contains(stopReasons, reasonCode) && !contains(failures, reasonCode))) return undefined;
  switch (state) {
    case 'running': case 'completed': if (reasonCode !== null) return undefined; break;
    case 'stopped': if (!contains(stopReasons, reasonCode)) return undefined; break;
    case 'failed': if (!contains(failures, reasonCode) && !(contains(stopReasons, reasonCode) && completionErrorCode !== null)) return undefined; break;
    case 'stopping': if (reasonCode === null) return undefined; break;
    default: return undefined;
  }
  return { operationId, statusVersion, state, newReportCount, duplicateReportCount, reasonCode, writeOutcomePending, completionErrorCode };
}
