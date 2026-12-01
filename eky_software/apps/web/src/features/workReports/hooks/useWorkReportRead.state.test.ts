import { EkyApiError } from '@eky/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useWorkReportRead } from './useWorkReportRead.js';

const observed = vi.hoisted(() => ({
  writes: [] as unknown[], cleanups: [] as (() => void)[],
}));

vi.mock('react', () => ({
  useState: (initial: unknown) => [initial, (value: unknown) => observed.writes.push(value)],
  useMemo: (memoize: () => unknown) => memoize(),
  useCallback: (callback: unknown) => callback,
  useLayoutEffect: (effect: () => (() => void) | undefined) => {
    const cleanup = effect();
    if (cleanup !== undefined) observed.cleanups.push(cleanup);
  },
}));

afterEach(() => {
  for (const cleanup of observed.cleanups.splice(0)) cleanup();
  observed.writes.length = 0;
});

describe('useWorkReportRead command completion', () => {
  it('aborts an obsolete request and discards its late response even if fetch completes', async () => {
    const old = deferred();
    const current = deferred();
    const onContextChanged = vi.fn();
    const oldRequest = vi.fn((_signal: AbortSignal) => old.promise);
    useWorkReportRead(oldRequest, onContextChanged, 'Read failed');
    observed.cleanups.shift()?.();
    useWorkReportRead(() => current.promise, onContextChanged, 'Read failed');

    expect(oldRequest.mock.calls[0]?.[0].aborted).toBe(true);
    old.resolve('Obsolete report');
    current.resolve('Current report');
    await Promise.all([old.promise, current.promise]);
    expect(observed.writes).toHaveLength(1);
    expect(observed.writes[0]).toMatchObject({ read: { status: 'ready', value: 'Current report' } });
  });

  it('invalidates the view on a confirmed context change, without retrying the old request', async () => {
    const onContextChanged = vi.fn();
    const load = vi.fn(async () => {
      throw new EkyApiError('Not for display', { status: 409, responseBody: { code: 'WR_CONTEXT_CHANGED' } });
    });
    useWorkReportRead(load, onContextChanged, 'Read failed');
    await vi.waitFor(() => expect(onContextChanged).toHaveBeenCalledOnce());
    expect(load).toHaveBeenCalledOnce();
    expect(observed.writes).toEqual([]);
  });
});

function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>(yes => { resolve = yes; });
  return { promise, resolve };
}
