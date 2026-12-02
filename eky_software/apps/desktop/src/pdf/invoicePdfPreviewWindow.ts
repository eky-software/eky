import type {
  BrowserWindow,
  IpcMain,
  IpcMainInvokeEvent,
} from 'electron';

import { hasVisiblePdfPreview } from './invoicePdfPreviewRendering.js';
import {
  createInvoicePdfPreviewUrl,
  createInvoicePdfPreviewWindowOptions,
  isAllowedInvoicePdfPreviewNavigation,
} from './invoicePdfPreviewPolicy.js';
import { invoicePdfPreviewIpcChannel } from './invoicePdfPreviewTypes.js';

interface InvoicePdfPreviewWindowControllerOptions {
  createWindow(
    options: ReturnType<typeof createInvoicePdfPreviewWindowOptions>,
  ): BrowserWindow;
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>;
  mainWindow: BrowserWindow;
  restoreMainWindowFocus(): void;
  showSafeError(): void;
  verifyPdfAvailable(url: string): Promise<boolean>;
}

interface ActiveInvoicePdfPreview {
  expectedUrl: string;
  ready: Promise<void>;
  window: BrowserWindow;
}

export interface InvoicePdfPreviewWindowController {
  close(): void;
  closeForSmoke(): Promise<void>;
  dispose(): void;
  hasRendererBridgeForSmoke(): Promise<boolean>;
  openForSmoke(invoiceId: string): Promise<void>;
}

const blockedSmokeNavigationUrl = 'data:text/plain,blocked-by-eky';
const previewPaintPollIntervalMilliseconds = 100;
const previewPaintTimeoutMilliseconds = 5_000;

function isTrustedMainWindowRequest(
  event: IpcMainInvokeEvent,
  mainWindow: BrowserWindow,
): boolean {
  return (
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame
  );
}

export function createInvoicePdfPreviewWindowController(
  options: InvoicePdfPreviewWindowControllerOptions,
): InvoicePdfPreviewWindowController {
  let activePreview: ActiveInvoicePdfPreview | undefined;

  async function focusPreview(preview: ActiveInvoicePdfPreview): Promise<void> {
    await preview.ready;

    if (activePreview === preview && !preview.window.isDestroyed()) {
      preview.window.focus();
    }
  }

  async function openInvoicePdf(
    invoiceId: unknown,
    target?: unknown,
  ): Promise<void> {
    const expectedUrl = createInvoicePdfPreviewUrl(invoiceId, target);

    if (
      activePreview !== undefined &&
      activePreview.expectedUrl === expectedUrl &&
      !activePreview.window.isDestroyed()
    ) {
      if (target !== undefined) {
        await focusPreview(activePreview);
        return;
      }

      // The current-PDF URL is mutable across reopen/reapproval. Never focus
      // bytes from an earlier open, even if the new availability check fails.
      activePreview.window.close();
      activePreview = undefined;
    }

    let pdfAvailable = false;

    try {
      pdfAvailable = await options.verifyPdfAvailable(expectedUrl);
    } catch {
      pdfAvailable = false;
    }

    if (!pdfAvailable) {
      options.showSafeError();
      throw new Error('INVOICE_PDF_PREVIEW_FAILED');
    }

    if (
      activePreview !== undefined &&
      activePreview.expectedUrl === expectedUrl &&
      !activePreview.window.isDestroyed()
    ) {
      await focusPreview(activePreview);
      return;
    }

    if (activePreview !== undefined && !activePreview.window.isDestroyed()) {
      activePreview.window.close();
    }

    const previewWindow = options.createWindow(
      createInvoicePdfPreviewWindowOptions(options.mainWindow),
    );

    previewWindow.removeMenu();
    previewWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    previewWindow.webContents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });
    previewWindow.webContents.on('will-navigate', (event, targetUrl) => {
      if (!isAllowedInvoicePdfPreviewNavigation(targetUrl, expectedUrl)) {
        event.preventDefault();
      }
    });

    const ready = previewWindow
      .loadURL(expectedUrl)
      .then(() => {
        if (
          activePreview?.window === previewWindow &&
          !previewWindow.isDestroyed()
        ) {
          previewWindow.show();
          previewWindow.focus();
        }
      })
      .catch(() => {
        if (activePreview?.window === previewWindow) {
          activePreview = undefined;

          if (!previewWindow.isDestroyed()) {
            previewWindow.close();
          }

          options.showSafeError();
        }

        throw new Error('INVOICE_PDF_PREVIEW_FAILED');
      });

    activePreview = {
      expectedUrl,
      ready,
      window: previewWindow,
    };
    previewWindow.once('closed', () => {
      if (activePreview?.window === previewWindow) {
        activePreview = undefined;
      }

      options.restoreMainWindowFocus();
    });

    await ready;
  }

  options.ipcMain.removeHandler(invoicePdfPreviewIpcChannel);
  options.ipcMain.handle(
    invoicePdfPreviewIpcChannel,
    async (event, invoiceId: unknown, target?: unknown, ...extraArgs: unknown[]) => {
      if (!isTrustedMainWindowRequest(event, options.mainWindow)) {
        throw new Error('INVOICE_PDF_PREVIEW_FORBIDDEN');
      }

      if (extraArgs.length > 0) {
        throw new Error('INVOICE_PDF_PREVIEW_INVALID_TARGET');
      }

      await openInvoicePdf(invoiceId, target);
    },
  );

  return {
    close() {
      if (activePreview !== undefined && !activePreview.window.isDestroyed()) {
        activePreview.window.close();
      }

      activePreview = undefined;
    },
    async closeForSmoke() {
      const preview = activePreview;

      if (preview === undefined || preview.window.isDestroyed()) {
        activePreview = undefined;
        return;
      }

      await new Promise<void>((resolveClose) => {
        preview.window.once('closed', resolveClose);
        preview.window.close();
      });
    },
    dispose() {
      options.ipcMain.removeHandler(invoicePdfPreviewIpcChannel);

      if (activePreview !== undefined && !activePreview.window.isDestroyed()) {
        activePreview.window.close();
      }

      activePreview = undefined;
    },
    async hasRendererBridgeForSmoke() {
      return options.mainWindow.webContents.executeJavaScript(
        `typeof window.ekyDesktop === 'object' &&
          typeof window.ekyDesktop.chooseInvoicePdfArchiveDirectory === 'function' &&
          typeof window.ekyDesktop.createEncryptedProfileBackup === 'function' &&
          typeof window.ekyDesktop.createManualRecoveryPoint === 'function' &&
          typeof window.ekyDesktop.createSupportBundle === 'function' &&
          typeof window.ekyDesktop.createEmptyWorkspace === 'function' &&
          typeof window.ekyDesktop.cancelLocalUpdate === 'function' &&
          typeof window.ekyDesktop.configureWorkReportDesktopOAuth === 'function' &&
          typeof window.ekyDesktop.confirmLocalUpdate === 'function' &&
          typeof window.ekyDesktop.deleteWorkspace === 'function' &&
          typeof window.ekyDesktop.disableInvoicePdfArchive === 'function' &&
          typeof window.ekyDesktop.discardSelectedLocalUpdate === 'function' &&
          typeof window.ekyDesktop.getInvoicePdfArchiveStatus === 'function' &&
          typeof window.ekyDesktop.getLocalUpdateStatus === 'function' &&
          typeof window.ekyDesktop.getOperationalLogFailureStatus === 'function' &&
          typeof window.ekyDesktop.getProfileBackupStatus === 'function' &&
          typeof window.ekyDesktop.getWorkspaceManagementStatus === 'function' &&
          typeof window.ekyDesktop.inspectEncryptedProfileBackup === 'function' &&
          typeof window.ekyDesktop.importWorkspaceBackupAsNew === 'function' &&
          typeof window.ekyDesktop.openInvoicePdf === 'function' &&
          typeof window.ekyDesktop.openInvoicePdfArchiveDirectory === 'function' &&
          typeof window.ekyDesktop.openOperationalLogFolder === 'function' &&
          typeof window.ekyDesktop.onOperationalLogFailure === 'function' &&
          typeof window.ekyDesktop.onWorkReportPrepareLeave === 'function' &&
          typeof window.ekyDesktop.readWorkReportViewContext === 'function' &&
          typeof window.ekyDesktop.openWorkReportOwnerSetup === 'function' &&
          typeof window.ekyDesktop.openWorkReportPdf === 'function' &&
          typeof window.ekyDesktop.saveWorkReportPdf === 'function' &&
          typeof window.ekyDesktop.renameWorkspace === 'function' &&
          typeof window.ekyDesktop.replaceActiveWorkspaceFromBackup === 'function' &&
          typeof window.ekyDesktop.retryPendingInvoicePdfArchiveTasks === 'function' &&
          typeof window.ekyDesktop.selectLocalUpdate === 'function' &&
          typeof window.ekyDesktop.switchWorkspace === 'function' &&
          Object.keys(window.ekyDesktop).length === 32`,
        true,
      );
    },
    async openForSmoke(invoiceId) {
      await openInvoicePdf(invoiceId);

      if (
        activePreview === undefined ||
        activePreview.expectedUrl !== createInvoicePdfPreviewUrl(invoiceId) ||
        activePreview.window.isDestroyed()
      ) {
        throw new Error('DESKTOP_SMOKE_PDF_PREVIEW_SECURITY_FAILED');
      }

      await assertPackagedPreviewSecurity(
        activePreview.window,
        createInvoicePdfPreviewUrl(invoiceId),
      );
      await assertPackagedPreviewRendering(activePreview.window);
    },
  };
}

async function assertPackagedPreviewRendering(
  previewWindow: BrowserWindow,
): Promise<void> {
  const deadline = Date.now() + previewPaintTimeoutMilliseconds;

  while (Date.now() < deadline) {
    const capture = await previewWindow.webContents.capturePage();
    const size = capture.getSize();

    if (
      hasVisiblePdfPreview({
        bitmap: capture.toBitmap(),
        height: size.height,
        width: size.width,
      })
    ) {
      return;
    }

    await new Promise((resolve) =>
      setTimeout(resolve, previewPaintPollIntervalMilliseconds),
    );
  }

  throw new Error('DESKTOP_SMOKE_PDF_PREVIEW_RENDERING_FAILED');
}

async function assertPackagedPreviewSecurity(
  previewWindow: BrowserWindow,
  expectedUrl: string,
): Promise<void> {
  const nodePrivilegesAbsent = await previewWindow.webContents.executeJavaScript(
    `typeof require === 'undefined' &&
      typeof module === 'undefined' &&
      typeof process === 'undefined'`,
    true,
  );

  if (nodePrivilegesAbsent !== true) {
    throw new Error('DESKTOP_SMOKE_PDF_PREVIEW_SECURITY_FAILED');
  }

  const popupDenied = await previewWindow.webContents.executeJavaScript(
    `(() => {
      try {
        return window.open(${JSON.stringify(blockedSmokeNavigationUrl)}) === null;
      } catch {
        return true;
      }
    })()`,
    true,
  );

  if (popupDenied !== true) {
    throw new Error('DESKTOP_SMOKE_PDF_PREVIEW_SECURITY_FAILED');
  }

  await previewWindow.webContents
    .executeJavaScript(
      `(() => {
        try {
          window.location.href = ${JSON.stringify(blockedSmokeNavigationUrl)};
        } catch {
          // A rejected assignment is also an acceptable secure outcome.
        }
      })()`,
      true,
    )
    .catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 50));

  if (previewWindow.webContents.getURL() !== expectedUrl) {
    throw new Error('DESKTOP_SMOKE_PDF_PREVIEW_SECURITY_FAILED');
  }
}
