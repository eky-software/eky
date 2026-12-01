import { randomUUID } from 'node:crypto';

import type { BrowserWindow, IpcMain, WebFrameMain } from 'electron';

import { blockedWorkReportLeave, createWorkReportPrepareLeave, type CaptureWorkReportPrepareLeave } from './workReportPrepareLeave.js';

export const readWorkReportViewContextIpcChannel = 'eky:work-reports:read-view-context';

export const configureWorkReportOAuthChannel = 'eky:work-reports:configure-desktop-oauth';
type SetupStatus = import('./workReportDesktopOAuthStore.js').WorkReportDesktopOAuthSetupStatus;
export const openWorkReportOwnerSetupChannel = 'eky:work-reports:open-owner-setup';
type OwnerSetupResult = import('./workReportOwnerSetup.js').WorkReportOwnerSetupResult;
const businessOrigin = 'eky://app';

function isBusinessPage(url: string): boolean {
  const page = URL.parse(url);
  return page !== null && page.protocol === 'eky:' && page.host === 'app' &&
    page.username === '' && page.password === '' && page.pathname === '/index.html' &&
    page.search === '' && page.hash !== '#workspace-selector';
}

interface DocumentGeneration {
  readonly frame: WebFrameMain;
  readonly lifetime: AbortController;
  readonly viewContext: string;
  readonly openingDocument: string;
}

export type CaptureWorkReportViewContext = (viewContext: string) => (() => boolean) | undefined;

export function createWorkReportViewContext(
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>,
  mainWindow: BrowserWindow,
  isRuntimeCurrent: () => boolean,
  onInvalidated?: () => void,
  configureOAuth?: (isCurrent: () => boolean) => Promise<SetupStatus>,
  openOwnerSetup?: (isCurrent: () => boolean, signal: AbortSignal) => Promise<OwnerSetupResult>,
): {
  capture: CaptureWorkReportViewContext;
  captureFetchSignal(viewContext: string, runtimeSignal: AbortSignal): AbortSignal | undefined;
  captureOpeningDocument(viewContext: string): string | undefined;
  acceptsOpeningDocument(value: string): boolean;
  capturePrepareLeave: CaptureWorkReportPrepareLeave;
  prepareLeave: ReturnType<typeof createWorkReportPrepareLeave>['prepareLeave'];
  dispose(): void;
} {
  const contents = mainWindow.webContents;
  let generation: DocumentGeneration | undefined;
  let disposed = false;
  const leave = createWorkReportPrepareLeave(ipcMain, contents, currentDocument);

  function readBusinessFrame(): WebFrameMain | undefined {
    if (disposed || !isRuntimeCurrent() || mainWindow.isDestroyed() || contents.isDestroyed()) {
      return undefined;
    }
    const frame = contents.mainFrame;
    if (frame && !frame.detached && frame.origin === businessOrigin && isBusinessPage(frame.url)) {
      return frame;
    }
    return undefined;
  }

  function invalidateDocument(): void {
    generation?.lifetime.abort();
    generation = undefined;
    leave.invalidateDocument();
    onInvalidated?.();
  }

  function didNavigateInPage(_event: Electron.Event, url: string, isMainFrame: boolean): void {
    if (isMainFrame && generation && !isBusinessPage(url)) invalidateDocument();
  }

  function didNavigate(
    _event: Electron.Event, url: string, _status: number, _statusText: string,
    isMainFrame: boolean, processId: number, routingId: number,
  ): void {
    if (!isMainFrame) return;
    invalidateDocument();
    const frame = readBusinessFrame();
    if (frame?.processId === processId && frame.routingId === routingId && isBusinessPage(url)) {
      generation = { frame, lifetime: new AbortController(), viewContext: randomUUID(), openingDocument: randomUUID() };
    }
  }

  function didCommitErrorPage(
    _event: Electron.Event, _code: number, _description: string, _url: string, isMainFrame: boolean,
  ): void {
    if (isMainFrame) invalidateDocument();
  }

  function currentDocument(): DocumentGeneration | undefined {
    return generation && generation.frame === readBusinessFrame() ? generation : undefined;
  }

  ipcMain.handle(readWorkReportViewContextIpcChannel, (event, ...args: unknown[]) => {
    const document = currentDocument();
    if (args.length !== 0 || !document || event.sender !== contents || event.senderFrame !== document.frame) {
      throw new Error('WR_CONTEXT_CHANGED');
    }
    return document.viewContext;
  });

  if (configureOAuth) {
    ipcMain.handle(configureWorkReportOAuthChannel, async (event, ...args: unknown[]): Promise<SetupStatus> => {
      try {
        const document = currentDocument();
        if (args.length || !document || event.sender !== contents || event.senderFrame !== document.frame) return 'setupUnavailable';
        const isCurrent = () => currentDocument() === document;
        const result = await configureOAuth(isCurrent);
        if (isCurrent() && (result === 'configured' || result === 'alreadyConfigured' || result === 'cancelled')) return result;
        return 'setupUnavailable';
      } catch { return 'setupUnavailable'; }
    });
  }

  if (openOwnerSetup) {
    ipcMain.handle(openWorkReportOwnerSetupChannel, async (event, ...args: unknown[]) => {
      try {
        const document = currentDocument();
        if (args.length || !document || event.sender !== contents || event.senderFrame !== document.frame) return 'unavailable';
        const isCurrent = () => currentDocument() === document;
        const result = await openOwnerSetup(isCurrent, document.lifetime.signal);
        if (!isCurrent()) return 'unavailable';
        if (result.status === 'confirmed' && typeof result.fetchGranted === 'boolean') {
          return result.fetchGranted ? 'confirmedWithFetch' : 'confirmed';
        }
        if (result.status === 'cancelled' || result.status === 'bindingConfirmedFetchUnavailable') return result.status;
      } catch { /* Return only a fixed status to this document. */ }
      return 'unavailable';
    });
  }

  // Electron 44's DidFinishNavigation emits these only after commit;
  // despite its name, did-fail-provisional-load here means a committed error page.
  contents.on('did-frame-navigate', didNavigate);
  contents.on('did-navigate-in-page', didNavigateInPage);
  contents.on('did-fail-provisional-load', didCommitErrorPage);
  contents.on('render-process-gone', invalidateDocument);
  contents.once('destroyed', invalidateDocument);
  mainWindow.once('closed', invalidateDocument);

  return {
    prepareLeave: leave.prepareLeave,
    captureFetchSignal(viewContext, runtimeSignal) {
      const doc = currentDocument();
      if (!doc || doc.viewContext !== viewContext || runtimeSignal.aborted) return undefined;
      return AbortSignal.any([doc.lifetime.signal, runtimeSignal]);
    },
    captureOpeningDocument(viewContext) {
      const doc = currentDocument();
      return doc?.viewContext === viewContext ? doc.openingDocument : undefined;
    },
    acceptsOpeningDocument(value) { return currentDocument()?.openingDocument === value; },
    capturePrepareLeave(reason) {
      const document = currentDocument();
      if (!document) return undefined;
      return () => currentDocument() === document
        ? leave.prepareLeave(reason) : Promise.resolve(blockedWorkReportLeave);
    },
    capture(viewContext) {
      const document = currentDocument();
      if (!document || document.viewContext !== viewContext) return undefined;
      return () => currentDocument() === document;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      invalidateDocument();
      leave.dispose();
      ipcMain.removeHandler(readWorkReportViewContextIpcChannel);
      if (configureOAuth) ipcMain.removeHandler(configureWorkReportOAuthChannel);
      if (openOwnerSetup) ipcMain.removeHandler(openWorkReportOwnerSetupChannel);
      if (!contents.isDestroyed()) {
        contents.off('did-frame-navigate', didNavigate);
        contents.off('did-navigate-in-page', didNavigateInPage);
        contents.off('did-fail-provisional-load', didCommitErrorPage);
        contents.off('render-process-gone', invalidateDocument);
        contents.off('destroyed', invalidateDocument);
      }
      if (!mainWindow.isDestroyed()) mainWindow.off('closed', invalidateDocument);
    },
  };
}
