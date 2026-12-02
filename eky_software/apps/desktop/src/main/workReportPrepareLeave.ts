import { randomUUID } from 'node:crypto';

import type { IpcMain, WebContents, WebFrameMain } from 'electron';

export const workReportPrepareLeaveIpcChannel = 'eky:work-reports:prepare-leave';
export const workReportCancelPrepareLeaveIpcChannel = 'eky:work-reports:cancel-prepare-leave';
export const workReportCompletePrepareLeaveIpcChannel = 'eky:work-reports:complete-prepare-leave';

export type WorkReportLeaveReason = 'close' | 'workspace-switch' | 'restore' | 'runtime-restart';
export type WorkReportLeaveResult = 'ready' | 'blocked';

export interface WorkReportLeaveRequest {
  readonly transitionId: string;
  readonly viewContext: string;
  readonly reason: WorkReportLeaveReason;
}

interface BusinessDocument {
  readonly frame: WebFrameMain;
  readonly viewContext: string;
}

interface LeaveAttempt {
  readonly deadline: number;
  readonly request: WorkReportLeaveRequest;
  readonly document: BusinessDocument;
  settle(result: WorkReportLeaveResult): void;
  ready: boolean;
}

export type WorkReportPreparedLeave = Readonly<{ result: 'blocked' }> | Readonly<{
  result: 'ready';
  isCurrent(): boolean;
  cancel(): void;
}>;

export type PrepareWorkReportLeave = () => Promise<WorkReportPreparedLeave>;
export type CaptureWorkReportPrepareLeave = (reason: WorkReportLeaveReason) => PrepareWorkReportLeave | undefined;

const prepareLeaveTimeoutMilliseconds = 120_000;
export const blockedWorkReportLeave = Object.freeze({ result: 'blocked' as const });

export async function runWithWorkReportLeave<T>(
  prepare: PrepareWorkReportLeave | undefined,
  assertCurrent: () => void,
  blocked: () => T | Promise<T>,
  continueTransition: () => Promise<T>,
): Promise<T> {
  if (prepare === undefined) return continueTransition();
  const prepared = await prepare();
  if (prepared.result !== 'ready') return blocked();
  try {
    assertCurrent();
    if (!prepared.isCurrent()) return blocked();
    return await continueTransition();
  } finally {
    // A completed replacement no longer owns the document; a failed/no-op one releases its lock.
    prepared.cancel();
  }
}

export function createWorkReportPrepareLeave(
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>,
  contents: WebContents,
  readCurrentDocument: () => BusinessDocument | undefined,
): {
  prepareLeave(reason: WorkReportLeaveReason): Promise<WorkReportPreparedLeave>;
  invalidateDocument(): void;
  dispose(): void;
} {
  let active: LeaveAttempt | undefined;
  let listening = false;
  let disposed = false;

  function isCurrent(attempt: LeaveAttempt): boolean {
    return !disposed && active === attempt && readCurrentDocument() === attempt.document;
  }

  function cancel(attempt: LeaveAttempt, notify: boolean): void {
    if (active !== attempt) return;
    const notifyCurrent = notify && isCurrent(attempt);
    active = undefined;
    attempt.settle('blocked');
    if (notifyCurrent) {
      try { attempt.document.frame.send(workReportCancelPrepareLeaveIpcChannel, attempt.request); }
      catch { /* The renderer can disappear before cancellation delivery. */ }
    }
  }

  function listen(): void {
    if (listening) return;
    ipcMain.handle(workReportCompletePrepareLeaveIpcChannel, (event, ...args: unknown[]) => {
      const attempt = active;
      if (!attempt || attempt.ready || !isCurrent(attempt) || event.sender !== contents ||
          event.senderFrame !== attempt.document.frame || args.length !== 1) return;
      if (performance.now() >= attempt.deadline) {
        cancel(attempt, true);
        return;
      }
      const value = args[0];
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return;
      const reply = value as Record<string, unknown>;
      const { transitionId, viewContext, reason } = attempt.request;
      if (reply.transitionId !== transitionId || reply.viewContext !== viewContext || reply.reason !== reason) return;
      if (Object.keys(reply).length !== 4 || reply.result !== 'ready') {
        cancel(attempt, true);
        return;
      }
      attempt.ready = true;
      attempt.settle('ready');
    });
    listening = true;
  }

  return {
    async prepareLeave(reason) {
      // Only an integrated lifecycle owner may start preparation; view bootstrap does not arm it.
      const document = readCurrentDocument();
      if (disposed || !document || active) return blockedWorkReportLeave;
      try { listen(); }
      catch { return blockedWorkReportLeave; }
      const request: WorkReportLeaveRequest = Object.freeze({
        transitionId: randomUUID(), viewContext: document.viewContext, reason,
      });
      let attempt!: LeaveAttempt;
      const deadline = performance.now() + prepareLeaveTimeoutMilliseconds;
      const preparation = new Promise<WorkReportLeaveResult>((resolve) => {
        const timer = setTimeout(() => cancel(attempt, true), prepareLeaveTimeoutMilliseconds);
        attempt = {
          deadline, document, request, ready: false,
          settle(result) { clearTimeout(timer); resolve(result); },
        };
      });
      active = attempt;
      try { document.frame.send(workReportPrepareLeaveIpcChannel, request); }
      catch { cancel(attempt, false); }
      if (await preparation !== 'ready' || !isCurrent(attempt)) {
        cancel(attempt, false);
        return blockedWorkReportLeave;
      }
      // Keep this exact transition reserved until owner cancellation or document loss.
      return Object.freeze({ result: 'ready' as const,
        isCurrent: () => isCurrent(attempt), cancel: () => cancel(attempt, true) });
    },
    invalidateDocument() {
      if (active) cancel(active, false);
    },
    dispose() {
      disposed = true;
      if (active) cancel(active, false);
      if (listening) {
        listening = false;
        ipcMain.removeHandler(workReportCompletePrepareLeaveIpcChannel);
      }
    },
  };
}
