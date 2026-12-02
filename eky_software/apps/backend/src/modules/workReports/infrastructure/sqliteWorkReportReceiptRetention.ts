import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import {
  workReportReceiptRetentionMilliseconds, type WorkReportReceiptKey,
  type WorkReportReceiptRetentionCursor, type WorkReportReceiptRetentionResult,
} from '../application/workReportReceiptRetention.js';
import { assertWorkReportLocalReadAvailable, markWorkReportConnectionUnresolved } from './sqliteWorkReportOriginals.js';
import { readWorkReportReceiptElapsed } from './sqliteWorkReportReceiptElapsedClock.js';
import { boundedTextColumn, readActorId, readLocalTime, readUuid } from './workReportSnapshotSqliteValues.js';

const batchSize = 500;

export interface WorkReportReceiptRetentionInput {
  readonly companyId: string;
  /** The runtime holds exclusive maintenance admission for the whole call. */
  isCurrent(): boolean;
  /** Return true for receipts still needed to resolve an operation in this workspace. */
  isProtected(key: WorkReportReceiptKey): boolean;
  /** Reserve all keys atomically in the same-runtime write admission gate. */
  reserveRetired(keys: readonly WorkReportReceiptKey[]): boolean;
  readonly after?: WorkReportReceiptRetentionCursor;
}

export class WorkReportReceiptRetentionError extends Error {
  constructor(readonly reason: 'unavailable' | 'failed' | 'outcomeUnknown') {
    super('workReportReceiptRetention:' + reason);
    this.name = 'WorkReportReceiptRetentionError';
  }
}

function assertCurrent(input: WorkReportReceiptRetentionInput): void {
  try {
    if (input.isCurrent() === true) return;
  } catch {
    // Do not surface runtime internals in a maintenance failure.
  }
  throw new WorkReportReceiptRetentionError('unavailable');
}

function canonicalTime(milliseconds: number): string | undefined {
  if (!Number.isFinite(milliseconds)) return undefined;
  const date = new Date(milliseconds);
  if (!Number.isFinite(date.getTime())) return undefined;
  const value = date.toISOString();
  return value.length === 24 ? value : undefined;
}

export class SqliteWorkReportReceiptRetention {
  private readonly now: () => Date;
  private readonly observeElapsed: () => number;

  constructor(private readonly database: DatabaseConnection, options?: {
    now?: () => Date;
    observeElapsed?: () => number;
  }) {
    this.now = options?.now ?? (() => new Date());
    this.observeElapsed = options?.observeElapsed ?? (() => readWorkReportReceiptElapsed(this.database));
  }

  pruneBatch(input: WorkReportReceiptRetentionInput): WorkReportReceiptRetentionResult {
    assertCurrent(input);
    try {
      assertWorkReportLocalReadAvailable(this.database);
    } catch {
      throw new WorkReportReceiptRetentionError('unavailable');
    }

    try {
      this.database.exec('BEGIN IMMEDIATE');
      const result = this.pruneInTransaction(input);
      if (result.status !== 'pruned') {
        this.rollback();
        return result;
      }
      assertCurrent(input);
      try {
        this.database.exec('COMMIT');
      } catch (error) {
        if (!this.database.inTransaction) throw this.unresolved();
        throw error;
      }
      if (this.database.inTransaction) throw new WorkReportReceiptRetentionError('failed');
      return result;
    } catch (error) {
      if (this.database.inTransaction && !(error instanceof WorkReportReceiptRetentionError && error.reason === 'outcomeUnknown')) {
        this.rollback();
      }
      if (error instanceof WorkReportReceiptRetentionError) throw error;
      throw new WorkReportReceiptRetentionError('failed');
    }
  }

  private pruneInTransaction(input: WorkReportReceiptRetentionInput): WorkReportReceiptRetentionResult {
    const { companyId, after } = input;
    const identity = this.database.prepare<[string]>(`
      SELECT 1 FROM local_runtime_identity WHERE singleton_key = 'local-runtime' AND company_id = ?
    `).get(companyId);
    if (identity === undefined) throw new WorkReportReceiptRetentionError('unavailable');

    const observed = this.observeElapsed();
    const start = this.now().getTime();
    const now = canonicalTime(start);
    const cutoff = canonicalTime(start - workReportReceiptRetentionMilliseconds);
    if (now === undefined || cutoff === undefined) return { status: 'clockUncertain', deleted: 0 };
    // A guarded future stamp belongs to a known displaced commit. It cannot
    // enter this batch anyway: candidates still need to meet the UTC cutoff.
    const hasUnknownFutureReceipt = this.database.prepare<[string, string]>(`
      SELECT 1 FROM work_report_mutation_receipts
      WHERE company_id = ? AND retention_not_before_ms IS NULL AND committed_at > ? LIMIT 1
    `).get(companyId, now) !== undefined;
    if (hasUnknownFutureReceipt) return { status: 'clockUncertain', deleted: 0 };

    // Unready elapsed-time guards cannot consume the ordinary scan at startup.
    // Query each indexed lane separately so no residual scan or sort is needed.
    const keys = after?.guarded === true ? [] : this.readCandidates(companyId, cutoff, false, batchSize, after);
    if (keys.length < batchSize) {
      keys.push(...this.readCandidates(companyId, cutoff, true, batchSize - keys.length,
        after?.guarded === true ? after : undefined));
    }
    const eligible: typeof keys = [];
    try {
      for (const key of keys) {
        const { reportId, mutationId, actorId } = key;
        if (key.notBefore !== null) {
          if (typeof key.notBefore !== 'number' || !Number.isSafeInteger(key.notBefore) ||
            key.notBefore < workReportReceiptRetentionMilliseconds ||
            key.notBefore - workReportReceiptRetentionMilliseconds > observed) return { status: 'guardUnavailable', deleted: 0 };
          if (observed < key.notBefore) continue;
        }
        const protectedReceipt = input.isProtected({ reportId, mutationId, actorId });
        if (typeof protectedReceipt !== 'boolean') return { status: 'guardUnavailable', deleted: 0 };
        if (!protectedReceipt) eligible.push(key);
      }
    } catch {
      return { status: 'guardUnavailable', deleted: 0 };
    }
    assertCurrent(input);
    if (eligible.length !== 0) {
      try {
        const reserved = input.reserveRetired(eligible.map(({ reportId, mutationId, actorId }) =>
          ({ reportId, mutationId, actorId })));
        if (reserved === false) return { status: 'guardExhausted', deleted: 0 };
        if (reserved !== true) return { status: 'guardUnavailable', deleted: 0 };
      } catch {
        return { status: 'guardUnavailable', deleted: 0 };
      }
    }
    assertCurrent(input);
    const deleteReceipt = this.database.prepare<[string, string, string, string, string]>(`
      DELETE FROM work_report_mutation_receipts
      WHERE company_id = ? AND report_id = ? AND mutation_id = ? AND actor_id = ? AND committed_at = ?
    `);
    for (const key of eligible) {
      if (deleteReceipt.run(companyId, key.reportId, key.mutationId, key.actorId, key.committedAt).changes !== 1) {
        throw new WorkReportReceiptRetentionError('failed');
      }
    }
    // An observed backwards clock step invalidates this cutoff. A forward
    // step cannot expand it because the cutoff was fixed before the batch.
    if (!(this.now().getTime() >= start)) return { status: 'clockUncertain', deleted: 0 };

    const last = keys.length === batchSize ? keys[batchSize - 1] : undefined;
    return last === undefined ? { status: 'pruned', deleted: eligible.length } : {
      status: 'pruned',
      deleted: eligible.length,
      next: { guarded: last.guarded, committedAt: last.committedAt, reportId: last.reportId, mutationId: last.mutationId },
    };
  }

  private readCandidates(
    companyId: string, cutoff: string, guarded: boolean, limit: number, after?: WorkReportReceiptRetentionCursor,
  ) {
    return this.database.prepare<(string | number)[], Record<string, unknown>>(`
      SELECT ${boundedTextColumn('report_id', 36)}, ${boundedTextColumn('mutation_id', 36)},
             ${boundedTextColumn('actor_id', 600)}, ${boundedTextColumn('committed_at', 24)},
             CASE WHEN retention_not_before_ms IS NULL THEN NULL
                  WHEN typeof(retention_not_before_ms) = 'integer' THEN retention_not_before_ms
                  ELSE -1 END AS retention_not_before_ms
      FROM work_report_mutation_receipts AS receipt
      WHERE company_id = ? AND committed_at <= ?
        AND retention_not_before_ms ${guarded ? 'IS NOT NULL' : 'IS NULL'}
      ${after === undefined ? '' : 'AND (committed_at, report_id, mutation_id) > (?, ?, ?)'}
      ORDER BY receipt.committed_at, receipt.report_id, receipt.mutation_id LIMIT ?
    `).all(companyId, cutoff, ...(after === undefined ? [] : [after.committedAt, after.reportId, after.mutationId]), limit)
      .map(row => ({
        guarded,
        reportId: readUuid(row.report_id),
        mutationId: readUuid(row.mutation_id),
        actorId: readActorId(row.actor_id, companyId),
        committedAt: readLocalTime(row.committed_at),
        notBefore: row.retention_not_before_ms,
      }));
  }

  private rollback(): void {
    try {
      this.database.exec('ROLLBACK');
      if (!this.database.inTransaction) return;
    } catch {
      // The runtime must dispose of or resolve the connection before reuse.
    }
    throw this.unresolved();
  }

  private unresolved(): WorkReportReceiptRetentionError {
    markWorkReportConnectionUnresolved(this.database);
    return new WorkReportReceiptRetentionError('outcomeUnknown');
  }
}
