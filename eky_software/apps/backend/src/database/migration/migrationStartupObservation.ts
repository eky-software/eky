export const migrationStartupStages = [
  'manifestRead',
  'initialAttestation',
  'historyPreparation',
  'migrationExecution',
  'finalAttestation',
  'postRunInspection',
  'identityRead',
] as const;

export type MigrationStartupStage = (typeof migrationStartupStages)[number];
export type MigrationStartupPhase = 'entered' | 'returned';
export type MigrationStartupObserver = (
  stage: MigrationStartupStage,
  phase: MigrationStartupPhase,
  migrationOrdinal?: number,
) => void;

// Internal synchronous observation only. Callers must not perform I/O or wait
// for acknowledgements here; an observer never authorizes migration work.
export function observeMigrationStartupStep<T>(
  observer: MigrationStartupObserver | undefined,
  stage: MigrationStartupStage,
  work: () => T,
  migrationOrdinal?: number,
): T {
  if (observer === undefined) return work();
  const record = (phase: MigrationStartupPhase): void => {
    try {
      if (migrationOrdinal === undefined) observer(stage, phase);
      else observer(stage, phase, migrationOrdinal);
    }
    catch { /* Optional evidence cannot change the original outcome. */ }
  };
  record('entered');
  const result = work();
  record('returned');
  return result;
}
