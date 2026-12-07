import { describe, expect, it } from 'vitest';
import { desktopStartupStagePhases } from '../src/main/desktopStartupObservation.js';
import { recoveryPointStartupStages } from '../src/profileBackup/recoveryPoint/recoveryPointStartupObservation.js';
import { parseElectronE2eBackendProgress, parseElectronE2eBackendStatus } from './electronE2eBackendStatus.js';
import { createElectronE2eStartupObservation, parseElectronE2eStartupObservation } from './electronE2eStartupObservation.js';
import { electronE2eStartupTimingStages } from './electronE2eStartupPhaseTimings.js';

describe('Electron startup main observation', () => {
  it('dispatches strict v2, v3, v4 and v5 snapshots without silently adding fields', () => {
    const current = createElectronE2eStartupObservation(() => 0).snapshot();
    const { mainStartup, migrationProgress, phaseTimings, sampledElapsedMs, schemaVersion: _version, ...common } = current;
    const v2 = { schemaVersion: 2, ...common };
    const v3 = { schemaVersion: 3, ...common, mainStartup };
    const v4 = { ...v3, schemaVersion: 4, migrationProgress };
    expect(parseElectronE2eStartupObservation(v2)).toEqual(v2);
    expect(parseElectronE2eStartupObservation(v3)).toEqual(v3);
    expect(parseElectronE2eStartupObservation(v4)).toEqual(v4);
    expect(parseElectronE2eStartupObservation(current)).toEqual(current);
    for (const invalid of [{ ...v2, mainStartup }, { ...v3, migrationProgress },
      { ...v3, schemaVersion: 4 }, { ...v4, phaseTimings, sampledElapsedMs },
      { ...v4, backendStartup: { status: 'observed', stage: 'moduleImportReturned', elapsedMs: 0 } },
      { ...v4, schemaVersion: 5 }, { ...current, schemaVersion: 6 }, { ...current, extra: true }]) {
      expect(parseElectronE2eStartupObservation(invalid)).toBeUndefined();
    }
  });

  it('pairs import, migration and recovery stages on the main clock without changing their existing stage observations', () => {
    let time = 1_000;
    const observation = createElectronE2eStartupObservation(() => time);
    time += 5.5;
    observation.recordBackendStartupStage('moduleImport');
    time += 10;
    const importReturn = { type: 'progress', stage: 'moduleImportReturned' };
    const progress = parseElectronE2eBackendProgress(importReturn);
    expect(progress).toEqual(importReturn);
    expect(parseElectronE2eBackendStatus(importReturn)).toBeUndefined();
    expect(parseElectronE2eBackendStatus({
      ...importReturn, type: 'failed', reason: 'unknown', brokerCleanupFailures: [],
    })).toBeUndefined();
    expect(parseElectronE2eBackendProgress({ ...importReturn, path: 'synthetic' })).toBeUndefined();
    if (progress?.type === 'progress') observation.recordBackendStartupStage(progress.stage);
    expect(observation.snapshot().backendStartup).toEqual({
      status: 'observed', stage: 'moduleImport', elapsedMs: 5,
    });

    time += 1;
    observation.recordBackendStartupStage('migration.manifestRead.entered');
    time += 10;
    observation.recordBackendStartupStage('migration.migrationExecution.entered');
    time += 20;
    observation.recordBackendStartupStage('migration.migrationExecution.returned');
    time += 1;
    observation.recordBackendStartupStage('migration.identityRead.returned');

    time += 10;
    observation.recordMainStartup({ stage: 'schedulerInitialCheck', phase: 'work', event: 'entered' });
    time += 1;
    observation.recordRecoveryPointStartup('schedulerMarkerConsume', 'entered');
    time += 2;
    observation.recordRecoveryPointStartup('schedulerMarkerConsume', 'returned');
    time += 4;
    observation.recordRecoveryPointStartup('schedulerSnapshotValidate', 'entered');
    time += 10;
    const captured = observation.snapshot();
    expect(captured.sampledElapsedMs).toBe(74);
    expect(captured.phaseTimings).toEqual({
      backendModuleImport: { enteredElapsedMs: 5, returnedElapsedMs: 15 },
      backendMigrationStartup: { enteredElapsedMs: 16, returnedElapsedMs: 47 },
      backendMigrationExecution: { enteredElapsedMs: 26, returnedElapsedMs: 46 },
      schedulerInitialCheck: { enteredElapsedMs: 57, returnedElapsedMs: null },
      schedulerMarkerConsume: { enteredElapsedMs: 58, returnedElapsedMs: 60 },
      schedulerSnapshotValidate: { enteredElapsedMs: 64, returnedElapsedMs: null },
    });
    expect(captured.mainStartup).toMatchObject({ stage: 'schedulerInitialCheck', event: 'entered' });
    expect(parseElectronE2eStartupObservation(JSON.parse(JSON.stringify(captured)))).toEqual(captured);
    observation.recordRecoveryPointStartup('schedulerSnapshotValidate', 'returned');
    expect(captured.phaseTimings.schedulerSnapshotValidate?.returnedElapsedMs).toBeNull();
    expect(observation.snapshot().phaseTimings.schedulerSnapshotValidate?.returnedElapsedMs).toBe(74);
    observation.record('backendForkRequested');
    expect(observation.snapshot()).toMatchObject({
      backendStartup: { status: 'unobserved' },
      mainStartup: { status: 'unobserved' },
      phaseTimings: {},
    });
    expect(Object.keys(observation.snapshot().phaseTimings)).toHaveLength(0);
  });

  it('retains partial phase timing and enforces the closed numeric receipt shape', () => {
    let time = 0;
    const observation = createElectronE2eStartupObservation(() => time);
    time = 5;
    observation.recordBackendStartupStage('migration.migrationExecution.returned');
    time = 10;
    observation.recordBackendStartupStage('migration.migrationExecution.entered');
    observation.recordBackendStartupStage('migration.migrationExecution.returned');
    observation.recordRecoveryPointStartup('backendHealth' as never, 'entered');
    observation.recordRecoveryPointStartup('schedulerMarkerConsume', 'private' as never);
    const snapshot = observation.snapshot();
    const partial = { enteredElapsedMs: null, returnedElapsedMs: 5 };
    expect(snapshot.phaseTimings).toEqual({ backendMigrationExecution: partial });
    expect(Object.isFrozen(snapshot.phaseTimings.backendMigrationExecution)).toBe(true);
    expect(parseElectronE2eStartupObservation(snapshot)).toEqual(snapshot);
    for (const invalid of [
      { backendMigrationExecution: { ...partial, path: 'synthetic' } },
      { backendMigrationExecution: { ...partial, enteredElapsedMs: 6 } },
      { backendMigrationExecution: { ...partial, enteredElapsedMs: -1 } },
      { backendMigrationExecution: { ...partial, returnedElapsedMs: 11 } },
      { backendMigrationExecution: { ...partial, returnedElapsedMs: null } },
      { backendMigrationExecution: { ...partial, returnedElapsedMs: NaN } },
      { backendMigrationExecution: { ...partial, returnedElapsedMs: Number.MAX_SAFE_INTEGER + 1 } },
      { backendMigrationExecution: { enteredElapsedMs: 0 } },
      { private: partial },
      JSON.parse('{"__proto__":{"enteredElapsedMs":0,"returnedElapsedMs":1}}'),
    ]) expect(parseElectronE2eStartupObservation({ ...snapshot, phaseTimings: invalid })).toBeUndefined();
    expect(parseElectronE2eStartupObservation({ ...snapshot, sampledElapsedMs: '10' })).toBeUndefined();
  });

  it('bounds recovery receipts with exact agreement between their owner and the E2E catalog', () => {
    const observation = createElectronE2eStartupObservation(() => 0);
    for (let n = 0; n < 128; n++) for (const stage of recoveryPointStartupStages) {
      observation.recordRecoveryPointStartup(stage, 'entered');
      observation.recordRecoveryPointStartup(stage, 'returned');
    }
    const timing = Object.keys(observation.snapshot().phaseTimings);
    expect(timing).toEqual(recoveryPointStartupStages);
    expect(electronE2eStartupTimingStages.filter(stage => stage.startsWith('scheduler') && stage !== 'schedulerInitialCheck'))
      .toEqual(recoveryPointStartupStages);
  });

  it('keeps bounded, immutable receipts for the latest entry and latest return', () => {
    let time = 0;
    const observation = createElectronE2eStartupObservation(() => time);
    for (let ordinal = 1; ordinal <= 999; ordinal++) {
      observation.recordMigrationProgress(ordinal, 'entered');
      time += 5;
      if (ordinal !== 999) observation.recordMigrationProgress(ordinal, 'returned');
    }
    const snapshot = observation.snapshot();
    expect(snapshot.migrationProgress).toEqual({
      lastEntered: { ordinal: 999, elapsedMs: 4990 },
      lastReturned: { ordinal: 998, elapsedMs: 4990, enteredElapsedMs: 4985 },
    });
    expect(snapshot.checkpoints).toEqual([]);
    expect(JSON.stringify(snapshot).length).toBeLessThan(400);
    expect(Object.isFrozen(snapshot.migrationProgress.lastReturned)).toBe(true);

    observation.recordBackendStartupStage('migration.failed.log.returned');
    observation.recordMigrationProgress(999, 'entered'); // duplicate must keep the original receipt time
    observation.recordMigrationProgress(998, 'returned'); // late receipt must keep the latest return
    expect(observation.snapshot().migrationProgress).toEqual(snapshot.migrationProgress);

    for (let index = 0; index < 16; index++) observation.record('backendStartRequested');
    observation.record('backendForkRequested');
    expect(observation.snapshot().truncated).toBe(true);
    expect(observation.snapshot().migrationProgress).toEqual({ lastEntered: null, lastReturned: null });
    expect(parseElectronE2eStartupObservation(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
  });

  it('keeps a return without inventing timing when its entry was not received', () => {
    let time = 0;
    const observation = createElectronE2eStartupObservation(() => time);
    observation.recordMigrationProgress(1, 'entered');
    time = 10;
    observation.recordMigrationProgress(2, 'returned');
    observation.recordMigrationProgress(2, 'entered');
    const snapshot = observation.snapshot();
    expect(snapshot.migrationProgress).toEqual({
      lastEntered: { ordinal: 1, elapsedMs: 0 },
      lastReturned: { ordinal: 2, elapsedMs: 10, enteredElapsedMs: null },
    });
    expect(parseElectronE2eStartupObservation(snapshot)).toEqual(snapshot);

    const { lastEntered, lastReturned } = snapshot.migrationProgress;
    for (const unsafe of [
      { lastEntered, lastReturned: { ...lastReturned, enteredElapsedMs: 0 } },
      { lastEntered, lastReturned: { ...lastReturned, elapsedMs: -1 } },
      { lastEntered, lastReturned: { ...lastReturned, ordinal: 1000 } },
      { lastEntered, lastReturned: { ...lastReturned, sql: 'synthetic' } },
      { lastEntered: { ...lastEntered, elapsedMs: Infinity }, lastReturned },
      { lastEntered: { ordinal: 3, elapsedMs: 9 }, lastReturned },
      { lastReturned },
    ]) expect(parseElectronE2eStartupObservation({ ...snapshot, migrationProgress: unsafe })).toBeUndefined();
  });

  it('retains one latest main stage independently of bounded checkpoints and backend progress', () => {
    let time = 0;
    const observation = createElectronE2eStartupObservation(() => time);
    for (let i = 0; i < 17; i++) observation.record('backendStartRequested');
    observation.recordBackendStartupStage('moduleImport');
    const before = observation.snapshot();
    for (let i = 0; i < 1000; i++) {
      time++;
      observation.recordMainStartup({ stage: 'snapshotStatus', phase: 'work', event: 'entered' });
      observation.recordMainStartup({ stage: 'inspectionShutdown', phase: 'cleanup', event: 'returned' });
    }
    const after = observation.snapshot();
    expect(after.checkpoints).toHaveLength(16);
    expect(after.checkpoints).toEqual(before.checkpoints);
    expect(after.truncated).toBe(true);
    expect(after.backendStartup).toEqual(before.backendStartup);
    expect(after.mainStartup).toEqual({ status: 'observed', stage: 'inspectionShutdown',
      phase: 'cleanup', event: 'returned', elapsedMs: 1000 });
    expect(JSON.stringify(after).length).toBeLessThan(2000);
  });

  it('keeps detached immutable snapshots and closed phase/stage/event pairs', () => {
    const observation = createElectronE2eStartupObservation(() => 0);
    for (const stage of Object.keys(desktopStartupStagePhases) as (keyof typeof desktopStartupStagePhases)[]) {
      for (const event of ['entered', 'returned'] as const) {
        observation.recordMainStartup({ stage, phase: desktopStartupStagePhases[stage], event });
        const snapshot = observation.snapshot(), bytes = JSON.stringify(snapshot);
        const wire = JSON.parse(bytes);
        const parsed = parseElectronE2eStartupObservation(wire);
        expect(parsed).toEqual(snapshot);
        wire.mainStartup.stage = 'unknown';
        expect(parsed).toEqual(snapshot);
        expect(JSON.stringify(snapshot)).toBe(bytes);
        expect(Object.isFrozen(snapshot.mainStartup)).toBe(true);
        expect(Object.isFrozen(parsed)).toBe(true);
        expect(snapshot.mainStartup).not.toHaveProperty('pending');
        expect(snapshot.mainStartup).not.toHaveProperty('success');
      }
    }
  });

  it('rejects invalid fields and phases without losing the last valid observation', () => {
    const observation = createElectronE2eStartupObservation(() => 0);
    observation.recordMainStartup({ stage: 'snapshotStatus', phase: 'work', event: 'entered' });
    const before = observation.snapshot();
    const main = { status: 'observed', stage: 'inspectionShutdown', phase: 'cleanup', event: 'entered', elapsedMs: 0 };
    for (const invalid of [null, { status: 'unobserved', phase: 'work' }, { ...main, phase: 'work' },
      { ...main, event: 'pending' }, { ...main, stage: '__proto__' }, { ...main, secret: 'synthetic' },
      { ...main, elapsedMs: -1 }, { ...main, elapsedMs: 1.5 }, { ...main, elapsedMs: Infinity },
      { ...main, elapsedMs: Number.MAX_SAFE_INTEGER + 1 }, { ...main, phase: undefined }]) {
      expect(parseElectronE2eStartupObservation({ ...before, mainStartup: invalid })).toBeUndefined();
    }
    for (const invalid of [null, { stage: 'backendStop', phase: 'work', event: 'returned' },
      { stage: 'snapshotStatus', event: 'entered' },
      { stage: 'snapshotStatus', phase: 'work', event: 'entered', path: 'synthetic' }]) {
      observation.recordMainStartup(invalid as never);
      expect(observation.snapshot()).toEqual(before);
    }
  });

  it('does not replace the observation when the diagnostic clock fails', () => {
    let time: number | 'throw' = 0;
    const observation = createElectronE2eStartupObservation(() => {
      if (time === 'throw') throw undefined;
      return time;
    });
    observation.recordMainStartup({ stage: 'snapshotStatus', phase: 'work', event: 'entered' });
    const before = observation.snapshot();
    for (const invalid of ['throw', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1] as const) {
      time = invalid;
      expect(() => observation.recordMainStartup({ stage: 'backendStop', phase: 'cleanup', event: 'entered' })).not.toThrow();
      expect(observation.snapshot()).toEqual({ ...before, sampledElapsedMs: null });
    }
  });
});
