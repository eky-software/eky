import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import {
  maximumWorkReportReceiptElapsedMs, workReportReceiptRetentionMilliseconds,
} from '../application/workReportReceiptRetention.js';

export function readWorkReportReceiptElapsed(database: DatabaseConnection): number {
  const row = database.prepare<[], { observed_ms: unknown }>(`
    SELECT CASE WHEN typeof(observed_ms) = 'integer' THEN observed_ms END AS observed_ms
    FROM work_report_receipt_elapsed_clock WHERE singleton_key = 1
  `).get();
  const value = row?.observed_ms;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) ||
    value < 0 || value > maximumWorkReportReceiptElapsedMs) {
    throw new Error('workReportReceiptElapsedClockInvalid');
  }
  return value;
}

export function createSqliteWorkReportReceiptElapsedClock(
  database: DatabaseConnection, elapsed: () => number = () => performance.now(),
) {
  let base: { value: number; at: number } | undefined;
  let previous: number | undefined;
  let unavailable = false;

  function sample(): number | undefined {
    if (unavailable) return undefined;
    try {
      const value = elapsed();
      if (Number.isFinite(value) && value >= 0 && (previous === undefined || value >= previous)) {
        return previous = value;
      }
    } catch { /* An invalid elapsed clock contributes no further proof. */ }
    unavailable = true;
    return undefined;
  }

  function observe(): number {
    if (!database.inTransaction) throw new Error('workReportReceiptElapsedClockUnowned');
    const durable = readWorkReportReceiptElapsed(database);
    const at = sample();
    if (at === undefined) return durable;
    // Never translate the gap between processes from wall time. Start after
    // reading the last committed lower bound; repeated attempts do not add it twice.
    base ??= { value: durable, at };
    // Saturating the proof never accelerates expiry, even at the persisted ceiling.
    const increment = Math.min(maximumWorkReportReceiptElapsedMs - base.value, Math.floor(at - base.at));
    const observed = base.value + increment;
    if (observed <= durable) return durable;
    const written = database.prepare(`UPDATE work_report_receipt_elapsed_clock
      SET observed_ms = ? WHERE singleton_key = 1 AND observed_ms = ?`).run(observed, durable);
    if (written.changes !== 1) throw new Error('workReportReceiptElapsedClockNotWritten');
    return observed;
  }

  return {
    observe,
    protect(observed: number): number {
      const minimum = observed + workReportReceiptRetentionMilliseconds;
      if (!Number.isSafeInteger(minimum)) throw new Error('workReportReceiptElapsedClockInvalid');
      return minimum;
    },
    afterProtectedCommit(observed: number): void {
      // Delay ageing the newly protected receipt until COMMIT itself finished.
      const at = sample();
      if (at !== undefined) base = { value: observed, at };
    },
  };
}

export type SqliteWorkReportReceiptElapsedClock = ReturnType<typeof createSqliteWorkReportReceiptElapsedClock>;
