import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { RecoveryPointScheduler } from './recoveryPointScheduler.js';
import { RecoveryPointCleanupError } from './recoveryPointService.js';
import type { ProfileRecoveryOperationalEvent } from '../profileRecoveryOperationalObserver.js';
import { profileInspectionFailureCauses } from '../../runtime/profileInspectionFailure.js';
import { InMemoryWorkspaceMaintenanceLease } from '../../workspaces/maintenance/workspaceMaintenanceLease.js';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(resolvePromise => { resolve = resolvePromise; });
  return { promise, resolve };
}

describe('recovery point scheduler', () => {
  it('does not suggest retry after uncertain owned-source cleanup', async () => {
    const events: ProfileRecoveryOperationalEvent[] = [];
    const failure = new RecoveryPointCleanupError(new Error('PROFILE_SCHEMA_UNSUPPORTED'));
    const scheduler = new RecoveryPointScheduler({
      cleanShutdownMarker: { consume: async () => 'clean', markClean: vi.fn() },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      observer: { observe: event => events.push(event) },
      recoveryPointService: { checkAutomatic: async () => { throw failure; } },
    });
    await scheduler.start();
    await scheduler.stopChecks();
    expect(events).toEqual([expect.objectContaining({ errorCode: 'PROFILE_SCHEMA_UNSUPPORTED',
      eventName: 'recoveryPoint.failed', retryable: false, sideEffectState: 'unknown', stage: 'automaticCheck' })]);
  });

  it.each(profileInspectionFailureCauses)('keeps wrapped %s in a best-effort automatic check', async (cause) => {
    const events: ProfileRecoveryOperationalEvent[] = [];
    const maintenanceLease = new InMemoryWorkspaceMaintenanceLease();
    const original = new Error('synthetic private automatic detail', { cause: new Error(cause) });
    const scheduler = new RecoveryPointScheduler({
      cleanShutdownMarker: { consume: async () => 'clean', markClean: vi.fn() },
      maintenanceLease,
      observer: { observe: (event) => events.push(event) },
      recoveryPointService: { checkAutomatic: async () => { throw original; } },
    });
    await expect(scheduler.start()).resolves.toBe('clean');
    await scheduler.stopChecks();
    expect(events).toEqual([expect.objectContaining({
      errorCode: cause, eventName: 'recoveryPoint.failed',
      retryable: cause !== 'PROFILE_INSPECTION_CLEANUP_UNVERIFIED', sideEffectState: 'unknown', stage: 'automaticCheck',
    })]);
    expect(JSON.stringify(events)).not.toContain(original.message);
    const lease = await maintenanceLease.acquire('switch');
    await lease.release();
  });

  it('detects the previous shutdown and runs bounded periodic checks', async () => {
    const checkAutomatic = vi.fn(async () => undefined);
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: {
        consume: vi.fn(async () => 'unclean' as const),
        markClean: vi.fn(async () => undefined),
      },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      recoveryPointService: { checkAutomatic },
    });

    await expect(scheduler.start()).resolves.toBe('unclean');
    expect(checkAutomatic).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(checkAutomatic).toHaveBeenCalledTimes(4);
    await scheduler.stopChecks();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(checkAutomatic).toHaveBeenCalledTimes(4);
  });

  it('waits for an active check before controlled shutdown continues', async () => {
    let finishCheck: (() => void) | undefined;
    const checkAutomatic = vi.fn(
      () =>
        new Promise<undefined>((resolve) => {
          finishCheck = () => resolve(undefined);
        }),
    );
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: {
        consume: vi.fn(async () => 'clean' as const),
        markClean: vi.fn(async () => undefined),
      },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      recoveryPointService: { checkAutomatic },
    });
    const starting = scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    await expect(scheduler.start()).rejects.toThrow('RECOVERY_POINT_SCHEDULER_ALREADY_STARTED');

    const stopping = scheduler.stopChecks();
    let stopped = false;
    void stopping.then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);

    finishCheck?.();
    await starting;
    await stopping;
    expect(stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(checkAutomatic).toHaveBeenCalledOnce();
  });

  it('joins a pending marker consumption and never starts the first check after stopping', async () => {
    const marker = createDeferred<'clean' | 'unclean'>();
    const consume = vi.fn(() => marker.promise);
    const markClean = vi.fn(async () => undefined);
    const checkAutomatic = vi.fn(async () => undefined);
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: { consume, markClean },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      recoveryPointService: { checkAutomatic },
    });
    const starting = scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(consume).toHaveBeenCalledOnce();

    let stopped = false;
    const stopping = scheduler.stopChecks().then(() => { stopped = true; });
    const shutdown = scheduler.markCleanShutdown();
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);
    expect(markClean).not.toHaveBeenCalled();

    marker.resolve('unclean');
    await expect(starting).resolves.toBe('unclean');
    await Promise.all([stopping, shutdown, scheduler.stopChecks()]);
    expect(markClean).toHaveBeenCalledOnce();
    await expect(scheduler.start()).rejects.toThrow('RECOVERY_POINT_SCHEDULER_ALREADY_STARTED');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(checkAutomatic).not.toHaveBeenCalled();
  });

  it('keeps stop terminal even before startup starts', async () => {
    const consume = vi.fn(async () => 'clean' as const);
    const checkAutomatic = vi.fn(async () => undefined);
    const scheduler = new RecoveryPointScheduler({
      cleanShutdownMarker: { consume, markClean: vi.fn() },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      recoveryPointService: { checkAutomatic },
    });
    await Promise.all([scheduler.stopChecks(), scheduler.stopChecks()]);
    await expect(scheduler.start()).rejects.toThrow('RECOVERY_POINT_SCHEDULER_STOPPED');
    expect(consume).not.toHaveBeenCalled();
    expect(checkAutomatic).not.toHaveBeenCalled();
  });

  it('releases a maintenance lease that resolves after stop without starting a check', async () => {
    const pending = createDeferred<{ release(): Promise<void> }>();
    const acquire = vi.fn(() => pending.promise);
    const release = vi.fn(async () => undefined);
    const checkAutomatic = vi.fn(async () => undefined);
    const scheduler = new RecoveryPointScheduler({
      cleanShutdownMarker: { consume: async () => 'clean', markClean: vi.fn() },
      maintenanceLease: { acquire },
      recoveryPointService: { checkAutomatic },
    });
    const starting = scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(acquire).toHaveBeenCalledExactlyOnceWith('backup');

    const stopping = scheduler.stopChecks();
    pending.resolve({ release });
    await Promise.all([starting, stopping]);
    expect(release).toHaveBeenCalledOnce();
    expect(checkAutomatic).not.toHaveBeenCalled();
  });

  it('drains a periodic check before marking shutdown clean and does not start another', async () => {
    const periodic = createDeferred<undefined>();
    const checkAutomatic = vi.fn(async () => undefined).mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => periodic.promise);
    const markClean = vi.fn(async () => undefined);
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: { consume: async () => 'clean', markClean },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      recoveryPointService: { checkAutomatic },
    });
    await scheduler.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(checkAutomatic).toHaveBeenCalledTimes(2);

    const shutdown = scheduler.markCleanShutdown();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(markClean).not.toHaveBeenCalled();
    expect(checkAutomatic).toHaveBeenCalledTimes(2);
    periodic.resolve(undefined);
    await shutdown;
    expect(markClean).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(checkAutomatic).toHaveBeenCalledTimes(2);
  });

  it('observes only the initial check even when the optional observer throws', async () => {
    const observe = vi.fn(() => { throw new Error('synthetic private observer failure'); });
    const checkAutomatic = vi.fn(async () => undefined);
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: { consume: async () => 'clean', markClean: vi.fn() },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      recoveryPointService: { checkAutomatic },
    });
    await expect(scheduler.start(observe)).resolves.toBe('clean');
    await vi.advanceTimersByTimeAsync(1_000);
    await scheduler.stopChecks();
    expect(checkAutomatic.mock.calls).toEqual([[expect.any(String), observe], [expect.any(String), undefined]]);
    expect(observe.mock.calls).toEqual([
      ['schedulerMarkerConsume', 'entered'], ['schedulerMarkerConsume', 'returned'],
      ['schedulerMainLeaseAcquire', 'entered'], ['schedulerMainLeaseAcquire', 'returned'],
    ]);
  });

  it('writes the clean marker only through controlled shutdown', async () => {
    const markClean = vi.fn(async () => undefined);
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: {
        consume: vi.fn(async () => 'clean' as const),
        markClean,
      },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      now: () => new Date('2026-08-04T12:00:00.000Z'),
      recoveryPointService: {
        checkAutomatic: vi.fn(async () => undefined),
      },
    });
    await scheduler.start();

    await scheduler.markCleanShutdown();

    expect(markClean).toHaveBeenCalledWith(
      '2026-08-04T12:00:00.000Z',
    );
  });

  it('reports one safe automatic check failure and remains best effort', async () => {
    const events: ProfileRecoveryOperationalEvent[] = [];
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: {
        consume: vi.fn(async () => 'clean' as const),
        markClean: vi.fn(async () => undefined),
      },
      correlationIdFactory: () =>
        '22222222-2222-4222-8222-222222222222',
      observer: { observe: (event) => events.push(event) },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      recoveryPointService: {
        checkAutomatic: vi.fn(async () => {
          throw Object.assign(new Error('safe'), {
            code: 'RECOVERY_POINT_SOURCE_UNHEALTHY',
          });
        }),
      },
    });

    await expect(scheduler.start()).resolves.toBe('clean');
    expect(events).toEqual([
      expect.objectContaining({
        correlationId: '22222222-2222-4222-8222-222222222222',
        errorCode: 'RECOVERY_POINT_SOURCE_UNHEALTHY',
        eventName: 'recoveryPoint.failed',
        stage: 'automaticCheck',
      }),
    ]);
  });

  it('does not fail an automatic check when its observer throws', async () => {
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: {
        consume: vi.fn(async () => 'clean' as const),
        markClean: vi.fn(async () => undefined),
      },
      observer: {
        observe() {
          throw new Error('SYNTHETIC_OBSERVER_FAILURE');
        },
      },
      maintenanceLease: new InMemoryWorkspaceMaintenanceLease(),
      recoveryPointService: {
        checkAutomatic: vi.fn(async () => {
          throw new Error('RECOVERY_POINT_AUTOMATIC_CHECK_FAILED');
        }),
      },
    });

    await expect(scheduler.start()).resolves.toBe('clean');
  });

  it('defers an automatic check while another workspace maintenance operation owns the lease', async () => {
    const events: ProfileRecoveryOperationalEvent[] = [];
    const maintenanceLease = new InMemoryWorkspaceMaintenanceLease();
    const owner = await maintenanceLease.acquire('switch');
    const checkAutomatic = vi.fn(async () => undefined);
    const scheduler = new RecoveryPointScheduler({
      checkIntervalMilliseconds: 1_000,
      cleanShutdownMarker: {
        consume: vi.fn(async () => 'clean' as const),
        markClean: vi.fn(async () => undefined),
      },
      correlationIdFactory: () =>
        '22222222-2222-4222-8222-222222222222',
      maintenanceLease,
      observer: { observe: (event) => events.push(event) },
      recoveryPointService: { checkAutomatic },
    });

    await expect(scheduler.start()).resolves.toBe('clean');
    expect(checkAutomatic).not.toHaveBeenCalled();
    expect(events).toEqual([
      expect.objectContaining({
        errorCode: 'WORKSPACE_MAINTENANCE_BUSY',
        stage: 'automaticCheck',
      }),
    ]);

    await owner.release();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(checkAutomatic).toHaveBeenCalledOnce();
    await scheduler.stopChecks();
  });
});
