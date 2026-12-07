export const recoveryPointStartupStages = Object.freeze([
  'schedulerMarkerConsume',
  'schedulerMainLeaseAcquire',
  'schedulerMaintenanceAcquire',
  'schedulerSnapshotCreate',
  'schedulerSnapshotValidate',
  'schedulerRecoveryPointPersist',
  'schedulerStoredPointValidate',
  'schedulerSnapshotRemove',
  'schedulerMaintenanceRelease',
] as const);

export type RecoveryPointStartupStage = (typeof recoveryPointStartupStages)[number];
export type RecoveryPointStartupEvent = 'entered' | 'returned';
export type RecoveryPointStartupObserver = (
  stage: RecoveryPointStartupStage,
  event: RecoveryPointStartupEvent,
) => void;

/** Observer calls are synchronous and carry only the named operation boundary. */
export function emitRecoveryPointStartupObservation(
  observer: RecoveryPointStartupObserver | undefined,
  stage: RecoveryPointStartupStage,
  event: RecoveryPointStartupEvent,
): void {
  try { observer?.(stage, event); }
  catch { /* Optional evidence does not control recovery work. */ }
}
