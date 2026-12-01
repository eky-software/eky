import type {
  RunWorkReportReceiptRetentionBatch, WorkReportReceiptRetentionCursor,
} from '../modules/workReports/application/workReportReceiptRetention.js';

const dailyIntervalMs = 24 * 60 * 60 * 1000;
const maximumBatchesPerSweep = 4;

export type WorkReportReceiptRetentionDeferredReason =
  | 'WR_RECEIPT_RETENTION_GUARD_LIMIT' | 'WR_RECEIPT_RETENTION_CLOCK_UNCERTAIN' | 'WR_RECEIPT_RETENTION_FAILED';

export function createWorkReportReceiptRetentionClock(
  wallNow = Date.now,
  elapsed = () => performance.now(),
) {
  const anchorElapsed = elapsed();
  const anchorWall = wallNow();
  let previousElapsed = anchorElapsed;
  let elapsedUnavailable = false;

  function elapsedWallTime(): number {
    if (elapsedUnavailable) return NaN;
    try {
      const current = elapsed();
      if (Number.isFinite(current) && current >= previousElapsed) {
        previousElapsed = current;
        return anchorWall + (current - anchorElapsed);
      }
    } catch { /* An untrusted elapsed clock must not advance receipt expiry. */ }
    elapsedUnavailable = true;
    return NaN;
  }

  return {
    recordCommitTime(): { time: Date; needsProtection: boolean } {
      const before = elapsedWallTime();
      const actual = wallNow();
      const after = elapsedWallTime();
      return { time: new Date(actual), needsProtection: !(
        actual >= Math.floor(before) && actual <= Math.ceil(after)
      ) };
    },
    nowForRetention(): Date {
      // A forward wall jump must not age receipts faster than elapsed time.
      return new Date(Math.min(wallNow(), elapsedWallTime()));
    },
  };
}

export function createWorkReportReceiptRetentionSchedule(options: {
  runBatch: RunWorkReportReceiptRetentionBatch;
  observeDeferred(reason: WorkReportReceiptRetentionDeferredReason): void;
  elapsed?: () => number;
}) {
  const elapsed = options.elapsed ?? (() => performance.now());
  let started = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let currentWork: Promise<void> = Promise.resolve();

  function observe(reason: WorkReportReceiptRetentionDeferredReason): void {
    try { options.observeDeferred(reason); } catch { /* Retention is independent of technical logging. */ }
  }

  function schedule(action: () => void, delay: number): void {
    if (stopped) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (stopped) return;
      currentWork = Promise.resolve().then(() => { if (!stopped) action(); })
        .catch(() => observe('WR_RECEIPT_RETENTION_FAILED'));
    }, delay);
    timer.unref();
  }

  function runBatch(sweepStarted: number, batchNumber: number, after?: WorkReportReceiptRetentionCursor): void {
    let next: WorkReportReceiptRetentionCursor | undefined;
    try {
      const result = options.runBatch({ isCurrent: () => !stopped, ...(after === undefined ? {} : { after }) });
      if (result.status === 'guardExhausted' || result.status === 'guardUnavailable') {
        stopped = true;
        observe(result.status === 'guardExhausted' ? 'WR_RECEIPT_RETENTION_GUARD_LIMIT' : 'WR_RECEIPT_RETENTION_FAILED');
        return;
      }
      if (result.status === 'clockUncertain') observe('WR_RECEIPT_RETENTION_CLOCK_UNCERTAIN');
      if (result.status === 'pruned' && result.next !== undefined) {
        if (batchNumber < maximumBatchesPerSweep) {
          schedule(() => runBatch(sweepStarted, batchNumber + 1, result.next), 0);
          return;
        }
        // Finish a bounded pass across daily ticks instead of rescanning a
        // protected prefix forever. A completed or invalid pass starts over.
        next = result.next;
      }
    } catch {
      observe('WR_RECEIPT_RETENTION_FAILED');
    }
    scheduleNextSweep(sweepStarted, next);
  }

  function scheduleNextSweep(previousStart: number, after?: WorkReportReceiptRetentionCursor): void {
    const remaining = Math.max(0, dailyIntervalMs - (elapsed() - previousStart));
    // Recheck on wake; elapsed time, not how long a timer was set for, gates the sweep.
    schedule(() => {
      const now = elapsed();
      if (now - previousStart < dailyIntervalMs) scheduleNextSweep(previousStart, after);
      else runBatch(now, 1, after);
    }, Math.ceil(remaining));
  }

  return {
    start(): void {
      if (started || stopped) return;
      started = true;
      schedule(() => runBatch(elapsed(), 1), 0);
    },
    async close(): Promise<void> {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      await currentWork;
    },
  };
}
