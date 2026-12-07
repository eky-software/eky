export type OperationalEventLevel = 'error' | 'info' | 'warn';
export type OperationalEventOutcome =
  | 'blocked'
  | 'failure'
  | 'success'
  | 'unknown';
export type OperationalSideEffectState =
  | 'committed'
  | 'none'
  | 'rolledBack'
  | 'unknown';

export interface OperationalRuntimeIdentity {
  appVersion: string;
  buildRevision: string;
  runtimeInstanceId: string;
}

export const workReportReceiptRetentionErrorCodes = [
  'WR_RECEIPT_RETENTION_GUARD_LIMIT',
  'WR_RECEIPT_RETENTION_CLOCK_UNCERTAIN',
  'WR_RECEIPT_RETENTION_FAILED',
] as const;

export const workReportFetchOpenInterruptedReasons = [
  'WR_FETCH_AUTH_REQUIRED', 'WR_FETCH_ACCESS_DENIED', 'WR_FETCH_NETWORK_FAILED',
  'WR_FETCH_PAGE_TIMEOUT', 'WR_FETCH_RATE_LIMITED', 'WR_FETCH_SERVICE_UNAVAILABLE',
  'WR_FETCH_VERSION_UNSUPPORTED',
] as const;
export const workReportFetchOpenFailedReasons = [
  'WR_FETCH_SOURCE_MISMATCH', 'WR_FETCH_RESPONSE_INVALID', 'WR_FETCH_INTERNAL_ERROR',
] as const;

export type WorkReportFetchOpenInterruptedReason = typeof workReportFetchOpenInterruptedReasons[number];
export type WorkReportFetchOpenFailedReason = typeof workReportFetchOpenFailedReasons[number];

interface WorkReportFetchOpenFailureFields<Reason extends string> {
  correlationId: string;
  durationMs: number;
  errorCode: Reason;
  primaryReasonCode: Reason;
  sideEffectState: 'none';
  stage: 'cloudSession';
}

export interface BackendOperationalEventPayloadMap {
  'backend.starting': Record<never, never>;
  'backend.started': { durationMs?: number };
  'backend.shutdownStarted': Record<never, never>;
  'backend.shutdownCompleted': { durationMs?: number };
  'database.opening': Record<never, never>;
  'database.opened': { durationMs?: number };
  'database.openFailed': FailureFields;
  'database.integrityCheckFailed': FailureFields;
  'migration.started': { stage?: string };
  'migration.completed': { durationMs?: number; stage?: string };
  'migration.failed': MigrationFailureFields;
  'http.requestFailed': HttpFailureFields;
  'http.unknownRoute': { correlationId: string; stage?: string };
  'http.invalidBody': {
    correlationId: string;
    errorCode: string;
    operationId?: string;
    stage: string;
  };
  'permission.denied': {
    actorUserId?: string;
    companyId?: string;
    correlationId: string;
    stage?: string;
  };
  'tenant.boundaryBlocked': {
    actorUserId?: string;
    companyId?: string;
    correlationId: string;
    entityType?: string;
    stage?: string;
  };
  'runtimeSession.missing': { correlationId: string };
  'runtimeSession.invalid': { correlationId: string };
  'invoicePdf.generationFailed': EntityFailureFields;
  'invoicePdf.storageFailed': EntityFailureFields;
  'invoicePdf.missingFile': EntityFailureFields;
  'invoicePdfArchive.queueFailed': FailureFields;
  'invoiceDelivery.prepareBlocked': EntityFailureFields;
  'invoiceDelivery.providerFailed': EntityFailureFields;
  'invoiceDelivery.outcomeUnknown': EntityFailureFields;
  'invoiceDelivery.finalizationFailed': EntityFailureFields;
  'smtp.connectionFailed': SmtpTransportFailureFields;
  'smtp.connectionSecured': SmtpTransportDiagnosticFields;
  'smtp.tlsFailed': SmtpTransportFailureFields;
  'smtp.authenticationFailed': SmtpTransportFailureFields;
  'smtp.deliveryCompleted': SmtpTransportDiagnosticFields;
  'smtp.deliveryFailed': SmtpTransportFailureFields;
  'smtp.deliveryOutcomeUnknown': SmtpTransportFailureFields;
  'businessAudit.writeFailed': EntityFailureFields;
  'businessAudit.retentionCompleted': {
    deletedEventCount: number;
  };
  'businessAudit.retentionFailed': FailureFields;
  'workReportReceipt.retentionDeferred': { errorCode: string };
  'workReportFetch.interrupted': WorkReportFetchOpenFailureFields<WorkReportFetchOpenInterruptedReason>;
  'workReportFetch.failed': WorkReportFetchOpenFailureFields<WorkReportFetchOpenFailedReason> & {
    completionErrorCode: null;
  };
  'supportBundle.creationStarted': { correlationId: string };
  'supportBundle.creationCompleted': {
    correlationId: string;
    durationMs?: number;
  };
  'supportBundle.creationFailed': FailureFields;
  'operationalLog.capacityReached': {
    stage: string;
  };
  'operationalLog.retentionCompleted': {
    deletedByteCount: number;
    deletedFileCount: number;
    oldestRemainingMonth?: string;
  };
}

interface FailureFields {
  correlationId?: string;
  durationMs?: number;
  errorCode: string;
  fingerprint?: string;
  retryable?: boolean;
  sideEffectState?: OperationalSideEffectState;
  stage?: string;
}

interface HttpFailureFields extends FailureFields {
  operationId?: string;
}

interface MigrationFailureFields {
  completedMigrationCount: number;
  durationMs?: number;
  errorCode: string;
  failureStage:
    | 'historyPreparation'
    | 'manifest'
    | 'migrationExecution'
    | 'unknown';
  sideEffectState: 'unknown';
}

interface EntityFailureFields extends FailureFields {
  companyId?: string;
  entityId?: string;
  entityType?: string;
  operationId?: string;
}

interface SmtpTransportDiagnosticFields {
  cipherName: string;
  correlationId?: string;
  durationMs: number;
  operationId: string;
  peerCertificateFingerprint256: string;
  remoteAddress: string;
  remoteFamily: 'IPv4' | 'IPv6';
  smtpProfile: 'dnaSmtp';
  stage: string;
  targetPort: 465;
  tlsVersion: 'TLSv1.2' | 'TLSv1.3';
}

interface SmtpTransportFailureFields {
  cipherName?: string;
  durationMs: number;
  errorCode: string;
  operationId: string;
  peerCertificateFingerprint256?: string;
  remoteAddress?: string;
  remoteFamily?: 'IPv4' | 'IPv6';
  retryable: boolean;
  sideEffectState: 'none' | 'unknown';
  smtpProfile?: 'dnaSmtp';
  stage: string;
  targetPort?: 465;
  tlsVersion?: 'TLSv1.2' | 'TLSv1.3';
}

export type BackendOperationalEventName =
  keyof BackendOperationalEventPayloadMap;

// These names share one payload. The grouped input lets the caller select the
// name at runtime without expanding every combination of its payload values.
type InvoiceDeliveryFailureEventName =
  | 'invoiceDelivery.finalizationFailed'
  | 'invoiceDelivery.outcomeUnknown'
  | 'invoiceDelivery.providerFailed';

export type BackendOperationalEventInput =
  | {
      [Name in BackendOperationalEventName]: Readonly<
        { eventName: Name } & BackendOperationalEventPayloadMap[Name]
      >;
    }[BackendOperationalEventName]
  | Readonly<{ eventName: InvoiceDeliveryFailureEventName } & EntityFailureFields>;

export interface BackendOperationalEventCore extends OperationalRuntimeIdentity {
  category: string;
  component: 'backend';
  eventId: string;
  eventName: BackendOperationalEventName;
  level: OperationalEventLevel;
  outcome: OperationalEventOutcome;
  schemaVersion: 1;
  timestamp: string;
}

export type BackendOperationalEventFor<
  Name extends BackendOperationalEventName,
> = Readonly<
  Omit<BackendOperationalEventCore, 'eventName'> &
    { eventName: Name } &
    BackendOperationalEventPayloadMap[Name]
>;

export type BackendOperationalEvent = {
  [Name in BackendOperationalEventName]: BackendOperationalEventFor<Name>;
}[BackendOperationalEventName];

export interface BackendOperationalEventSpec {
  category: string;
  level: OperationalEventLevel;
  outcome: OperationalEventOutcome;
  payloadFields: readonly string[];
}

const workReportFetchInterruptedFields = [
  'correlationId', 'durationMs', 'errorCode', 'primaryReasonCode', 'sideEffectState', 'stage',
] as const;
const workReportFetchFailedFields = [...workReportFetchInterruptedFields, 'completionErrorCode'] as const;

const failureFields = [
  'correlationId',
  'durationMs',
  'errorCode',
  'fingerprint',
  'retryable',
  'sideEffectState',
  'stage',
] as const;
const httpFailureFields = [...failureFields, 'operationId'] as const;
const migrationFailureFields = [
  'completedMigrationCount',
  'durationMs',
  'errorCode',
  'failureStage',
  'sideEffectState',
] as const;
const entityFailureFields = [
  ...failureFields,
  'companyId',
  'entityId',
  'entityType',
  'operationId',
] as const;
const smtpTransportDiagnosticFields = [
  'cipherName',
  'correlationId',
  'durationMs',
  'operationId',
  'peerCertificateFingerprint256',
  'remoteAddress',
  'remoteFamily',
  'smtpProfile',
  'stage',
  'targetPort',
  'tlsVersion',
] as const;
const smtpTransportFailureFields = [
  'cipherName',
  'durationMs',
  'errorCode',
  'operationId',
  'peerCertificateFingerprint256',
  'remoteAddress',
  'remoteFamily',
  'retryable',
  'sideEffectState',
  'smtpProfile',
  'stage',
  'targetPort',
  'tlsVersion',
] as const;
const smtpTransportFailureRequiredFields = [
  'durationMs',
  'errorCode',
  'operationId',
  'retryable',
  'sideEffectState',
  'stage',
] as const;

export const backendOperationalEventSpecs = Object.freeze({
  'backend.starting': spec('runtime', 'info', 'success'),
  'backend.started': spec('runtime', 'info', 'success', ['durationMs']),
  'backend.shutdownStarted': spec('runtime', 'info', 'success'),
  'backend.shutdownCompleted': spec('runtime', 'info', 'success', ['durationMs']),
  'database.opening': spec('database', 'info', 'success'),
  'database.opened': spec('database', 'info', 'success', ['durationMs']),
  'database.openFailed': spec('database', 'error', 'failure', failureFields),
  'database.integrityCheckFailed': spec(
    'database',
    'error',
    'failure',
    failureFields,
  ),
  'migration.started': spec('migration', 'info', 'success', ['stage']),
  'migration.completed': spec('migration', 'info', 'success', [
    'durationMs',
    'stage',
  ]),
  'migration.failed': spec(
    'migration',
    'error',
    'failure',
    migrationFailureFields,
  ),
  'http.requestFailed': spec('http', 'error', 'failure', httpFailureFields),
  'http.unknownRoute': spec('http', 'warn', 'blocked', [
    'correlationId',
    'stage',
  ]),
  'http.invalidBody': spec('http', 'warn', 'blocked', [
    'correlationId',
    'errorCode',
    'operationId',
    'stage',
  ]),
  'permission.denied': spec('authorization', 'warn', 'blocked', [
    'actorUserId',
    'companyId',
    'correlationId',
    'stage',
  ]),
  'tenant.boundaryBlocked': spec('authorization', 'warn', 'blocked', [
    'actorUserId',
    'companyId',
    'correlationId',
    'entityType',
    'stage',
  ]),
  'runtimeSession.missing': spec('security', 'warn', 'blocked', [
    'correlationId',
  ]),
  'runtimeSession.invalid': spec('security', 'warn', 'blocked', [
    'correlationId',
  ]),
  'invoicePdf.generationFailed': spec(
    'invoicePdf',
    'error',
    'failure',
    entityFailureFields,
  ),
  'invoicePdf.storageFailed': spec(
    'invoicePdf',
    'error',
    'failure',
    entityFailureFields,
  ),
  'invoicePdf.missingFile': spec(
    'invoicePdf',
    'warn',
    'failure',
    entityFailureFields,
  ),
  'invoicePdfArchive.queueFailed': spec(
    'invoicePdfArchive',
    'warn',
    'failure',
    failureFields,
  ),
  'invoiceDelivery.prepareBlocked': spec(
    'invoiceDelivery',
    'warn',
    'blocked',
    entityFailureFields,
  ),
  'invoiceDelivery.providerFailed': spec(
    'invoiceDelivery',
    'error',
    'failure',
    entityFailureFields,
  ),
  'invoiceDelivery.outcomeUnknown': spec(
    'invoiceDelivery',
    'error',
    'unknown',
    entityFailureFields,
  ),
  'invoiceDelivery.finalizationFailed': spec(
    'invoiceDelivery',
    'error',
    'failure',
    entityFailureFields,
  ),
  'smtp.connectionFailed': spec(
    'smtp',
    'error',
    'failure',
    smtpTransportFailureFields,
  ),
  'smtp.connectionSecured': spec(
    'smtp',
    'info',
    'success',
    smtpTransportDiagnosticFields,
  ),
  'smtp.tlsFailed': spec(
    'smtp',
    'error',
    'failure',
    smtpTransportFailureFields,
  ),
  'smtp.authenticationFailed': spec(
    'smtp',
    'error',
    'failure',
    smtpTransportFailureFields,
  ),
  'smtp.deliveryCompleted': spec(
    'smtp',
    'info',
    'success',
    smtpTransportDiagnosticFields,
  ),
  'smtp.deliveryFailed': spec(
    'smtp',
    'error',
    'failure',
    smtpTransportFailureFields,
  ),
  'smtp.deliveryOutcomeUnknown': spec(
    'smtp',
    'error',
    'unknown',
    smtpTransportFailureFields,
  ),
  'businessAudit.writeFailed': spec(
    'businessAudit',
    'error',
    'failure',
    entityFailureFields,
  ),
  'businessAudit.retentionCompleted': spec(
    'businessAudit',
    'info',
    'success',
    ['deletedEventCount'],
  ),
  'businessAudit.retentionFailed': spec(
    'businessAudit',
    'warn',
    'failure',
    failureFields,
  ),
  'workReportReceipt.retentionDeferred': spec('database', 'warn', 'blocked', ['errorCode']),
  'workReportFetch.interrupted': spec('workReportFetch', 'warn', 'failure', workReportFetchInterruptedFields),
  'workReportFetch.failed': spec('workReportFetch', 'error', 'failure', workReportFetchFailedFields),
  'supportBundle.creationStarted': spec('supportBundle', 'info', 'success', [
    'correlationId',
  ]),
  'supportBundle.creationCompleted': spec(
    'supportBundle',
    'info',
    'success',
    ['correlationId', 'durationMs'],
  ),
  'supportBundle.creationFailed': spec(
    'supportBundle',
    'error',
    'failure',
    failureFields,
  ),
  'operationalLog.capacityReached': spec(
    'operationalLog',
    'warn',
    'failure',
    ['stage'],
  ),
  'operationalLog.retentionCompleted': spec(
    'operationalLog',
    'info',
    'success',
    [
      'deletedByteCount',
      'deletedFileCount',
      'oldestRemainingMonth',
    ],
  ),
} satisfies Record<BackendOperationalEventName, BackendOperationalEventSpec>);

export const backendRequiredPayloadFields = Object.freeze({
  'backend.starting': [],
  'backend.started': [],
  'backend.shutdownStarted': [],
  'backend.shutdownCompleted': [],
  'database.opening': [],
  'database.opened': [],
  'database.openFailed': ['errorCode'],
  'database.integrityCheckFailed': ['errorCode'],
  'migration.started': [],
  'migration.completed': [],
  'migration.failed': [
    'completedMigrationCount',
    'errorCode',
    'failureStage',
    'sideEffectState',
  ],
  'http.requestFailed': ['errorCode'],
  'http.unknownRoute': ['correlationId'],
  'http.invalidBody': ['correlationId', 'errorCode', 'stage'],
  'permission.denied': ['correlationId'],
  'tenant.boundaryBlocked': ['correlationId'],
  'runtimeSession.missing': ['correlationId'],
  'runtimeSession.invalid': ['correlationId'],
  'invoicePdf.generationFailed': ['errorCode'],
  'invoicePdf.storageFailed': ['errorCode'],
  'invoicePdf.missingFile': ['errorCode'],
  'invoicePdfArchive.queueFailed': [
    'errorCode',
    'retryable',
    'sideEffectState',
    'stage',
  ],
  'invoiceDelivery.prepareBlocked': ['errorCode'],
  'invoiceDelivery.providerFailed': ['errorCode'],
  'invoiceDelivery.outcomeUnknown': ['errorCode'],
  'invoiceDelivery.finalizationFailed': ['errorCode'],
  'smtp.connectionFailed': smtpTransportFailureRequiredFields,
  'smtp.connectionSecured': [
    'cipherName',
    'durationMs',
    'operationId',
    'peerCertificateFingerprint256',
    'remoteAddress',
    'remoteFamily',
    'smtpProfile',
    'stage',
    'targetPort',
    'tlsVersion',
  ],
  'smtp.tlsFailed': smtpTransportFailureRequiredFields,
  'smtp.authenticationFailed': smtpTransportFailureRequiredFields,
  'smtp.deliveryCompleted': [
    'cipherName',
    'durationMs',
    'operationId',
    'peerCertificateFingerprint256',
    'remoteAddress',
    'remoteFamily',
    'smtpProfile',
    'stage',
    'targetPort',
    'tlsVersion',
  ],
  'smtp.deliveryFailed': smtpTransportFailureRequiredFields,
  'smtp.deliveryOutcomeUnknown': smtpTransportFailureRequiredFields,
  'businessAudit.writeFailed': ['errorCode'],
  'businessAudit.retentionCompleted': ['deletedEventCount'],
  'businessAudit.retentionFailed': ['errorCode'],
  'workReportReceipt.retentionDeferred': ['errorCode'],
  'workReportFetch.interrupted': workReportFetchInterruptedFields,
  'workReportFetch.failed': workReportFetchFailedFields,
  'supportBundle.creationStarted': ['correlationId'],
  'supportBundle.creationCompleted': ['correlationId'],
  'supportBundle.creationFailed': ['errorCode'],
  'operationalLog.capacityReached': ['stage'],
  'operationalLog.retentionCompleted': [
    'deletedByteCount',
    'deletedFileCount',
  ],
} satisfies Record<BackendOperationalEventName, readonly string[]>);

function spec(
  category: string,
  level: OperationalEventLevel,
  outcome: OperationalEventOutcome,
  payloadFields: readonly string[] = [],
): BackendOperationalEventSpec {
  return Object.freeze({ category, level, outcome, payloadFields });
}
