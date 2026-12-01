import { EventEmitter } from 'node:events';

import { net, session, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { expect, it, vi } from 'vitest';

import { createWorkReportPdfPreview } from './workReportPdfPreview.js';
import type { WorkReportPdfExportPorts } from './workReportPdfExport.js';
import { openWorkReportPdfIpcChannel, saveWorkReportPdfIpcChannel, type OpenWorkReportPdfRequest } from './workReportPdfProtocol.js';

vi.mock('electron', () => {
  const previewSession = Object.assign(new EventEmitter(), {
    setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn(), setDevicePermissionHandler: vi.fn(),
    protocol: { handle: vi.fn(), unhandle: vi.fn() }, webRequest: { onBeforeRequest: vi.fn() },
  });
  return {
    net: { fetch: vi.fn() },
    session: { fromPartition: vi.fn(() => previewSession) },
    BrowserWindow: class extends EventEmitter {
      destroyed = false;
      webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() });
      removeMenu() {}
      loadURL() { return Promise.resolve(); }
      show() {}
      focus() {}
      isDestroyed() { return this.destroyed; }
      destroy() { this.destroyed = true; this.emit('closed'); }
    },
  };
});

const runtime = '11111111-1111-4111-8111-111111111111';
const report = '22222222-2222-4222-8222-222222222222';
const request: OpenWorkReportPdfRequest = {
  formatVersion: 1, viewContext: runtime, reportId: report,
  expected: { content: { source: 'original', revision: null }, officeNotesRevision: null, handlingStateRevision: report },
};
const bytes = new TextEncoder().encode('%PDF-1.7\nsynthetic\n%%EOF\n');
const toUrl = (id: string) => `eky://work-report-pdf/${id}.pdf`;

async function fixture(test: (fixture: ReturnType<typeof initialize>) => Promise<void>, exportPdf?: WorkReportPdfExportPorts) {
  vi.clearAllMocks();
  const f = initialize(exportPdf);
  try { await test(f); }
  finally { await f.preview.dispose(); }
}

function initialize(exportPdf?: WorkReportPdfExportPorts) {
  const frame = {};
  const contents = { mainFrame: frame, isDestroyed: () => false };
  const handle = vi.fn<IpcMain['handle']>();
  const removeHandler = vi.fn<IpcMain['removeHandler']>();
  const release = vi.fn();
  const begin = vi.fn(() => ({ release }));
  let current = true;
  const preview = createWorkReportPdfPreview({
    ipcMain: { handle, removeHandler },
    mainWindow: { webContents: contents, isDestroyed: () => false } as unknown as BrowserWindow,
    capture: context => context === runtime ? () => current : undefined,
    backend: { port: 45900, sessionSecret: 'synthetic-secret' },
    admission: { begin },
    ...(exportPdf ? { exportPdf } : {}),
  });
  expect(handle.mock.calls[0]?.[0]).toBe(openWorkReportPdfIpcChannel);
  const open = handle.mock.calls[0]![1];
  expect(handle.mock.calls[1]?.[0]).toBe(saveWorkReportPdfIpcChannel);
  const save = handle.mock.calls[1]![1];
  return {
    preview, begin, release, removeHandler,
    invoke(value: unknown = request, senderFrame: object = frame) {
      return open({ sender: contents, senderFrame } as unknown as IpcMainInvokeEvent, value);
    },
    save(value: unknown, senderFrame: object = frame) {
      return save({ sender: contents, senderFrame } as unknown as IpcMainInvokeEvent, value);
    },
    invalidate() { current = false; preview.invalidate(); },
  };
}

it('denies another frame or document before borrowing the runtime response admission', () =>
  fixture(async f => {
    expect(await f.invoke(request, {})).toMatchObject({ status: 'failed', code: 'WR_FORBIDDEN' });
    expect(await f.invoke({ ...request, viewContext: report })).toMatchObject({ status: 'failed', code: 'WR_CONTEXT_CHANGED' });
    expect(f.begin).not.toHaveBeenCalled();
    expect(net.fetch).not.toHaveBeenCalled();
  }));

it('uses a nonpersistent cache-disabled session and revokes the previous preview URL', () =>
  fixture(async f => {
    vi.mocked(net.fetch).mockImplementation(async () => new Response(bytes, { headers: {
      'content-type': 'application/pdf', 'content-length': String(bytes.length),
    } }));
    const first = await f.invoke();
    expect(first).toMatchObject({ status: 'opened', pdfHandle: expect.any(String) });
    expect(session.fromPartition).toHaveBeenCalledExactlyOnceWith('eky-work-report-pdf', { cache: false });
    const selected = vi.mocked(session.fromPartition).mock.results[0]!.value;
    const serve = vi.mocked(selected.protocol.handle).mock.calls[0]![1];
    const download = { preventDefault: vi.fn() };
    (selected as unknown as EventEmitter).emit('will-download', download);
    expect(download.preventDefault).toHaveBeenCalledOnce();
    const restrictedReply = vi.fn();
    (selected as unknown as EventEmitter).emit('file-system-access-restricted', download, {}, restrictedReply);
    expect(restrictedReply).toHaveBeenCalledExactlyOnceWith('deny');
    expect(selected.setPermissionCheckHandler).toHaveBeenCalledOnce();
    const second = await f.invoke();
    expect(second).toMatchObject({ status: 'opened', pdfHandle: expect.any(String) });
    expect(second.pdfHandle).not.toBe(first.pdfHandle);
    expect((await serve(new Request(toUrl(first.pdfHandle)))).status).toBe(404);
    const reply = await serve(new Request(toUrl(second.pdfHandle)));
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(new Uint8Array(await reply.arrayBuffer())).toEqual(bytes);
    f.invalidate();
    expect((await serve(new Request(toUrl(second.pdfHandle)))).status).toBe(404);
    await f.preview.dispose();
    expect(selected.protocol.unhandle).toHaveBeenCalledExactlyOnceWith('eky');
    expect(f.release).toHaveBeenCalledTimes(2);
  }));

it('shares the preview buffer with the live writer and delays shutdown until publication settles', () => {
  let resolvePublish!: (outcome: 'saved') => void;
  const publish = vi.fn(async (_destination: string, _bytes: Uint8Array) =>
    new Promise<'saved'>(resolve => { resolvePublish = resolve; }));
  const selectTarget = vi.fn(async () => 'C:\\test\\out.pdf');
  return fixture(async f => {
    vi.mocked(net.fetch).mockImplementation(async () => new Response(bytes, { headers: {
      'content-type': 'application/pdf', 'content-length': String(bytes.length),
    } }));
    const old = await f.invoke();
    const opened = await f.invoke();
    const saveRequest = { formatVersion: 1, viewContext: runtime, pdfHandle: opened.pdfHandle };
    const selected = vi.mocked(session.fromPartition).mock.results[0]!.value;
    const serve = vi.mocked(selected.protocol.handle).mock.calls[0]![1];
    const url = toUrl(opened.pdfHandle);
    const preview = await serve(new Request(url, { headers: { range: 'bytes=1-3' } }));
    const reader = preview.body!.getReader();
    const view = (await reader.read()).value!;
    reader.releaseLock();
    expect(await f.save({ ...saveRequest, pdfHandle: old.pdfHandle })).toMatchObject({ code: 'WR_PDF_HANDLE_INVALID' });
    expect(await f.save(saveRequest, {})).toMatchObject({ code: 'WR_FORBIDDEN' });
    expect(selectTarget).not.toHaveBeenCalled();
    const saved = f.save(saveRequest);
    await vi.waitFor(() => expect(publish).toHaveBeenCalledExactlyOnceWith('C:\\test\\out.pdf', bytes));
    expect(publish.mock.calls[0]?.[1].buffer).toBe(view.buffer);
    expect(await f.invoke()).toMatchObject({ code: 'WR_PDF_UNAVAILABLE' });
    expect(net.fetch).toHaveBeenCalledTimes(2);
    const onClosed = vi.fn();
    const closed = f.preview.dispose().then(onClosed);
    expect((await serve(new Request(url))).status).toBe(404);
    expect(onClosed).not.toHaveBeenCalled();
    resolvePublish('saved');
    expect(await saved).toMatchObject({ code: 'WR_CONTEXT_CHANGED' });
    await closed;
    expect(onClosed).toHaveBeenCalledOnce();
  }, { selectTarget, publish });
});

it('does not reuse an address or restore stale bytes when a new preview owner is created', async () => {
  const mockFetch = vi.mocked(net.fetch);
  let oldUrl: string;
  await fixture(async first => {
    mockFetch.mockImplementation(async () => new Response(bytes, { headers: {
      'content-type': 'application/pdf', 'content-length': String(bytes.length),
    } }));
    oldUrl = toUrl((await first.invoke()).pdfHandle);
  });
  await fixture(async restarted => {
    const opened = await restarted.invoke();
    const currentUrl = toUrl(opened.pdfHandle);
    expect(currentUrl).not.toBe(oldUrl);
    const selected = vi.mocked(session.fromPartition).mock.results[0]!.value;
    const serve = vi.mocked(selected.protocol.handle).mock.calls[0]![1];
    expect((await serve(new Request(oldUrl))).status).toBe(404);
    expect((await serve(new Request(currentUrl, { method: 'HEAD' }))).headers.get('cache-control')).toBe('no-store');
    expect(mockFetch).toHaveBeenCalledOnce();
  });
});

it('aborts an opening at document close and waits for its settlement before removing admission', () =>
  fixture(async f => {
    let resolveFetch!: (value: Response) => void;
    let signal: AbortSignal | null | undefined;
    vi.mocked(net.fetch).mockImplementation(async (_url, options) => {
      signal = options?.signal;
      return new Promise<Response>(resolve => { resolveFetch = resolve; });
    });
    const opening = f.invoke();
    await vi.waitFor(() => expect(resolveFetch).toBeTypeOf('function'));
    const closed = f.preview.dispose();
    expect(signal?.aborted).toBe(true);
    expect(f.release).not.toHaveBeenCalled();
    resolveFetch(new Response(bytes));
    expect(await opening).toMatchObject({ code: 'WR_CONTEXT_CHANGED' });
    await closed;
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.removeHandler.mock.calls).toEqual([[openWorkReportPdfIpcChannel], [saveWorkReportPdfIpcChannel]]);
  }));
