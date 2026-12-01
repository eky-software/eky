import {
  getWorkReportReadErrorCode, getWorkReportSaveErrorCode, WorkReportSaveRejected, workReportSaveLimits,
  type WorkReportDetail, type WorkReportFieldError, type WorkReportSaveApi, type WorkReportSaveCommand,
  type WorkReportSaveErrorCode, type WorkReportSaveReceipt, type WorkReportSaveSection,
  type WorkReportsApi, type WorkReportViewContext,
} from '@eky/api-client';

const debounceMs = 1_800;
const resolutionMs = 120_000;
const pollDelays = [1_000, 2_000, 5_000, 10_000] as const;

export type SavePhase = 'clean' | 'waiting' | 'saving' | 'invalid' | 'checking' | 'unresolved' |
  'conflict' | 'failed' | 'paused';

export interface SaveSectionSnapshot<Value> {
  value: Value;
  confirmed: Value;
  revision: string | null;
  phase: SavePhase;
  error: WorkReportSaveErrorCode | undefined;
  fields: readonly WorkReportFieldError[];
  pending: boolean;
  closed: boolean;
  remote: WorkReportDetail | undefined;
  busy: boolean;
}

interface Options<Value> {
  api: WorkReportSaveApi & Pick<WorkReportsApi, 'getWorkReport'>;
  reportId: string;
  context: WorkReportViewContext;
  section: WorkReportSaveSection;
  initial: Value;
  revision: string | null;
  createId(): string;
  equal(left: Value, right: Value): boolean;
  valid(value: Value): boolean;
  command(value: Value, revision: string | null, mutationId: string): WorkReportSaveCommand;
  read(report: WorkReportDetail): { value: Value; revision: string | null };
  readRevision(report: WorkReportDetail): string | null;
  matchesConfirmed(report: WorkReportDetail, confirmed: Value): boolean;
  matches(report: WorkReportDetail, command: WorkReportSaveCommand): boolean;
  onConfirmed(value: Value, revision: string | null, current?: WorkReportDetail): void;
  changed(): void;
  contextChanged(): void;
  canRequest(): boolean;
  canWrite(): boolean;
}

interface Pending<Value> {
  readonly command: WorkReportSaveCommand;
  readonly value: Value;
  readonly deadline: number;
  closed: boolean;
  mutationConflict: boolean;
  checkedCurrent: boolean;
}

export function createWorkReportSaveSection<Value>(options: Options<Value>) {
  const { api, reportId, context, section } = options;
  const lifetime = new AbortController();
  let value = options.initial;
  let confirmed = value;
  let revision = options.revision;
  let phase: SavePhase = 'clean';
  let error: WorkReportSaveErrorCode | undefined;
  let fields: readonly WorkReportFieldError[] = [];
  let pending: Pending<Value> | undefined;
  let remote: WorkReportDetail | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let scheduledPoll: { index: number; dueAt: number } | undefined;
  let working = false;
  let editedAt = 0;

  const canRequest = () => !lifetime.signal.aborted && options.canRequest();
  const canWrite = () => canRequest() && options.canWrite();
  const current = (attempt: Pending<Value>) => canRequest() && pending === attempt;
  const clean = () => options.equal(value, confirmed);
  function clearTimer() { clearTimeout(timer); timer = undefined; scheduledPoll = undefined; }
  function setPhase(next: SavePhase) { phase = next; options.changed(); }

  function schedule() {
    clearTimer();
    if (!canRequest() || pending !== undefined) return;
    if (clean()) return setPhase('clean');
    if (!options.valid(value)) return setPhase('invalid');
    if (canWrite()) {
      timer = setTimeout(() => { void send(); }, Math.max(0, debounceMs - (performance.now() - editedAt)));
    }
    setPhase('waiting');
  }

  function confirm(attempt: Pending<Value>, nextRevision: string | null, manualContinuation: boolean) {
    confirmed = attempt.value;
    revision = nextRevision;
    pending = undefined;
    error = undefined;
    remote = undefined;
    options.onConfirmed(confirmed, revision);
    if (manualContinuation && !clean()) setPhase('paused');
    else schedule();
  }

  function readSignal(remainingMs: number = workReportSaveLimits.readMs): AbortSignal {
    return AbortSignal.any([lifetime.signal, AbortSignal.timeout(Math.max(1, Math.ceil(remainingMs)))]);
  }

  function stale(cause: unknown): boolean {
    if (getWorkReportSaveErrorCode(cause) !== 'WR_CONTEXT_CHANGED' &&
      getWorkReportReadErrorCode(cause) !== 'WR_CONTEXT_CHANGED') return false;
    options.contextChanged();
    return true;
  }

  async function send() {
    if (!canWrite() || pending || working || clean() || !options.valid(value)) return;
    clearTimer();
    const snapshot = structuredClone(value);
    const command = options.command(snapshot, revision, options.createId());
    const attempt: Pending<Value> = {
      command, value: snapshot, deadline: performance.now() + resolutionMs, closed: false, mutationConflict: false, checkedCurrent: false,
    };
    pending = attempt;
    error = undefined;
    fields = [];
    setPhase('saving');
    try {
      const receipt = await api.saveWorkReportSection(reportId, command, context, lifetime.signal);
      if (current(attempt)) confirm(attempt, receipt.revision, false);
    } catch (cause) {
      if (!current(attempt)) return;
      error = getWorkReportSaveErrorCode(cause);
      if (error === 'WR_CONTEXT_CHANGED') {
        stale(cause);
      } else if (error === 'WR_REVISION_CONFLICT') {
        pending = undefined;
        setPhase('conflict');
      } else if (error !== undefined && definiteRejections.has(error)) {
        pending = undefined;
        if (error === 'WR_VALIDATION_FAILED' && !options.equal(value, attempt.value)) {
          error = undefined;
          schedule();
        } else {
          fields = cause instanceof WorkReportSaveRejected ? cause.fieldErrors : [];
          setPhase('failed');
        }
      } else {
        attempt.mutationConflict = error === 'WR_MUTATION_CONFLICT';
        schedulePoll(attempt, 0);
      }
    }
  }

  function schedulePoll(attempt: Pending<Value>, index: number, resumeAt?: number) {
    if (!current(attempt)) return;
    clearTimer();
    const now = performance.now();
    const remaining = attempt.deadline - now;
    if (remaining <= 0) return setPhase('unresolved');
    const dueAt = resumeAt ?? now + (pollDelays[Math.min(index, pollDelays.length - 1)] ?? 10_000);
    const wait = Math.max(0, dueAt - now);
    scheduledPoll = { index, dueAt };
    if (remaining <= wait) {
      timer = setTimeout(() => { clearTimer(); setPhase('unresolved'); }, remaining);
    } else {
      timer = setTimeout(() => { void check(attempt, false, index); }, wait);
    }
    setPhase('checking');
  }

  async function check(attempt: Pending<Value>, manual: boolean, index = 0, close = false) {
    if (!current(attempt) || working || (close && !canWrite())) return;
    // A manual read can interrupt, but must not consume, the next automatic poll.
    const interruptedPoll = manual && !close && performance.now() < attempt.deadline ? scheduledPoll : undefined;
    clearTimer();
    working = true;
    setPhase('checking');
    let next: 'poll' | 'unresolved' | 'done' = 'unresolved';
    const remaining = () => Math.min(workReportSaveLimits.readMs, manual && interruptedPoll === undefined
      ? workReportSaveLimits.readMs : attempt.deadline - performance.now());
    try {
      if (close && !attempt.closed) {
        await api.closeWorkReportSave(reportId, attempt.command.mutationId, context, lifetime.signal);
        if (!current(attempt)) return;
        attempt.closed = true;
      }
      if (remaining() <= 0) return;
      const result = await api.getWorkReportSaveResult(reportId, attempt.command.mutationId, section, context, readSignal(remaining()));
      if (!current(attempt)) return;
      if ((result.status === 'committed' && !attempt.mutationConflict) ||
        attempt.closed && result.status !== 'running') {
        if (remaining() <= 0) return;
        const detail = await api.getWorkReport(reportId, context, readSignal(remaining()));
        if (!current(attempt)) return;
        reconcile(attempt, detail, result.status === 'committed' && !attempt.mutationConflict ? result.receipt : undefined);
        next = 'done';
      } else {
        if (!manual) next = 'poll';
        if (result.status === 'unknown' && !attempt.checkedCurrent && remaining() > 0) {
          attempt.checkedCurrent = true;
          // A current-state read is informative, but cannot release this unresolved writer.
          const detail = await api.getWorkReport(reportId, context, readSignal(remaining()));
          if (current(attempt) && options.matches(detail, attempt.command)) remote = detail;
        }
      }
    } catch (cause) {
      if (!current(attempt)) return;
      error = getWorkReportSaveErrorCode(cause);
      if (!stale(cause) && !manual) next = 'poll';
    } finally {
      working = false;
      if (next === 'done') options.changed();
      else if (current(attempt)) {
        if (interruptedPoll !== undefined) schedulePoll(attempt, interruptedPoll.index, interruptedPoll.dueAt);
        else if (next === 'poll') schedulePoll(attempt, index + 1);
        else setPhase('unresolved');
      }
    }
  }

  function reconcile(attempt: Pending<Value>, detail: WorkReportDetail, receipt?: WorkReportSaveReceipt) {
    const remoteRevision = options.readRevision(detail);
    if ((receipt === undefined || receipt.revision === remoteRevision) && options.matches(detail, attempt.command)) {
      confirm(attempt, remoteRevision, attempt.closed);
      return;
    }
    if (attempt.closed && receipt === undefined && revision === remoteRevision &&
      options.matchesConfirmed(detail, confirmed)) {
      pending = undefined;
      error = undefined;
      remote = undefined;
      if (clean()) setPhase('clean');
      else setPhase('paused');
      return;
    }
    // A committed receipt or proven close resolves the writer, not the disagreement.
    pending = undefined;
    remote = detail;
    error = 'WR_REVISION_CONFLICT';
    setPhase('conflict');
  }

  async function loadCurrent(retry = false) {
    if (!canRequest() || pending || working) return;
    working = true;
    options.changed();
    try {
      const detail = await api.getWorkReport(reportId, context, readSignal());
      if (!canRequest()) return;
      if (!retry || options.readRevision(detail) !== revision) {
        remote = detail;
        if (retry) {
          error = 'WR_REVISION_CONFLICT';
          phase = 'conflict';
        }
      } else {
        working = false;
        await send();
      }
    } catch (cause) {
      if (canRequest()) stale(cause);
    } finally {
      working = false;
      if (!lifetime.signal.aborted) options.changed();
    }
  }

  return {
    snapshot(): SaveSectionSnapshot<Value> {
      return { value, confirmed, revision, phase, error, fields, pending: pending !== undefined,
        closed: pending?.closed === true, remote, busy: working };
    },
    change(next: Value, immediate = false) {
      if (!canWrite() || options.equal(value, next)) return;
      value = next;
      editedAt = performance.now();
      if (pending || phase === 'conflict' || phase === 'failed' &&
        error !== 'WR_VALIDATION_FAILED' && error !== 'WR_REQUEST_TOO_LARGE' &&
        error !== 'WR_CLIENT_REQUEST_TOO_LARGE') {
        options.changed();
        return;
      }
      fields = [];
      error = undefined;
      schedule();
      if (immediate) void send();
    },
    flush() { if (phase === 'waiting') void send(); },
    refreshWriteAvailability() {
      if (phase !== 'waiting') return;
      if (canWrite()) schedule();
      else clearTimer();
    },
    check() { if (pending && phase !== 'saving') void check(pending, true); },
    close() { if (pending && phase !== 'saving') void check(pending, true, 0, true); },
    retry() {
      if ((phase === 'failed' && error !== undefined && retryableRejections.has(error) || phase === 'paused') &&
        !clean() && options.valid(value)) void loadCurrent(true);
    },
    loadCurrent() { if (phase === 'conflict') void loadCurrent(); },
    acceptCurrent() {
      if (!canRequest() || pending || working || remote === undefined) return;
      const currentDetail = remote;
      const saved = options.read(currentDetail);
      confirmed = value = saved.value;
      revision = saved.revision;
      remote = undefined;
      error = undefined;
      fields = [];
      options.onConfirmed(confirmed, revision, currentDetail);
      setPhase('clean');
    },
    discard(allowConflict = false) {
      if (pending || working || phase === 'conflict' && !allowConflict) return;
      clearTimer();
      value = confirmed;
      error = undefined;
      fields = [];
      remote = undefined;
      setPhase('clean');
    },
    suspend() {
      clearTimer();
      if (pending) phase = 'unresolved';
    },
    dispose() { clearTimer(); lifetime.abort(); },
  };
}

const retryableRejections = new Set<WorkReportSaveErrorCode>(['WR_SAVE_FAILED', 'WR_STORAGE_FULL', 'WR_WRITE_UNAVAILABLE']);
const definiteRejections = new Set<WorkReportSaveErrorCode>([
  ...retryableRejections, 'WR_INVALID_REQUEST', 'WR_VALIDATION_FAILED', 'WR_REQUEST_TOO_LARGE',
  'WR_CLIENT_REQUEST_TOO_LARGE', 'WR_FORBIDDEN', 'WR_NOT_FOUND',
]);
