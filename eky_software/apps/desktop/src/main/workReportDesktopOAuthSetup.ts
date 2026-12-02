import { app, BrowserWindow, dialog, safeStorage } from 'electron';

import { SafeStorageStringProtector } from '../secrets/safeStorageStringProtector.js';
import type { ReadyWorkReportWorkspaceRuntime } from './workReportWorkspaceBinding.js';
import { createWorkReportDesktopOAuthStore } from './workReportDesktopOAuthStore.js';

// Construct after app readiness in the admitted main process. Neither the protected
// reader nor the dialog's selected path is an IPC capability.
export function createWorkReportDesktopOAuthSetup(expectedClientId: string) {
  if (process.platform !== 'win32' || !app.isReady()) throw Error('WORK_REPORT_OAUTH_SETUP_UNAVAILABLE');
  const store = createWorkReportDesktopOAuthStore(app.getPath('userData'), expectedClientId,
    new SafeStorageStringProtector(safeStorage));
  return Object.freeze({
    readDesktopClientSecret: store.readDesktopClientSecret,
    configureFromFile(owner: BrowserWindow, isCurrent: () => boolean = () => true) {
      return store.configure(async () => {
        if (owner.isDestroyed()) throw Error('WORK_REPORT_OAUTH_SETUP_UNAVAILABLE');
        const result = await dialog.showOpenDialog(owner, {
          title: 'Valitse Googlen Desktop OAuth -asiakkaan JSON-tiedosto',
          properties: ['openFile', 'dontAddToRecent'],
          filters: [{ name: 'Google Desktop OAuth', extensions: ['json'] }],
        });
        if (result.canceled) return undefined;
        if (owner.isDestroyed() || result.filePaths.length !== 1 || !result.filePaths[0]) throw Error('WORK_REPORT_OAUTH_SETUP_UNAVAILABLE');
        return result.filePaths[0];
      }, isCurrent);
    },
  });
}

// The main composition supplies its admitted workspace and installation ownership checks.
export function createWorkReportDesktopOAuthAction(
  expectedClientId: string | undefined, owner: BrowserWindow, readReadyRuntime: () => Pick<ReadyWorkReportWorkspaceRuntime, 'generationId'> | undefined,
) {
  let setup: ReturnType<typeof createWorkReportDesktopOAuthSetup> | undefined;
  return async (documentCurrent: () => boolean) => {
    if (!expectedClientId || process.platform !== 'win32' || !documentCurrent()) return 'setupUnavailable';
    const generation = readReadyRuntime()?.generationId;
    if (!generation) return 'setupUnavailable';
    const isCurrent = () => documentCurrent() && readReadyRuntime()?.generationId === generation;
    setup ??= createWorkReportDesktopOAuthSetup(expectedClientId);
    const result = await setup.configureFromFile(owner, isCurrent);
    return isCurrent() ? result : 'setupUnavailable';
  };
}
