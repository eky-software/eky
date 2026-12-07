import { backendOperationalEventSpecs, type BackendOperationalEvent } from '../../../observability/operationalEvent.js';
import { validateBackendOperationalEvent } from '../../../observability/operationalEventValidator.js';
import { isInvoiceArchiveSourcePayload } from './diagnosticInvoiceArchiveProjection.js';
import { diagnosticUpdateSpecs, isUpdateSourcePayload } from './diagnosticUpdateProjection.js';
import { isWorkspaceManagementSourcePayload } from './diagnosticWorkspaceManagementProjection.js';
import type {
  DiagnosticEventItem,
  DiagnosticEventLevel,
  DiagnosticEventOutcome,
  DiagnosticEventSideEffectState,
} from '../domain/diagnosticEventItem.js';

interface DesktopDiagnosticSpec {
  category: string;
  level: DiagnosticEventLevel;
  outcome: DiagnosticEventOutcome;
}

const localWorkReportReadEventName = 'workReportRead.transportFailed';
const localWorkReportReadSpec = spec('transport', 'warn', 'failure');
const localWorkReportReadFields = new Set([
  'appVersion', 'buildRevision', 'category', 'component', 'errorCode', 'eventId',
  'eventName', 'level', 'outcome', 'runtimeInstanceId', 'schemaVersion', 'stage', 'timestamp',
]);

const desktopDiagnosticSpecs = Object.freeze({
  'workspaceManagement.operationFailed': spec('workspaceManagement', 'error', 'failure'),
  ...diagnosticUpdateSpecs,
  'invoicePdfArchive.taskQueued': spec('invoicePdfArchive', 'info', 'success'),
  'invoicePdfArchive.copySucceeded': spec('invoicePdfArchive', 'info', 'success'),
  'invoicePdfArchive.copyFailed': spec('invoicePdfArchive', 'warn', 'failure'),
  'invoicePdfArchive.configurationChanged': spec('invoicePdfArchive', 'info', 'success'),
  'workspaceBackup.operationFailed': spec('backup', 'error', 'failure'),
  'workspaceBackup.cleanupFailed': spec('backup', 'error', 'failure'),
  'applicationWindow.loadFailed': spec(
    'applicationWindow',
    'error',
    'failure',
  ),
  'applicationWindow.navigationBlocked': spec(
    'security',
    'warn',
    'blocked',
  ),
  'applicationWindow.newWindowBlocked': spec(
    'security',
    'warn',
    'blocked',
  ),
  'applicationWindow.renderProcessGone': spec(
    'applicationWindow',
    'error',
    'failure',
  ),
  'backendProcess.healthFailed': spec(
    'backendProcess',
    'error',
    'failure',
  ),
  'backendProcess.started': spec('backendProcess', 'info', 'success'),
  'backendProcess.starting': spec('backendProcess', 'info', 'success'),
  'backendProcess.stopFailed': spec('backendProcess', 'error', 'failure'),
  'backendProcess.unexpectedExit': spec(
    'backendProcess',
    'error',
    'failure',
  ),
  'backup.completed': spec('backup', 'info', 'success'),
  'backup.failed': spec('backup', 'error', 'failure'),
  'backup.inspectionCompleted': spec('backup', 'info', 'success'),
  'backup.inspectionFailed': spec('backup', 'warn', 'failure'),
  'backup.started': spec('backup', 'info', 'success'),
  'desktop.shutdownCompleted': spec('runtime', 'info', 'success'),
  'desktop.shutdownFailed': spec('runtime', 'error', 'failure'),
  'desktop.shutdownStarted': spec('runtime', 'info', 'success'),
  'desktop.started': spec('runtime', 'info', 'success'),
  'desktop.starting': spec('runtime', 'info', 'success'),
  'desktop.bootstrapFailed': spec('runtime', 'error', 'failure'),
  'electron.permissionDenied': spec('security', 'warn', 'blocked'),
  'electron.permissionRequestBlocked': spec(
    'security',
    'warn',
    'blocked',
  ),
  'operationalLog.capacityReached': spec(
    'operationalLog',
    'warn',
    'failure',
  ),
  'operationalLog.retentionCompleted': spec(
    'operationalLog',
    'info',
    'success',
  ),
  'operationalLog.writeFailed': spec(
    'operationalLog',
    'error',
    'failure',
  ),
  'operationalLogFolder.opened': spec(
    'operationalLogFolder',
    'info',
    'success',
  ),
  'operationalLogFolder.openFailed': spec(
    'operationalLogFolder',
    'error',
    'failure',
  ),
  'operationalLogFolder.requestBlocked': spec(
    'security',
    'warn',
    'blocked',
  ),
  'packagedSmoke.completed': spec('packagedSmoke', 'info', 'success'),
  'packagedSmoke.failed': spec('packagedSmoke', 'error', 'failure'),
  'packagedSmoke.started': spec('packagedSmoke', 'info', 'success'),
  'pdfPreview.openFailed': spec('pdfPreview', 'error', 'failure'),
  'recoveryPoint.completed': spec(
    'recoveryPoint',
    'info',
    'success',
  ),
  'recoveryPoint.failed': spec('recoveryPoint', 'warn', 'failure'),
  'recoveryPoint.started': spec('recoveryPoint', 'info', 'success'),
  'restore.activationFailed': spec('restore', 'error', 'failure'),
  'restore.acceptanceFailed': spec('restore', 'error', 'failure'),
  'restore.activationStarted': spec('restore', 'info', 'success'),
  'restore.inspectionCompleted': spec('restore', 'info', 'success'),
  'restore.inspectionFailed': spec('restore', 'warn', 'failure'),
  'restore.rollbackCompleted': spec('restore', 'warn', 'success'),
  'restore.rollbackFailed': spec('restore', 'error', 'failure'),
  'restore.rollbackStarted': spec('restore', 'warn', 'success'),
  'restore.recoveryRequired': spec('restore', 'error', 'failure'),
  'restore.stagingCompleted': spec('restore', 'info', 'success'),
  'restore.stagingFailed': spec('restore', 'error', 'failure'),
  'restore.validationCompleted': spec('restore', 'info', 'success'),
  'restore.validationFailed': spec('restore', 'error', 'failure'),
  'secretStorage.decryptFailed': spec(
    'secretStorage',
    'error',
    'failure',
  ),
  'secretStorage.writeFailed': spec('secretStorage', 'error', 'failure'),
  'supportBundle.creationCompleted': spec(
    'supportBundle',
    'info',
    'success',
  ),
  'supportBundle.creationFailed': spec(
    'supportBundle',
    'error',
    'failure',
  ),
  'supportBundle.creationStarted': spec(
    'supportBundle',
    'info',
    'success',
  ),
} satisfies Record<string, DesktopDiagnosticSpec>);

const allowedDesktopFields = new Set([
  'appVersion',
  'buildRevision',
  'category',
  'component',
  'correlationId',
  'deletedByteCount',
  'deletedFileCount',
  'durationMs',
  'entityId',
  'entityType',
  'errorCode',
  'eventId',
  'eventName',
  'fingerprint',
  'frameClass',
  'level',
  'oldestRemainingMonth',
  'outcome',
  'originClass',
  'permissionType',
  'recoveryPointKind',
  'retryable',
  'runtimeInstanceId',
  'schemaVersion',
  'sideEffectState',
  'stage',
  'timestamp',
]);
const forbiddenKeyPattern =
  /(password|secret|token|cookie|authorization|requestbody|responsebody|mime|emailbody|iban|connectionstring|stack|message|details)/i;
const safeIdentifierPattern = /^[A-Za-z0-9._:-]+$/;
const smtpTransportEventNames = new Set([
  'smtp.authenticationFailed',
  'smtp.connectionFailed',
  'smtp.connectionSecured',
  'smtp.deliveryCompleted',
  'smtp.deliveryFailed',
  'smtp.deliveryOutcomeUnknown',
  'smtp.tlsFailed',
]);
const recoveryPointKinds = new Set([
  'daily',
  'manual',
  'monthly',
  'preRestore',
  'preUpdate',
  'weekly',
]);
const recoveryEventStages = Object.freeze({
  'workspaceBackup.operationFailed': ['import', 'replace'],
  'workspaceBackup.cleanupFailed': ['import', 'replace'],
  'backup.completed': ['portable'],
  'backup.failed': ['portable'],
  'backup.inspectionCompleted': ['portable'],
  'backup.inspectionFailed': ['portable'],
  'backup.started': ['portable'],
  'recoveryPoint.completed': ['creation'],
  'recoveryPoint.failed': ['automaticCheck', 'creation'],
  'recoveryPoint.started': ['creation'],
  'restore.activationFailed': ['activation'],
  'restore.acceptanceFailed': ['acceptancePreparation', 'acceptanceCommit', 'acceptedCleanup'],
  'restore.activationStarted': ['activation'],
  'restore.inspectionCompleted': ['inspection'],
  'restore.inspectionFailed': ['inspection'],
  'restore.rollbackCompleted': ['activationRollback', 'startupRollback'],
  'restore.rollbackFailed': ['activationRollback', 'startupRollback'],
  'restore.rollbackStarted': ['activationRollback', 'startupRollback'],
  'restore.recoveryRequired': [
    'activation',
    'activationRollback',
    'failedSafeJournal',
    'rolledBackProfile',
    'startupRollback',
  ],
  'restore.stagingCompleted': ['staging'],
  'restore.stagingFailed': ['staging'],
  'restore.validationCompleted': ['restoredProfile', 'rolledBackProfile'],
  'restore.validationFailed': ['restoredProfile', 'rolledBackProfile'],
} as const);
const recoveryStartEvents = new Set([
  'backup.started', 'recoveryPoint.started',
  'restore.activationStarted', 'restore.rollbackStarted',
]);
const timestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const buildRevisionPattern = /^(?:[0-9a-f]{7,40}|development)$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maximumEventBytes = 16 * 1024;
const workspaceBackupFailureCodes = new Set([
  'unknown', 'PROFILE_SCHEMA_UNSUPPORTED', 'MIGRATION_HISTORY_INVALID',
  'PROFILE_INSPECTION_LIMIT_EXCEEDED', 'PROFILE_INSPECTION_TIMEOUT',
  'PROFILE_INSPECTION_PROTOCOL_INVALID', 'PROFILE_INSPECTION_CLEANUP_UNVERIFIED',
  'PROFILE_SNAPSHOT_DATABASE_INVALID', 'PROFILE_SNAPSHOT_MIGRATIONS_INVALID',
  'PROFILE_SNAPSHOT_ARTIFACTS_INVALID', 'WORKSPACE_CANDIDATE_SOURCE_MISMATCH',
  'WORKSPACE_CANDIDATE_DATABASE_CHANGED', 'WORKSPACE_CANDIDATE_DATABASE_INVALID',
  'WORKSPACE_CANDIDATE_DATABASE_CLOSE_FAILED', 'WORKSPACE_CANDIDATE_OPERATION_CANCELLED',
]);

export function projectDiagnosticOperationalEvent(
  value: unknown,
): DiagnosticEventItem | null {
  try {
    if (!isRecord(value)) {
      return null;
    }

    if (value.component === 'backend') {
      const event = validateBackendOperationalEvent(value);
      if (event.eventName === 'invoicePdfArchive.queueFailed' && !isInvoiceArchiveSourcePayload(event)) {
        return null;
      }
      return projectBackendEvent(event);
    }
    if (value.component === 'desktop') {
      return projectDesktopEvent(validateDesktopEvent(value));
    }
    return null;
  } catch {
    return null;
  }
}

export function isValidLocalOnlyDiagnosticOperationalEvent(value: unknown): boolean {
  if (!isRecord(value) || value.eventName !== localWorkReportReadEventName ||
    Object.keys(value).some(key => !localWorkReportReadFields.has(key))) {
    return false;
  }

  const { errorCode, stage } = value;
  if (!(
    (errorCode === 'WORK_REPORT_READ_TRANSPORT_INTERRUPTED' &&
      (stage === 'responseHeaders' || stage === 'responseBody')) ||
    (errorCode === 'WORK_REPORT_READ_RESPONSE_TOO_LARGE' && stage === 'responseBody')
  )) {
    return false;
  }

  try {
    validateDesktopEvent(value, localWorkReportReadSpec);
    return true;
  } catch {
    return false;
  }
}

export function classifyDiagnosticOperationalEvent(value: unknown):
  | { kind: 'event'; event: DiagnosticEventItem }
  | { kind: 'excluded' }
  | { kind: 'invalid' } {
  if (!isRecord(value) || typeof value.eventName !== 'string' ||
    (value.component !== 'backend' && value.component !== 'desktop')) return { kind: 'invalid' };
  const catalog = value.component === 'backend' ? backendOperationalEventSpecs : desktopDiagnosticSpecs;
  if (!Object.hasOwn(catalog, value.eventName)) return { kind: 'excluded' };
  const event = projectDiagnosticOperationalEvent(value);
  return event === null ? { kind: 'invalid' } : { kind: 'event', event };
}

function projectBackendEvent(
  event: BackendOperationalEvent,
): DiagnosticEventItem {
  return {
    ...projectSafeTechnicalContext(event, event.eventName),
    ...(event.eventName === 'workReportFetch.interrupted' || event.eventName === 'workReportFetch.failed'
      ? { primaryReasonCode: event.primaryReasonCode } : {}),
    ...(event.eventName === 'workReportFetch.failed' ? { completionErrorCode: event.completionErrorCode } : {}),
    category: event.category,
    component: 'backend',
    errorCode: readErrorCode(event),
    eventName: event.eventName,
    id: `backend:${event.eventId}`,
    level: event.level,
    occurredAt: event.timestamp,
    outcome: event.outcome,
  };
}

function projectDesktopEvent(
  event: Record<string, unknown>,
): DiagnosticEventItem {
  return {
    ...projectSafeTechnicalContext(event),
    category: event.category as string,
    component: 'desktop',
    errorCode: readErrorCode(event),
    eventName: event.eventName as string,
    id: `desktop:${event.eventId as string}`,
    level: event.level as DiagnosticEventLevel,
    occurredAt: event.timestamp as string,
    outcome: event.outcome as DiagnosticEventOutcome,
  };
}

function projectSafeTechnicalContext(
  event: Record<string, unknown>,
  eventName?: string,
): Partial<DiagnosticEventItem> {
  const isSmtpTransportEvent =
    eventName !== undefined && smtpTransportEventNames.has(eventName);
  if (typeof event.eventName === 'string' && event.eventName.startsWith('invoicePdfArchive.')) {
    return {
      appVersion: event.appVersion as string,
      buildRevision: event.buildRevision as string,
      runtimeInstanceId: event.runtimeInstanceId as string,
      ...(isNonNegativeInteger(event.durationMs) ? { durationMs: event.durationMs } : {}),
      ...(typeof event.retryable === 'boolean' ? { retryable: event.retryable } : {}),
      ...(isSideEffectState(event.sideEffectState) ? { sideEffectState: event.sideEffectState } : {}),
      ...(event.eventName === 'invoicePdfArchive.queueFailed' ||
        event.eventName === 'invoicePdfArchive.configurationChanged'
        ? { stage: event.stage as string } : {}),
    };
  }

  return {
    ...(isSafeVersion(event.appVersion)
      ? { appVersion: event.appVersion }
      : {}),
    ...(typeof event.buildRevision === 'string' &&
    buildRevisionPattern.test(event.buildRevision)
      ? { buildRevision: event.buildRevision }
      : {}),
    ...(isSafeIdentifier(event.cipherName, 100)
      ? { cipherName: event.cipherName }
      : {}),
    ...(isUuid(event.correlationId)
      ? { correlationId: event.correlationId }
      : {}),
    ...(isNonNegativeInteger(event.durationMs)
      ? { durationMs: event.durationMs }
      : {}),
    ...(isSafeIdentifier(event.fingerprint, 300)
      ? { fingerprint: event.fingerprint }
      : {}),
    ...(!isSmtpTransportEvent &&
    isSafeIdentifier(event.operationId, 300)
      ? { operationId: event.operationId }
      : {}),
    ...(isCertificateFingerprint256(
      event.peerCertificateFingerprint256,
    )
      ? {
          peerCertificateFingerprint256:
            event.peerCertificateFingerprint256,
        }
      : {}),
    ...(typeof event.recoveryPointKind === 'string' &&
    recoveryPointKinds.has(event.recoveryPointKind)
      ? {
          recoveryPointKind: event.recoveryPointKind as
            | 'daily'
            | 'manual'
            | 'monthly'
            | 'preRestore'
            | 'preUpdate'
            | 'weekly',
        }
      : {}),
    ...(typeof event.retryable === 'boolean'
      ? { retryable: event.retryable }
      : {}),
    ...(isUuid(event.runtimeInstanceId)
      ? { runtimeInstanceId: event.runtimeInstanceId }
      : {}),
    ...(isSideEffectState(event.sideEffectState)
      ? { sideEffectState: event.sideEffectState }
      : {}),
    ...(isSafeIdentifier(event.stage, 300) ? { stage: event.stage } : {}),
    ...(event.smtpProfile === 'dnaSmtp'
      ? { smtpProfile: event.smtpProfile }
      : {}),
    ...(event.tlsVersion === 'TLSv1.2' ||
    event.tlsVersion === 'TLSv1.3'
      ? { tlsVersion: event.tlsVersion }
      : {}),
  };
}

function isCertificateFingerprint256(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value)
  );
}

function validateDesktopEvent(
  value: Record<string, unknown>,
  localOnlySpec?: DesktopDiagnosticSpec,
): Record<string, unknown> {
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > maximumEventBytes) {
    throw new Error('Diagnostic event is too large.');
  }

  for (const [key, fieldValue] of Object.entries(value)) {
    if (key === 'operationId' && value.eventName === 'workspaceManagement.operationFailed' &&
      isSafeIdentifier(fieldValue, 300)) continue;
    if (key === 'attemptCount' &&
      (value.eventName === 'invoicePdfArchive.copySucceeded' || value.eventName === 'invoicePdfArchive.copyFailed') &&
      isNonNegativeInteger(fieldValue)) {
      continue;
    }
    if (
      forbiddenKeyPattern.test(key) ||
      !allowedDesktopFields.has(key) ||
      !isSafeDesktopField(key, fieldValue)
    ) {
      throw new Error('Diagnostic event is invalid.');
    }
  }

  if (
    typeof value.eventName !== 'string' ||
    (localOnlySpec === undefined && !Object.hasOwn(desktopDiagnosticSpecs, value.eventName))
  ) {
    throw new Error('Diagnostic event name is unsupported.');
  }

  const eventSpec =
    localOnlySpec ?? desktopDiagnosticSpecs[
      value.eventName as keyof typeof desktopDiagnosticSpecs
    ];
  if (
    value.schemaVersion !== 1 ||
    value.component !== 'desktop' ||
    value.category !== eventSpec.category ||
    value.level !== eventSpec.level ||
    value.outcome !== eventSpec.outcome ||
    !isSafeIdentifier(value.eventId, 200) ||
    !isSafeVersion(value.appVersion) ||
    typeof value.buildRevision !== 'string' ||
    !buildRevisionPattern.test(value.buildRevision) ||
    typeof value.runtimeInstanceId !== 'string' ||
    !uuidPattern.test(value.runtimeInstanceId) ||
    !isTimestamp(value.timestamp)
  ) {
    throw new Error('Diagnostic event core is invalid.');
  }

  validateRecoveryEvent(value);
  if (value.eventName.startsWith('invoicePdfArchive.') && !isInvoiceArchiveSourcePayload(value)) {
    throw new Error('Diagnostic invoice archive event is invalid.');
  }
  if (value.eventName.startsWith('update.') && !isUpdateSourcePayload(value)) {
    throw new Error('Diagnostic update event is invalid.');
  }
  if (value.eventName === 'workspaceManagement.operationFailed' && !isWorkspaceManagementSourcePayload(value)) {
    throw new Error('Diagnostic workspace management event is invalid.');
  }

  return value;
}

const restoreAcceptanceFailureCodes = new Set([
  'PROFILE_SCHEMA_UNSUPPORTED', 'PROFILE_INSPECTION_LIMIT_EXCEEDED',
  'PROFILE_INSPECTION_TIMEOUT', 'PROFILE_INSPECTION_PROTOCOL_INVALID',
  'PROFILE_INSPECTION_CLEANUP_UNVERIFIED', 'PROFILE_RESTORE_RECOVERY_REQUIRED',
]);

function validateRecoveryEvent(value: Record<string, unknown>): void {
  if (value.eventName === 'restore.acceptanceFailed' && (
    !isNonNegativeInteger(value.durationMs) || typeof value.errorCode !== 'string' ||
    !restoreAcceptanceFailureCodes.has(value.errorCode) ||
    value.retryable !== false || value.sideEffectState !== 'unknown'
  )) {
    throw new Error('Diagnostic restore acceptance failure is invalid.');
  }
  if (typeof value.eventName === 'string' && value.eventName.startsWith('workspaceBackup.')) {
    const fields = new Set([
      'appVersion', 'buildRevision', 'category', 'component', 'correlationId',
      'durationMs', 'errorCode', 'eventId', 'eventName', 'level', 'outcome',
      'retryable', 'runtimeInstanceId', 'schemaVersion', 'sideEffectState',
      'stage', 'timestamp',
    ]);
    if (Object.keys(value).some(key => !fields.has(key)) ||
      typeof value.errorCode !== 'string' || !workspaceBackupFailureCodes.has(value.errorCode) ||
      !isNonNegativeInteger(value.durationMs) || value.retryable !== false ||
      (value.sideEffectState !== 'none' && value.sideEffectState !== 'unknown')) {
      throw new Error('Diagnostic workspace backup failure is invalid.');
    }
  }
  if (
    typeof value.eventName !== 'string' ||
    !(value.eventName in recoveryEventStages)
  ) {
    return;
  }

  const stages = recoveryEventStages[
    value.eventName as keyof typeof recoveryEventStages
  ] as readonly string[];
  if (
    !isUuid(value.correlationId) ||
    typeof value.stage !== 'string' ||
    !stages.includes(value.stage)
  ) {
    throw new Error('Diagnostic recovery event is invalid.');
  }

  if (!value.eventName.startsWith('workspaceBackup.')) {
    const allowedFields = new Set([
      'appVersion', 'buildRevision', 'category', 'component', 'correlationId',
      'eventId', 'eventName', 'level', 'outcome', 'runtimeInstanceId',
      'schemaVersion', 'stage', 'timestamp',
      ...(value.outcome === 'failure'
        ? ['durationMs', 'errorCode', 'fingerprint', 'retryable', 'sideEffectState']
        : recoveryStartEvents.has(value.eventName) ? [] : ['durationMs']),
      ...(value.category === 'recoveryPoint' ? ['recoveryPointKind'] : []),
    ]);
    if (Object.keys(value).some(key => !allowedFields.has(key)) ||
      (value.outcome === 'failure'
        ? !isSafeIdentifier(value.errorCode, 120)
        : value.errorCode !== undefined)) {
      throw new Error('Diagnostic recovery event fields are invalid.');
    }
  }

  if (
    (value.eventName === 'recoveryPoint.started' ||
      value.eventName === 'recoveryPoint.completed') &&
    (typeof value.recoveryPointKind !== 'string' ||
      !recoveryPointKinds.has(value.recoveryPointKind))
  ) {
    throw new Error('Diagnostic recovery event kind is invalid.');
  }

  if (
    value.recoveryPointKind !== undefined &&
    value.eventName !== 'recoveryPoint.started' &&
    value.eventName !== 'recoveryPoint.completed' &&
    value.eventName !== 'recoveryPoint.failed'
  ) {
    throw new Error('Diagnostic recovery event kind is not allowed.');
  }

  if (
    value.eventName === 'restore.activationFailed' &&
    (!isNonNegativeInteger(value.durationMs) ||
      !isSafeIdentifier(value.errorCode, 300) ||
      typeof value.retryable !== 'boolean' ||
      !isSideEffectState(value.sideEffectState))
  ) {
    throw new Error('Diagnostic restore activation failure is invalid.');
  }

  if (
    value.eventName === 'restore.recoveryRequired' &&
    (value.errorCode !== 'PROFILE_RESTORE_RECOVERY_REQUIRED' ||
      value.retryable !== false ||
      value.sideEffectState !== 'unknown')
  ) {
    throw new Error('Diagnostic restore recovery-required event is invalid.');
  }
}

function isSafeDesktopField(key: string, value: unknown): boolean {
  if (
    key === 'durationMs' ||
    key === 'deletedByteCount' ||
    key === 'deletedFileCount'
  ) {
    return (
      typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= 0
    );
  }
  if (key === 'retryable') {
    return typeof value === 'boolean';
  }
  if (key === 'recoveryPointKind') {
    return typeof value === 'string' && recoveryPointKinds.has(value);
  }
  if (key === 'schemaVersion') {
    return value === 1;
  }
  if (key === 'sideEffectState') {
    return (
      typeof value === 'string' &&
      ['committed', 'none', 'rolledBack', 'unknown'].includes(value)
    );
  }
  if (key === 'oldestRemainingMonth') {
    return typeof value === 'string' && monthPattern.test(value);
  }
  if (key === 'timestamp') {
    return isTimestamp(value);
  }
  if (key === 'appVersion') {
    return isSafeVersion(value);
  }
  if (key === 'buildRevision') {
    return typeof value === 'string' && buildRevisionPattern.test(value);
  }
  if (key === 'runtimeInstanceId') {
    return typeof value === 'string' && uuidPattern.test(value);
  }
  if (
    key === 'component' ||
    key === 'category' ||
    key === 'eventName' ||
    key === 'level' ||
    key === 'outcome'
  ) {
    return typeof value === 'string' && value.length <= 100;
  }
  return isSafeIdentifier(value, 300);
}

function readErrorCode(value: unknown): string | null {
  return isRecord(value) && typeof value.errorCode === 'string'
    ? value.errorCode
    : null;
}

function isSafeIdentifier(
  value: unknown,
  maximumLength: number,
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximumLength &&
    safeIdentifierPattern.test(value)
  );
}

function isSafeVersion(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 80 &&
    /^[A-Za-z0-9.+_-]+$/.test(value)
  );
}

function isNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isSideEffectState(
  value: unknown,
): value is DiagnosticEventSideEffectState {
  return (
    typeof value === 'string' &&
    ['committed', 'none', 'rolledBack', 'unknown'].includes(value)
  );
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value);
}

function isTimestamp(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    timestampPattern.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function spec(
  category: string,
  level: DiagnosticEventLevel,
  outcome: DiagnosticEventOutcome,
): DesktopDiagnosticSpec {
  return { category, level, outcome };
}
