import type { PrepareWorkReportLeave, WorkReportPreparedLeave } from './workReportPrepareLeave.js';

export interface DesktopQuitLifecycle {
  captureWorkReportClose?(): PrepareWorkReportLeave | undefined;
  deferQuitForInstallerHandoff?(): boolean;
  shutdown(): Promise<void>;
}

interface DesktopBeforeQuitOptions {
  captureWorkReportClose?(): PrepareWorkReportLeave | undefined;
  invalidateStartupReporting?(): void;
  closeStartupAdmission?(): void;
  readLifecycle(): DesktopQuitLifecycle | undefined;
  quitApplication(): void;
}

interface DesktopBeforeQuitEvent {
  preventDefault(): void;
}

export function routeWorkReportWindowClose(
  event: DesktopBeforeQuitEvent & { readonly defaultPrevented: boolean },
  hasLiveDocument: () => boolean,
  requestQuit: () => void,
): void {
  if (event.defaultPrevented || !hasLiveDocument()) return;
  event.preventDefault();
  requestQuit();
}

export function createDesktopBeforeQuitHandler(
  options: Readonly<DesktopBeforeQuitOptions>,
): (event: DesktopBeforeQuitEvent) => Promise<void> {
  let shutdownState: 'idle' | 'pending' | 'settled' = 'idle';
  let invalidatingStartupReporting = false;
  let preparingWorkReportClose = false;

  return async (event) => {
    let preparedClose: Extract<WorkReportPreparedLeave, { result: 'ready' }> | undefined;
    let prevented = false;
    const preventDefault = () => {
      if (prevented) return;
      prevented = true;
      event.preventDefault();
    };
    if (shutdownState === 'idle' && !invalidatingStartupReporting) {
      const prepare = options.captureWorkReportClose?.();
      if (prepare !== undefined) {
        preventDefault();
        if (preparingWorkReportClose) return;
        preparingWorkReportClose = true;
        try {
          const prepared = await prepare();
          if (prepared.result !== 'ready') return;
          if (!prepared.isCurrent()) { prepared.cancel(); return; }
          preparedClose = prepared;
        } catch {
          return;
        } finally {
          preparingWorkReportClose = false;
        }
      }
    }
    // Disposing the reporting owner can synchronously re-enter before-quit.
    if (!invalidatingStartupReporting) {
      invalidatingStartupReporting = true;
      try {
        const result: unknown = options.invalidateStartupReporting?.();
        if (result !== undefined) void Promise.resolve(result).catch(() => undefined);
      } catch {
        // The owner latches closure first; reporting failure must not skip shutdown.
      } finally {
        invalidatingStartupReporting = false;
      }
    }
    if (options.readLifecycle()?.deferQuitForInstallerHandoff?.()) {
      preparedClose?.cancel();
      preventDefault();
      return;
    }
    try { options.closeStartupAdmission?.(); }
    catch { /* A closing-hook failure must not skip the owning lifecycle's drain. */ }
    if (shutdownState === 'settled') return;
    if (shutdownState === 'pending') {
      preventDefault();
      return;
    }

    const lifecycle = options.readLifecycle();
    if (lifecycle === undefined) { preparedClose?.cancel(); return; }

    preventDefault();
    shutdownState = 'pending';
    try {
      await lifecycle.shutdown();
    } catch {
      // The lifecycle owns failure reporting; quit still follows settlement.
    }
    shutdownState = 'settled';
    if (!options.readLifecycle()?.deferQuitForInstallerHandoff?.()) {
      options.quitApplication();
    }
  };
}
