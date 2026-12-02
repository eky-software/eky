import { randomUUID } from 'node:crypto';

import type { MessagePortMain } from 'electron';

import { isCanonicalWorkReportUuid } from '../main/protocolPolicy.js';
import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import type { WorkspaceId } from '../workspaces/registry/workspaceRegistryTypes.js';
import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';

export interface WorkReportFetchGrantScope {
  readonly actorId: string;
  readonly companyId: string;
  readonly workspaceId: string;
  readonly generationId: string;
}

export interface WorkReportFetchGrantRevision {
  readonly revision: string;
  readonly bindingRevision: string;
}

export interface ConfirmedWorkReportView {
  readonly workspaceId?: string;
  readonly companyId: string;
  readonly profileId: string;
  readonly revision: string;
}

interface WorkReportFetchGrantReply extends WorkReportFetchGrantRevision {
  releaseWrite?(): void;
}

export type ReadWorkReportFetchGrant = (scope: WorkReportFetchGrantScope) => WorkReportFetchGrantRevision | undefined;
export type QueryWorkReportFetchGrant = (
  scope: WorkReportFetchGrantScope, expectedWrite?: WorkReportFetchGrantRevision,
) => Promise<WorkReportFetchGrantReply | undefined>;

interface GrantRead extends WorkReportFetchGrantScope {
  readonly type: 'read' | 'beginWrite';
  readonly requestId: string;
  readonly workspaceId: WorkspaceId;
  readonly expectedWrite?: WorkReportFetchGrantRevision;
}

const readKeys = ['type', 'requestId', 'actorId', 'companyId', 'workspaceId', 'generationId'];
const replyKeys = ['type', 'requestId', 'grant'];
const replyTimeoutMilliseconds = 2_000;

function uuid(value: unknown): value is string {
  return typeof value === 'string' && isCanonicalWorkReportUuid(value);
}

function validCompanyId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && value.trim() === value &&
    !/[\u0000-\u001f\u007f]/u.test(value);
}

function parseView(value: unknown): ConfirmedWorkReportView | undefined {
  if (!isPlainDataRecord(value)) return undefined;
  const keys = ['companyId', 'profileId', 'revision'];
  const withWorkspace = hasExactDataKeys(value, [...keys, 'workspaceId']) && uuid(value.workspaceId);
  if ((!withWorkspace && !hasExactDataKeys(value, keys)) ||
      !validCompanyId(value.companyId) || typeof value.profileId !== 'string' || !/^[a-f0-9]{64}$/u.test(value.profileId) ||
      !uuid(value.revision)) return undefined;
  return Object.freeze({ companyId: value.companyId, profileId: value.profileId, revision: value.revision,
    ...(withWorkspace && typeof value.workspaceId === 'string' ? { workspaceId: value.workspaceId } : {}),
  });
}

function parseRead(value: unknown): GrantRead | undefined {
  if (!isPlainDataRecord(value) || (value.type !== 'read' && value.type !== 'beginWrite') ||
      !hasExactDataKeys(value, value.type === 'read' ? readKeys : [...readKeys, 'expectedWrite']) ||
      !uuid(value.requestId) || value.actorId !== 'local-owner' || !validCompanyId(value.companyId) ||
      !uuid(value.generationId)) return undefined;
  try {
    const expectedWrite = value.type === 'beginWrite' ? parseRevision(value.expectedWrite) : undefined;
    if (value.type === 'beginWrite' && expectedWrite === undefined) return undefined;
    return {
      type: value.type, requestId: value.requestId, actorId: value.actorId, companyId: value.companyId,
      workspaceId: validateWorkspaceId(value.workspaceId), generationId: value.generationId,
      ...(expectedWrite === undefined ? {} : { expectedWrite }),
    };
  } catch { return undefined; }
}

function parseRevision(value: unknown): WorkReportFetchGrantRevision | undefined {
  if (!isPlainDataRecord(value) || !hasExactDataKeys(value, ['revision', 'bindingRevision']) ||
      !uuid(value.revision) || !uuid(value.bindingRevision)) return undefined;
  return { revision: value.revision, bindingRevision: value.bindingRevision };
}

export function startMainWorkReportFetchGrantPort(port: MessagePortMain, read: ReadWorkReportFetchGrant,
  officeIdentity?: (scope: WorkReportFetchGrantScope) => string | undefined) {
  let closed = false;
  let unconfirmedWrite = false;
  let activeWrite: { id: string; officeId: string | undefined; finished: Promise<boolean>; settle(released: boolean): void } | undefined;
  let publication: { id: string; timeout: ReturnType<typeof setTimeout>; settle(applied: boolean): void } | undefined;
  const settlePublication = (applied: boolean) => {
    const active = publication;
    if (active === undefined) return;
    publication = undefined;
    clearTimeout(active.timeout);
    active.settle(applied);
  };
  const dispose = () => {
    if (closed) return;
    closed = true;
    settlePublication(false);
    if (activeWrite !== undefined) {
      unconfirmedWrite = true;
      activeWrite.settle(false);
      activeWrite = undefined;
    }
    port.off('message', onMessage);
    port.off('close', dispose);
    port.close();
  };
  const onMessage = ({ data }: { data: unknown }) => {
    if (closed) return;
    if (isPlainDataRecord(data) && data.type === 'viewApplied') {
      if (!hasExactDataKeys(data, ['type', 'id']) || publication === undefined || data.id !== publication.id) dispose();
      else settlePublication(true);
      return;
    }
    if (isPlainDataRecord(data) && data.type === 'finishWrite') {
      if (!hasExactDataKeys(data, ['type', 'requestId']) || activeWrite === undefined || data.requestId !== activeWrite.id) {
        dispose();
        return;
      }
      activeWrite.settle(true);
      activeWrite = undefined;
      return;
    }
    const request = parseRead(data);
    if (request === undefined) { dispose(); return; }
    try {
      const officeId = officeIdentity?.(request);
      const officeDenied = officeIdentity !== undefined && (officeId === undefined ||
        (request.expectedWrite !== undefined && !officeId) || (activeWrite !== undefined && activeWrite.officeId !== officeId));
      let grant = officeDenied ? undefined : parseRevision(read(request));
      if (request.expectedWrite !== undefined) {
        if (activeWrite !== undefined || grant?.revision !== request.expectedWrite.revision ||
            grant.bindingRevision !== request.expectedWrite.bindingRevision) grant = undefined;
        else {
          let settle!: (released: boolean) => void;
          const finished = new Promise<boolean>(resolve => { settle = resolve; });
          activeWrite = { id: request.requestId, officeId, finished, settle };
        }
      }
      port.postMessage({ type: 'result', requestId: request.requestId, grant: grant ?? null });
    } catch { dispose(); }
  };
  port.on('message', onMessage);
  port.on('close', dispose);
  port.start();
  return {
    close: dispose,
    async publishView(view?: ConfirmedWorkReportView): Promise<void> {
      if (closed || publication !== undefined) {
        if (!closed) dispose();
        throw new Error('WORK_REPORT_VIEW_PUBLICATION_UNAVAILABLE');
      }
      const id = randomUUID();
      const applied = await new Promise<boolean>(settle => {
        publication = { id, settle, timeout: setTimeout(dispose, replyTimeoutMilliseconds) };
        try { port.postMessage({ type: 'publishView', id, view: view ?? null }); }
        catch { dispose(); }
      });
      if (!applied) throw new Error('WORK_REPORT_VIEW_PUBLICATION_UNAVAILABLE');
    },
    async drainWrites(): Promise<void> {
      if (unconfirmedWrite) throw new Error('WORK_REPORT_WRITE_PERMIT_UNCONFIRMED');
      if (activeWrite === undefined) return;
      const completed = activeWrite.finished;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        if (await Promise.race([completed, new Promise<boolean>(resolve => {
          timeout = setTimeout(() => resolve(false), replyTimeoutMilliseconds);
        })])) return;
      } finally { clearTimeout(timeout); }
      dispose();
      throw new Error('WORK_REPORT_WRITE_PERMIT_UNCONFIRMED');
    },
  };
}

export function startUtilityWorkReportFetchGrantPort(port: MessagePortMain) {
  let closed = false;
  let timedOut = false;
  let confirmedView: ConfirmedWorkReportView | undefined;
  // One correlated request is on the wire. Waiting callers have a separate bounded queue deadline.
  const maximumWaiting = 32;
  const unavailable = () => Object.assign(new Error('WORK_REPORT_GRANT_UNAVAILABLE'), { code: 'WORK_REPORT_GRANT_UNAVAILABLE' });
  type Entry = {
    readonly request: GrantRead;
    readonly waitUntil: number;
    readonly resolve: (grant: WorkReportFetchGrantReply | undefined) => void;
    readonly reject: (cause: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  };
  const waiting = new Set<Entry>();
  let pending: Entry | undefined;

  function dispatch(): void {
    if (closed || pending) return;
    for (const entry of waiting) {
      waiting.delete(entry);
      clearTimeout(entry.timer);
      if (performance.now() >= entry.waitUntil) { entry.reject(unavailable()); continue; }
      pending = entry;
      entry.timer = setTimeout(() => { timedOut = true; close(); }, replyTimeoutMilliseconds);
      try { port.postMessage(entry.request); }
      catch { close(); }
      return;
    }
  }
  function settle(grant: WorkReportFetchGrantReply | undefined): void {
    const active = pending;
    if (!active) return;
    pending = undefined;
    clearTimeout(active.timer);
    if (timedOut) active.reject(unavailable());
    else active.resolve(grant);
    dispatch();
  }
  function close(): void {
    if (closed) return;
    closed = true;
    confirmedView = undefined;
    settle(undefined);
    for (const entry of waiting) {
      clearTimeout(entry.timer);
      if (timedOut) entry.reject(unavailable());
      else entry.resolve(undefined);
    }
    waiting.clear();
    port.off('message', onMessage);
    port.off('close', close);
    port.close();
  }
  function onMessage({ data }: { data: unknown }): void {
    if (isPlainDataRecord(data) && data.type === 'publishView') {
      if (!hasExactDataKeys(data, ['type', 'id', 'view']) || !uuid(data.id)) { close(); return; }
      confirmedView = data.view === null ? undefined : parseView(data.view);
      if (data.view !== null && confirmedView === undefined) { close(); return; }
      try { port.postMessage({ type: 'viewApplied', id: data.id }); }
      catch { close(); }
      return;
    }
    if (!isPlainDataRecord(data) || !hasExactDataKeys(data, replyKeys) || data.type !== 'result' ||
        pending === undefined || data.requestId !== pending.request.requestId) {
      close();
      return;
    }
    const grant = data.grant === null ? undefined : parseRevision(data.grant);
    if (grant === undefined && data.grant !== null) { close(); return; }
    const request = pending.request;
    if (grant === undefined || request.type !== 'beginWrite') { settle(grant); return; }
    let released = false;
    settle({
      ...grant,
      releaseWrite() {
        if (released || closed) return;
        released = true;
        try { port.postMessage({ type: 'finishWrite', requestId: request.requestId }); }
        catch { close(); }
      },
    });
  }
  port.on('message', onMessage);
  port.on('close', close);
  port.start();

  const read: QueryWorkReportFetchGrant = (scope, expectedWrite) => {
    const request = parseRead({
      ...scope, requestId: randomUUID(),
      ...(expectedWrite === undefined ? { type: 'read' } : { type: 'beginWrite', expectedWrite }),
    });
    if (timedOut) return Promise.reject(unavailable());
    if (closed || !request) return Promise.resolve(undefined);
    if (waiting.size >= maximumWaiting) return Promise.reject(unavailable());
    return new Promise((resolve, reject) => {
      const entry: Entry = {
        request, resolve, reject, waitUntil: performance.now() + replyTimeoutMilliseconds,
        timer: setTimeout(() => { if (waiting.delete(entry)) reject(unavailable()); }, replyTimeoutMilliseconds),
      };
      waiting.add(entry);
      dispatch();
    });
  };
  return {
    read,
    close,
    readConfirmedView(purpose?: 'fetch') {
      if (purpose === 'fetch' && timedOut) throw unavailable();
      return confirmedView;
    },
  };
}
