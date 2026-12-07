import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';

import type { UtilityProcess } from 'electron';
import { expect, test } from '@playwright/test';

import { createElectronE2eBackendController } from '../../../desktop/e2e/electronE2eBackendProcess.js';
import { migrationStartupStages } from '../../../backend/src/database/migration/migrationStartupObservation.js';
import catalog from '../../../desktop/e2e/electronE2eBackendFailureCatalog.json' with { type: 'json' };
import {
  electronE2eBackendLogStages,
  electronE2eBackendStartupStages,
  parseElectronE2eBackendProgress,
  parseElectronE2eBackendStatus,
  reportElectronE2eBackendProgress,
  reportElectronE2eMigrationProgress,
  type ElectronE2eBackendFailureStatus,
} from '../../../desktop/e2e/electronE2eBackendStatus.js';
import type { ElectronE2eConfig } from '../../../desktop/e2e/electronE2eConfig.js';
import {
  createElectronE2eStartupObservation,
  parseElectronE2eStartupObservation,
} from '../../../desktop/e2e/electronE2eStartupObservation.js';
import type { StartDesktopBackendOptions } from '../../../desktop/src/runtime/backendProcess.js';

const fixtureProcesses = new Set<EventEmitter>();
test.afterEach(() => {
  for (const child of fixtureProcesses) child.emit('exit', 1);
  fixtureProcesses.clear();
});

test.describe('SYS-ELECTRON-BACKEND-STARTUP-001 @critical @security', () => {
  test('maps the backend-owned migration phases to observation-only IPC with exact catalog agreement', () => {
    expect(Object.keys(catalog.migrationObservations)).toEqual([...migrationStartupStages]);
    const observation = createElectronE2eStartupObservation(() => 0);
    const sent: unknown[] = [];
    for (const stage of migrationStartupStages) for (const phase of ['entered', 'returned'] as const) {
      const code = `migration.${stage}.${phase}`;
      expect(catalog.migrationObservations[stage][phase]).toBe(code);
      reportElectronE2eMigrationProgress(stage, phase, value => {
        sent.push(value);
        expect(Object.isFrozen(value)).toBe(true);
        expect(parseElectronE2eBackendProgress(value)).toEqual({ type: 'progress', stage: code });
        expect(parseElectronE2eBackendStatus(value)).toBeUndefined();
        expect(parseElectronE2eBackendStatus({
          type: 'failed', stage: code, reason: 'unknown', brokerCleanupFailures: [],
        })).toBeUndefined();
        expect(parseElectronE2eBackendProgress({ ...value, data: 'private' })).toBeUndefined();
        if (value.type !== 'progress') throw new Error('Expected general startup progress.');
        observation.recordBackendStartupStage(value.stage);
      });
      expect(parseElectronE2eStartupObservation(observation.snapshot())?.backendStartup)
        .toEqual({ status: 'observed', stage: code, elapsedMs: 0 });
      expect(() => reportElectronE2eMigrationProgress(stage, phase, () => { throw new Error('private'); }))
        .not.toThrow();
    }
    expect(sent).toHaveLength(14);
    for (const stage of [undefined, null, {}, 'constructor', '__proto__', 'unknown']) {
      reportElectronE2eMigrationProgress(stage, 'entered', value => { sent.push(value); });
    }
    for (const phase of [undefined, null, {}, 'constructor', 'threw', 'unknown']) {
      reportElectronE2eMigrationProgress('manifestRead', phase, value => { sent.push(value); });
    }
    expect(sent).toHaveLength(14);
  });

  test('receives only bounded per-migration progress after grant and before the original failure', async () => {
    const fixture = backendFixture();
    const rejected = expect(fixture.start()).rejects.toThrow('E2E_BACKEND_START_FAILED');
    const send = (value: unknown) => { fixture.child.emit('message', value); };
    const entered = { type: 'migrationProgress', ordinal: 4, phase: 'entered' };
    send(entered);
    expect(fixture.observation.snapshot().migrationProgress.lastEntered).toBeNull();
    await fixture.spawn();
    fixture.setClock(10);
    const sent: unknown[] = [];
    reportElectronE2eMigrationProgress('migrationExecution', 'entered', value => { sent.push(value); }, 4);
    expect(sent).toEqual([entered]);
    expect(Object.isFrozen(sent[0])).toBe(true);
    expect(parseElectronE2eBackendProgress(sent[0])).toEqual(entered);
    expect(parseElectronE2eBackendStatus(sent[0])).toBeUndefined();
    send(sent[0]);
    fixture.setClock(20);
    reportElectronE2eMigrationProgress('migrationExecution', 'returned', send, 4);
    fixture.setClock(30);
    for (const ordinal of [0, -1, 1000, 1.5, '005', Infinity, null]) {
      expect(parseElectronE2eBackendProgress({ ...entered, ordinal })).toBeUndefined();
      reportElectronE2eMigrationProgress('migrationExecution', 'returned', send, ordinal);
    }
    for (const extra of [{ sql: 'private' }, { fileName: 'private' }, { elapsedMs: 99 }]) {
      send({ ...entered, ordinal: 5, ...extra });
    }
    send({ ...entered, ordinal: 5, phase: 'threw' });
    reportElectronE2eMigrationProgress('manifestRead', 'entered', send, 5);
    expect(fixture.observation.snapshot().migrationProgress.lastEntered).toEqual({ ordinal: 4, elapsedMs: 10 });
    expect(() => reportElectronE2eMigrationProgress('migrationExecution', 'entered', () => {
      throw new Error('Synthetic channel failure.');
    }, 5)).not.toThrow();
    reportElectronE2eMigrationProgress('migrationExecution', 'entered', send, 5);
    send({ type: 'progress', stage: 'migration.failed.log.returned' });
    expect(fixture.kills()).toBe(0);
    send(failureStatus('backendStart'));
    reportElectronE2eMigrationProgress('migrationExecution', 'returned', send, 5);
    await rejected;
    expect(fixture.observation.snapshot()).toMatchObject({
      backendStartup: { status: 'observed', stage: 'migration.failed.log.returned', elapsedMs: 30 },
      migrationProgress: {
        lastEntered: { ordinal: 5, elapsedMs: 30 },
        lastReturned: { ordinal: 4, elapsedMs: 20, enteredElapsedMs: 10 },
      },
    });
    expect(fixture.kills()).toBe(1);
  });

  test('distinguishes fork, spawn, start delivery and validated ready before resolving', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    let resolved = false;
    void started.then(() => { resolved = true; }, () => undefined);
    expect(fixture.duringFork).toEqual(['backendForkRequested']);
    expect(fixture.checkpoints()).toEqual([
      'backendForkRequested', 'backendForkReturned', 'backendReadinessWaitStarted',
    ]);
    expect(fixture.messages).toHaveLength(0);
    await fixture.spawn();
    expect(fixture.checkpoints()).toEqual([
      'backendForkRequested', 'backendForkReturned',
      'backendReadinessWaitStarted',
      'backendProcessSpawned', 'backendStartMessageSent',
    ]);
    expect(fixture.messages[0]).toEqual({
      message: { type: 'prepare', reservation: fixture.options.reservationTransfer.descriptor },
      ports: undefined,
    });
    expect(fixture.messages[1]).toEqual({
      message: {
        config: fixture.options.config, configPath: 'synthetic-config', type: 'start',
        generationId: fixture.options.reservationTransfer.descriptor.generationId,
      },
      ports: [fixture.options.secretBrokerPort, fixture.options.invoicePdfArchiveBrokerPort,
        fixture.options.profileSnapshotBrokerPort],
    });
    fixture.child.emit('message', { type: 'ready', port: 43127, private: 'not accepted' });
    await Promise.resolve();
    expect(resolved).toBe(false);
    fixture.child.emit('message', { type: 'ready', port: 43127 });
    const handle = await started;
    expect(handle.port).toBe(43127);
    expect(fixture.checkpoints().at(-1)).toBe('backendReadyReceived');
    expect(parseElectronE2eStartupObservation(fixture.observation.snapshot()))
      .toEqual(fixture.observation.snapshot());
    expect(JSON.stringify(fixture.observation.snapshot())).not.toMatch(/synthetic|private|43127/);
    await expect(handle.stop()).resolves.toBe('exited');
    expect(fixture.kills()).toBe(0);
    expect(fixture.controller.isRunning()).toBe(false);
  });

  test('ordinary shutdown preserves the confirmed exit outcome', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    await fixture.spawn();
    fixture.child.emit('message', { type: 'ready', port: 43127 });
    const handle = await started;

    const stopped = handle.stop();
    expect(fixture.controller.isRunning()).toBe(true);
    expect(fixture.messages.at(-1)?.message).toEqual({ type: 'shutdown' });
    await expect(stopped).resolves.toBe('exited');

    expect(fixture.kills()).toBe(0);
    expect(fixture.controller.isRunning()).toBe(false);
    expect(fixture.controller.getStartupFailure()).toBeUndefined();
  });

    test('ordinary shutdown preserves a nonzero shutdown exit failure', async () => {
      const fixture = backendFixture({ shutdownExitCode: 1 });
      const started = fixture.start();
      await fixture.spawn();
      fixture.child.emit('message', { type: 'ready', port: 43127 });
      const handle = await started;

      await expect(handle.stop()).rejects.toMatchObject({
        name: 'BackendShutdownExitError',
      });

      expect(fixture.messages.at(-1)?.message).toEqual({ type: 'shutdown' });
      expect(fixture.kills()).toBe(0);
      expect(fixture.controller.isRunning()).toBe(false);
      expect(fixture.controller.getStartupFailure()).toBeUndefined();
    });

  test('the development runner cannot stand in for operation-bound update shutdown', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    await fixture.spawn();
    fixture.child.emit('message', { type: 'ready', port: 43127 });
    const handle = await started;
    const messagesBefore = fixture.messages.length;
    await expect(handle.stopForUpdate('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'))
      .rejects.toThrow('ELECTRON_E2E_BACKEND_UPDATE_SHUTDOWN_UNSUPPORTED');
    expect(fixture.messages).toHaveLength(messagesBefore);
    expect(fixture.controller.isRunning()).toBe(true);
    await expect(handle.stop()).resolves.toBe('exited');
  });

  test('a returned handle without spawn is not readiness and early exit stays a failure', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    const rejected = expect(started).rejects.toThrow('E2E_BACKEND_EXITED_BEFORE_READY_FAILED');
    expect(fixture.controller.isRunning()).toBe(true);
    expect(fixture.checkpoints()).toEqual([
      'backendForkRequested', 'backendForkReturned', 'backendReadinessWaitStarted',
    ]);
    fixture.child.emit('exit', 1);
    await rejected;
    expect(fixture.messages).toHaveLength(0);
    expect(fixture.controller.isRunning()).toBe(false);
    expect(fixture.checkpoints()).not.toContain('backendReadyReceived');
  });

  test('fork failure preserves the original error without claiming a returned handle', async () => {
    const original = new Error('synthetic fork failure');
    const fixture = backendFixture({ forkFailure: original });
    await expect(fixture.start()).rejects.toBe(original);
    expect(fixture.checkpoints()).toEqual(['backendForkRequested']);
    expect(fixture.controller.isRunning()).toBe(false);
  });

  test('observation failure does not change success, startup failure or owned shutdown', async () => {
    for (const succeeds of [true, false]) {
      const fixture = backendFixture({ observerFails: true });
      const started = fixture.start();
      await fixture.spawn();
      fixture.child.emit('message', { type: 'progress', stage: 'moduleImport' });
      expect(fixture.observation.snapshot().backendStartup).toEqual({ status: 'unobserved' });
      if (succeeds) {
        fixture.child.emit('message', { type: 'ready', port: 43127 });
        const handle = await started;
        await handle.stop();
        expect(fixture.kills()).toBe(0);
      } else {
        const rejected = expect(started).rejects.toThrow('E2E_BACKEND_MODULE_IMPORT_FAILED');
        fixture.child.emit('message', failureStatus('moduleImport'));
        await rejected;
        expect(fixture.kills()).toBe(1);
      }
      expect(fixture.controller.isRunning()).toBe(false);
    }
  });

  test('wrong-port readiness remains rejected without a successful ready observation', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    const rejected = expect(started).rejects.toThrow('E2E_BACKEND_PORT_MISMATCH_FAILED');
    await fixture.spawn();
    fixture.child.emit('message', { type: 'ready', port: 43128 });
    await rejected;
    expect(fixture.kills()).toBe(1);
    expect(fixture.controller.isRunning()).toBe(false);
    expect(fixture.checkpoints()).not.toContain('backendReadyReceived');
  });

  test('progress accepts only the closed stage projection and never parses as readiness', () => {
    for (const stage of [...electronE2eBackendStartupStages, ...electronE2eBackendLogStages]) {
      const value = { type: 'progress', stage };
      expect(parseElectronE2eBackendProgress(value)).toEqual(value);
      expect(parseElectronE2eBackendStatus(value)).toBeUndefined();
    }
    for (const value of [
      null, [], 'moduleImport', {}, { type: 'progress' },
      { type: 'progress', stage: 'private' },
      { type: 'progress', stage: 'moduleImport', elapsedMs: 0 },
      { type: 'progress', stage: 'moduleImport', session: 'private' },
      { type: 'progress', stage: 'moduleImport', port: 43127 },
      failureStatus('moduleImport'),
      { type: 'ready', port: 43127 },
    ]) expect(parseElectronE2eBackendProgress(value)).toBeUndefined();
  });

  test('log boundaries round-trip through strict progress and snapshot parsers without becoming failures', () => {
    let clock = 0;
    const observation = createElectronE2eStartupObservation(() => clock);
    for (const stage of electronE2eBackendLogStages) {
      clock += 1;
      reportElectronE2eBackendProgress(stage, (value) => {
        const progress = parseElectronE2eBackendProgress(value);
        expect(progress).toEqual({ type: 'progress', stage });
        expect(progress?.type).toBe('progress');
        if (progress?.type === 'progress') observation.recordBackendStartupStage(progress.stage);
      });
      const snapshot = observation.snapshot();
      expect(snapshot).toEqual({
        schemaVersion: 5, checkpoints: [], truncated: false,
        backendStartup: { status: 'observed', stage, elapsedMs: clock },
        mainStartup: { status: 'unobserved' },
        migrationProgress: { lastEntered: null, lastReturned: null },
        phaseTimings: {}, sampledElapsedMs: clock,
      });
      expect(parseElectronE2eStartupObservation(snapshot)).toEqual(snapshot);
      expect(Object.isFrozen(snapshot.backendStartup)).toBe(true);
      expect(Object.isFrozen(snapshot.mainStartup)).toBe(true);
      const legacySnapshot = { schemaVersion: 2, checkpoints: [], truncated: false,
        backendStartup: snapshot.backendStartup };
      expect(parseElectronE2eStartupObservation(legacySnapshot)).toEqual(legacySnapshot);
      expect(parseElectronE2eStartupObservation({ ...legacySnapshot, mainStartup: snapshot.mainStartup })).toBeUndefined();
      expect(parseElectronE2eBackendStatus({
        type: 'failed', stage, reason: 'unknown', brokerCleanupFailures: [],
      })).toBeUndefined();
      for (const extra of [{ code: 'PRIVATE_CODE' }, { data: 'private data' }, { error: 'private error' }]) {
        expect(parseElectronE2eBackendProgress({ type: 'progress', stage, ...extra })).toBeUndefined();
        expect(parseElectronE2eStartupObservation({
          ...snapshot, backendStartup: { ...snapshot.backendStartup, ...extra },
        })).toBeUndefined();
      }
    }
    for (const stage of ['database.opened.log.returned', 'migration.started.log.unknown', 'private']) {
      expect(parseElectronE2eBackendProgress({ type: 'progress', stage })).toBeUndefined();
      expect(parseElectronE2eStartupObservation({
        ...observation.snapshot(), backendStartup: { status: 'observed', stage, elapsedMs: 1 },
      })).toBeUndefined();
    }
  });

  test('log observations do not resolve startup or replace its actual backendStart failure', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    let settled = false;
    void started.then(() => { settled = true; }, () => { settled = true; });
    await fixture.spawn();
    for (const stage of electronE2eBackendLogStages) {
      fixture.child.emit('message', { type: 'progress', stage });
      fixture.child.emit('message', {
        type: 'failed', stage, reason: 'unknown', brokerCleanupFailures: [],
      });
    }
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(fixture.kills()).toBe(0);
    const rejected = expect(started).rejects.toThrow('E2E_BACKEND_START_FAILED');
    fixture.child.emit('message', failureStatus('backendStart'));
    fixture.child.emit('message', { type: 'progress', stage: 'readyNotification' });
    await rejected;
    expect(fixture.observation.snapshot().backendStartup).toEqual({
      status: 'observed', stage: 'migration.failed.log.threw', elapsedMs: 0,
    });
    expect(fixture.kills()).toBe(1);
    expect(fixture.controller.isRunning()).toBe(false);
  });

  test('progress observes the main clock but cannot resolve startup or accept unsafe fields', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    let resolved = false;
    void started.then(() => { resolved = true; }, () => undefined);
    await fixture.spawn();
    const checkpoints = fixture.checkpoints();
    fixture.setClock(125);
    fixture.child.emit('message', { type: 'progress', stage: 'moduleImport' });
    expect(fixture.observation.snapshot().backendStartup).toEqual({
      status: 'observed', stage: 'moduleImport', elapsedMs: 125,
    });
    fixture.child.emit('message', { type: 'progress', stage: 'backendStart', elapsedMs: 999 });
    fixture.child.emit('message', { type: 'progress', stage: 'private' });
    expect(fixture.observation.snapshot().backendStartup).toEqual({
      status: 'observed', stage: 'moduleImport', elapsedMs: 125,
    });
    fixture.setClock(250);
    fixture.child.emit('message', { type: 'progress', stage: 'readyNotification' });
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(fixture.kills()).toBe(0);
    expect(fixture.checkpoints()).toEqual(checkpoints);
    fixture.child.emit('message', { type: 'ready', port: 43127 });
    const handle = await started;
    const completed = fixture.observation.snapshot();
    fixture.child.emit('message', { type: 'progress', stage: 'backendStart' });
    expect(fixture.observation.snapshot()).toEqual(completed);
    await handle.stop();
  });

  test('the reporter sends only immutable progress and a send failure cannot replace startup work', () => {
    const sent: unknown[] = [];
    for (const stage of [...electronE2eBackendStartupStages, ...electronE2eBackendLogStages]) {
      reportElectronE2eBackendProgress(stage, (value) => { sent.push(value); });
    }
    expect(sent).toEqual([...electronE2eBackendStartupStages, ...electronE2eBackendLogStages]
      .map((stage) => ({ type: 'progress', stage })));
    expect(sent.every(Object.isFrozen)).toBe(true);
    expect(() => reportElectronE2eBackendProgress('moduleImport', () => {
      throw new Error('private send failure');
    })).not.toThrow();
  });

  for (const terminal of ['failed', 'exit', 'wrongPort'] as const) {
    test(`late progress after ${terminal} preserves the last pre-terminal observation`, async () => {
      const fixture = backendFixture();
      const started = fixture.start();
      const failure = terminal === 'failed' ? 'E2E_BACKEND_MODULE_IMPORT_FAILED'
        : terminal === 'exit' ? 'E2E_BACKEND_EXITED_BEFORE_READY_FAILED'
          : 'E2E_BACKEND_PORT_MISMATCH_FAILED';
      const rejected = expect(started).rejects.toThrow(failure);
      await fixture.spawn();
      fixture.child.emit('message', { type: 'progress', stage: 'moduleImport' });
      if (terminal === 'exit') fixture.child.emit('exit', 1);
      else fixture.child.emit('message', terminal === 'failed'
        ? failureStatus('moduleImport') : { type: 'ready', port: 43128 });
      // Deliberately deliver before the synthetic kill's queued exit callback.
      fixture.child.emit('message', { type: 'progress', stage: 'backendStart' });
      await rejected;
      expect(fixture.observation.snapshot().backendStartup).toEqual({
        status: 'observed', stage: 'moduleImport', elapsedMs: 0,
      });
      expect(fixture.kills()).toBe(terminal === 'exit' ? 0 : 1);
      expect(fixture.controller.isRunning()).toBe(false);
    });
  }

  test('progress cannot renew the existing readiness budget or change timeout cleanup', async () => {
    const fixture = backendFixture();
    const originalSet = globalThis.setTimeout;
    const originalClear = globalThis.clearTimeout;
    const timers: { callback: () => void; milliseconds: number | undefined }[] = [];
    const cleared: unknown[] = [];
    const handle = {} as ReturnType<typeof setTimeout>;
    let started!: ReturnType<typeof fixture.start>;
    let rejected!: Promise<void>;
    // Capture only synchronous controller operations; restore globals before awaiting.
    globalThis.setTimeout = ((callback: () => void, milliseconds?: number) => {
      timers.push({ callback, milliseconds });
      return handle;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((value: unknown) => { cleared.push(value); }) as typeof clearTimeout;
    try {
      started = fixture.start();
      rejected = expect(started).rejects.toThrow('E2E_BACKEND_READY_TIMEOUT_FAILED');
      fixture.child.emit('spawn');
      for (const stage of [...electronE2eBackendStartupStages, ...electronE2eBackendLogStages]) {
        fixture.child.emit('message', { type: 'progress', stage });
      }
      expect(timers).toHaveLength(1);
      const timer = timers[0]!;
      expect(timer.milliseconds).toBe(30_000);
      expect(cleared).toEqual([]);
      timer.callback();
      fixture.child.emit('message', { type: 'progress', stage: 'moduleImport' });
      fixture.child.emit('message', failureStatus('moduleImport'));
      fixture.child.emit('message', { type: 'ready', port: 43127 });
      fixture.child.emit('exit', 1);
    } finally {
      globalThis.setTimeout = originalSet;
      globalThis.clearTimeout = originalClear;
    }
    await rejected;
    expect(fixture.observation.snapshot().backendStartup).toEqual({
      status: 'observed', stage: 'migration.failed.log.threw', elapsedMs: 0,
    });
    expect(fixture.checkpoints()).toContain('backendReadinessTimedOut');
    expect(fixture.checkpoints()).not.toContain('backendReadyReceived');
    expect(fixture.kills()).toBe(1);
    expect(fixture.controller.isRunning()).toBe(false);
    expect(fixture.controller.getStartupFailure()).toBeUndefined();
  });

  for (const synchronousKillExit of [false, true]) {
    test(`retains the first failure across ${synchronousKillExit ? 'synchronous' : 'queued'} kill exit and late outcomes`, async () => {
      const fixture = backendFixture({ synchronousKillExit });
      const started = fixture.start();
      const rejected = expect(started).rejects.toThrow('E2E_BACKEND_MODULE_IMPORT_FAILED');
      await fixture.spawn();
      const status = {
        ...failureStatus('moduleImport', 'ERR_MODULE_NOT_FOUND'),
        brokerCleanupFailures: ['secretBroker'],
      };
      fixture.child.emit('message', status);
      const first = fixture.controller.getStartupFailure();
      expect(first).toEqual({
        backendAttempt: 1,
        status: { ...failureStatus('moduleImport', 'ERR_MODULE_NOT_FOUND'), brokerCleanupFailures: ['secretBroker'] },
      });
      expect(Object.isFrozen(first)).toBe(true);
      expect(Object.isFrozen(first?.status)).toBe(true);
      expect(Object.isFrozen(first?.status.brokerCleanupFailures)).toBe(true);
      status.brokerCleanupFailures.push('profileSnapshotBroker');
      fixture.child.emit('message', failureStatus('backendStart', 'SQLITE_BUSY'));
      fixture.child.emit('message', { type: 'ready', port: 43127 });
      fixture.child.emit('message', { type: 'progress', stage: 'readyNotification' });
      await rejected;
      expect(fixture.controller.getStartupFailure()).toBe(first);
      expect(first?.status.brokerCleanupFailures).toEqual(['secretBroker']);
      expect(fixture.kills()).toBe(1);
      expect(fixture.checkpoints()).not.toContain('backendReadyReceived');
      expect(fixture.controller.isRunning()).toBe(false);
    });
  }

  test('only a strict failure settles startup and records a reason', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    let settled = false;
    void started.then(() => { settled = true; }, () => { settled = true; });
    await fixture.spawn();
    for (const value of [
      { type: 'failed', stage: 'moduleImport' },
      { ...failureStatus('moduleImport'), reason: 'PRIVATE_CODE' },
      { ...failureStatus('moduleImport'), brokerCleanupFailures: ['privateBroker'] },
      { ...failureStatus('moduleImport'), companyId: 'synthetic-company' },
    ]) fixture.child.emit('message', value);
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(fixture.kills()).toBe(0);
    expect(fixture.controller.getStartupFailure()).toBeUndefined();
    const rejected = expect(started).rejects.toThrow('E2E_BACKEND_MODULE_IMPORT_FAILED');
    fixture.child.emit('message', failureStatus('moduleImport', 'unknown'));
    await rejected;
    expect(fixture.controller.getStartupFailure()).toEqual({
      backendAttempt: 1, status: failureStatus('moduleImport', 'unknown'),
    });
  });

  test('new backend attempts reset active evidence without mutating a retained first failure', async () => {
    const fixture = backendFixture();
    const firstStart = fixture.start();
    const firstRejected = expect(firstStart).rejects.toThrow('E2E_BACKEND_MODULE_IMPORT_FAILED');
    const firstChild = fixture.child;
    await fixture.spawn();
    firstChild.emit('message', failureStatus('moduleImport', 'MODULE_NOT_FOUND'));
    await firstRejected;
    const firstFailure = fixture.controller.getStartupFailure();
    const secondStart = fixture.start();
    const secondRejected = expect(secondStart).rejects.toThrow('E2E_BACKEND_START_FAILED');
    expect(fixture.controller.getStartCount()).toBe(2);
    expect(fixture.controller.getStartupFailure()).toBeUndefined();
    expect(fixture.child).not.toBe(firstChild);
    firstChild.emit('message', failureStatus('moduleImport', 'ENOENT'));
    firstChild.emit('message', { type: 'ready', port: 43127 });
    expect(fixture.controller.getStartupFailure()).toBeUndefined();
    await fixture.spawn();
    fixture.child.emit('message', failureStatus('backendStart', 'SQLITE_BUSY'));
    await secondRejected;
    expect(fixture.controller.getStartupFailure()).toEqual({
      backendAttempt: 2, status: failureStatus('backendStart', 'SQLITE_BUSY'),
    });
    expect(firstFailure).toEqual({
      backendAttempt: 1, status: failureStatus('moduleImport', 'MODULE_NOT_FOUND'),
    });
    const thirdStart = fixture.start();
    expect(fixture.controller.getStartupFailure()).toBeUndefined();
    await fixture.spawn();
    fixture.child.emit('message', { type: 'ready', port: 43127 });
    const handle = await thirdStart;
    fixture.child.emit('message', failureStatus('backendStart', 'SQLITE_CORRUPT'));
    expect(fixture.controller.getStartCount()).toBe(3);
    expect(fixture.controller.getStartupFailure()).toBeUndefined();
    expect(fixture.kills()).toBe(2);
    await handle.stop();
  });

  test('exit before failure leaves its cause unknown instead of inventing a backend reason', async () => {
    const fixture = backendFixture();
    const started = fixture.start();
    const rejected = expect(started).rejects.toThrow('E2E_BACKEND_EXITED_BEFORE_READY_FAILED');
    await fixture.spawn();
    fixture.child.emit('exit', 1);
    fixture.child.emit('message', failureStatus('backendStart', 'SQLITE_CORRUPT'));
    fixture.child.emit('message', { type: 'ready', port: 43127 });
    await rejected;
    expect(fixture.controller.getStartupFailure()).toBeUndefined();
    expect(fixture.kills()).toBe(0);
    expect(fixture.controller.isRunning()).toBe(false);
  });
});

function failureStatus(
  stage: ElectronE2eBackendFailureStatus['stage'],
  reason: ElectronE2eBackendFailureStatus['reason'] = 'unknown',
): ElectronE2eBackendFailureStatus {
  return { type: 'failed', stage, reason, brokerCleanupFailures: [] };
}

function backendFixture(fault: {
  forkFailure?: Error;
  observerFails?: boolean;
  shutdownExitCode?: number;
  synchronousKillExit?: boolean;
} = {}) {
  let child = new EventEmitter();
  fixtureProcesses.add(child);
  let forkCount = 0;
  let killCount = 0;
  let startDelivered: (() => void) | undefined;
  const messages: { message: unknown; ports: unknown }[] = [];
  let elapsed = 0;
  const observation = createElectronE2eStartupObservation(() => elapsed);
  const checkpoints = () => observation.snapshot().checkpoints.map((entry) => entry.checkpoint);
  let duringFork: ReturnType<typeof checkpoints> = [];
  const config = {
    backend: { port: 43127, sessionSecret: 'synthetic-session', configPath: 'synthetic-config' },
  } as ElectronE2eConfig;
  const options = {
    config: { runtimeSessionSecret: config.backend.sessionSecret },
    secretBrokerPort: {}, invoicePdfArchiveBrokerPort: {}, profileSnapshotBrokerPort: {},
    reservationTransfer: {
      descriptor: {
        generationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        identity: 'a'.repeat(64), userDataRoot: resolve('synthetic-test-root'),
      },
      prepare: async () => {}, assertGrant: async () => {},
      assertCurrent: () => {}, reclaimAfterExit: async () => {}, invalidate: () => {},
    },
  } as unknown as StartDesktopBackendOptions;
  const controller = createElectronE2eBackendController(config, 'synthetic-runner', {
    fork() {
      duringFork = checkpoints();
      if (fault.forkFailure !== undefined) throw fault.forkFailure;
      if (forkCount > 0) {
        child = new EventEmitter();
        fixtureProcesses.add(child);
      }
      forkCount += 1;
      const forkedChild = child;
      return Object.assign(forkedChild, {
        postMessage(message: { type: string }, ports: unknown) {
          messages.push({ message, ports });
          if (message.type === 'prepare') {
            queueMicrotask(() => forkedChild.emit('message', {
              type: 'reservationReady', reservation: options.reservationTransfer.descriptor,
            }));
          }
          if (message.type === 'start') startDelivered?.();
          if (message.type === 'shutdown') {
            queueMicrotask(() => forkedChild.emit('exit', fault.shutdownExitCode ?? 0));
          }
        },
        kill() {
          killCount += 1;
          if (fault.synchronousKillExit) forkedChild.emit('exit', 1);
          else queueMicrotask(() => forkedChild.emit('exit', 1));
          return true;
        },
      }) as unknown as UtilityProcess;
    },
    observeStartup(checkpoint) {
      if (fault.observerFails) throw new Error('synthetic observation failure');
      observation.record(checkpoint);
    },
    observeBackendStartupStage(stage) {
      if (fault.observerFails) throw new Error('synthetic observation failure');
      observation.recordBackendStartupStage(stage);
    },
    observeMigrationProgress(ordinal, phase) {
      if (fault.observerFails) throw new Error('synthetic observation failure');
      observation.recordMigrationProgress(ordinal, phase);
    },
  });
  return {
    get child() { return child; },
    controller, observation, options, messages, checkpoints,
    get duringFork() { return duringFork; },
    setClock: (value: number) => { elapsed = value; },
    kills: () => killCount,
    start: () => controller.startBackend(options),
    async spawn() {
      const delivered = new Promise<void>(resolveStart => { startDelivered = resolveStart; });
      child.emit('spawn');
      await delivered;
    },
  };
}
