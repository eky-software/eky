import {
  desktopPermissionTypes,
  desktopOperationalEventSpecs,
  desktopRequiredPayloadFields,
  recoveryPointKinds,
  restoreAcceptanceFailureCodes,
  updateOperationalStages,
  workReportReadFailureStages,
  type DesktopPermissionType,
  type DesktopOperationalEvent,
  type DesktopOperationalEventName,
} from './desktopOperationalEvent.js';
import { workspaceCandidateFailureCauses } from '../runtime/workspaceCandidateMessages.js';
import { isWorkspaceManagementFailureContext } from './workspaceManagementFailureContext.js';

const coreFields = new Set([
  'appVersion',
  'buildRevision',
  'category',
  'component',
  'eventId',
  'eventName',
  'level',
  'outcome',
  'runtimeInstanceId',
  'schemaVersion',
  'timestamp',
]);
const forbiddenKeyPattern =
  /(password|secret|token|cookie|authorization|encryptionkey|requestbody|responsebody|mime|emailbody|iban|connectionstring|stack|message|details)/i;
const sensitiveValuePatterns = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /\b[A-Z]{2}\s*\d{2}(?:[\s-]*[A-Z0-9]){11,30}\b/i,
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/i,
  /[A-Za-z]:[\\/]+Users[\\/]+[^\\/]+/i,
  /\b\d{6}[+-A]\d{3}[0-9A-Y]\b/i,
];
const controlCharacterPattern = /[\u0000-\u001f\u007f-\u009f]/g;
const timestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maximumEventBytes = 16 * 1024;
const buildRevisionPattern = /^(?:[0-9a-f]{7,40}|development)$/;
const permissionTypes = new Set(desktopPermissionTypes);
const recoveryPointKindSet = new Set<string>(recoveryPointKinds);
const updateOperationalStageSet = new Set<string>(updateOperationalStages);
export const desktopRecoveryEventStages = Object.freeze({
  'workspaceBackup.operationFailed': ['import', 'replace'],
  'workspaceBackup.cleanupFailed': ['import', 'replace'],
  'backup.started': ['portable'],
  'backup.completed': ['portable'],
  'backup.failed': ['portable'],
  'backup.inspectionCompleted': ['portable'],
  'backup.inspectionFailed': ['portable'],
  'recoveryPoint.started': ['creation'],
  'recoveryPoint.completed': ['creation'],
  'recoveryPoint.failed': ['automaticCheck', 'creation'],
  'restore.inspectionCompleted': ['inspection'],
  'restore.inspectionFailed': ['inspection'],
  'restore.stagingCompleted': ['staging'],
  'restore.stagingFailed': ['staging'],
  'restore.activationStarted': ['activation'],
  'restore.activationFailed': ['activation'],
  'restore.validationCompleted': [
    'restoredProfile',
    'rolledBackProfile',
  ],
  'restore.validationFailed': [
    'restoredProfile',
    'rolledBackProfile',
  ],
  'restore.acceptanceFailed': ['acceptancePreparation', 'acceptanceCommit', 'acceptedCleanup'],
  'restore.rollbackStarted': [
    'activationRollback',
    'startupRollback',
  ],
  'restore.rollbackCompleted': [
    'activationRollback',
    'startupRollback',
  ],
  'restore.rollbackFailed': [
    'activationRollback',
    'startupRollback',
  ],
  'restore.recoveryRequired': [
    'activation',
    'activationRollback',
    'failedSafeJournal',
    'rolledBackProfile',
    'startupRollback',
  ],
} as const satisfies Partial<
  Record<DesktopOperationalEventName, readonly string[]>
>);

export class DesktopOperationalEventValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DesktopOperationalEventValidationError';
  }
}

export function validateDesktopOperationalEvent(
  value: unknown,
): DesktopOperationalEvent {
  if (value instanceof Error || !isRecord(value)) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event must be a plain object.',
    );
  }

  for (const key of Object.keys(value)) {
    if (forbiddenKeyPattern.test(key)) {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational event contains a forbidden field.',
      );
    }
  }

  const eventName = readEventName(value.eventName);
  const spec = desktopOperationalEventSpecs[eventName];
  const allowedFields = new Set([...coreFields, ...spec.payloadFields]);

  for (const key of Object.keys(value)) {
    if (!allowedFields.has(key)) {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational event contains an unsupported field.',
      );
    }
  }

  const normalized = Object.fromEntries(
    Object.entries(value).map(([key, fieldValue]) => [
      key,
      typeof fieldValue === 'string'
        ? fieldValue.replace(controlCharacterPattern, '').trim()
        : fieldValue,
    ]),
  );

  if (
    normalized.schemaVersion !== 1 ||
    normalized.component !== 'desktop' ||
    normalized.category !== spec.category ||
    normalized.level !== spec.level ||
    normalized.outcome !== spec.outcome ||
    !isIdentifier(normalized.eventId) ||
    !isVersion(normalized.appVersion) ||
    typeof normalized.buildRevision !== 'string' ||
    !buildRevisionPattern.test(normalized.buildRevision) ||
    typeof normalized.runtimeInstanceId !== 'string' ||
    !uuidPattern.test(normalized.runtimeInstanceId) ||
    typeof normalized.timestamp !== 'string' ||
    !timestampPattern.test(normalized.timestamp) ||
    Number.isNaN(Date.parse(normalized.timestamp))
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event core fields are invalid.',
    );
  }

  for (const field of spec.payloadFields) {
    validatePayloadValue(eventName, field, normalized[field]);
  }
  for (const field of desktopRequiredPayloadFields[eventName]) {
    if (normalized[field] === undefined) {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational event is missing a required field.',
      );
    }
  }
  validateRecoveryEventSemantics(eventName, normalized);
  if (eventName === 'workspaceManagement.operationFailed' && !isWorkspaceManagementFailureContext(normalized)) {
    throw new DesktopOperationalEventValidationError('Workspace management failure is invalid.');
  }
  if (eventName === 'workReportRead.transportFailed' &&
    !Object.entries(workReportReadFailureStages).some(([errorCode, stages]) =>
      value.errorCode === errorCode && stages.some(stage => value.stage === stage))) {
    throw new DesktopOperationalEventValidationError('Work Reports read transport failure is invalid.');
  }

  if (Buffer.byteLength(JSON.stringify(normalized), 'utf8') > maximumEventBytes) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event exceeds the maximum size.',
    );
  }

  return Object.freeze(normalized) as DesktopOperationalEvent;
}

function validateRecoveryEventSemantics(
  eventName: DesktopOperationalEventName,
  event: Record<string, unknown>,
): void {
  if (eventName === 'restore.acceptanceFailed' && (
    typeof event.errorCode !== 'string' || !restoreAcceptanceFailureCodes.includes(event.errorCode) ||
    event.retryable !== false || event.sideEffectState !== 'unknown'
  )) {
    throw new DesktopOperationalEventValidationError('Desktop operational acceptance failure is invalid.');
  }
  if (eventName.startsWith('workspaceBackup.') && (
    !workspaceCandidateFailureCauses.some(code => code === event.errorCode) ||
    event.retryable !== false ||
    (event.sideEffectState !== 'none' && event.sideEffectState !== 'unknown')
  )) {
    throw new DesktopOperationalEventValidationError('Workspace backup failure is invalid.');
  }
  if (
    eventName === 'restore.recoveryRequired' &&
    (event.errorCode !== 'PROFILE_RESTORE_RECOVERY_REQUIRED' ||
      event.retryable !== false ||
      event.sideEffectState !== 'unknown')
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational recovery-required event is invalid.',
    );
  }
}

function validatePayloadValue(
  eventName: DesktopOperationalEventName,
  field: string,
  value: unknown,
): void {
  if (value === undefined) {
    return;
  }

  if (
    field === 'durationMs' ||
    field === 'attemptCount' ||
    field === 'deletedByteCount' ||
    field === 'deletedFileCount'
  ) {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0
    ) {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational event numeric field is invalid.',
      );
    }
    return;
  }

  if (field === 'retryable') {
    if (typeof value !== 'boolean') {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational event retryable field is invalid.',
      );
    }
    return;
  }

  if (field === 'correlationId') {
    if (typeof value !== 'string' || !uuidPattern.test(value)) {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational event correlation id is invalid.',
      );
    }
    return;
  }

  if (field === 'recoveryPointKind') {
    if (
      typeof value !== 'string' ||
      !recoveryPointKindSet.has(value)
    ) {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational event recovery point kind is invalid.',
      );
    }
    return;
  }

  if (field === 'stage' && eventName in desktopRecoveryEventStages) {
    const allowedStages = desktopRecoveryEventStages[
      eventName as keyof typeof desktopRecoveryEventStages
    ] as readonly string[];
    if (typeof value !== 'string' || !allowedStages.includes(value)) {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational event recovery stage is invalid.',
      );
    }
    return;
  }

  if (field === 'stage' && eventName.startsWith('update.')) {
    if (
      typeof value !== 'string' ||
      !updateOperationalStageSet.has(value)
    ) {
      throw new DesktopOperationalEventValidationError(
        'Desktop operational update stage is invalid.',
      );
    }
    return;
  }

  if (
    field === 'sideEffectState' &&
    (typeof value !== 'string' ||
      !['committed', 'none', 'rolledBack', 'unknown'].includes(value))
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event side-effect state is invalid.',
    );
  }

  if (
    field === 'oldestRemainingMonth' &&
    (typeof value !== 'string' || !monthPattern.test(value))
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event month is invalid.',
    );
  }

  if (
    field === 'permissionType' &&
    (typeof value !== 'string' ||
      !permissionTypes.has(value as DesktopPermissionType))
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event permission type is invalid.',
    );
  }
  if (
    field === 'originClass' &&
    (typeof value !== 'string' ||
      !['eky', 'external', 'unknown'].includes(value))
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event origin class is invalid.',
    );
  }
  if (
    field === 'frameClass' &&
    (typeof value !== 'string' ||
      !['mainFrame', 'subFrame', 'unknown'].includes(value))
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event frame class is invalid.',
    );
  }

  if (
    field !== 'sideEffectState' &&
    field !== 'oldestRemainingMonth' &&
    field !== 'permissionType' &&
    field !== 'originClass' &&
    field !== 'frameClass' &&
    field !== 'recoveryPointKind' &&
    (typeof value !== 'string' ||
      value.length === 0 ||
      value.length > 300 ||
      !/^[A-Za-z0-9._:-]+$/.test(value) ||
      sensitiveValuePatterns.some((pattern) => pattern.test(value)))
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event text field is invalid.',
    );
  }
}

function readEventName(value: unknown): DesktopOperationalEventName {
  if (
    typeof value !== 'string' ||
    !(value in desktopOperationalEventSpecs)
  ) {
    throw new DesktopOperationalEventValidationError(
      'Desktop operational event name is unsupported.',
    );
  }

  return value as DesktopOperationalEventName;
}

function isIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 200 &&
    /^[A-Za-z0-9._:-]+$/.test(value)
  );
}

function isVersion(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 80 &&
    /^[A-Za-z0-9.+_-]+$/.test(value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
