import { contextBridge, ipcRenderer } from 'electron';

import type {
  InvoicePdfPreviewApi,
  InvoicePdfPreviewTarget,
} from '../pdf/invoicePdfPreviewTypes.js';
import type { WorkspaceDeletionRequest } from '../workspaces/management/workspaceManagementCapabilityProtocol.js';
import type { WorkReportLeaveRequest, WorkReportLeaveResult } from '../main/workReportPrepareLeave.js';
import type {
  OpenWorkReportPdfReply, OpenWorkReportPdfRequest, SaveWorkReportPdfReply, SaveWorkReportPdfRequest,
} from '../pdf/workReportPdfProtocol.js';

const invoicePdfPreviewIpcChannel = 'eky:invoice-pdf-preview:open';
const openOperationalLogFolderIpcChannel =
  'eky:diagnostics:open-operational-log-folder';
const createSupportBundleIpcChannel =
  'eky:diagnostics:create-support-bundle';
const getOperationalLogFailureStatusIpcChannel =
  'eky:diagnostics:get-operational-log-failure-status';
const operationalLogFailureObservedIpcChannel =
  'eky:diagnostics:operational-log-failure-observed';
const getInvoicePdfArchiveStatusIpcChannel =
  'eky:invoice-pdf-archive:get-status';
const chooseInvoicePdfArchiveDirectoryIpcChannel =
  'eky:invoice-pdf-archive:choose-directory';
const openInvoicePdfArchiveDirectoryIpcChannel =
  'eky:invoice-pdf-archive:open-directory';
const disableInvoicePdfArchiveIpcChannel =
  'eky:invoice-pdf-archive:disable';
const retryPendingInvoicePdfArchiveTasksIpcChannel =
  'eky:invoice-pdf-archive:retry-pending';
const createProfileBackupIpcChannel =
  'eky:profile-backup:create-portable';
const inspectProfileBackupIpcChannel =
  'eky:profile-backup:inspect-portable';
const getProfileBackupStatusIpcChannel =
  'eky:profile-backup:get-status';
const createManualRecoveryPointIpcChannel =
  'eky:profile-backup:create-recovery-point';
const selectLocalUpdateIpcChannel = 'eky:update:select-local';
const getLocalUpdateStatusIpcChannel = 'eky:update:get-status';
const discardSelectedLocalUpdateIpcChannel =
  'eky:update:discard-selected';
const confirmLocalUpdateIpcChannel = 'eky:update:confirm-local';
const cancelLocalUpdateIpcChannel = 'eky:update:cancel-local';
const getWorkspaceManagementStatusIpcChannel =
  'eky:workspace-management:v1:get-status';
const createEmptyWorkspaceIpcChannel =
  'eky:workspace-management:v1:create-empty';
const importWorkspaceBackupAsNewIpcChannel =
  'eky:workspace-management:v1:import-backup-as-new';
const replaceActiveWorkspaceFromBackupIpcChannel =
  'eky:workspace-management:v1:replace-active-from-backup';
const switchWorkspaceIpcChannel = 'eky:workspace-management:v1:switch';
const renameWorkspaceIpcChannel = 'eky:workspace-management:v1:rename';
const deleteWorkspaceIpcChannel = 'eky:workspace-management:v1:delete';
// Sandboxed preload cannot require our compiled local modules.
const openWorkReportOwnerSetupChannel = 'eky:work-reports:open-owner-setup' satisfies typeof import('../main/workReportViewContext.js').openWorkReportOwnerSetupChannel;
const configureWorkReportOAuthChannel = 'eky:work-reports:configure-desktop-oauth' satisfies typeof import('../main/workReportViewContext.js').configureWorkReportOAuthChannel;
const readWorkReportViewContextIpcChannel =
  'eky:work-reports:read-view-context' satisfies typeof import('../main/workReportViewContext.js').readWorkReportViewContextIpcChannel;
const openWorkReportPdfIpcChannel =
  'eky:work-reports:open-pdf' satisfies typeof import('../pdf/workReportPdfProtocol.js').openWorkReportPdfIpcChannel;
const saveWorkReportPdfIpcChannel =
  'eky:work-reports:save-pdf' satisfies typeof import('../pdf/workReportPdfProtocol.js').saveWorkReportPdfIpcChannel;
const workReportPrepareLeaveIpcChannel =
  'eky:work-reports:prepare-leave' satisfies typeof import('../main/workReportPrepareLeave.js').workReportPrepareLeaveIpcChannel;
const workReportCancelPrepareLeaveIpcChannel =
  'eky:work-reports:cancel-prepare-leave' satisfies typeof import('../main/workReportPrepareLeave.js').workReportCancelPrepareLeaveIpcChannel;
const workReportCompletePrepareLeaveIpcChannel =
  'eky:work-reports:complete-prepare-leave' satisfies typeof import('../main/workReportPrepareLeave.js').workReportCompletePrepareLeaveIpcChannel;

type WorkReportLeaveCallbacks = Readonly<{
  prepare(request: WorkReportLeaveRequest): WorkReportLeaveResult | Promise<WorkReportLeaveResult>;
  cancel(request: WorkReportLeaveRequest): void;
}>;
let workReportLeaveCallbacks: WorkReportLeaveCallbacks | undefined;
let activeWorkReportLeave: {
  request: WorkReportLeaveRequest;
  callbacks: WorkReportLeaveCallbacks;
  replied: boolean;
} | undefined;

function readWorkReportLeaveRequest(args: unknown[]): WorkReportLeaveRequest | undefined {
  const [value] = args;
  if (args.length !== 1 || value === null || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== 3) return undefined;
  const { transitionId, viewContext, reason } = value as Record<string, unknown>;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  if (typeof transitionId !== 'string' || transitionId.length !== 36 || !uuid.test(transitionId) ||
      typeof viewContext !== 'string' || viewContext.length !== 36 || !uuid.test(viewContext) ||
      (reason !== 'close' && reason !== 'workspace-switch' && reason !== 'restore' && reason !== 'runtime-restart')) {
    return undefined;
  }
  return Object.freeze({ transitionId, viewContext, reason });
}

function completeWorkReportLeave(request: WorkReportLeaveRequest, result: WorkReportLeaveResult): void {
  void ipcRenderer.invoke(workReportCompletePrepareLeaveIpcChannel, { ...request, result }).catch(() => undefined);
}

ipcRenderer.on(workReportPrepareLeaveIpcChannel, (_event, ...args: unknown[]) => {
  const request = readWorkReportLeaveRequest(args);
  if (!request || activeWorkReportLeave) return;
  const callbacks = workReportLeaveCallbacks;
  if (!callbacks) {
    completeWorkReportLeave(request, 'blocked');
    return;
  }
  const attempt = { request, callbacks, replied: false };
  activeWorkReportLeave = attempt;
  const finish = (result: unknown) => {
    if (activeWorkReportLeave !== attempt || attempt.replied) return;
    attempt.replied = true;
    completeWorkReportLeave(request, result === 'ready' ? 'ready' : 'blocked');
  };
  void Promise.resolve().then(() => {
    if (activeWorkReportLeave !== attempt || attempt.replied) return 'blocked';
    return callbacks.prepare(request);
  }).then(finish, () => finish('blocked'));
});

ipcRenderer.on(workReportCancelPrepareLeaveIpcChannel, (_event, ...args: unknown[]) => {
  const request = readWorkReportLeaveRequest(args);
  const attempt = activeWorkReportLeave;
  if (!request || !attempt || request.transitionId !== attempt.request.transitionId ||
      request.viewContext !== attempt.request.viewContext || request.reason !== attempt.request.reason) return;
  activeWorkReportLeave = undefined;
  try { attempt.callbacks.cancel(request); }
  catch { /* The callback cannot change main's cancellation state. */ }
});

interface EkyDesktopApi extends InvoicePdfPreviewApi {
  openWorkReportOwnerSetup(): Promise<unknown>;
  configureWorkReportDesktopOAuth?(): Promise<unknown>;
  readWorkReportViewContext(): Promise<string>;
  openWorkReportPdf(request: OpenWorkReportPdfRequest): Promise<OpenWorkReportPdfReply>;
  saveWorkReportPdf(request: SaveWorkReportPdfRequest): Promise<SaveWorkReportPdfReply>;
  onWorkReportPrepareLeave(prepare: WorkReportLeaveCallbacks['prepare'], cancel: WorkReportLeaveCallbacks['cancel']): () => void;
  getOperationalLogFailureStatus(): Promise<unknown>;
  onOperationalLogFailure(callback: () => void): () => void;
  chooseInvoicePdfArchiveDirectory(): Promise<unknown>;
  createEncryptedProfileBackup(): Promise<unknown>;
  createManualRecoveryPoint(): Promise<unknown>;
  createSupportBundle(): Promise<'cancelled' | 'created'>;
  createEmptyWorkspace(input: { workspaceLabel: string }): Promise<unknown>;
  deleteWorkspace(input: Readonly<WorkspaceDeletionRequest>): Promise<unknown>;
  disableInvoicePdfArchive(): Promise<unknown>;
  getInvoicePdfArchiveStatus(): Promise<unknown>;
  getProfileBackupStatus(): Promise<unknown>;
  getWorkspaceManagementStatus(): Promise<unknown>;
  getLocalUpdateStatus(): Promise<unknown>;
  inspectEncryptedProfileBackup(): Promise<unknown>;
  importWorkspaceBackupAsNew(input: {
    workspaceLabel: string;
  }): Promise<unknown>;
  replaceActiveWorkspaceFromBackup(): Promise<unknown>;
  openInvoicePdfArchiveDirectory(): Promise<void>;
  openOperationalLogFolder(): Promise<void>;
  retryPendingInvoicePdfArchiveTasks(): Promise<unknown>;
  renameWorkspace(input: {
    workspaceId: string;
    workspaceLabel: string;
  }): Promise<unknown>;
  discardSelectedLocalUpdate(): Promise<unknown>;
  confirmLocalUpdate(): Promise<unknown>;
  cancelLocalUpdate(): Promise<unknown>;
  selectLocalUpdate(): Promise<unknown>;
  switchWorkspace(input: { workspaceId: string }): Promise<unknown>;
}

const ekyDesktopApi: EkyDesktopApi = Object.freeze({
  openWorkReportOwnerSetup(...args: unknown[]) {
    if (args.length) return Promise.resolve('unavailable');
    return ipcRenderer.invoke(openWorkReportOwnerSetupChannel);
  },
  configureWorkReportDesktopOAuth(...args: unknown[]) {
    if (args.length) return Promise.resolve('setupUnavailable');
    return ipcRenderer.invoke(configureWorkReportOAuthChannel);
  },
  readWorkReportViewContext() {
    return ipcRenderer.invoke(readWorkReportViewContextIpcChannel);
  },
  openWorkReportPdf(request: OpenWorkReportPdfRequest) {
    return ipcRenderer.invoke(openWorkReportPdfIpcChannel, request);
  },
  saveWorkReportPdf(request: SaveWorkReportPdfRequest) {
    return ipcRenderer.invoke(saveWorkReportPdfIpcChannel, request);
  },
  onWorkReportPrepareLeave(prepare: WorkReportLeaveCallbacks['prepare'], cancel: WorkReportLeaveCallbacks['cancel']) {
    if (typeof prepare !== 'function' || typeof cancel !== 'function' || workReportLeaveCallbacks || activeWorkReportLeave) {
      throw new Error('WORK_REPORT_PREPARE_LEAVE_LISTENER_INVALID');
    }
    const callbacks = { prepare, cancel };
    workReportLeaveCallbacks = callbacks;
    return () => {
      if (workReportLeaveCallbacks !== callbacks) return;
      workReportLeaveCallbacks = undefined;
      const attempt = activeWorkReportLeave;
      if (attempt?.callbacks === callbacks && !attempt.replied) {
        attempt.replied = true;
        completeWorkReportLeave(attempt.request, 'blocked');
      }
    };
  },
  getOperationalLogFailureStatus() {
    return ipcRenderer.invoke(getOperationalLogFailureStatusIpcChannel);
  },
  onOperationalLogFailure(callback: () => void) {
    if (typeof callback !== 'function') throw new Error('OPERATIONAL_LOG_FAILURE_LISTENER_INVALID');
    const listener = (_event: unknown, ...args: unknown[]) => {
      if (args.length !== 0) return;
      try { callback(); }
      catch { /* A renderer callback cannot break notification delivery. */ }
    };
    ipcRenderer.on(operationalLogFailureObservedIpcChannel, listener);
    return () => { ipcRenderer.removeListener(operationalLogFailureObservedIpcChannel, listener); };
  },
  chooseInvoicePdfArchiveDirectory() {
    return ipcRenderer.invoke(chooseInvoicePdfArchiveDirectoryIpcChannel);
  },
  createEncryptedProfileBackup() {
    return ipcRenderer.invoke(createProfileBackupIpcChannel);
  },
  createManualRecoveryPoint() {
    return ipcRenderer.invoke(createManualRecoveryPointIpcChannel);
  },
  createSupportBundle() {
    return ipcRenderer.invoke(createSupportBundleIpcChannel);
  },
  createEmptyWorkspace(input: { workspaceLabel: string }) {
    return ipcRenderer.invoke(createEmptyWorkspaceIpcChannel, input);
  },
  deleteWorkspace(input: Readonly<WorkspaceDeletionRequest>) {
    return ipcRenderer.invoke(deleteWorkspaceIpcChannel, input);
  },
  disableInvoicePdfArchive() {
    return ipcRenderer.invoke(disableInvoicePdfArchiveIpcChannel);
  },
  getInvoicePdfArchiveStatus() {
    return ipcRenderer.invoke(getInvoicePdfArchiveStatusIpcChannel);
  },
  getProfileBackupStatus() {
    return ipcRenderer.invoke(getProfileBackupStatusIpcChannel);
  },
  getWorkspaceManagementStatus() {
    return ipcRenderer.invoke(getWorkspaceManagementStatusIpcChannel);
  },
  getLocalUpdateStatus() {
    return ipcRenderer.invoke(getLocalUpdateStatusIpcChannel);
  },
  inspectEncryptedProfileBackup() {
    return ipcRenderer.invoke(inspectProfileBackupIpcChannel);
  },
  importWorkspaceBackupAsNew(input: { workspaceLabel: string }) {
    return ipcRenderer.invoke(importWorkspaceBackupAsNewIpcChannel, input);
  },
  replaceActiveWorkspaceFromBackup() {
    return ipcRenderer.invoke(replaceActiveWorkspaceFromBackupIpcChannel);
  },
  openInvoicePdf(invoiceId: string, target?: InvoicePdfPreviewTarget) {
    return ipcRenderer.invoke(
      invoicePdfPreviewIpcChannel,
      invoiceId,
      ...(target === undefined ? [] : [target]),
    );
  },
  openInvoicePdfArchiveDirectory() {
    return ipcRenderer.invoke(openInvoicePdfArchiveDirectoryIpcChannel);
  },
  openOperationalLogFolder() {
    return ipcRenderer.invoke(openOperationalLogFolderIpcChannel);
  },
  retryPendingInvoicePdfArchiveTasks() {
    return ipcRenderer.invoke(retryPendingInvoicePdfArchiveTasksIpcChannel);
  },
  renameWorkspace(input: {
    workspaceId: string;
    workspaceLabel: string;
  }) {
    return ipcRenderer.invoke(renameWorkspaceIpcChannel, input);
  },
  discardSelectedLocalUpdate() {
    return ipcRenderer.invoke(discardSelectedLocalUpdateIpcChannel);
  },
  confirmLocalUpdate() {
    return ipcRenderer.invoke(confirmLocalUpdateIpcChannel);
  },
  cancelLocalUpdate() {
    return ipcRenderer.invoke(cancelLocalUpdateIpcChannel);
  },
  selectLocalUpdate() {
    return ipcRenderer.invoke(selectLocalUpdateIpcChannel);
  },
  switchWorkspace(input: { workspaceId: string }) {
    return ipcRenderer.invoke(switchWorkspaceIpcChannel, input);
  },
});

contextBridge.exposeInMainWorld('ekyDesktop', ekyDesktopApi);
