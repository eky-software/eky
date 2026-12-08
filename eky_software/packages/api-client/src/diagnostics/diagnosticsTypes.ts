import { diagnosticUpdateEventNames } from './diagnosticUpdateProjection.js';
import { diagnosticWorkReportFetchEventNames } from './diagnosticWorkReportFetchProjection.js';
import type { DiagnosticReadState } from './diagnosticsReadState.js';

export const maximumDiagnosticEventLimit = 200;
export const workReportReceiptRetentionDeferred = 'workReportReceipt.retentionDeferred';

export type {
  DiagnosticReadReason,
  DiagnosticReadState,
  DiagnosticReadStatus,
} from './diagnosticsReadState.js';

export const diagnosticEventNames = Object.freeze([
  'workspaceManagement.operationFailed',
  ...diagnosticUpdateEventNames,
  'invoicePdfArchive.queueFailed',
  'invoicePdfArchive.taskQueued',
  'invoicePdfArchive.copySucceeded',
  'invoicePdfArchive.copyFailed',
  'invoicePdfArchive.configurationChanged',
  'workspaceBackup.operationFailed',
  'workspaceBackup.cleanupFailed',
  'applicationWindow.loadFailed',
  'applicationWindow.navigationBlocked',
  'applicationWindow.newWindowBlocked',
  'applicationWindow.renderProcessGone',
  'backend.shutdownCompleted',
  'backend.shutdownStarted',
  'backend.started',
  'backend.starting',
  'backendProcess.healthFailed',
  'backendProcess.started',
  'backendProcess.starting',
  'backendProcess.stopFailed',
  'backendProcess.unexpectedExit',
  'backup.completed',
  'backup.failed',
  'backup.inspectionCompleted',
  'backup.inspectionFailed',
  'backup.started',
  'businessAudit.retentionCompleted',
  'businessAudit.retentionFailed',
  'businessAudit.writeFailed',
  'database.integrityCheckFailed',
  'database.openFailed',
  'database.opened',
  'database.opening',
  'desktop.shutdownCompleted',
  'desktop.shutdownFailed',
  'desktop.shutdownStarted',
  'desktop.bootstrapFailed',
  'desktop.started',
  'desktop.starting',
  'electron.permissionDenied',
  'electron.permissionRequestBlocked',
  'http.invalidBody',
  'http.requestFailed',
  'http.unknownRoute',
  'invoiceDelivery.finalizationFailed',
  'invoiceDelivery.outcomeUnknown',
  'invoiceDelivery.prepareBlocked',
  'invoiceDelivery.providerFailed',
  'invoicePdf.generationFailed',
  'invoicePdf.missingFile',
  'invoicePdf.storageFailed',
  'migration.completed',
  'migration.failed',
  'migration.started',
  'operationalLog.capacityReached',
  'operationalLog.retentionCompleted',
  'operationalLog.writeFailed',
  'operationalLogFolder.opened',
  'operationalLogFolder.openFailed',
  'operationalLogFolder.requestBlocked',
  'packagedSmoke.completed',
  'packagedSmoke.failed',
  'packagedSmoke.started',
  'pdfPreview.openFailed',
  'permission.denied',
  'recoveryPoint.completed',
  'recoveryPoint.failed',
  'recoveryPoint.started',
  'restore.activationFailed',
  'restore.acceptanceFailed',
  'restore.activationStarted',
  'restore.inspectionCompleted',
  'restore.inspectionFailed',
  'restore.recoveryRequired',
  'restore.rollbackCompleted',
  'restore.rollbackFailed',
  'restore.rollbackStarted',
  'restore.stagingCompleted',
  'restore.stagingFailed',
  'restore.validationCompleted',
  'restore.validationFailed',
  'runtimeSession.invalid',
  'runtimeSession.missing',
  'secretStorage.decryptFailed',
  'secretStorage.writeFailed',
  'smtp.authenticationFailed',
  'smtp.connectionFailed',
  'smtp.connectionSecured',
  'smtp.deliveryCompleted',
  'smtp.deliveryFailed',
  'smtp.deliveryOutcomeUnknown',
  'smtp.tlsFailed',
  'supportBundle.creationCompleted',
  'supportBundle.creationFailed',
  'supportBundle.creationStarted',
  'tenant.boundaryBlocked',
  ...diagnosticWorkReportFetchEventNames,
  workReportReceiptRetentionDeferred,
] as const);

export type DiagnosticEventName = (typeof diagnosticEventNames)[number];
export type DiagnosticEventComponent = 'backend' | 'desktop';
export type DiagnosticEventLevel = 'error' | 'info' | 'warn';
export type DiagnosticEventOutcome =
  | 'blocked'
  | 'failure'
  | 'success'
  | 'unknown';
export type DiagnosticEventSideEffectState =
  | 'committed'
  | 'none'
  | 'rolledBack'
  | 'unknown';
export type DiagnosticRecoveryPointKind =
  | 'daily'
  | 'manual'
  | 'monthly'
  | 'preRestore'
  | 'preUpdate'
  | 'weekly';

export interface DiagnosticEventItem {
  appVersion?: string;
  buildRevision?: string;
  category: string;
  cipherName?: string;
  completionErrorCode?: null;
  component: DiagnosticEventComponent;
  correlationId?: string;
  durationMs?: number;
  errorCode: string | null;
  eventName: DiagnosticEventName;
  fingerprint?: string;
  id: string;
  level: DiagnosticEventLevel;
  occurredAt: string;
  operationId?: string;
  outcome: DiagnosticEventOutcome;
  peerCertificateFingerprint256?: string;
  primaryReasonCode?: string;
  recoveryPointKind?: DiagnosticRecoveryPointKind;
  retryable?: boolean;
  runtimeInstanceId?: string;
  sideEffectState?: DiagnosticEventSideEffectState;
  stage?: string;
  smtpProfile?: 'dnaSmtp';
  tlsVersion?: 'TLSv1.2' | 'TLSv1.3';
}

export type DiagnosticEventListQuery =
  | { limit?: number; cursor?: never }
  | { cursor: string; limit?: never };

export type DiagnosticEventDirection =
  | { state: 'available'; cursor: string }
  | { state: 'end' | 'unknown' };

export type DiagnosticEventReadResult =
  | { state: 'scanning'; cursor: string }
  | {
      state: 'ready';
      diagnosticEvents: DiagnosticEventItem[];
      readState: Exclude<DiagnosticReadState, { status: 'unavailable' }>;
      older: DiagnosticEventDirection;
      newer: DiagnosticEventDirection;
    }
  | {
      state: 'limited';
      diagnosticEvents: [];
      readState: { status: 'partial'; reasons: ['limitReached'] };
    }
  | {
      state: 'unavailable';
      diagnosticEvents: [];
      readState: Extract<DiagnosticReadState, { status: 'unavailable' }>;
    };

export interface RuntimeDiagnosticSummary {
  appVersion: string;
  appliedMigrationCount: number | null;
  architecture: string;
  buildCreatedAt: string;
  buildDirty: boolean;
  buildRevision: string;
  databaseHealth: 'failed' | 'ok' | 'unavailable';
  electronVersion: string | null;
  latestErrorAt: string | null;
  latestMigrationName: string | null;
  latestSecurityEventAt: string | null;
  latestWarningAt: string | null;
  nodeVersion: string;
  operationalLogNewestMonth: string | null;
  operationalLogOldestMonth: string | null;
  operationalLogReadState: DiagnosticReadState;
  operationalLogsAvailable: boolean;
  operationalLogTotalBytes: number;
  platform: string;
  runtimeInstanceId: string;
}

export interface DiagnosticsApi {
  getDiagnosticSummary(): Promise<RuntimeDiagnosticSummary>;
  listDiagnosticEvents(
    query?: DiagnosticEventListQuery,
    signal?: AbortSignal,
  ): Promise<DiagnosticEventReadResult>;
}
