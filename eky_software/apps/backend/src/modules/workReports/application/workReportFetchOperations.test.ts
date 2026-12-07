import { randomUUID } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import { createWorkReportFetchOperations, type WorkReportFetchRun, workReportFetchTimeLimitMs } from './workReportFetchOperations.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

const scope = { key: 'actor/workspace/generation', isCurrent: () => true };

describe('owned work report fetch lifetime', () => {
  it('reserves synchronously and avoids starting a runner after the workspace has changed', async () => {
    let valid = true;
    const runner = vi.fn(async () => {});
    const operations = createWorkReportFetchOperations(runner);
    const operationId = randomUUID();
    operations.register({ ...scope, isCurrent: () => valid }, operationId);
    valid = false;
    await setImmediate();
    expect(runner).not.toHaveBeenCalled();
    expect(operations.lookup(operationId)?.snapshot).toMatchObject({ state: 'stopped', reasonCode: 'WR_FETCH_CONTEXT_ENDED' });
  });

  it('keeps uncertain writes owned past the deadline and shutdown until a single settlement is proven', async () => {
    let clock = 0;
    const job = deferred<WorkReportFetchRun>();
    const releasing = deferred<void>();
    const operations = createWorkReportFetchOperations(async run => { job.resolve(run); await releasing.promise; }, () => clock);
    const id = randomUUID();
    operations.register(scope, id);
    const run = await job.promise;
    run.addConfirmed(2, 0);
    operations.cancel(scope, id);
    run.writeUncertain();
    run.completionFailed('WR_FETCH_STORAGE_FULL');
    run.completionFailed('WR_FETCH_INTERNAL_ERROR');
    clock += workReportFetchTimeLimitMs + 1;
    releasing.resolve();
    await setImmediate();
    expect(operations.read(scope, id)).toMatchObject({ state: 'stopping', writeOutcomePending: true, reasonCode: 'WR_FETCH_CANCELLED' });
    expect(() => operations.register(scope, randomUUID())).toThrow('WR_FETCH_BUSY');
    let closed = false;
    const closing = operations.close().then(() => { closed = true; });
    await setImmediate();
    expect(closed).toBe(false);
    run.resolveWrite(1, 0);
    run.resolveWrite(1, 0);
    await closing;
    expect(operations.lookup(id)?.snapshot).toMatchObject({ state: 'failed', reasonCode: 'WR_FETCH_CANCELLED',
      completionErrorCode: 'WR_FETCH_STORAGE_FULL', writeOutcomePending: false, newReportCount: 3 });
  });

  it('uses elapsed time, retains the first stop and accepts confirmed commits already in progress', async () => {
    const gate = deferred<void>();
    let clock = 50;
    const job = deferred<WorkReportFetchRun>();
    const operations = createWorkReportFetchOperations(async run => { job.resolve(run); await gate.promise; }, () => clock);
    const id = randomUUID();
    operations.register(scope, id);
    const run = await job.promise;
    clock += workReportFetchTimeLimitMs - 1;
    expect(run.isCurrent()).toBe(true);
    clock++;
    expect(run.isCurrent()).toBe(false);
    expect(run.signal.aborted).toBe(true);
    operations.cancel(scope, id);
    run.addConfirmed(0, 1);
    gate.resolve();
    await setImmediate();
    expect(operations.read(scope, id)).toMatchObject({ state: 'stopped', reasonCode: 'WR_FETCH_TIME_LIMIT', duplicateReportCount: 1 });
  });

  it('evicts after twenty terminal results and at sixty minutes from settlement', async () => {
    let clock = 0;
    const operations = createWorkReportFetchOperations(async () => {}, () => clock);
    const ids = Array.from({ length: 21 }, () => randomUUID());
    for (const id of ids) {
      operations.register(scope, id);
      await setImmediate();
      clock++;
    }
    expect(operations.lookup(ids[0]!)).toBeUndefined();
    expect(operations.current(scope)?.operationId).toBe(ids[20]);
    clock = 60 * 60_000;
    expect(operations.lookup(ids[1]!)?.snapshot.state).toBe('completed');
    clock++;
    expect(operations.lookup(ids[1]!)).toBeUndefined();
  });

  it('settles and releases ownership when the local authority reader fails after registration', async () => {
    const runner = vi.fn(async () => {});
    const operations = createWorkReportFetchOperations(runner);
    const id = randomUUID();
    const isCurrent = vi.fn().mockReturnValueOnce(true).mockImplementation(() => { throw Error('read fault'); });
    operations.register({ key: scope.key, isCurrent }, id);
    await setImmediate();
    expect(runner).not.toHaveBeenCalled();
    expect(operations.hasUnsettledOperation()).toBe(false);
    expect(operations.read(scope, id)).toMatchObject({ state: 'failed', reasonCode: 'WR_FETCH_INTERNAL_ERROR' });
  });
  it('publishes a closed error when the runner throws and discloses no raw exception', async () => {
    const id = randomUUID();
    const operations = createWorkReportFetchOperations(async () => { throw Error('private-value'); });
    operations.register(scope, id);
    await setImmediate();
    const snapshot = operations.read(scope, id);
    expect(snapshot).toMatchObject({ state: 'failed', reasonCode: 'WR_FETCH_INTERNAL_ERROR' });
    expect(JSON.stringify(snapshot)).not.toContain('private-value');
  });
});

it('retains the first open failure and waits for the runner before best-effort diagnostics', async () => {
  const reported = vi.fn(() => { throw new Error('test logger is unavailable'); });
  const first = deferred<void>();
  const end = deferred<void>();
  let time = 0;
  const operations = createWorkReportFetchOperations(async run => {
    run.stop('WR_FETCH_RESPONSE_INVALID', 'cloudSession');
    first.resolve();
    await end.promise;
    run.stop('WR_FETCH_AUTH_REQUIRED', 'cloudSession');
  }, () => time, reported);
  const id = randomUUID();
  operations.register(scope, id);
  await first.promise;
  expect(operations.read(scope, id).state).toBe('stopping');
  expect(reported).not.toHaveBeenCalled();
  time = 12.75;
  end.resolve();
  await setImmediate();
  expect(operations.read(scope, id)).toMatchObject({ state: 'failed', reasonCode: 'WR_FETCH_RESPONSE_INVALID' });
  expect(reported).toHaveBeenCalledExactlyOnceWith('WR_FETCH_RESPONSE_INVALID', expect.any(String), 12);
  await operations.close();
});
