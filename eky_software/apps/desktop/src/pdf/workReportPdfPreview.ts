import { randomUUID } from 'node:crypto';

import { BrowserWindow, net, session, type IpcMain, type Session } from 'electron';

import type { BackendRequestAdmission } from '../main/backendRequestQuiescence.js';
import type { CaptureWorkReportViewContext } from '../main/workReportViewContext.js';
import { createWorkReportPdfExport, workReportPdfSaveFailed, type WorkReportPdfExportPorts } from './workReportPdfExport.js';
import {
  openWorkReportPdfIpcChannel, readOpenWorkReportPdfRequest, workReportPdfOpenMilliseconds,
  readSaveWorkReportPdfRequest, saveWorkReportPdfIpcChannel, type OpenWorkReportPdfReply,
  type OpenWorkReportPdfRequest, type WorkReportPdfFailure,
} from './workReportPdfProtocol.js';
import { showWorkReportPreview, type WorkReportPreviewResource } from './workReportPdfPreviewResponse.js';
import { isBundledWorkReportViewerRequest, workReportPdfViewerOrigin as viewerOrigin } from './workReportPdfViewerPolicy.js';
import { fetchWorkReportPdf, WorkReportPdfError } from './workReportPdfTransport.js';

const previewPartition = 'eky-work-report-pdf';

const failed = (code: WorkReportPdfFailure): OpenWorkReportPdfReply => ({ formatVersion: 1, status: 'failed', code });
type ActiveWorkReportPdf = WorkReportPreviewResource & {
  window: BrowserWindow;
  handle: string;
  viewContext: string;
  defaultFileName: string;
  revoke: () => void;
};

export function createWorkReportPdfPreview(options: {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>;
  mainWindow: BrowserWindow;
  capture: CaptureWorkReportViewContext;
  backend: { port: number; sessionSecret: string };
  admission: BackendRequestAdmission;
  exportPdf?: WorkReportPdfExportPorts;
}) {
  let disposed = false;
  let pending: Promise<OpenWorkReportPdfReply> | undefined;
  let abortPending: (() => void) | undefined;
  let previewSession: Session | undefined;
  let active: ActiveWorkReportPdf | undefined;
  const exporter = options.exportPdf && createWorkReportPdfExport(options.exportPdf);
  const denyDownload = (event: Electron.Event) => event.preventDefault();
  const denyRestrictedFileAccess = (
    event: Electron.Event, _details: Electron.FileSystemAccessRestrictedDetails,
    reply: (action: 'allow' | 'deny' | 'tryAgain') => void,
  ) => { event.preventDefault(); reply('deny'); };

  function getPreviewSession() {
    if (previewSession) return previewSession;
    const selected = session.fromPartition(previewPartition, { cache: false });
    selected.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    selected.setPermissionCheckHandler(() => false);
    selected.setDevicePermissionHandler(() => false);
    selected.on('will-download', denyDownload);
    selected.on('file-system-access-restricted', denyRestrictedFileAccess);
    selected.webRequest.onBeforeRequest((details, callback) => {
      const resource = active;
      callback({ cancel: !resource || !resource.isCurrent() ||
        (details.url !== resource.url && !details.url.startsWith(viewerOrigin) &&
          !isBundledWorkReportViewerRequest(details, resource.window.webContents)) });
    });
    selected.protocol.handle('eky', request => showWorkReportPreview(active, request));
    previewSession = selected;
    return selected;
  }

  function retire(): void {
    const resource = active;
    active = undefined; // Revoke all range/load requests before destroying the window.
    if (!resource) return;
    exporter?.cancelDialog();
    resource.revoke();
    if (!resource.window.isDestroyed()) resource.window.destroy();
  }

  async function open(request: OpenWorkReportPdfRequest, isContextCurrent: () => boolean): Promise<OpenWorkReportPdfReply> {
    const controller = new AbortController();
    const deadline = performance.now() + workReportPdfOpenMilliseconds;
    let candidateWindow: BrowserWindow | undefined;
    const cancel = () => {
      controller.abort();
      if (candidateWindow && !candidateWindow.isDestroyed()) candidateWindow.destroy();
    };
    abortPending = cancel;
    const timer = setTimeout(cancel, workReportPdfOpenMilliseconds);
    let lease: ReturnType<BackendRequestAdmission['begin']>;
    let opened = false;
    const current = () => !disposed && isContextCurrent();
    const assertCurrent = () => {
      if (!current()) throw new WorkReportPdfError('WR_CONTEXT_CHANGED');
      if (controller.signal.aborted || performance.now() >= deadline) throw new WorkReportPdfError('WR_PDF_UNAVAILABLE');
    };
    try {
      assertCurrent();
      lease = options.admission.begin('POST');
      if (!lease) return failed('WR_PDF_UNAVAILABLE');
      retire();
      assertCurrent();
      const bytes = await fetchWorkReportPdf((url, init) => net.fetch(url, init), options.backend, request,
        controller.signal, assertCurrent);
      assertCurrent();
      const resourceId = randomUUID();
      const url = `eky://work-report-pdf/${resourceId}.pdf`;
      const window = new BrowserWindow({
        parent: options.mainWindow, show: false, width: 980, height: 920, title: 'Eky - Työraportin PDF',
        webPreferences: { session: getPreviewSession(), sandbox: true, contextIsolation: true, webSecurity: true,
          devTools: false, nodeIntegration: false, nodeIntegrationInWorker: false, webviewTag: false,
          allowRunningInsecureContent: false, plugins: true },
      });
      candidateWindow = window;
      window.removeMenu();
      window.on('page-title-updated', event => event.preventDefault());
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-attach-webview', event => event.preventDefault());
      window.webContents.on('will-navigate', (event, target) => { if (target !== url) event.preventDefault(); });
      window.webContents.on('will-frame-navigate', details => {
        if (details.url !== url && (details.isMainFrame || !details.url.startsWith(viewerOrigin))) {
          details.preventDefault();
        }
      });
      window.webContents.on('will-redirect', event => event.preventDefault());
      const lifetime = new AbortController();
      const resource: ActiveWorkReportPdf = {
        url, bytes, window, closed: lifetime.signal, revoke: () => lifetime.abort(),
        handle: resourceId, viewContext: request.viewContext,
        defaultFileName: `Tyoraportti-${request.reportId}-${new Date().toISOString().replace(/[:.]/gu, '-')}.pdf`,
        isCurrent: () => active === resource && current(),
      };
      active = resource;
      window.once('closed', () => { if (active === resource) retire(); });
      window.webContents.once('render-process-gone', () => { if (active === resource) retire(); });
      await window.loadURL(url);
      assertCurrent();
      if (!resource.isCurrent() || window.isDestroyed()) return failed('WR_CONTEXT_CHANGED');
      window.show();
      window.focus();
      opened = true;
      return { formatVersion: 1, status: 'opened', pdfHandle: resourceId };
    } catch (error) {
      return !current() ? failed('WR_CONTEXT_CHANGED') : controller.signal.aborted ? failed('WR_PDF_UNAVAILABLE') :
        failed(error instanceof WorkReportPdfError ? error.code : 'WR_PDF_FAILED');
    } finally {
      clearTimeout(timer);
      abortPending = undefined;
      if (!opened) {
        if (candidateWindow === active?.window) retire();
        if (candidateWindow && !candidateWindow.isDestroyed()) candidateWindow.destroy();
      }
      lease?.release();
    }
  }

  function isExpectedSender(event: Electron.IpcMainInvokeEvent) {
    const window = options.mainWindow;
    return !disposed && !window.isDestroyed() && !window.webContents.isDestroyed() &&
      event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame;
  }

  options.ipcMain.handle(openWorkReportPdfIpcChannel, (event, ...args: unknown[]) => {
    if (!isExpectedSender(event)) return failed('WR_FORBIDDEN');
    const request = args.length === 1 ? readOpenWorkReportPdfRequest(args[0]) : undefined;
    if (!request) return failed('WR_INVALID_REQUEST');
    const current = options.capture(request.viewContext);
    if (!current?.()) return failed('WR_CONTEXT_CHANGED');
    if (pending || exporter?.busy()) return failed('WR_PDF_UNAVAILABLE');
    const task = open(request, current);
    pending = task;
    return task.finally(() => { if (pending === task) pending = undefined; });
  });

  options.ipcMain.handle(saveWorkReportPdfIpcChannel, (event, ...args: unknown[]) => {
    if (!isExpectedSender(event)) return workReportPdfSaveFailed('WR_FORBIDDEN');
    const request = args.length === 1 ? readSaveWorkReportPdfRequest(args[0]) : undefined;
    if (!request) return workReportPdfSaveFailed('WR_INVALID_REQUEST');
    const documentCurrent = options.capture(request.viewContext);
    if (!documentCurrent?.()) return workReportPdfSaveFailed('WR_CONTEXT_CHANGED');
    if (!exporter) return workReportPdfSaveFailed('WR_PDF_UNAVAILABLE');
    const getCurrent = () => {
      const value = active;
      return value?.handle === request.pdfHandle && value.viewContext === request.viewContext &&
        documentCurrent() && value.isCurrent() ? value : undefined;
    };
    const fileName = getCurrent()?.defaultFileName;
    return fileName ? exporter.save(getCurrent, fileName).then(result => {
      if (result.status === 'cancelled') return result;
      return !disposed && documentCurrent() ? result : workReportPdfSaveFailed('WR_CONTEXT_CHANGED');
    }) : workReportPdfSaveFailed('WR_PDF_HANDLE_INVALID');
  });

  function invalidate() {
    abortPending?.();
    retire();
  }

  return {
    invalidate,
    async dispose() {
      if (!disposed) {
        disposed = true;
        options.ipcMain.removeHandler(openWorkReportPdfIpcChannel);
        options.ipcMain.removeHandler(saveWorkReportPdfIpcChannel);
        invalidate();
      }
      await exporter?.stop();
      await pending;
      if (previewSession) {
        previewSession.protocol.unhandle('eky');
        previewSession.removeListener('will-download', denyDownload);
        previewSession.removeListener('file-system-access-restricted', denyRestrictedFileAccess);
        previewSession = undefined;
      }
    },
  };
}
