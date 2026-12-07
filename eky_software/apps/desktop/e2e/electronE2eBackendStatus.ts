import {
  electronE2eBackendBrokers,
  isElectronE2eBackendFailureReason,
  type ElectronE2eBackendBroker,
  type ElectronE2eBackendFailureReason,
} from './electronE2eBackendFailure.js';
import catalog from './electronE2eBackendFailureCatalog.json' with { type: 'json' };

export type ElectronE2eBackendFailureStage = keyof typeof catalog.stageCodes;
export const electronE2eBackendStartupStages = Object.freeze(
  Object.keys(catalog.stageCodes) as ElectronE2eBackendFailureStage[],
);

export const electronE2eBackendLogStages = [
  'migration.started.log.entered',
  'migration.started.log.returned',
  'migration.started.log.threw',
  'migration.completed.log.entered',
  'migration.completed.log.returned',
  'migration.completed.log.threw',
  'migration.failed.log.entered',
  'migration.failed.log.returned',
  'migration.failed.log.threw',
] as const;

export type ElectronE2eBackendLogStage = (typeof electronE2eBackendLogStages)[number];
const migrationObservationStages = Object.values(catalog.migrationObservations)
  .flatMap(phases => Object.values(phases));
type ElectronE2eMigrationObservationStage =
  `migration.${keyof typeof catalog.migrationObservations}.${'entered' | 'returned'}`;
export const electronE2eModuleImportReturnedStage = 'moduleImportReturned';
export type ElectronE2eBackendObservationStage =
  | ElectronE2eBackendFailureStage
  | ElectronE2eBackendLogStage
  | ElectronE2eMigrationObservationStage
  | typeof electronE2eModuleImportReturnedStage;

export function reportElectronE2eMigrationProgress(
  stage: unknown,
  phase: unknown,
  send: (progress: ElectronE2eStartupProgress) => void,
  ordinal?: unknown,
): void {
  if (typeof stage !== 'string' || !Object.hasOwn(catalog.migrationObservations, stage) ||
      !isElectronE2eMigrationPhase(phase)) return;
  if (ordinal !== undefined) {
    if (stage !== 'migrationExecution' || !isElectronE2eMigrationOrdinal(ordinal)) return;
    try { send(Object.freeze({ type: 'migrationProgress', ordinal, phase })); }
    catch { /* Optional evidence cannot interrupt migration execution. */ }
    return;
  }
  const phases = catalog.migrationObservations[stage as keyof typeof catalog.migrationObservations];
  const observation = phases[phase];
  if (isElectronE2eBackendObservationStage(observation)) {
    reportElectronE2eBackendProgress(observation, send);
  }
}

// The controller's existing startup callback carries observation-only stages too.
export type ElectronE2eBackendStartupStage = ElectronE2eBackendObservationStage;

export interface ElectronE2eBackendProgress {
  readonly type: 'progress';
  readonly stage: ElectronE2eBackendObservationStage;
}

export type ElectronE2eMigrationPhase = 'entered' | 'returned';

export interface ElectronE2eMigrationProgress {
  readonly type: 'migrationProgress';
  readonly ordinal: number;
  readonly phase: ElectronE2eMigrationPhase;
}

export type ElectronE2eStartupProgress = ElectronE2eBackendProgress | ElectronE2eMigrationProgress;

export function isElectronE2eMigrationPhase(value: unknown): value is ElectronE2eMigrationPhase {
  return value === 'entered' || value === 'returned';
}

// The backend manifest validates contiguous, three-digit 001–999 ordinals.
export function isElectronE2eMigrationOrdinal(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 999;
}

export type ElectronE2eBackendStatus =
  | {
      port: number;
      type: 'ready';
    }
  | ElectronE2eBackendFailureStatus;

export interface ElectronE2eBackendFailureStatus {
  readonly stage: ElectronE2eBackendFailureStage;
  readonly type: 'failed';
  readonly reason: ElectronE2eBackendFailureReason;
  readonly brokerCleanupFailures: readonly ElectronE2eBackendBroker[];
}

export interface ElectronE2eBackendFailureObservation {
  readonly backendAttempt: number;
  readonly status: ElectronE2eBackendFailureStatus;
}

export function parseElectronE2eBackendProgress(
  value: unknown,
): ElectronE2eStartupProgress | undefined {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return undefined;
    }
    const record = value as Record<string, unknown>;
    if (
      record.type === 'progress' &&
      hasExactlyKeys(record, ['stage', 'type']) &&
      isElectronE2eBackendObservationStage(record.stage)
    ) {
      return Object.freeze({ stage: record.stage, type: 'progress' });
    }
    if (
      record.type === 'migrationProgress' &&
      hasExactlyKeys(record, ['type', 'ordinal', 'phase']) &&
      isElectronE2eMigrationOrdinal(record.ordinal) &&
      isElectronE2eMigrationPhase(record.phase)
    ) {
      return Object.freeze({ type: 'migrationProgress', ordinal: record.ordinal, phase: record.phase });
    }
  } catch {
    // Unreadable optional evidence is not a backend outcome.
  }
  return undefined;
}

export function reportElectronE2eBackendProgress(
  stage: ElectronE2eBackendObservationStage,
  send: (progress: ElectronE2eBackendProgress) => void,
): void {
  try {
    if (isElectronE2eBackendObservationStage(stage)) {
      send(Object.freeze({ stage, type: 'progress' }));
    }
  } catch {
    // A progress-channel failure must not change startup or its failure stage.
  }
}

export function parseElectronE2eBackendStatus(
  value: unknown,
): ElectronE2eBackendStatus | undefined {
  try {
    return parseStatus(value);
  } catch {
    return undefined;
  }
}

function parseStatus(value: unknown): ElectronE2eBackendStatus | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }

  const record = value as Record<string, unknown>;
  if (
    record.type === 'ready' &&
    hasExactlyKeys(record, ['port', 'type']) &&
    typeof record.port === 'number' &&
    Number.isSafeInteger(record.port)
  ) {
    return { port: record.port, type: 'ready' };
  }
  if (
    record.type === 'failed' &&
    hasExactlyKeys(record, ['stage', 'type', 'reason', 'brokerCleanupFailures']) &&
    isElectronE2eBackendFailureStage(record.stage) &&
    isElectronE2eBackendFailureReason(record.reason) &&
    Array.isArray(record.brokerCleanupFailures) &&
    record.brokerCleanupFailures.length <= electronE2eBackendBrokers.length &&
    Array.from(record.brokerCleanupFailures).every((value) => electronE2eBackendBrokers.some((name) => name === value)) &&
    new Set(record.brokerCleanupFailures).size === record.brokerCleanupFailures.length
  ) {
    return Object.freeze({ stage: record.stage, type: 'failed', reason: record.reason,
      brokerCleanupFailures: Object.freeze(electronE2eBackendBrokers.filter(
        (name) => (record.brokerCleanupFailures as unknown[]).includes(name),
      )) });
  }
  return undefined;
}

export function parseElectronE2eBackendFailureObservation(
  value: unknown,
): ElectronE2eBackendFailureObservation | undefined {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    const record = value as Record<string, unknown>;
    if (!hasExactlyKeys(record, ['backendAttempt', 'status']) ||
        typeof record.backendAttempt !== 'number' || !Number.isSafeInteger(record.backendAttempt) ||
        record.backendAttempt < 1) return undefined;
    const status = parseElectronE2eBackendStatus(record.status);
    if (status?.type !== 'failed') return undefined;
    return Object.freeze({ backendAttempt: record.backendAttempt, status });
  } catch {
    return undefined;
  }
}

export function readElectronE2eBackendFailureCode(
  stage: ElectronE2eBackendFailureStage,
): `DESKTOP_SMOKE_E2E_BACKEND_${string}_FAILED` {
  return catalog.stageCodes[stage] as `DESKTOP_SMOKE_E2E_BACKEND_${string}_FAILED`;
}

function hasExactlyKeys(
  record: Record<string, unknown>,
  expectedKeys: readonly string[],
): boolean {
  const actualKeys = Object.keys(record).sort();
  const sortedExpectedKeys = [...expectedKeys].sort();
  return (
    actualKeys.length === sortedExpectedKeys.length &&
    actualKeys.every((key, index) => key === sortedExpectedKeys[index])
  );
}

export function isElectronE2eBackendFailureStage(
  value: unknown,
): value is ElectronE2eBackendFailureStage {
  return (
    typeof value === 'string' &&
    electronE2eBackendStartupStages.some((stage) => stage === value)
  );
}

export function isElectronE2eBackendObservationStage(
  value: unknown,
): value is ElectronE2eBackendObservationStage {
  return value === electronE2eModuleImportReturnedStage || isElectronE2eBackendFailureStage(value) || (
    typeof value === 'string' &&
    (electronE2eBackendLogStages.some((stage) => stage === value) ||
      migrationObservationStages.some((stage) => stage === value))
  );
}
