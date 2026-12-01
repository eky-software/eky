import { appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import type {
  BrowserWindow,
  MessageBoxOptions,
  MessageBoxReturnValue,
  OpenDialogOptions,
  OpenDialogReturnValue,
  SaveDialogOptions,
  SaveDialogReturnValue,
} from 'electron';

import type { DesktopCompositionDependencies } from '../src/main/desktopComposition.js';
import { readSafeStartupFailureCode } from '../src/main/earlyStartup.js';
import type { ElectronE2eConfig } from './electronE2eConfig.js';
import { isWorkspaceDeletionBackupProofScenario, workspaceDeletionRecoveryProofScenarioId } from './workspaceDeletionProofProtocol.js';
import {
  parseElectronE2eBackendFailureObservation,
  readElectronE2eBackendFailureCode,
  type ElectronE2eBackendFailureObservation,
} from './electronE2eBackendStatus.js';

type NativeAdapterDependencies = Pick<
  DesktopCompositionDependencies,
  | 'openPath'
  | 'showErrorBox'
  | 'showMessageBox'
  | 'showOpenDialog'
  | 'showSaveDialog'
>;

export interface ElectronE2eNativeAdapterSnapshot {
  errorBoxCount: number;
  messageBoxCount: number;
  openDialogCount: number;
  openedPaths: readonly string[];
  saveDialogCount: number;
}

export function createElectronE2eNativeAdapters(
  config: ElectronE2eConfig,
): NativeAdapterDependencies & {
  recordStartupFailure(errorCode: string, backendFailure?: ElectronE2eBackendFailureObservation): void;
  recordWorkspaceRelaunchRequested(): void;
  snapshot(): ElectronE2eNativeAdapterSnapshot;
} {
  const openedPaths: string[] = [];
  let errorBoxCount = 0;
  let messageBoxCount = 0;
  let openDialogCount = 0;
  let saveDialogCount = 0;
  const expectedLogsRoot = resolve(
    config.paths.userDataPath,
    'runtime',
    'logs',
  );

  function record(event: Record<string, unknown>): void {
    appendFileSync(
      config.paths.observationsPath,
      `${JSON.stringify(event)}\n`,
      { encoding: 'utf8', flag: 'a', mode: 0o600 },
    );
  }

  return {
    async openPath(path) {
      if (resolve(path) !== expectedLogsRoot) {
        throw new Error('ELECTRON_E2E_OPEN_PATH_REJECTED');
      }
      openedPaths.push(path);
      record({ operation: 'openPath' });
      return '';
    },
    recordStartupFailure(errorCode, backendFailure) {
      const safeFailure = parseElectronE2eBackendFailureObservation(backendFailure);
      record({
        errorCode: readSafeStartupFailureCode(new Error(errorCode)),
        operation: 'startupFailure',
        ...(safeFailure !== undefined && errorCode === readElectronE2eBackendFailureCode(safeFailure.status.stage)
          ? { backendFailure: safeFailure } : {}),
      });
    },
    recordWorkspaceRelaunchRequested() {
      record({ operation: 'workspaceRelaunchRequested' });
    },
    showErrorBox(title, message) {
      errorBoxCount += 1;
      record({
        operation: 'showErrorBox',
        reason: classifyErrorBox(title, message),
      });
    },
    async showMessageBox(
      _owner: BrowserWindow | undefined,
      options: MessageBoxOptions,
    ): Promise<MessageBoxReturnValue> {
      messageBoxCount += 1;
      const cancelId = options.cancelId ?? 0;
      const acceptedResponse =
        options.buttons?.findIndex((_button, index) => index !== cancelId) ?? 0;
      const recoveryManagementChoice = config.scenarioId === workspaceDeletionRecoveryProofScenarioId
        && options.title === 'Keskeytynyt palautus'
        && options.buttons?.join('|') === 'Jatka palautumista|Rajattu hallinta|Sulje'
        && options.defaultId === 0 && options.cancelId === 2;
      const response =
        config.dialogMode === 'cancel'
          ? cancelId
          : recoveryManagementChoice ? 1
          : acceptedResponse >= 0
            ? acceptedResponse
            : 0;
      record({ operation: 'showMessageBox', response });
      const checkboxChecked = config.scenarioId === 'DESK-WORK-REPORT-FETCH-001' && response === 1 &&
        options.message === 'Vahvista Työraporttien yrityspari' &&
        options.checkboxLabel === 'Salli paikallisen toimistokäyttäjän hakea raportteja tähän työtilaan';
      return { checkboxChecked, response };
    },
    async showOpenDialog(
      _owner: BrowserWindow,
      options: OpenDialogOptions,
    ): Promise<OpenDialogReturnValue> {
      openDialogCount += 1;
      assertExpectedOpenDialog(config, options);
      const canceled = config.nativeOpenDialog.mode === 'cancel';
      record({
        canceled,
        operation: 'showOpenDialog',
        purpose: config.nativeOpenDialog.purpose,
      });
      return {
        canceled,
        filePaths: canceled ? [] : [resolveOpenDialogPath(config)],
      };
    },
    async showSaveDialog(
      _owner: BrowserWindow,
      options: SaveDialogOptions,
    ): Promise<SaveDialogReturnValue> {
      const deletionBackup = isWorkspaceDeletionBackupProofScenario(config.scenarioId);
      const workReportPdf = config.scenarioId === 'DESK-WORK-REPORT-PDF-EXPORT-001';
      if (deletionBackup && (options.title !== 'Tallenna salattu Eky-varmuuskopio' ||
          options.filters?.length !== 1 || options.filters[0]?.extensions.length !== 1 ||
          options.filters[0]?.extensions[0] !== 'ekybackup' ||
          typeof options.defaultPath !== 'string' || !options.defaultPath.endsWith('.ekybackup'))) {
        throw new Error('ELECTRON_E2E_SAVE_DIALOG_REJECTED');
      }
      if (workReportPdf && (options.title !== 'Tallenna PDF uutena tiedostona' ||
          options.filters?.length !== 1 || options.filters[0]?.extensions.length !== 1 ||
          options.filters[0]?.extensions[0] !== 'pdf' || typeof options.defaultPath !== 'string' ||
          !/^Tyoraportti-[0-9a-f-]{36}-[0-9TZ-]+\.pdf$/u.test(options.defaultPath))) {
        throw new Error('ELECTRON_E2E_SAVE_DIALOG_REJECTED');
      }
      saveDialogCount += 1;
      record({ operation: 'showSaveDialog' });
      return {
        canceled: false,
        filePath: deletionBackup
          ? workspaceDeletionProofBackupPath(config.paths.supportBundlePath)
          : workReportPdf ? join(dirname(config.paths.supportBundlePath), 'work-report-export.pdf')
            : config.paths.supportBundlePath,
      };
    },
    snapshot() {
      return {
        errorBoxCount,
        messageBoxCount,
        openDialogCount,
        openedPaths: [...openedPaths],
        saveDialogCount,
      };
    },
  };
}

export function workspaceDeletionProofBackupPath(supportBundlePath: string): string {
  return join(dirname(supportBundlePath), 'deletion-preparation.ekybackup');
}

function assertExpectedOpenDialog(
  config: ElectronE2eConfig,
  options: OpenDialogOptions,
): void {
  if (config.nativeOpenDialog.purpose === 'invoicePdfArchive') {
    if (
      options.title !== 'Valitse PDF-kopiokansio' ||
      options.message !==
        'Valitse kansio toimitettujen laskujen PDF-kopioille' ||
      !stringArraysEqual(options.properties, [
        'openDirectory',
        'createDirectory',
      ]) ||
      options.filters !== undefined
    ) {
      throw new Error('ELECTRON_E2E_OPEN_DIALOG_CONTRACT_REJECTED');
    }
    return;
  }

  const expectedTitle =
    config.nativeOpenDialog.purpose === 'workspaceBackupReplacement'
      ? 'Valitse saman yrityksen Eky-varmuuskopio'
      : 'Tuo yritys Eky-varmuuskopiosta';
  if (
    options.title !== expectedTitle ||
    !stringArraysEqual(options.properties, ['openFile']) ||
    options.filters?.length !== 1 ||
    options.filters[0]?.name !== 'Eky-varmuuskopio' ||
    !stringArraysEqual(options.filters[0]?.extensions, ['ekybackup'])
  ) {
    throw new Error('ELECTRON_E2E_OPEN_DIALOG_CONTRACT_REJECTED');
  }
}

function resolveOpenDialogPath(config: ElectronE2eConfig): string {
  if (config.nativeOpenDialog.purpose === 'invoicePdfArchive') {
    return config.paths.invoicePdfArchiveDirectoryPath;
  }
  if (config.paths.workspaceBackupPath === null) {
    throw new Error('ELECTRON_E2E_WORKSPACE_BACKUP_PATH_MISSING');
  }
  return config.paths.workspaceBackupPath;
}

function stringArraysEqual(
  actual: readonly string[] | undefined,
  expected: readonly string[],
): boolean {
  return (
    actual !== undefined &&
    actual.length === expected.length &&
    actual.every((value, index) => value === expected[index])
  );
}

function classifyErrorBox(
  title: string,
  message: string,
): 'backendUnexpectedExit' | 'other' | 'startupFailed' | 'uiLoadFailed' {
  if (
    title === 'Eky ei käynnistynyt' &&
    message ===
      'Paikallista testisovellusta ei voitu käynnistää turvallisesti.'
  ) {
    return 'startupFailed';
  }
  if (
    title === 'Eky ei käynnistynyt' &&
    message === 'Käyttöliittymää ei voitu ladata turvallisesti.'
  ) {
    return 'uiLoadFailed';
  }
  if (
    title === 'Eky suljettiin' &&
    message ===
      'Paikallinen palvelu pysähtyi odottamatta. Sovellus suljetaan turvallisesti.'
  ) {
    return 'backendUnexpectedExit';
  }
  return 'other';
}
