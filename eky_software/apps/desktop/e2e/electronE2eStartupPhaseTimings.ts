// This closed E2E evidence catalog is shared with the plain Node CI reporter.
export const electronE2eStartupTimingStages = Object.freeze([
  'backendModuleImport',
  'backendMigrationStartup',
  'backendMigrationExecution',
  'backendHealth',
  'activeProfileAdmission',
  'workspaceAcceptance',
  'schedulerInitialCheck',
  'schedulerMarkerConsume',
  'schedulerMainLeaseAcquire',
  'schedulerMaintenanceAcquire',
  'schedulerSnapshotCreate',
  'schedulerSnapshotValidate',
  'schedulerRecoveryPointPersist',
  'schedulerStoredPointValidate',
  'schedulerSnapshotRemove',
  'schedulerMaintenanceRelease',
  'windowPreparation',
  'windowCreation',
] as const);

export type ElectronE2eStartupTimingStage = (typeof electronE2eStartupTimingStages)[number];
type StartupTimingEvent = 'entered' | 'returned';

export interface ElectronE2eStartupPhaseTiming {
  readonly enteredElapsedMs: number | null;
  readonly returnedElapsedMs: number | null;
}

export type ElectronE2eStartupPhaseTimings =
  Readonly<Partial<Record<ElectronE2eStartupTimingStage, ElectronE2eStartupPhaseTiming>>>;

export function isElectronE2eStartupTimingStage(value: unknown): value is ElectronE2eStartupTimingStage {
  return electronE2eStartupTimingStages.some(stage => stage === value);
}

export function createElectronE2eStartupPhaseTimings() {
  const stages = new Map<ElectronE2eStartupTimingStage, ElectronE2eStartupPhaseTiming>();
  return {
    reset() { stages.clear(); },
    record(stage: unknown, event: StartupTimingEvent, elapsedMs: number): void {
      if (!isElectronE2eStartupTimingStage(stage) || !isStartupElapsedMs(elapsedMs)) return;
      const current = stages.get(stage);
      if (event === 'entered' && current === undefined) {
        stages.set(stage, Object.freeze({ enteredElapsedMs: elapsedMs, returnedElapsedMs: null }));
      } else if (event === 'returned' && (current === undefined || current.returnedElapsedMs === null) &&
          elapsedMs >= (current?.enteredElapsedMs ?? 0)) {
        stages.set(stage, Object.freeze({ enteredElapsedMs: current?.enteredElapsedMs ?? null, returnedElapsedMs: elapsedMs }));
      }
    },
    snapshot(): ElectronE2eStartupPhaseTimings {
      return Object.freeze(Object.fromEntries(stages));
    },
  };
}

export function parseElectronE2eStartupPhaseTimings(
  value: unknown,
  sampledElapsedMs: number | null,
): ElectronE2eStartupPhaseTimings | undefined {
  if (!isRecord(value) || Object.keys(value).length > electronE2eStartupTimingStages.length) return undefined;
  const result: Partial<Record<ElectronE2eStartupTimingStage, ElectronE2eStartupPhaseTiming>> = {};
  for (const [stage, timing] of Object.entries(value)) {
    if (!isElectronE2eStartupTimingStage(stage) || !isRecord(timing) ||
        Object.keys(timing).length !== 2 ||
        !Object.hasOwn(timing, 'enteredElapsedMs') || !Object.hasOwn(timing, 'returnedElapsedMs')) return undefined;
    const { enteredElapsedMs, returnedElapsedMs } = timing;
    if ((enteredElapsedMs !== null && !isStartupElapsedMs(enteredElapsedMs)) ||
        (returnedElapsedMs !== null && !isStartupElapsedMs(returnedElapsedMs)) ||
        (enteredElapsedMs === null && returnedElapsedMs === null) ||
        (enteredElapsedMs !== null && returnedElapsedMs !== null && enteredElapsedMs > returnedElapsedMs) ||
        (sampledElapsedMs !== null && (returnedElapsedMs ?? enteredElapsedMs ?? 0) > sampledElapsedMs)) return undefined;
    result[stage] = Object.freeze({ enteredElapsedMs, returnedElapsedMs });
  }
  return Object.freeze(result);
}

export function isStartupElapsedMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
