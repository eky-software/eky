import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { net, protocol } from 'electron';
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DesktopOperationalLogger } from '../observability/desktopOperationalLogger.js';
import { validateDesktopOperationalEvent } from '../observability/desktopOperationalEventValidator.js';
import { DesktopIncidentIndexingOperationalLogger } from '../observability/infrastructure/jsonLineDesktopIncidentIndex.js';
import { JsonLineDesktopOperationalLogger } from '../observability/infrastructure/jsonLineDesktopOperationalLogger.js';
import { registerApplicationProtocol } from './applicationProtocol.js';
import { BackendRequestQuiescence } from './backendRequestQuiescence.js';
import { isAllowedBackendRequest } from './protocolPolicy.js';
import { workReportViewContextHeaderName } from './workReportReadProtocol.js';
import {
  workReportCancelPrepareLeaveIpcChannel,
  workReportCompletePrepareLeaveIpcChannel,
  workReportPrepareLeaveIpcChannel,
} from './workReportPrepareLeave.js';
import { configureWorkReportOAuthChannel, openWorkReportOwnerSetupChannel, createWorkReportViewContext, readWorkReportViewContextIpcChannel } from './workReportViewContext.js';

vi.mock('electron', () => ({ net: { fetch: vi.fn() }, protocol: { handle: vi.fn() } }));

const reportId = '2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d';
const reportList = '/work-reports';
const reportDetail = `${reportList}/${reportId}`;
const reportOriginal = `${reportDetail}/original`;
const mutationId = '8088bc47-beb6-43f5-a11f-58277e349670';
const saveResult = `${reportDetail}/save-results/${mutationId}`;
const closeSave = `${saveResult}/close`;
const backendOrigin = 'http://127.0.0.1:12345';
const runtimeSessionSecret = 'synthetic-private-session';
const appUrl = 'eky://app/index.html';
const operationalIdentity = {
  appVersion: '0.3.2',
  buildRevision: 'development',
  runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
};
const readRoutes = [
  [reportList, 1_048_576],
  [reportDetail, 786_432],
  [reportOriginal, 393_216],
] as const;
const fetchRoot = '/work-report-fetches';
const fetchRoutes = [
  ['POST', fetchRoot + '/start-permit', 1024],
  ['POST', fetchRoot, 1024],
  ['GET', fetchRoot + '/current', 0],
  ['GET', fetchRoot + '/' + mutationId, 0],
  ['POST', fetchRoot + '/' + mutationId + '/cancel', 0],
] as const;
const saveRoutes = [
  ['PUT', `${reportDetail}/working-copy`, 384 * 1024],
  ['PUT', `${reportDetail}/office-notes`, 64 * 1024],
  ['PUT', `${reportDetail}/handling-state`, 1024],
  ['GET', saveResult, 0],
  ['POST', closeSave, 0],
] as const;

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((complete, fail) => { resolve = complete; reject = fail; });
  return { promise, resolve, reject };
}

function fixture(
  configureOAuth?: Parameters<typeof createWorkReportViewContext>[4],
  openOwnerSetup?: Parameters<typeof createWorkReportViewContext>[5],
) {
  let runtimeCurrent = true;
  const runtimeLifetime = new AbortController();
  let destroyed = false;
  const frame = { url: appUrl, origin: 'eky://app', detached: false, processId: 1, routingId: 2, send: vi.fn() };
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: frame, isDestroyed: () => destroyed,
  });
  const window = Object.assign(new EventEmitter(), { webContents: contents, isDestroyed: () => destroyed });
  const handle = vi.fn<IpcMain['handle']>();
  const removeHandler = vi.fn<IpcMain['removeHandler']>();
  const onInvalidated = vi.fn();
  const context = createWorkReportViewContext(
    { handle, removeHandler }, window as unknown as BrowserWindow, () => runtimeCurrent, onInvalidated, configureOAuth, openOwnerSetup,
  );
  expect(handle.mock.calls.map(([channel]) => channel)).toEqual([
    readWorkReportViewContextIpcChannel,
    ...(configureOAuth ? [configureWorkReportOAuthChannel] : []),
    ...(openOwnerSetup ? [openWorkReportOwnerSetupChannel] : []),
  ]);
  const invoke = handle.mock.calls[0]![1];
  function commit(url = appUrl, isMainFrame = true) {
    if (isMainFrame) contents.mainFrame.url = url;
    contents.emit('did-frame-navigate', {}, url, 200, '', isMainFrame, frame.processId, frame.routingId);
  }
  return {
    commit, context, contents, frame, removeHandler, window, onInvalidated,
    openOwner(sender: unknown = contents, senderFrame: unknown = contents.mainFrame, ...args: unknown[]) {
      const listener = handle.mock.calls.find(([channel]) => channel === openWorkReportOwnerSetupChannel)?.[1];
      if (!listener) throw Error('Missing owner setup handler');
      return listener({ sender, senderFrame } as unknown as IpcMainInvokeEvent, ...args);
    },
    configure(sender: unknown = contents, senderFrame: unknown = contents.mainFrame, ...args: unknown[]) {
      const listener = handle.mock.calls.find(([channel]) => channel === configureWorkReportOAuthChannel)?.[1];
      if (!listener) throw Error('Missing setup handler');
      return listener({ sender, senderFrame } as unknown as IpcMainInvokeEvent, ...args);
    },
    stopRuntime() { runtimeCurrent = false; runtimeLifetime.abort(); },
    destroy() {
      destroyed = true;
      contents.emit('destroyed');
      window.emit('closed');
    },
    read(sender: unknown = contents, senderFrame: unknown = contents.mainFrame, ...args: unknown[]): string {
      return invoke({ sender, senderFrame } as unknown as IpcMainInvokeEvent, ...args);
    },
    reply(value: unknown, sender: unknown = contents, senderFrame: unknown = contents.mainFrame, ...extra: unknown[]) {
      const reply = handle.mock.calls.find(([channel]) => channel === workReportCompletePrepareLeaveIpcChannel)?.[1];
      expect(reply).toBeDefined();
      reply?.({ sender, senderFrame } as unknown as IpcMainInvokeEvent, value, ...extra);
    },
    registerProtocol(logger?: DesktopOperationalLogger, quiescence?: BackendRequestQuiescence, forwardDocument = false) {
      const release = vi.fn();
      const begin = vi.fn((method: string) => quiescence === undefined ? { release } : quiescence.begin(method));
      const write = vi.fn<DesktopOperationalLogger['write']>(event => logger?.write(event));
      registerApplicationProtocol({
        backendOrigin, runtimeSessionSecret, webRoot: resolve('synthetic-web'),
        captureWorkReportFetchSignal: viewContext => context.captureFetchSignal(viewContext, runtimeLifetime.signal),
        captureWorkReportViewContext: context.capture, backendRequestAdmission: { begin },
        ...(forwardDocument ? {captureWorkReportOpeningDocument: context.captureOpeningDocument} : {}),
        workReportReadDiagnostics: { identity: operationalIdentity, logger: { write } },
      });
      return { begin, release, write };
    },
  };
}

function dispatch(path: string, context?: string, init?: RequestInit): Promise<Response> {
  const handler = vi.mocked(protocol.handle).mock.calls.at(-1)![1];
  const headers = new Headers(init?.headers);
  if (context !== undefined) headers.append(workReportViewContextHeaderName, context);
  return Promise.resolve(handler(new Request(`eky://app${path}`, { ...init, headers })));
}

beforeEach(() => vi.resetAllMocks());

describe('Work Reports business document capability', () => {
  it('returns only a stable UUIDv4 to the current business main frame, with no input', () => {
    const f = fixture();
    expect(() => f.read()).toThrow('WR_CONTEXT_CHANGED');
    f.commit();
    const context = f.read();
    expect(context).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(f.read()).toBe(context);
    expect(() => f.read({}, f.frame)).toThrow('WR_CONTEXT_CHANGED');
    expect(() => f.read(f.contents, { ...f.frame })).toThrow('WR_CONTEXT_CHANGED');
    expect(() => f.read(f.contents, null)).toThrow('WR_CONTEXT_CHANGED');
    expect(() => f.read(f.contents, f.frame, 'argument')).toThrow('WR_CONTEXT_CHANGED');
    f.frame.detached = true;
    expect(() => f.read()).toThrow('WR_CONTEXT_CHANGED');
  });

  it('ignores provisional, in-page and subframe navigation and a vetoed close; rotates on same-frame reload', () => {
    const f = fixture();
    f.commit();
    const initial = f.read();
    const isCurrent = f.context.capture(initial);
    f.window.emit('close', { defaultPrevented: true });
    f.contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    f.contents.emit('did-start-loading');
    f.contents.emit('did-navigate-in-page', {}, `${appUrl}#detail`, true);
    f.commit('eky://app/unrelated.html', false);
    expect(f.read()).toBe(initial);
    expect(isCurrent?.()).toBe(true);

    f.commit();
    expect(f.read()).not.toBe(initial);
    expect(f.context.capture(initial)).toBeUndefined();
    expect(isCurrent?.()).toBe(false);
  });

  it.each(['renderer loss', 'committed error page', 'window destruction', 'runtime stop', 'owner disposal'] as const)(
    'invalidates a captured generation on %s without lazily minting a new one',
    (event) => {
      const f = fixture();
      f.commit();
      const initial = f.read();
      const isCurrent = f.context.capture(initial);
      if (event === 'renderer loss') f.contents.emit('render-process-gone');
      if (event === 'committed error page') f.contents.emit('did-fail-provisional-load', {}, -2, '', appUrl, true);
      if (event === 'window destruction') f.destroy();
      if (event === 'runtime stop') f.stopRuntime();
      if (event === 'owner disposal') f.context.dispose();
      expect(isCurrent?.()).toBe(false);
      expect(f.context.capture(initial)).toBeUndefined();
      expect(() => f.read()).toThrow('WR_CONTEXT_CHANGED');
      if (event === 'renderer loss') {
        f.commit();
        expect(f.read()).not.toBe(initial);
      }
      if (event === 'owner disposal') {
        expect(f.removeHandler).toHaveBeenCalledExactlyOnceWith(readWorkReportViewContextIpcChannel);
        expect(f.contents.listenerCount('did-frame-navigate')).toBe(0);
      }
    },
  );

  it.each([
    'https://app/index.html', 'eky://foreign/index.html', 'eky://app:8080/index.html',
    'eky://app/index.html#workspace-selector', 'eky://app/other.html',
  ])('does not authorize %s after a business document', (url) => {
    const f = fixture();
    f.commit();
    const isCurrent = f.context.capture(f.read());
    f.commit(url);
    expect(isCurrent?.()).toBe(false);
    expect(() => f.read()).toThrow('WR_CONTEXT_CHANGED');
  });

  it('does not admit a main-frame commit if its process/frame IDs do not match the primary frame', () => {
    const f = fixture();
    f.contents.emit('did-frame-navigate', {}, appUrl, 200, '', true, 90, 91);
    expect(() => f.read()).toThrow('WR_CONTEXT_CHANGED');
    f.commit();
    const isCurrent = f.context.capture(f.read());
    f.contents.mainFrame = { ...f.frame, processId: 90, routingId: 91 };
    expect(isCurrent?.()).toBe(false);
  });

  it('revokes the PDF owner on leaving the actual business document for the selector', () => {
    const f = fixture();
    f.commit();
    const current = f.context.capture(f.read());
    f.onInvalidated.mockClear();
    f.contents.emit('did-navigate-in-page', {}, appUrl + '#detail', true);
    expect(f.onInvalidated).not.toHaveBeenCalled();
    f.frame.url = appUrl + '#workspace-selector';
    f.contents.emit('did-navigate-in-page', {}, f.frame.url, true);
    expect(f.onInvalidated).toHaveBeenCalledOnce();
    expect(current?.()).toBe(false);
  });
});

describe('Work Reports desktop READ transport', () => {
  it('does not proxy the private PDF endpoint even with a current document context', async () => {
    const f = fixture();
    f.commit();
    f.registerProtocol();
    const reply = await dispatch(`${reportDetail}/pdf`, f.read(), { method: 'POST' });
    expect(reply.status).toBe(405);
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it('allowlists only GET on the three canonical paths', () => {
    for (const [path] of readRoutes) {
      expect(isAllowedBackendRequest('GET', path)).toBe(true);
      for (const method of ['HEAD', 'OPTIONS', 'POST', 'PUT', 'DELETE', 'PATCH', 'get']) {
        expect(isAllowedBackendRequest(method, path)).toBe(false);
      }
    }
    for (const path of [
      '/work-reports/', '/work-reports//original', '/work-reports/not-a-uuid',
      `/work-reports/${reportId.toUpperCase()}`, `${reportDetail}%2Foriginal`,
      `${reportDetail}/pdf`, `${reportDetail}/office-notes`, `${reportDetail}/save-results/not-a-uuid`,
      `${reportOriginal}/extra`, `${reportOriginal}\n`, '/work-report-fetches/other',
    ]) expect(isAllowedBackendRequest('GET', path)).toBe(false);
  });

  it.each(readRoutes)('forwards %s with only main-owned credentials', async (path) => {
    const f = fixture();
    f.commit();
    const { begin, release } = f.registerProtocol();
    const context = f.read();
    vi.mocked(net.fetch).mockResolvedValue(Response.json({ value: 'synthetic' }, {
      headers: { [workReportViewContextHeaderName]: context, 'x-eky-local-session': runtimeSessionSecret },
    }));
    const query = path === reportList ? '?handlingState=unhandled&page=1' : '';
    const response = await dispatch(path + query, context, { headers: {
      accept: 'application/json',
      'x-eky-local-session': 'renderer-forgery',
      authorization: 'renderer-auth',
    } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ value: 'synthetic' });
    expect(response.headers.get(workReportViewContextHeaderName)).toBeNull();
    expect(response.headers.get('x-eky-local-session')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(net.fetch).toHaveBeenCalledExactlyOnceWith(backendOrigin + path + query, expect.objectContaining({
      method: 'GET', redirect: 'error',
    }));
    const headers = vi.mocked(net.fetch).mock.calls[0]![1]!.headers as Headers;
    expect(Object.fromEntries(headers)).toEqual({
      accept: 'application/json', 'x-eky-local-session': runtimeSessionSecret,
    });
    expect(begin).toHaveBeenCalledExactlyOnceWith('GET');
    expect(release).toHaveBeenCalledOnce();
  });

  it.each([undefined, '', 'invalid', reportId.toUpperCase(), reportId.replace('-4', '-7'), 'x'.repeat(1024)])(
    'rejects a missing or malformed context before admission (%s)', async (context) => {
      const f = fixture();
      f.commit();
      const { begin } = f.registerProtocol();
      const response = await dispatch(reportList, context);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: expect.any(String), code: 'WR_INVALID_REQUEST' });
      expect(begin).not.toHaveBeenCalled();
      expect(net.fetch).not.toHaveBeenCalled();
    },
  );

  it('rejects duplicate headers even when both values match, and rejects an old handle before injection', async () => {
    const f = fixture();
    f.commit();
    const old = f.read();
    const { begin } = f.registerProtocol();
    expect((await dispatch(reportList, old, { headers: { [workReportViewContextHeaderName]: old } })).status).toBe(400);
    f.commit();
    const stale = await dispatch(reportDetail, old);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: expect.any(String), code: 'WR_CONTEXT_CHANGED' });
    expect(begin).not.toHaveBeenCalled();
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it('does not forward from the selector, a mutation, or a business protocol with no document binding', async () => {
    registerApplicationProtocol({ mode: 'selector', webRoot: resolve('synthetic-web') });
    expect((await dispatch(reportDetail, reportId)).status).toBe(503);
    registerApplicationProtocol({ backendOrigin, runtimeSessionSecret, webRoot: resolve('synthetic-web') });
    expect((await dispatch(reportDetail, reportId)).status).toBe(409);
    expect((await dispatch(reportDetail, reportId, { method: 'PUT' })).status).toBe(405);
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it.for(['responseHeaders', 'responseBody'] as const)(
    'records a sanitized interruption at %s in the desktop warning log', async (stage, test) => {
      const f = fixture();
      f.commit();
      const logsRoot = mkdtempSync(join(tmpdir(), 'eky-work-report-read-'));
      test.onTestFinished(() => {
        if (test.task.result?.state === 'pass') rmSync(logsRoot, { recursive: true, force: true });
      });
      const logger = new DesktopIncidentIndexingOperationalLogger(new JsonLineDesktopOperationalLogger({ logsRoot }), logsRoot);
      const { release } = f.registerProtocol(logger);
      const context = f.read();
      const path = `${reportOriginal}?synthetic-private-query`;
      const privateText = 'synthetic private report content';
      const error = new Error(`${path} ${context} ${runtimeSessionSecret} ${privateText}`);
      if (stage === 'responseHeaders') {
        vi.mocked(net.fetch).mockRejectedValueOnce(error);
      } else {
        vi.mocked(net.fetch).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
          pull(controller) { controller.error(error); },
        })));
      }

      const response = await dispatch(path, context);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: 'Paikallista raporttia ei voitu lukea.' });
      expect(release).toHaveBeenCalledOnce();
      expect(readdirSync(logsRoot)).toEqual(['desktop']);
      const directory = join(logsRoot, 'desktop');
      const files = readdirSync(directory);
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(/^desktop-warning-error-/);
      const line = readFileSync(join(directory, files[0]!), 'utf8');
      expect(validateDesktopOperationalEvent(JSON.parse(line))).toEqual({
        ...operationalIdentity, schemaVersion: 1, component: 'desktop', category: 'transport',
        eventName: 'workReportRead.transportFailed', level: 'warn', outcome: 'failure',
        stage, errorCode: 'WORK_REPORT_READ_TRANSPORT_INTERRUPTED',
        timestamp: expect.any(String), eventId: expect.any(String),
      });
      for (const privateValue of [reportId, path, context, runtimeSessionSecret, privateText]) {
        expect(line).not.toContain(privateValue);
      }
    },
  );

  it.each(['context changes', 'request is aborted'] as const)(
    'does not diagnose a rejected fetch when the %s', async (cancellation) => {
      const f = fixture();
      f.commit();
      const { release, write } = f.registerProtocol();
      const backendReply = deferred<Response>();
      const abort = new AbortController();
      vi.mocked(net.fetch).mockReturnValueOnce(backendReply.promise);
      const pending = dispatch(reportOriginal, f.read(), { signal: abort.signal });
      if (cancellation === 'context changes') f.commit();
      else abort.abort();
      backendReply.reject(new Error('synthetic read interruption'));

      const response = await pending;
      expect(response.status).toBe(cancellation === 'context changes' ? 409 : 502);
      expect(write).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledOnce();
    },
  );

  it('forwards a complete backend 5xx without duplicating its diagnostic', async () => {
    const f = fixture();
    f.commit();
    const { write } = f.registerProtocol();
    const body = { error: 'synthetic backend read failure' };
    vi.mocked(net.fetch).mockResolvedValueOnce(Response.json(body, { status: 500 }));
    const response = await dispatch(reportOriginal, f.read());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(body);
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps the 502 and releases admission if the desktop logger throws', async () => {
    const f = fixture();
    f.commit();
    const { release, write } = f.registerProtocol({ write() { throw new Error('synthetic logging failure'); } });
    vi.mocked(net.fetch).mockRejectedValueOnce(new Error('synthetic read interruption'));
    const response = await dispatch(reportOriginal, f.read());
    expect(response.status).toBe(502);
    expect(write).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it('drops a response when the document changes while backend headers are pending', async () => {
    const f = fixture();
    f.commit();
    const { release } = f.registerProtocol();
    const backendReply = deferred<Response>();
    const cancel = vi.fn();
    vi.mocked(net.fetch).mockReturnValue(backendReply.promise);
    const pending = dispatch(reportOriginal, f.read());
    expect(net.fetch).toHaveBeenCalledOnce();
    f.commit();
    backendReply.resolve(new Response(new ReadableStream({ cancel })));
    const response = await pending;
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: expect.any(String), code: 'WR_CONTEXT_CHANGED' });
    expect(cancel).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(net.fetch).toHaveBeenCalledOnce();
  });

  it('drops a buffered response when the runtime ends during a body read', async () => {
    const f = fixture();
    f.commit();
    const { write } = f.registerProtocol();
    const reading = deferred();
    const releaseChunk = deferred();
    const cancel = vi.fn();
    vi.mocked(net.fetch).mockResolvedValue(new Response(new ReadableStream<Uint8Array>({
      async pull(controller) {
        reading.resolve();
        await releaseChunk.promise;
        controller.enqueue(new TextEncoder().encode('synthetic report body'));
      },
      cancel,
    }, { highWaterMark: 0 })));
    const pending = dispatch(reportOriginal, f.read());
    await reading.promise;
    f.stopRuntime();
    releaseChunk.resolve();
    const response = await pending;
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: expect.any(String), code: 'WR_CONTEXT_CHANGED' });
    expect(cancel).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
  });

  it('checks the captured document again before returning the response from the protocol handler', async () => {
    const f = fixture();
    f.commit();
    const context = f.read();
    const response = Response.json({ value: 'synthetic' });
    vi.spyOn(response.headers, 'get').mockImplementationOnce(() => {
      queueMicrotask(() => f.commit());
      return null;
    });
    vi.mocked(net.fetch).mockResolvedValue(response);
    f.registerProtocol();
    const result = await dispatch(reportOriginal, context);
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({ error: expect.any(String), code: 'WR_CONTEXT_CHANGED' });
  });

  it.each([...readRoutes.map(([path, limit]) => [path, limit, 200] as const), [reportList, 8192, 403] as const])(
    'enforces actual body byte limit for %s (%i bytes, status %i)', async (path, limit, status) => {
      const f = fixture();
      f.commit();
      const { write } = f.registerProtocol();
      const context = f.read();
      vi.mocked(net.fetch).mockResolvedValueOnce(new Response(new Uint8Array(limit), { status }));
      const accepted = await dispatch(path, context);
      expect(accepted.status).toBe(status);
      expect((await accepted.arrayBuffer()).byteLength).toBe(limit);
      expect(write).not.toHaveBeenCalled();

      const cancel = vi.fn();
      vi.mocked(net.fetch).mockResolvedValueOnce(new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(limit));
          controller.enqueue(new Uint8Array(1));
        },
        cancel,
      }), { status, headers: { 'content-length': '1' } }));
      const rejected = await dispatch(path, context);
      expect(rejected.status).toBe(502);
      expect(await rejected.json()).toEqual({ error: expect.any(String) });
      expect(cancel).toHaveBeenCalledOnce();
      expect(write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        eventName: 'workReportRead.transportFailed',
        stage: 'responseBody',
        errorCode: 'WORK_REPORT_READ_RESPONSE_TOO_LARGE',
      }));
    },
  );
});

describe('Work Reports desktop save transport', () => {
  it.each(fetchRoutes)('admits only the canonical fetch method and path for %s %s', (method, path) => {
    for (const candidate of ['GET', 'POST', 'HEAD', 'PATCH', 'PUT', 'DELETE', method.toLowerCase()]) {
      expect(isAllowedBackendRequest(candidate, path)).toBe(candidate === method);
    }
    for (const candidate of [path + '/', path + '\n', path + '/other', path.replace('/work-', '/%77ork-')]) {
      expect(isAllowedBackendRequest(method, candidate)).toBe(false);
    }
  });

  it('allows only the five named method/path pairs and canonical IDs', () => {
    for (const [method, path] of saveRoutes) {
      for (const testMethod of ['GET', 'PUT', 'POST', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', method.toLowerCase()]) {
        expect(isAllowedBackendRequest(testMethod, path)).toBe(testMethod === method);
      }
      expect(isAllowedBackendRequest(method, `${path}/`)).toBe(false);
      expect(isAllowedBackendRequest(method, `${path}\n`)).toBe(false);
      expect(isAllowedBackendRequest(method, path.replace(reportId, reportId.toUpperCase()))).toBe(false);
    }
    expect(isAllowedBackendRequest('POST', closeSave.replace(mutationId, mutationId.toUpperCase()))).toBe(false);
    expect(isAllowedBackendRequest('GET', saveResult.replace(mutationId, 'not-a-uuid'))).toBe(false);
  });

  it('forwards the main-owned document only with the registered fetch start', async () => {
    const f = fixture();
    f.commit();
    f.registerProtocol(undefined, undefined, true);
    const view = f.read();
    const opening = f.context.captureOpeningDocument(view);
    expect(opening).toBeTruthy();
    expect(opening).not.toBe(view);
    const header = 'x-eky-internal-fetch-document';
    const init = { method: 'POST', body: '{}', headers: { [header]: mutationId } };
    for (const path of [fetchRoot + '/start-permit', fetchRoot]) {
      vi.mocked(net.fetch).mockResolvedValueOnce(Response.json({}));
      expect((await dispatch(path, view, init)).status).toBe(200);
      const forwarded = vi.mocked(net.fetch).mock.lastCall![1]!.headers as Headers;
      expect(forwarded.get(header)).toBe(path === fetchRoot ? opening : null);
    }
    f.commit();
    expect(f.context.acceptsOpeningDocument(opening!)).toBe(false);
    expect((await dispatch(fetchRoot, view, init)).status).toBe(409);
  });

  it.each([...saveRoutes, ...fetchRoutes])('proxies only the current document on %s %s', async (method, path, limit) => {
    const f = fixture();
    f.commit();
    const old = f.read();
    f.commit();
    const { begin, release } = f.registerProtocol();
    const body = limit === 0 ? undefined : new Uint8Array(limit).fill(0x61);
    const init = { method, ...(body === undefined ? {} : { body }), headers: {
      'content-type': 'application/json', 'x-eky-local-session': 'forged', authorization: 'forged',
    } };
    expect((await dispatch(path, undefined, init)).status).toBe(400);
    expect((await dispatch(path, old, init)).status).toBe(409);
    expect((await dispatch(`${path}?companyId=forged`, f.read(), init)).status).toBe(400);
    expect((await dispatch(`${path}?`, f.read(), init)).status).toBe(400);
    expect(begin).not.toHaveBeenCalled();
    expect(net.fetch).not.toHaveBeenCalled();

    vi.mocked(net.fetch).mockResolvedValueOnce(Response.json({ synthetic: true }));
    expect((await dispatch(path, f.read(), init)).status).toBe(200);
    expect(net.fetch).toHaveBeenCalledExactlyOnceWith(backendOrigin + path, expect.objectContaining({
      method, redirect: 'error', cache: 'no-store',
    }));
    const forwarded = vi.mocked(net.fetch).mock.calls[0]![1]!;
    expect(forwarded.body).toEqual(body);
    expect(Object.fromEntries(forwarded.headers as Headers)).toEqual({
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      'x-eky-local-session': runtimeSessionSecret,
    });
    expect(begin).toHaveBeenCalledExactlyOnceWith(method);
    expect(release).toHaveBeenCalledOnce();
  });

  it.each([...saveRoutes, ...fetchRoutes].filter(([, , limit]) => limit > 0))('bounds actual request body on %s %s', async (method, path, limit) => {
    const f = fixture();
    f.commit();
    const { release } = f.registerProtocol();
    const response = await dispatch(path, f.read(), {
      method, headers: { 'content-length': '1' }, body: new Uint8Array(limit + 1),
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: expect.any(String), code: 'WR_REQUEST_TOO_LARGE' });
    expect(net.fetch).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });

  it('rejects a close body and never forwards it as a write', async () => {
    const f = fixture();
    f.commit();
    f.registerProtocol();
    const result = await dispatch(closeSave, f.read(), { method: 'POST', body: '{}' });
    expect(result.status).toBe(400);
    expect(await result.json()).toEqual({ error: expect.any(String), code: 'WR_INVALID_REQUEST' });
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['requestBody', 'document'], ['responseHeaders', 'document'], ['responseBody', 'document'],
    ['requestBody', 'runtime'], ['requestBody', 'caller'],
  ] as const)('drains a stalled fetch %s on %s closure without a later chunk', async (stage, ending) => {
    const f = fixture();
    f.commit();
    const quiescence = new BackendRequestQuiescence();
    f.registerProtocol(undefined, quiescence);
    const started = deferred();
    const aborted = new AbortController();
    const cancel = vi.fn();
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { streamController = controller; },
      pull() { started.resolve(); }, cancel,
    }, { highWaterMark: 0 });
    const fallbackHeaders = deferred<Response>();
    vi.mocked(net.fetch).mockImplementationOnce(async (_url, init) => {
      if (stage === 'responseBody') return new Response(stream);
      started.resolve();
      return Promise.race([fallbackHeaders.promise, new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(Error('synthetic abort')), { once: true });
      })]);
    });
    const request = dispatch(fetchRoot + '/start-permit', f.read(), {
      method: 'POST', signal: aborted.signal, body: stage === 'requestBody' ? stream : '{}', duplex: 'half',
    } as RequestInit);
    await started.promise;
    const drained = vi.fn();
    const drain = quiescence.quiesceAndWait().then(drained);
    if (ending === 'document') f.commit();
    else if (ending === 'runtime') f.stopRuntime();
    else aborted.abort();
    await new Promise(resolve => setImmediate(resolve));
    try {
      expect(drained).toHaveBeenCalledOnce();
      const response = await request;
      expect(response.status).toBe(ending === 'caller' ? 502 : 409);
      if (ending !== 'caller') expect(await response.json()).toMatchObject({ code: 'WR_CONTEXT_CHANGED' });
      if (stage === 'requestBody') expect(net.fetch).not.toHaveBeenCalled();
      if (stage !== 'responseHeaders') expect(cancel).toHaveBeenCalledOnce();
    } finally {
      if (!cancel.mock.calls.length) streamController.close();
      fallbackHeaders.resolve(new Response(null));
      await request;
      await drain;
    }
  });

  it('checks freshness after request-body awaits before attaching the session', async () => {
    const f = fixture();
    f.commit();
    const { release } = f.registerProtocol();
    const reading = deferred();
    const sendChunk = deferred();
    const cancel = vi.fn();
    const init = { method: 'PUT', duplex: 'half', body: new ReadableStream<Uint8Array>({
      async pull(controller) {
        reading.resolve();
        await sendChunk.promise;
        controller.enqueue(new TextEncoder().encode('{}'));
      }, cancel,
    }, { highWaterMark: 0 }) };
    const pending = dispatch(`${reportDetail}/office-notes`, f.read(), init);
    await reading.promise;
    f.commit();
    sendChunk.resolve();
    expect((await pending).status).toBe(409);
    expect(net.fetch).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it.each([...saveRoutes, ...fetchRoutes])('bounds success and error response bytes on %s %s', async (method, path, limit) => {
    const f = fixture();
    f.commit();
    const { write } = f.registerProtocol();
    const init = { method, ...(limit === 0 ? {} : { body: '{}' }) };
    for (const [status, cap] of [[200, 4096], [409, 8192]] as const) {
      vi.mocked(net.fetch).mockResolvedValueOnce(new Response(new Uint8Array(cap), { status }));
      const response = await dispatch(path, f.read(), init);
      expect(response.status).toBe(status);
      expect((await response.arrayBuffer()).byteLength).toBe(cap);
      vi.mocked(net.fetch).mockResolvedValueOnce(new Response(new Uint8Array(cap + 1), { status }));
      expect((await dispatch(path, f.read(), init)).status).toBe(502);
    }
    expect(write).not.toHaveBeenCalled();
  });

  it.each(['PUT', 'POST'] as const)('keeps the %s mutation lease through response read and rejects new writes during drain', async (method) => {
    const path = method === 'PUT' ? `${reportDetail}/working-copy` : closeSave;
    const f = fixture();
    f.commit();
    const quiescence = new BackendRequestQuiescence();
    f.registerProtocol(undefined, quiescence);
    const reading = deferred();
    const finishResponse = deferred();
    vi.mocked(net.fetch).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
      async pull(controller) {
        reading.resolve();
        await finishResponse.promise;
        controller.enqueue(new TextEncoder().encode('{}'));
        controller.close();
      },
    }, { highWaterMark: 0 })));
    const init = { method, ...(method === 'PUT' ? { body: '{}' } : {}) };
    const response = dispatch(path, f.read(), init);
    await reading.promise;
    const settled = vi.fn();
    const drain = quiescence.quiesceAndWait().then(settled);
    const denied = await dispatch(path, f.read(), init);
    expect(denied.status).toBe(503);
    expect(await denied.json()).toEqual({ error: expect.any(String), code: 'WR_WRITE_UNAVAILABLE' });
    expect(settled).not.toHaveBeenCalled();
    finishResponse.resolve();
    expect((await response).status).toBe(200);
    await drain;
    expect(settled).toHaveBeenCalledOnce();
    expect(net.fetch).toHaveBeenCalledOnce();
  });
});

describe('Work Reports named prepare-leave transport', () => {
  it('reserves one intent and accepts only its current sender, frame and exact reply', async () => {
    const f = fixture();
    f.commit();
    const pending = f.context.prepareLeave('workspace-switch');
    const [channel, request] = f.frame.send.mock.calls[0]!;
    expect(channel).toBe(workReportPrepareLeaveIpcChannel);
    expect(request).toEqual({ transitionId: expect.any(String), viewContext: f.read(), reason: 'workspace-switch' });
    expect(await f.context.prepareLeave('restore')).toEqual({ result: 'blocked' });
    const reply = { ...request, result: 'ready' };
    const veto = { ...request, result: 'blocked' };
    f.reply(veto, {});
    f.reply(veto, f.contents, { ...f.frame });
    f.reply(veto, f.contents, f.frame, 'extra argument');
    f.reply({ ...veto, reason: 'close' });
    f.reply({ ...veto, transitionId: mutationId });
    f.reply(reply);
    const prepared = await pending;
    expect(prepared.result).toBe('ready');
    if (prepared.result !== 'ready') throw new Error('Expected a ready preparation');
    expect(prepared.isCurrent()).toBe(true);
    expect(await f.context.prepareLeave('close')).toEqual({ result: 'blocked' });
    prepared.cancel();
    expect(prepared.isCurrent()).toBe(false);
    expect(f.frame.send).toHaveBeenLastCalledWith(workReportCancelPrepareLeaveIpcChannel, request);
    expect(f.read()).toBe(request.viewContext);
  });

  it('rejects extra reply fields and cancels the same attempt', async () => {
    const f = fixture();
    f.commit();
    const pending = f.context.prepareLeave('restore');
    const [, request] = f.frame.send.mock.calls[0]!;
    f.reply({ ...request, result: 'ready', context: 'unexpected' });
    expect(await pending).toEqual({ result: 'blocked' });
    expect(f.frame.send).toHaveBeenLastCalledWith(workReportCancelPrepareLeaveIpcChannel, request);
  });

  it('blocks at 120 seconds, ignores the old reply, and rejects a ready result if the document commits', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      f.commit();
      const pending = f.context.prepareLeave('close');
      const [, old] = f.frame.send.mock.calls[0]!;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(await pending).toEqual({ result: 'blocked' });
      expect(f.frame.send).toHaveBeenLastCalledWith(workReportCancelPrepareLeaveIpcChannel, old);
      const next = f.context.prepareLeave('runtime-restart');
      const [, current] = f.frame.send.mock.calls.at(-1)!;
      f.reply({ ...old, result: 'ready' });
      f.reply({ ...current, result: 'ready' });
      f.commit();
      expect(await next).toEqual({ result: 'blocked' });
      expect(f.read()).not.toBe(old.viewContext);
    } finally {
      vi.useRealTimers();
    }
  });
});

it('allows only the current main document to open OAuth setup and invalidates an outstanding selection', async () => {
  const selected = deferred<'configured'>();
  let valid: (() => boolean) | undefined;
  const setup = vi.fn(async (isCurrent: () => boolean) => {
    valid = isCurrent;
    return selected.promise;
  });
  const f = fixture(setup);
  expect(await f.configure()).toBe('setupUnavailable');
  f.commit();
  expect(await f.configure({}, f.frame)).toBe('setupUnavailable');
  expect(await f.configure(f.contents, {})).toBe('setupUnavailable');
  expect(await f.configure(f.contents, f.frame, 'untrusted-path')).toBe('setupUnavailable');
  expect(setup).not.toHaveBeenCalled();
  const pending = f.configure();
  expect(valid?.()).toBe(true);
  f.commit();
  expect(valid?.()).toBe(false);
  selected.resolve('configured');
  expect(await pending).toBe('setupUnavailable');
  f.stopRuntime();
  expect(await f.configure()).toBe('setupUnavailable');
  f.context.dispose();
  expect(f.removeHandler).toHaveBeenCalledWith(configureWorkReportOAuthChannel);
});

it.each(['reload', 'close'])('blocks owner setup from foreign senders and invalidates a pending %s', async change => {
  const pending = deferred<{ status: 'confirmed'; fetchGranted: boolean }>();
  const open = vi.fn(async (_isCurrent: () => boolean, _signal: AbortSignal) => pending.promise);
  const f = fixture(undefined, open);
  expect(await f.openOwner()).toBe('unavailable');
  f.commit();
  expect(await f.openOwner({}, f.frame)).toBe('unavailable');
  expect(await f.openOwner(f.contents, {})).toBe('unavailable');
  expect(await f.openOwner(f.contents, f.frame, { fetchGranted: true })).toBe('unavailable');
  expect(open).not.toHaveBeenCalled();
  const request = f.openOwner();
  const [isCurrent, signal] = open.mock.calls[0]!;
  expect(isCurrent()).toBe(true);
  expect(signal.aborted).toBe(false);
  if (change === 'close') f.destroy(); else f.commit();
  expect(signal.aborted).toBe(true);
  expect(isCurrent()).toBe(false);
  pending.resolve({ status: 'confirmed', fetchGranted: true });
  expect(await request).toBe('unavailable');
  expect(await f.openOwner()).toBe(change === 'close' ? 'unavailable' : 'confirmedWithFetch');
  f.context.dispose();
  expect(f.removeHandler).toHaveBeenCalledWith(openWorkReportOwnerSetupChannel);
});
