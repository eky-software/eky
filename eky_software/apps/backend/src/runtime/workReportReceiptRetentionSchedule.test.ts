import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunWorkReportReceiptRetentionBatch } from '../modules/workReports/application/workReportReceiptRetention.js';
import {
  createWorkReportReceiptRetentionClock, createWorkReportReceiptRetentionSchedule,
} from './workReportReceiptRetentionSchedule.js';

const day = 24 * 60 * 60 * 1000;
const minute = 60_000;
const next = { guarded: false, committedAt: '2026-11-18T09:00:00.000Z', reportId: 'report', mutationId: 'mutation' };

describe('runtime Work Reports receipt retention schedule', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('starts one sweep after open, bounds batches, and does not catch up after a long sleep', async () => {
    let elapsed = 0;
    const runBatch = vi.fn<RunWorkReportReceiptRetentionBatch>(() => ({ status: 'pruned', deleted: 500, next }));
    const schedule = createWorkReportReceiptRetentionSchedule({ runBatch, elapsed: () => elapsed, observeDeferred: vi.fn() });
    schedule.start();
    schedule.start();
    expect(runBatch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10);
    expect(runBatch).toHaveBeenCalledTimes(4);
    expect(runBatch.mock.calls.map(([input]) => input.after)).toEqual([undefined, next, next, next]);

    elapsed = day / 2;
    await vi.advanceTimersByTimeAsync(day);
    expect(runBatch).toHaveBeenCalledTimes(4);

    elapsed = 5 * day;
    await vi.advanceTimersByTimeAsync(day / 2 + 10);
    expect(runBatch).toHaveBeenCalledTimes(8);
    expect(runBatch.mock.calls[4]?.[0].after).toEqual(next);
    await schedule.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels a queued batch on close and refuses to start again', async () => {
    const runBatch = vi.fn<RunWorkReportReceiptRetentionBatch>(() => ({ status: 'pruned', deleted: 500, next }));
    const schedule = createWorkReportReceiptRetentionSchedule({ runBatch, observeDeferred: vi.fn() });
    schedule.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(runBatch).toHaveBeenCalledOnce();
    await schedule.close();
    schedule.start();
    await vi.advanceTimersByTimeAsync(5 * day);
    expect(runBatch).toHaveBeenCalledOnce();
  });

  it('revokes admission immediately and joins the already started batch', async () => {
    let closing: Promise<void> | undefined;
    let batchFinished = false;
    const schedule = createWorkReportReceiptRetentionSchedule({
      observeDeferred: vi.fn(),
      runBatch(input) {
        expect(input.isCurrent()).toBe(true);
        closing = schedule.close().then(() => { expect(batchFinished).toBe(true); });
        expect(input.isCurrent()).toBe(false);
        batchFinished = true;
        return { status: 'unavailable', deleted: 0 };
      },
    });
    schedule.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(closing).toBeDefined();
    await closing;
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['guardExhausted', 'WR_RECEIPT_RETENTION_GUARD_LIMIT'],
    ['guardUnavailable', 'WR_RECEIPT_RETENTION_FAILED'],
  ] as const)('preserves the runtime deferral and emits a closed reason after %s', async (status, reason) => {
    const runBatch = vi.fn<RunWorkReportReceiptRetentionBatch>(() => ({ status, deleted: 0 }));
    const observeDeferred = vi.fn();
    const schedule = createWorkReportReceiptRetentionSchedule({ runBatch, observeDeferred });
    schedule.start();
    await vi.advanceTimersByTimeAsync(2 * day);
    expect(observeDeferred).toHaveBeenCalledExactlyOnceWith(reason);
    expect(runBatch).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    await schedule.close();
  });

  it('does not accelerate the UTC cutoff after a forward jump and observes a backward jump', () => {
    let wall = 10 * day;
    let elapsed = 0;
    const { nowForRetention } = createWorkReportReceiptRetentionClock(() => wall, () => elapsed);
    wall += 4 * day;
    elapsed += 1_000;
    expect(nowForRetention().getTime()).toBe(10 * day + 1_000);
    wall = 9 * day;
    expect(nowForRetention().getTime()).toBe(wall);
  });

  it('marks UTC stamps in either direction without changing the committed time', () => {
    let wall = 10 * day;
    let elapsed = 0;
    const clock = createWorkReportReceiptRetentionClock(() => wall, () => elapsed);
    expect(clock.recordCommitTime()).toEqual({ time: new Date(wall), needsProtection: false });
    wall -= 8 * day;
    expect(clock.recordCommitTime()).toEqual({ time: new Date(wall), needsProtection: true });
    wall += 16 * day;
    expect(clock.recordCommitTime()).toEqual({ time: new Date(wall), needsProtection: true });
    elapsed += 60_000;
    wall = 10 * day + elapsed;
    expect(clock.nowForRetention().getTime()).toBe(wall);
    expect(clock.recordCommitTime()).toEqual({ time: new Date(wall), needsProtection: false });
  });

  it('suspends pruning after elapsed time regresses without blocking a valid UTC commit stamp', () => {
    let wall = 10 * day;
    let elapsed = 0;
    const clock = createWorkReportReceiptRetentionClock(() => wall, () => elapsed);
    wall += minute;
    elapsed += minute;
    expect(clock.nowForRetention().getTime()).toBe(wall);
    elapsed -= 1;
    expect(clock.recordCommitTime()).toEqual({ time: new Date(wall), needsProtection: true });
    elapsed += 2;
    expect(clock.nowForRetention().getTime()).toBeNaN();
  });
});
