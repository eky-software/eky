import { randomUUID } from 'node:crypto';
import type { MessagePortMain } from 'electron';
import { isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';
import type { WorkReportFetchGrantScope } from './workReportFetchGrantPort.js';
import { record, uuid, validCursor, validProjection,
  type MainOfficeCapability, type OfficeProjection, type OpenMainOfficeCapability } from './workReportOfficeScope.js';

const maxBytes = 1024 * 1024;
const failures = {
  request_limit: 'WR_FETCH_REQUEST_LIMIT', sign_in_required: 'WR_FETCH_AUTH_REQUIRED', temporarily_unavailable: 'WR_FETCH_SERVICE_UNAVAILABLE',
  unauthorized: 'WR_FETCH_AUTH_REQUIRED', session_revoked: 'WR_FETCH_AUTH_REQUIRED',
  user_unavailable: 'WR_FETCH_AUTH_REQUIRED', user_disabled: 'WR_FETCH_AUTH_REQUIRED',
  forbidden: 'WR_FETCH_ACCESS_DENIED', context_mismatch: 'WR_FETCH_SOURCE_MISMATCH', source_mismatch: 'WR_FETCH_SOURCE_MISMATCH',
  network_unavailable: 'WR_FETCH_NETWORK_FAILED', request_timeout: 'WR_FETCH_PAGE_TIMEOUT', rate_limited: 'WR_FETCH_RATE_LIMITED',
  service_unavailable: 'WR_FETCH_SERVICE_UNAVAILABLE', internal_error: 'WR_FETCH_INTERNAL_ERROR',
  unsupported_response_version: 'WR_FETCH_VERSION_UNSUPPORTED', invalid_cursor: 'WR_FETCH_CURSOR_INVALID',
  invalid_request: 'WR_FETCH_RESPONSE_INVALID', response_invalid: 'WR_FETCH_RESPONSE_INVALID', pagination_invalid: 'WR_FETCH_RESPONSE_INVALID',
  stored_report_invalid: 'WR_FETCH_REPORT_INVALID', context_ended: 'WR_FETCH_CONTEXT_ENDED',
} as const;
type Failure = typeof failures[keyof typeof failures];
const isFailure = (value: unknown): value is Failure => Object.values(failures).some(code => code === value);
const openingFailures = [
  'WR_FETCH_AUTH_REQUIRED', 'WR_FETCH_ACCESS_DENIED', 'WR_FETCH_SOURCE_MISMATCH', 'WR_FETCH_NETWORK_FAILED',
  'WR_FETCH_PAGE_TIMEOUT', 'WR_FETCH_RATE_LIMITED', 'WR_FETCH_SERVICE_UNAVAILABLE', 'WR_FETCH_VERSION_UNSUPPORTED',
  'WR_FETCH_RESPONSE_INVALID', 'WR_FETCH_INTERNAL_ERROR',
] as const satisfies readonly Failure[];
type OpeningFailure = typeof openingFailures[number];
const isOpeningFailure = (value: unknown): value is OpeningFailure => openingFailures.some(code => code === value);
function readFailure(error: unknown): Failure {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && Object.hasOwn(failures, error.code)) {
    return failures[error.code as keyof typeof failures];
  }
  return 'WR_FETCH_INTERNAL_ERROR';
}
const unavailable = () => new Error('WORK_REPORT_OFFICE_UNAVAILABLE');
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

// Only the utility with an admitted local operation can open a capability on this private port.
export function startMainWorkReportOfficePort(port: MessagePortMain, open: OpenMainOfficeCapability, runtimeGeneration: string) {
  type Active = { id: string; stop: AbortController; capability?: MainOfficeCapability; reading: boolean; unlisten?(): void };
  let closed = false;
  let active: Active | undefined;
  function send(value: unknown) {
    try { port.postMessage(value); } catch { close(); }
  }
  function finish(op: Active, notify: boolean, reason: Failure = 'WR_FETCH_CONTEXT_ENDED') {
    if (active !== op) return;
    active = undefined;
    op.unlisten?.();
    op.stop.abort();
    if (notify && !closed) send({ type: 'ended', id: op.id, reason });
  }
  function close() {
    if (closed) return;
    closed = true;
    if (active) finish(active, false);
    port.off('message', onMessage); port.off('close', close); port.close();
  }
  function current(op: Active) {
    try {
      return !closed && active === op && op.capability !== undefined && !op.capability.signal.aborted && op.capability.isCurrent();
    } catch { return false; }
  }
  async function start(id: string, operationId: string, openingDocument?: string) {
    const op: Active = { id, stop: new AbortController(), reading: false };
    active = op;
    try {
      const capability = openingDocument === undefined ? await open(operationId, op.stop.signal) : await open(operationId, op.stop.signal, openingDocument);
      if (active !== op) return;
      if (!capability || !validProjection(capability.scope) || capability.scope.runtime.generationId !== runtimeGeneration) {
        finish(op, true);
        return;
      }
      op.capability = capability;
      const revoked = () => finish(op, true);
      capability.signal.addEventListener('abort', revoked, { once: true });
      op.unlisten = () => capability.signal.removeEventListener('abort', revoked);
      if (!current(op)) { finish(op, true); return; }
      send({ type: 'opened', id, scope: capability.scope });
    } catch (error) {
      if (active !== op) return;
      const reason = readFailure(error);
      if (reason === 'WR_FETCH_CONTEXT_ENDED') { finish(op, true); return; }
      finish(op, false);
      if (!closed) send({ type: 'openFailed', id, reason: isOpeningFailure(reason) ? reason : 'WR_FETCH_INTERNAL_ERROR' });
    }
  }
  async function page(op: Active, requestId: string, cursor: string | null) {
    op.reading = true;
    try {
      if (!op.capability || !current(op)) throw unavailable();
      const bytes = await op.capability.readPage(cursor, op.stop.signal, () => finish(op, true, 'WR_FETCH_AUTH_REQUIRED'));
      if (!current(op)) { finish(op, true); return; }
      if (!(bytes instanceof Uint8Array) || bytes.byteLength > maxBytes) { finish(op, true, 'WR_FETCH_RESPONSE_INVALID'); return; }
      // Copy just the bounded page; a Buffer may otherwise share unrelated memory in a larger backing store.
      send({ type: 'page', id: op.id, requestId, bytes: Uint8Array.from(bytes) });
    } catch (error) { finish(op, true, current(op) ? readFailure(error) : 'WR_FETCH_CONTEXT_ENDED'); }
    finally { op.reading = false; }
  }
  function onMessage({ data }: { data: unknown }) {
    if (!isPlainDataRecord(data) || !uuid(data.id)) { close(); return; }
    if (data.type === 'open' && uuid(data.operationId) && !active) {
      if ('openingDocument' in data) {
        if (record(data, ['type','id','operationId','openingDocument']) && uuid(data.openingDocument)) {
          void start(data.id, data.operationId, data.openingDocument); return;
        }
      } else if (record(data, ['type','id','operationId'])) { void start(data.id, data.operationId); return; }
    }
    if (data.type === 'close' && record(data, ['type','id'])) {
      if (active?.id === data.id) finish(active, false);
      return;
    }
    if (data.type === 'readPage' && record(data, ['type','id','requestId','cursor']) && uuid(data.requestId) && validCursor(data.cursor)) {
      if (active?.id !== data.id) { send({ type: 'ended', id: data.id, reason: 'WR_FETCH_CONTEXT_ENDED' }); return; }
      if (!active.reading) { void page(active, data.requestId, data.cursor); return; }
    }
    close();
  }
  port.on('message', onMessage); port.on('close', close); port.start();
  // Idle permits the local start check only. A write and its final recheck require the identical live operation.
  return { close, grantIdentity(scope: WorkReportFetchGrantScope): string | undefined {
    if (closed) return undefined;
    if (!active?.capability) return '';
    if (!current(active)) return undefined;
    const snapshot = active.capability!.scope;
    return scope.generationId === snapshot.runtime.generationId && scope.workspaceId === snapshot.runtime.workspaceId &&
      scope.companyId === snapshot.binding.localCompanyId ? active.id : undefined;
  } };
}

export function startUtilityWorkReportOfficePort(port: MessagePortMain) {
  type Active = { id: string; failure?: Failure; openingFailure?: OpeningFailure; projection?: OfficeProjection; unlisten(): void;
    opened(value: boolean): void; pending?: { id: string; resolve(bytes?: Uint8Array): void } };
  let closed = false;
  let active: Active | undefined;
  function send(value: unknown) {
    try { port.postMessage(value); } catch { close(); }
  }
  function finish(op: Active, notify: boolean, reason: Failure = 'WR_FETCH_CONTEXT_ENDED') {
    if (active !== op) return;
    active = undefined;
    op.unlisten(); op.failure = reason;
    op.opened(false); op.pending?.resolve();
    if (notify && !closed) send({ type: 'close', id: op.id });
  }
  function close() {
    if (closed) return;
    closed = true;
    if (active) finish(active, false);
    port.off('message', onMessage); port.off('close', close); port.close();
  }
  function onMessage({ data }: { data: unknown }) {
    if (!isPlainDataRecord(data) || !uuid(data.id)) { close(); return; }
    const op = active;
    if (!op || op.id !== data.id) return; // Late reply to a cancelled operation.
    if (data.type === 'openFailed' && !op.projection && record(data, ['type','id','reason']) && isOpeningFailure(data.reason)) {
      op.openingFailure = data.reason;
      finish(op, false, data.reason);
      return;
    }
    if (data.type === 'ended' && record(data, ['type','id','reason']) && isFailure(data.reason)) { finish(op, false, data.reason); return; }
    if (data.type === 'opened' && !op.projection && record(data, ['type','id','scope']) && validProjection(data.scope)) {
      op.projection = data.scope;
      op.opened(true); return;
    }
    if (data.type === 'page' && op.pending && record(data, ['type','id','requestId','bytes']) &&
        data.requestId === op.pending.id && data.bytes instanceof Uint8Array && data.bytes.byteLength <= maxBytes) {
      op.pending.resolve(data.bytes); delete op.pending; return;
    }
    close();
  }
  port.on('message', onMessage); port.on('close', close); port.start();
  async function open(operationId: string, signal: AbortSignal, openingDocument?: string) {
    if (closed || active || !uuid(operationId) || signal.aborted || (openingDocument !== undefined && !uuid(openingDocument))) return undefined;
    const id = randomUUID();
    const started = deferred<boolean>();
    const opening = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
    const aborted = () => finish(op, true);
    const op: Active = { id, opened: started.resolve,
      unlisten: () => signal.removeEventListener('abort', aborted) };
    active = op;
    signal.addEventListener('abort', aborted, { once: true });
    opening.addEventListener('abort', aborted, { once: true });
    send({ type: 'open', id, operationId, ...(openingDocument === undefined ? {} : { openingDocument }) });
    const ok = await started.promise;
    opening.removeEventListener('abort', aborted);
    if (opening.aborted) return undefined;
    if (op.openingFailure !== undefined) return { openFailure: op.openingFailure };
    if (!ok || active !== op || !op.projection) return undefined;
    const snapshot = op.projection;
    return {
      runtime: snapshot.runtime,
      readFailure: () => op.failure,
      close: aborted,
      readCurrentOfficeScope(cursor: string | null, pageSignal: AbortSignal) {
        if (active !== op || pageSignal.aborted || !validCursor(cursor)) return undefined;
        return { ...snapshot, async readPage() {
          if (active !== op || op.pending || pageSignal.aborted) throw unavailable();
          const deadline = AbortSignal.any([pageSignal, AbortSignal.timeout(30_000)]);
          const reply = deferred<Uint8Array | undefined>();
          const requestId = randomUUID();
          op.pending = { id: requestId, resolve: reply.resolve };
          const stopPage = () => finish(op, true, deadline.reason?.name === 'TimeoutError' ? 'WR_FETCH_PAGE_TIMEOUT' : 'WR_FETCH_CONTEXT_ENDED');
          deadline.addEventListener('abort', stopPage, { once: true });
          try {
            send({ type: 'readPage', id, requestId, cursor });
            const bytes = await reply.promise;
            if (bytes === undefined || active !== op || deadline.aborted) throw unavailable();
            return bytes;
          } finally { deadline.removeEventListener('abort', stopPage); }
        } };
      },
    };
  }
  return { open, close };
}
