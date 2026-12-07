// Mirrors the bounded cloudSession opening events in the backend event catalog.
export const diagnosticWorkReportFetchEventNames = [
  'workReportFetch.interrupted', 'workReportFetch.failed',
] as const;

const interruptedReasons = [
  'WR_FETCH_AUTH_REQUIRED', 'WR_FETCH_ACCESS_DENIED', 'WR_FETCH_NETWORK_FAILED',
  'WR_FETCH_PAGE_TIMEOUT', 'WR_FETCH_RATE_LIMITED', 'WR_FETCH_SERVICE_UNAVAILABLE',
  'WR_FETCH_VERSION_UNSUPPORTED',
] as const;
const failedReasons = [
  'WR_FETCH_SOURCE_MISMATCH', 'WR_FETCH_RESPONSE_INVALID', 'WR_FETCH_INTERNAL_ERROR',
] as const;
const fields = [
  'appVersion', 'buildRevision', 'category', 'component', 'durationMs', 'errorCode',
  'eventName', 'id', 'level', 'occurredAt', 'outcome', 'primaryReasonCode', 'sideEffectState', 'stage',
] as const;
const eventIdPattern = /^backend:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isWorkReportFetchProjection(value: Record<string, unknown>): boolean {
  const { eventName } = value;
  if (typeof eventName !== 'string' || !eventName.startsWith('workReportFetch.')) {
    return !Object.hasOwn(value, 'primaryReasonCode') && !Object.hasOwn(value, 'completionErrorCode');
  }
  const interrupted = eventName === diagnosticWorkReportFetchEventNames[0];
  const failed = eventName === diagnosticWorkReportFetchEventNames[1];
  if (!interrupted && !failed) return false;

  const reasons = interrupted ? interruptedReasons : failedReasons;
  const expectedFields = [...fields, 'correlationId', 'runtimeInstanceId', ...(failed ? ['completionErrorCode'] : [])];
  return Object.keys(value).length === expectedFields.length &&
    expectedFields.every(field => Object.hasOwn(value, field)) &&
    value.component === 'backend' && value.category === 'workReportFetch' &&
    typeof value.appVersion === 'string' && typeof value.buildRevision === 'string' &&
    typeof value.correlationId === 'string' && typeof value.runtimeInstanceId === 'string' &&
    typeof value.id === 'string' && eventIdPattern.test(value.id) &&
    value.outcome === 'failure' && value.level === (interrupted ? 'warn' : 'error') &&
    value.stage === 'cloudSession' && value.sideEffectState === 'none' &&
    typeof value.durationMs === 'number' && value.primaryReasonCode === value.errorCode &&
    reasons.some(reason => reason === value.errorCode) &&
    (!failed || value.completionErrorCode === null);
}
