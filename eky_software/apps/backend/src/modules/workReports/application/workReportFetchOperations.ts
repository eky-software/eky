import { randomUUID } from 'node:crypto';
import { type WorkReportFetchAuthority, WorkReportFetchAdmissionError } from './workReportFetchAdmission.js';

const retentionMs = 60 * 60_000;
const maximumResults = 20;
export const workReportFetchTimeLimitMs = 15 * 60_000;
export const workReportFetchReportLimit = 1_000;
const stopReasons = ['WR_FETCH_CANCELLED', 'WR_FETCH_TIME_LIMIT', 'WR_FETCH_REPORT_LIMIT', 'WR_FETCH_REQUEST_LIMIT', 'WR_FETCH_CONTEXT_ENDED'] as const;
type StopReason = typeof stopReasons[number];
type CompletionFailure = 'WR_FETCH_STORAGE_FULL' | 'WR_FETCH_LOCAL_SAVE_FAILED' | 'WR_FETCH_INTERNAL_ERROR';
export type WorkReportFetchReason = StopReason | CompletionFailure | 'WR_FETCH_AUTH_REQUIRED' | 'WR_FETCH_ACCESS_DENIED' |
  'WR_FETCH_SOURCE_MISMATCH' | 'WR_FETCH_NETWORK_FAILED' | 'WR_FETCH_PAGE_TIMEOUT' | 'WR_FETCH_RATE_LIMITED' |
  'WR_FETCH_SERVICE_UNAVAILABLE' | 'WR_FETCH_VERSION_UNSUPPORTED' | 'WR_FETCH_CURSOR_INVALID' |
  'WR_FETCH_RESPONSE_INVALID' | 'WR_FETCH_REPORT_INVALID' | 'WR_FETCH_ORIGINAL_CONFLICT';

export interface WorkReportFetchStatus {
  readonly operationId: string;
  readonly statusVersion: number;
  readonly state: 'running' | 'stopping' | 'completed' | 'stopped' | 'failed';
  readonly newReportCount: number;
  readonly duplicateReportCount: number;
  readonly reasonCode: WorkReportFetchReason | null;
  readonly writeOutcomePending: boolean;
  readonly completionErrorCode: CompletionFailure | null;
}

export interface WorkReportFetchRun {
  readonly operationId: string;
  readonly signal: AbortSignal;
  isCurrent(): boolean;
  addConfirmed(imported: number, duplicates: number): void;
  stop(reason: WorkReportFetchReason, stage?: 'cloudSession'): void;
  // An uncertain transaction keeps the operation live until its owner provides proof.
  writeUncertain(): void;
  resolveWrite(imported: number, duplicates: number): void;
  completionFailed(code: CompletionFailure): void;
}

export type ObserveOfficeOpenFailure = (reason: WorkReportFetchReason, correlationId: string, durationMs: number) => void;

type Runner = (run: WorkReportFetchRun, scope: WorkReportFetchAuthority) => Promise<void>;
interface Active {
  scope: WorkReportFetchAuthority;
  status: WorkReportFetchStatus;
  controller: AbortController;
  startedAt: number;
  correlationId: string;
  failureStage?: 'cloudSession';
  deadline: number;
  runnerEnded: boolean;
  timer?: ReturnType<typeof setTimeout>;
  done: Promise<void>;
  finish(): void;
}
type Result = { authorityKey: string; snapshot: WorkReportFetchStatus; ended: number };

export function createWorkReportFetchOperations(
  run: Runner, now: () => number = () => performance.now(), observeOfficeOpenFailure?: ObserveOfficeOpenFailure,
) {
  const results = new Map<string, Result>();
  let active: Active | undefined;
  let closed = false;

  function update(op: Active, changes: Partial<Omit<WorkReportFetchStatus, 'operationId' | 'statusVersion'>>) {
    op.status = Object.freeze({ ...op.status, ...changes, statusVersion: op.status.statusVersion + 1 });
  }
  function prune() {
    const cutoff = now() - retentionMs;
    for (const [id, item] of results) {
      if (item.ended > cutoff && results.size <= maximumResults) break;
      results.delete(id);
    }
  }
  function stop(op: Active, reasonCode: WorkReportFetchReason, stage?: 'cloudSession') {
    if (op !== active || op.status.state !== 'running') return;
    if (stage) op.failureStage = stage;
    update(op, { state: 'stopping', reasonCode });
    op.controller.abort();
  }
  function current(op: Active) {
    if (op !== active || op.status.state !== 'running') return false;
    try {
      if (closed || !op.scope.isCurrent()) stop(op, 'WR_FETCH_CONTEXT_ENDED');
    } catch {
      stop(op, 'WR_FETCH_INTERNAL_ERROR');
    }
    if (now() >= op.deadline) stop(op, 'WR_FETCH_TIME_LIMIT');
    return op === active && op.status.state === 'running';
  }
  function finish(op: Active) {
    if (op !== active || !op.runnerEnded || op.status.writeOutcomePending) return;
    current(op);
    if (op !== active || op.status.writeOutcomePending) return;
    const { reasonCode, completionErrorCode } = op.status;
    const stopped = stopReasons.some(code => code === reasonCode);
    update(op, { state: !reasonCode ? 'completed' : stopped && !completionErrorCode ? 'stopped' : 'failed' });
    clearTimeout(op.timer);
    active = undefined;
    results.set(op.status.operationId, { authorityKey: op.scope.key, snapshot: op.status, ended: now() });
    prune();
    op.finish();
    if (op.failureStage === 'cloudSession' && op.status.state === 'failed' && reasonCode &&
        completionErrorCode === null && op.status.newReportCount === 0 && op.status.duplicateReportCount === 0) {
      try { observeOfficeOpenFailure?.(reasonCode, op.correlationId, Math.max(0, Math.floor(now() - op.startedAt))); }
      catch { /* The retained fetch outcome is authoritative even when diagnostics cannot be written. */ }
    }
  }
  function addConfirmed(op: Active, imported: number, duplicates: number, resolving = false) {
    if (op !== active || (resolving && !op.status.writeOutcomePending)) return;
    const newReportCount = op.status.newReportCount + imported;
    const duplicateReportCount = op.status.duplicateReportCount + duplicates;
    if (!Number.isSafeInteger(imported) || !Number.isSafeInteger(duplicates) || imported < 0 || duplicates < 0 ||
        newReportCount + duplicateReportCount > workReportFetchReportLimit) throw Error('Invalid confirmed work report counts.');
    if (resolving || imported || duplicates) update(op, { newReportCount, duplicateReportCount,
      ...(resolving ? { writeOutcomePending: false } : {}) });
    if (resolving) finish(op);
  }
  function lookup(id: string) {
    const op = active;
    if (op?.status.operationId === id) {
      current(op);
      return { authorityKey: op.scope.key, snapshot: op.status };
    }
    prune();
    return results.get(id);
  }
  function read(scope: WorkReportFetchAuthority, id: string) {
    if (!scope.isCurrent() || closed) throw new WorkReportFetchAdmissionError('WR_FORBIDDEN');
    const item = lookup(id);
    if (item?.authorityKey !== scope.key) throw new WorkReportFetchAdmissionError('WR_FETCH_NOT_FOUND');
    return item.snapshot;
  }
  return {
    lookup, read,
    hasUnsettledOperation: () => active !== undefined,
    register(scope: WorkReportFetchAuthority, operationId: string): WorkReportFetchStatus {
      if (closed || !scope.isCurrent()) throw new WorkReportFetchAdmissionError('WR_FETCH_UNAVAILABLE');
      if (active || lookup(operationId)) throw new WorkReportFetchAdmissionError('WR_FETCH_BUSY');
      let finishPromise!: () => void;
      const done = new Promise<void>(resolve => { finishPromise = resolve; });
      const startedAt = now();
      const op: Active = { scope, status: Object.freeze({ operationId, statusVersion: 1, state: 'running', newReportCount: 0,
        duplicateReportCount: 0, reasonCode: null, writeOutcomePending: false, completionErrorCode: null }),
        controller: new AbortController(), startedAt, correlationId: randomUUID(), deadline: startedAt + workReportFetchTimeLimitMs, runnerEnded: false, done, finish: finishPromise };
      active = op;
      op.timer = setTimeout(() => stop(op, 'WR_FETCH_TIME_LIMIT'), workReportFetchTimeLimitMs);
      op.timer.unref();
      // Registration and ownership precede the first await. Runner exceptions can only settle this operation.
      void Promise.resolve().then(async () => {
        if (!current(op)) return;
        await run({ operationId, signal: op.controller.signal, isCurrent: () => current(op),
          addConfirmed: (n, d) => addConfirmed(op, n, d), stop: (reason, stage) => stop(op, reason, stage),
          writeUncertain() {
            if (op !== active || op.status.writeOutcomePending) return;
            stop(op, 'WR_FETCH_LOCAL_SAVE_FAILED');
            update(op, { writeOutcomePending: true });
          },
          resolveWrite: (n, d) => addConfirmed(op, n, d, true),
          completionFailed(code) {
            if (op !== active) return;
            if (!op.status.reasonCode) stop(op, code);
            else if (!op.status.completionErrorCode) update(op, { completionErrorCode: code });
          },
        }, scope);
      }).catch(() => stop(op, 'WR_FETCH_INTERNAL_ERROR')).finally(() => { op.runnerEnded = true; finish(op); });
      return op.status;
    },
    current(scope: WorkReportFetchAuthority) {
      if (!scope.isCurrent() || closed) throw new WorkReportFetchAdmissionError('WR_FORBIDDEN');
      if (active?.scope.key === scope.key) return read(scope, active.status.operationId);
      prune();
      let last: WorkReportFetchStatus | null = null;
      for (const item of results.values()) if (item.authorityKey === scope.key) last = item.snapshot;
      return last;
    },
    cancel(scope: WorkReportFetchAuthority, id: string) {
      read(scope, id);
      if (active?.status.operationId === id) stop(active, 'WR_FETCH_CANCELLED');
      return read(scope, id);
    },
    close() {
      closed = true;
      const pending = active;
      if (pending) stop(pending, 'WR_FETCH_CONTEXT_ENDED');
      return pending?.done ?? Promise.resolve();
    },
  };
}
