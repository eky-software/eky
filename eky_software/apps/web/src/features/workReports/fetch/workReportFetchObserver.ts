import { WorkReportFetchError, type WorkReportFetchApi, type WorkReportFetchStatus, type WorkReportViewContext } from '@eky/api-client';

type Phase = 'checking' | 'idle' | 'preparing' | 'starting' | 'observed' | 'cancelling' |
  'unknown' | 'missing' | 'prepareFailed' | 'permitInvalid' | 'unavailable' | 'forbidden' | 'changed';
type View = Readonly<{ phase: Phase; status: WorkReportFetchStatus | null }>;
type ReadContext = () => Promise<WorkReportViewContext | undefined>;
const retries = [5000, 10000, 30000] as const;
const activeOperation = (s: WorkReportFetchStatus | null) => s?.state === 'running' || s?.state === 'stopping';

export function mayStartFetch({ phase, status }: View): boolean {
  return phase === 'idle' || phase === 'missing' || phase === 'prepareFailed' || phase === 'permitInvalid' ||
    phase === 'unavailable' || (phase === 'observed' && !activeOperation(status));
}

function validProgress(previous: WorkReportFetchStatus, next: WorkReportFetchStatus) {
  if (next.statusVersion === previous.statusVersion) return (Object.keys(previous) as (keyof WorkReportFetchStatus)[])
    .every(key => previous[key] === next[key]);
  return activeOperation(previous) && next.newReportCount >= previous.newReportCount &&
    next.duplicateReportCount >= previous.duplicateReportCount &&
    (previous.state !== 'stopping' || next.state !== 'running' && next.state !== 'completed') &&
    (previous.reasonCode === null || next.reasonCode === previous.reasonCode) &&
    (previous.completionErrorCode === null || next.completionErrorCode === previous.completionErrorCode);
}

export function createWorkReportFetchObserver(api: WorkReportFetchApi, context: WorkReportViewContext, readContext: ReadContext) {
  let view: View = { phase: 'checking', status: null };
  let visible = false;
  let known: string | undefined;
  let retryCount = 0;
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function show(phase: Phase, status = view.status) {
    view = { phase, status };
    listeners.forEach(callback => callback());
  }
  function interrupt() {
    request?.abort();
    request = undefined;
    clearTimeout(timer);
    timer = undefined;
  }
  function begin() {
    interrupt();
    request = new AbortController();
    return request.signal;
  }
  function schedule(ms: number) { timer = setTimeout(() => { void read(known); }, ms); }
  function apply(next: WorkReportFetchStatus | null) {
    const previous = view.status;
    if (next && previous && previous.operationId === next.operationId) {
      if (next.statusVersion < previous.statusVersion) {
        if (view.phase !== 'observed') show('unknown');
        if (activeOperation(previous)) schedule(1000);
        return;
      }
      if (!validProgress(previous, next)) throw new WorkReportFetchError('invalidResponse');
    }
    known = next?.operationId;
    retryCount = 0;
    show(next === null ? 'idle' : 'observed', next);
    if (activeOperation(next)) schedule(1000);
  }
  function authorityFailure(error: unknown): boolean {
    if (!(error instanceof WorkReportFetchError)) return false;
    if (error.code === 'WR_CONTEXT_CHANGED') { show('changed', null); known = undefined; return true; }
    if (error.code === 'WR_FORBIDDEN' || error.code === 'localAccess') { show('forbidden', null); known = undefined; return true; }
    return false;
  }
  async function read(id?: string) {
    if (!visible) return;
    const signal = begin();
    try {
      const status = id ? await api.getWorkReportFetch(id, context, signal) : await api.getCurrentWorkReportFetch(context, signal);
      if (!signal.aborted) apply(status);
    } catch (error) {
      if (signal.aborted || authorityFailure(error)) return;
      if (id && error instanceof WorkReportFetchError && error.code === 'WR_FETCH_NOT_FOUND') {
        known = undefined;
        show('missing', null);
        return;
      }
      show('unknown');
      if (error instanceof WorkReportFetchError && (error.code === 'temporary' || error.code === 'WR_FETCH_STATUS_UNAVAILABLE') &&
          retryCount < retries.length) schedule(retries[retryCount++]!);
    } finally { if (request?.signal === signal) request = undefined; }
  }
  async function sameDocument(signal: AbortSignal) {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
    let finish!: () => void;
    const ended = new Promise<undefined>(resolve => {
      finish = () => resolve(undefined);
      if (limit.aborted) finish();
      else limit.addEventListener('abort', finish, { once: true });
    });
    const observed = await Promise.race([ended, readContext().catch(() => undefined)])
      .finally(() => limit.removeEventListener('abort', finish));
    if (signal.aborted) return false;
    if (observed === context) return true;
    known = undefined;
    show('changed', null);
    return false;
  }
  async function start() {
    if (!visible || !mayStartFetch(view)) return;
    const signal = begin();
    const id = crypto.randomUUID();
    known = undefined;
    retryCount = 0;
    show('preparing', null);
    let sent = false;
    try {
      if (!await sameDocument(signal) || signal.aborted) return;
      const permit = await api.prepareWorkReportFetch(id, context, signal);
      if (signal.aborted) return;
      if (!await sameDocument(signal) || signal.aborted) return;
      known = id;
      sent = true;
      show('starting');
      const status = await api.startWorkReportFetch(id, permit, context, signal);
      if (!signal.aborted) apply(status);
    } catch (error) {
      if (signal.aborted || authorityFailure(error)) return;
      const code = error instanceof WorkReportFetchError ? error.code : undefined;
      if (code === 'WR_FETCH_BUSY') { known = undefined; show('checking'); await read(); }
      else if (code === 'WR_FETCH_ALREADY_REGISTERED') { known = id; show('checking'); await read(id); }
      else if (code === 'WR_FETCH_START_PERMIT_INVALID' || code === 'WR_FETCH_UNAVAILABLE' || code === 'WR_FETCH_NOT_FOUND') {
        known = undefined;
        show(code === 'WR_FETCH_START_PERMIT_INVALID' ? 'permitInvalid' : code === 'WR_FETCH_NOT_FOUND' ? 'missing' : 'unavailable');
      } else if (sent) { show('unknown'); await read(id); }
      else show('prepareFailed');
    } finally { if (request?.signal === signal) request = undefined; }
  }
  async function cancel() {
    if (!visible || view.phase !== 'observed' || view.status?.state !== 'running') return;
    const id = view.status.operationId;
    const signal = begin();
    show('cancelling');
    try {
      if (!await sameDocument(signal) || signal.aborted) return;
      const status = await api.cancelWorkReportFetch(id, context, signal);
      if (!signal.aborted) apply(status);
    } catch (error) {
      if (signal.aborted || authorityFailure(error)) return;
      if (error instanceof WorkReportFetchError && error.code === 'WR_FETCH_NOT_FOUND') { known = undefined; show('missing', null); }
      else { show('unknown'); await read(id); }
    } finally { if (request?.signal === signal) request = undefined; }
  }
  return {
    snapshot: () => view, subscribe(callback: () => void) { listeners.add(callback); return () => { listeners.delete(callback); }; },
    start, cancel,
    check() {
      if (visible && !request && view.phase !== 'changed') { show('checking'); return read(known); }
    },
    setVisible(next: boolean) {
      if (visible === next) return;
      visible = next;
      interrupt();
      if (next) {
        const id = known && (view.status?.operationId !== known || activeOperation(view.status)) ? known : undefined;
        show('checking');
        void read(id);
      }
    },
  };
}

export type WorkReportFetchObserver = ReturnType<typeof createWorkReportFetchObserver>;

// Remember only the last workspace and document in this renderer. Closing the window drops the observation.
export function createWorkReportFetchTracking(api: WorkReportFetchApi, readContext: ReadContext) {
  let last: { workspaceId: string; context: WorkReportViewContext; observer: WorkReportFetchObserver } | undefined;
  return (workspaceId: string, context: WorkReportViewContext) => {
    if (!last || last.workspaceId !== workspaceId || last.context !== context) {
      last?.observer.setVisible(false);
      last = { workspaceId, context, observer: createWorkReportFetchObserver(api, context, readContext) };
    }
    return last.observer;
  };
}
