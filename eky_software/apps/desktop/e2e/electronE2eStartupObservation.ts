import {
  electronE2eModuleImportReturnedStage,
  isElectronE2eBackendObservationStage,
  isElectronE2eMigrationOrdinal,
  isElectronE2eMigrationPhase,
  type ElectronE2eBackendObservationStage,
  type ElectronE2eMigrationPhase,
} from './electronE2eBackendStatus.js';
import { desktopStartupStagePhases, isDesktopStartupStage,
  type DesktopStartupSignal } from '../src/main/desktopStartupObservation.js';
import {
  recoveryPointStartupStages,
  type RecoveryPointStartupEvent,
  type RecoveryPointStartupStage,
} from '../src/profileBackup/recoveryPoint/recoveryPointStartupObservation.js';
import {
  createElectronE2eStartupPhaseTimings,
  isStartupElapsedMs,
  parseElectronE2eStartupPhaseTimings,
  type ElectronE2eStartupPhaseTimings,
  type ElectronE2eStartupTimingStage,
} from './electronE2eStartupPhaseTimings.js';

const checkpoints = [
  'waitingForAppReady',
  'appReady',
  'compositionStarted',
  'workspaceResolutionStarted',
  'workspaceResolutionCompleted',
  'backendStartRequested',
  'backendForkRequested',
  'backendForkReturned',
  'backendReadinessWaitStarted',
  'backendProcessSpawned',
  'backendStartMessageSent',
  'backendReadinessTimedOut',
  'backendReadyReceived',
  'backendReady',
  'firstWindowCreated',
  'compositionCompleted',
  'startupFailed',
] as const;

export type ElectronE2eStartupCheckpoint = (typeof checkpoints)[number];
const MAX_CHECKPOINTS = 16;

export type ElectronE2eBackendStartupObservation =
  | Readonly<{ status: 'unobserved' }>
  | Readonly<{
      status: 'observed';
      stage: Exclude<ElectronE2eBackendObservationStage, typeof electronE2eModuleImportReturnedStage>;
      elapsedMs: number;
    }>;

export interface ElectronE2eLegacyStartupObservation {
  readonly schemaVersion: 2;
  readonly backendStartup: ElectronE2eBackendStartupObservation;
  readonly checkpoints: readonly Readonly<{
    checkpoint: ElectronE2eStartupCheckpoint;
    elapsedMs: number;
  }>[];
  readonly truncated: boolean;
}

export type ElectronE2eMainStartupObservation =
  | Readonly<{ status: 'unobserved' }>
  | Readonly<DesktopStartupSignal & { status: 'observed'; elapsedMs: number }>;

interface ElectronE2eMainStartupSnapshot extends Omit<ElectronE2eLegacyStartupObservation, 'schemaVersion'> {
  readonly schemaVersion: 3;
  readonly mainStartup: ElectronE2eMainStartupObservation;
}

interface MigrationProgressPoint {
  readonly ordinal: number;
  readonly elapsedMs: number;
}

interface MigrationReturnPoint extends MigrationProgressPoint {
  readonly enteredElapsedMs: number | null;
}

interface ElectronE2eMigrationStartupObservation {
  readonly lastEntered: MigrationProgressPoint | null;
  readonly lastReturned: MigrationReturnPoint | null;
}

interface ElectronE2eMigrationStartupSnapshot extends Omit<ElectronE2eMainStartupSnapshot, 'schemaVersion'> {
  readonly schemaVersion: 4;
  readonly migrationProgress: ElectronE2eMigrationStartupObservation;
}

export interface ElectronE2eCurrentStartupObservation extends Omit<ElectronE2eMigrationStartupSnapshot, 'schemaVersion'> {
  readonly schemaVersion: 5;
  readonly phaseTimings: ElectronE2eStartupPhaseTimings;
  readonly sampledElapsedMs: number | null;
}

export type ElectronE2eStartupObservation =
  ElectronE2eLegacyStartupObservation | ElectronE2eMainStartupSnapshot |
  ElectronE2eMigrationStartupSnapshot | ElectronE2eCurrentStartupObservation;

const unobserved = Object.freeze({ status: 'unobserved' } as const);

const backendTimingSignals: Readonly<Partial<Record<
  ElectronE2eBackendObservationStage, readonly [ElectronE2eStartupTimingStage, 'entered' | 'returned']
>>> = Object.freeze({
  moduleImport: ['backendModuleImport', 'entered'],
  [electronE2eModuleImportReturnedStage]: ['backendModuleImport', 'returned'],
  'migration.manifestRead.entered': ['backendMigrationStartup', 'entered'],
  'migration.identityRead.returned': ['backendMigrationStartup', 'returned'],
  'migration.migrationExecution.entered': ['backendMigrationExecution', 'entered'],
  'migration.migrationExecution.returned': ['backendMigrationExecution', 'returned'],
});

// Test-only memory. No logger, filesystem, readiness signal or process owner.
export function createElectronE2eStartupObservation(
  now: () => number = () => performance.now(),
): {
  record(checkpoint: ElectronE2eStartupCheckpoint): void;
  recordBackendStartupStage(stage: ElectronE2eBackendObservationStage): void;
  recordMigrationProgress(ordinal: number, phase: ElectronE2eMigrationPhase): void;
  recordMainStartup(signal: DesktopStartupSignal): void;
  recordRecoveryPointStartup(stage: RecoveryPointStartupStage, event: RecoveryPointStartupEvent): void;
  snapshot(): ElectronE2eCurrentStartupObservation;
} {
  const started = now();
  const phaseTimings = createElectronE2eStartupPhaseTimings();
  const readElapsed = () => Math.floor(now() - started);
  const observations: ElectronE2eStartupObservation['checkpoints'][number][] = [];
  let backendStartup: ElectronE2eBackendStartupObservation = unobserved;
  let mainStartup: ElectronE2eMainStartupObservation = unobserved;
  let lastEntered: MigrationProgressPoint | null = null;
  let lastReturned: MigrationReturnPoint | null = null;
  let truncated = false;
  return {
    record(checkpoint) {
      if (checkpoint === 'backendStartRequested' || checkpoint === 'backendForkRequested') {
        lastEntered = null;
        lastReturned = null;
        backendStartup = unobserved;
        mainStartup = unobserved;
        phaseTimings.reset();
      }
      if (observations.length === MAX_CHECKPOINTS) {
        truncated = true;
        return;
      }
      observations.push(Object.freeze({
        checkpoint,
        elapsedMs: Math.max(0, Math.floor(now() - started)),
      }));
    },
    recordBackendStartupStage(stage) {
      try {
        if (!isElectronE2eBackendObservationStage(stage)) return;
        const elapsedMs = readElapsed();
        if (!isStartupElapsedMs(elapsedMs)) return;
        const timing = backendTimingSignals[stage];
        if (timing !== undefined) phaseTimings.record(...timing, elapsedMs);
        if (stage !== electronE2eModuleImportReturnedStage) {
          backendStartup = Object.freeze({ status: 'observed', stage, elapsedMs });
        }
      } catch {
        // A failed observation cannot change the backend startup path.
      }
    },
    recordMigrationProgress(ordinal, phase) {
      try {
        if (!isElectronE2eMigrationOrdinal(ordinal) || !isElectronE2eMigrationPhase(phase)) return;
        const elapsedMs = readElapsed();
        if (!isStartupElapsedMs(elapsedMs) ||
            elapsedMs < (lastEntered?.elapsedMs ?? 0) || elapsedMs < (lastReturned?.elapsedMs ?? 0) ||
            ordinal <= (lastReturned?.ordinal ?? 0) || ordinal < (lastEntered?.ordinal ?? 0)) return;
        if (phase === 'entered') {
          if (ordinal !== lastEntered?.ordinal) lastEntered = Object.freeze({ ordinal, elapsedMs });
        } else {
          lastReturned = Object.freeze({
            ordinal, elapsedMs,
            enteredElapsedMs: lastEntered?.ordinal === ordinal ? lastEntered.elapsedMs : null,
          });
        }
      } catch { /* Failed observations cannot change startup. */ }
    },
    recordMainStartup(signal) {
      try {
        if (!isMainStartupSignal(signal) || Object.keys(signal).sort().join(',') !== 'event,phase,stage') return;
        const elapsedMs = readElapsed();
        if (!isStartupElapsedMs(elapsedMs)) return;
        phaseTimings.record(signal.stage, signal.event, elapsedMs);
        mainStartup = Object.freeze({ status: 'observed', stage: signal.stage,
          phase: signal.phase, event: signal.event, elapsedMs });
      } catch { /* Failed observations cannot change startup. */ }
    },
    recordRecoveryPointStartup(stage, event) {
      try {
        if (recoveryPointStartupStages.some(value => value === stage)) {
          phaseTimings.record(stage, event, readElapsed());
        }
      }
      catch { /* Failed observations cannot change startup. */ }
    },
    snapshot() {
      const timings = phaseTimings.snapshot();
      let sampledElapsedMs: number | null = null;
      try {
        const elapsedMs = readElapsed();
        if (isStartupElapsedMs(elapsedMs) && Object.values(timings).every(value =>
          elapsedMs >= (value.returnedElapsedMs ?? value.enteredElapsedMs ?? 0))) sampledElapsedMs = elapsedMs;
      } catch { /* Earlier observations remain readable when the sampling clock fails. */ }
      return Object.freeze({
        schemaVersion: 5,
        backendStartup,
        mainStartup,
        migrationProgress: Object.freeze({ lastEntered, lastReturned }),
        phaseTimings: timings,
        sampledElapsedMs,
        checkpoints: Object.freeze([...observations]),
        truncated,
      });
    },
  };
}

export function parseElectronE2eStartupObservation(
  value: unknown,
): ElectronE2eStartupObservation | undefined {
  if (!isRecord(value) || (value.schemaVersion !== 2 && value.schemaVersion !== 3 && value.schemaVersion !== 4 && value.schemaVersion !== 5) ||
      Object.keys(value).sort().join(',') !== startupSnapshotKeys[value.schemaVersion] ||
      typeof value.truncated !== 'boolean' ||
      !Array.isArray(value.checkpoints) || value.checkpoints.length > MAX_CHECKPOINTS) {
    return undefined;
  }
  const observations: ElectronE2eStartupObservation['checkpoints'][number][] = [];
  const backendStartup = parseBackendStartupObservation(value.backendStartup);
  if (backendStartup === undefined) return undefined;
  for (const entry of value.checkpoints) {
    if (!isRecord(entry) ||
        Object.keys(entry).sort().join(',') !== 'checkpoint,elapsedMs' ||
        !checkpoints.includes(entry.checkpoint as ElectronE2eStartupCheckpoint) ||
        typeof entry.elapsedMs !== 'number' ||
        !Number.isSafeInteger(entry.elapsedMs) || entry.elapsedMs < 0) {
      return undefined;
    }
    observations.push(Object.freeze({
      checkpoint: entry.checkpoint as ElectronE2eStartupCheckpoint,
      elapsedMs: entry.elapsedMs,
    }));
  }
  const common = {
    backendStartup,
    checkpoints: Object.freeze(observations),
    truncated: value.truncated,
  };
  if (value.schemaVersion === 2) return Object.freeze({ schemaVersion: 2, ...common });
  const mainStartup = parseMainStartupObservation(value.mainStartup);
  if (mainStartup === undefined) return undefined;
  if (value.schemaVersion === 3) return Object.freeze({ schemaVersion: 3, ...common, mainStartup });
  const migrationProgress = parseMigrationProgress(value.migrationProgress);
  if (migrationProgress === undefined) return undefined;
  if (value.schemaVersion === 4) return Object.freeze({ schemaVersion: 4, ...common, mainStartup, migrationProgress });
  const { sampledElapsedMs } = value;
  if (sampledElapsedMs !== null && !isStartupElapsedMs(sampledElapsedMs)) return undefined;
  const phaseTimings = parseElectronE2eStartupPhaseTimings(value.phaseTimings, sampledElapsedMs);
  if (phaseTimings === undefined) return undefined;
  return Object.freeze({ schemaVersion: 5, ...common, mainStartup, migrationProgress, phaseTimings, sampledElapsedMs });
}

const startupSnapshotKeys = {
  2: 'backendStartup,checkpoints,schemaVersion,truncated',
  3: 'backendStartup,checkpoints,mainStartup,schemaVersion,truncated',
  4: 'backendStartup,checkpoints,mainStartup,migrationProgress,schemaVersion,truncated',
  5: 'backendStartup,checkpoints,mainStartup,migrationProgress,phaseTimings,sampledElapsedMs,schemaVersion,truncated',
} as const;

function parseMigrationProgress(value: unknown): ElectronE2eMigrationStartupObservation | undefined {
  if (!isRecord(value) || Object.keys(value).sort().join(',') !== 'lastEntered,lastReturned') return undefined;
  const { lastEntered, lastReturned } = value;
  if (lastEntered !== null && !isMigrationProgressPoint(lastEntered, 'elapsedMs,ordinal')) return undefined;
  let returnPoint: MigrationReturnPoint | null = null;
  if (lastReturned !== null) {
    if (!isMigrationProgressPoint(lastReturned, 'elapsedMs,enteredElapsedMs,ordinal')) return undefined;
    const enteredElapsedMs = lastReturned.enteredElapsedMs;
    if (enteredElapsedMs !== null && (!isStartupElapsedMs(enteredElapsedMs) || enteredElapsedMs > lastReturned.elapsedMs)) return undefined;
    if (lastEntered?.ordinal === lastReturned.ordinal) {
      if (enteredElapsedMs !== lastEntered.elapsedMs) return undefined;
    } else if (lastEntered !== null && lastEntered.ordinal > lastReturned.ordinal) {
      if (lastEntered.elapsedMs < lastReturned.elapsedMs) return undefined;
    } else if (enteredElapsedMs !== null ||
        (lastEntered !== null && lastEntered.elapsedMs > lastReturned.elapsedMs)) return undefined;
    returnPoint = Object.freeze({ ordinal: lastReturned.ordinal, elapsedMs: lastReturned.elapsedMs, enteredElapsedMs });
  }
  return Object.freeze({
    lastEntered: lastEntered === null ? null : Object.freeze({ ordinal: lastEntered.ordinal, elapsedMs: lastEntered.elapsedMs }),
    lastReturned: returnPoint,
  });
}

function isMigrationProgressPoint(value: unknown, keys: string): value is MigrationProgressPoint & Record<string, unknown> {
  return isRecord(value) && Object.keys(value).sort().join(',') === keys &&
    isElectronE2eMigrationOrdinal(value.ordinal) && isStartupElapsedMs(value.elapsedMs);
}

function isMainStartupSignal(value: unknown): value is DesktopStartupSignal & Record<string, unknown> {
  return isRecord(value) && isDesktopStartupStage(value.stage) &&
    value.phase === desktopStartupStagePhases[value.stage] &&
    (value.event === 'entered' || value.event === 'returned');
}

function parseMainStartupObservation(value: unknown): ElectronE2eMainStartupObservation | undefined {
  if (!isRecord(value)) return undefined;
  if (Object.keys(value).join(',') === 'status' && value.status === 'unobserved') {
    return Object.freeze({ status: 'unobserved' });
  }
  if (Object.keys(value).sort().join(',') !== 'elapsedMs,event,phase,stage,status' ||
      value.status !== 'observed' || !isMainStartupSignal(value) ||
      typeof value.elapsedMs !== 'number' || !Number.isSafeInteger(value.elapsedMs) || value.elapsedMs < 0) return undefined;
  return Object.freeze({ status: 'observed', stage: value.stage, phase: value.phase,
    event: value.event, elapsedMs: value.elapsedMs });
}

function parseBackendStartupObservation(
  value: unknown,
): ElectronE2eBackendStartupObservation | undefined {
  if (!isRecord(value)) return undefined;
  const keys = Object.keys(value).sort().join(',');
  if (keys === 'status' && value.status === 'unobserved') {
    return Object.freeze({ status: 'unobserved' });
  }
  if (
    keys === 'elapsedMs,stage,status' &&
    value.status === 'observed' &&
    isElectronE2eBackendObservationStage(value.stage) &&
    value.stage !== electronE2eModuleImportReturnedStage &&
    typeof value.elapsedMs === 'number' &&
    Number.isSafeInteger(value.elapsedMs) && value.elapsedMs >= 0
  ) {
    return Object.freeze({
      status: 'observed', stage: value.stage, elapsedMs: value.elapsedMs,
    });
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
