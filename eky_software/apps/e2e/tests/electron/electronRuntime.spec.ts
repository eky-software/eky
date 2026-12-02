import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

import { readElectronMainState } from '../../src/electron/readElectronMainState.js';
import { readElectronE2eActiveWorkspace } from '../../src/environment/readElectronE2eActiveWorkspace.js';
import { readE2eBackendConfig } from '../../../backend/e2e/e2eBackendConfig.js';
import { readElectronE2eConfig } from '../../../desktop/e2e/electronE2eConfig.js';
import { createElectronE2eRuntime } from '../../src/environment/createElectronE2eRuntime.js';
import { createE2eRunRoot } from '../../src/environment/createE2eRunRoot.js';
import { createE2eWorkerPaths } from '../../src/environment/createE2eWorkerPaths.js';
import { removeE2eRunRoot } from '../../src/environment/removeE2eRunRoot.js';
import { test, expect } from '../../src/fixtures/isolatedElectronTest.js';

test('DESK-RUNTIME-001 starts an isolated Electron runtime', async ({
  e2eElectron,
}) => {
  await expect(e2eElectron.page.getByRole('heading', { name: 'Asiakkaat' }))
    .toBeVisible();
  expect(e2eElectron.page.url()).toBe('eky://app/index.html');

  const health = await e2eElectron.api.get('/health');
  expect(health.ok()).toBe(true);
  await expect(health.json()).resolves.toEqual({ status: 'ok' });

  const state = await readElectronMainState(e2eElectron.electronApp);

  expect(state).toEqual({
    backendIsRunning: true,
    backendStartCount: 1,
    runtimeInstanceId: e2eElectron.runtime.runtimeInstanceId,
    scenarioId: 'DESK-RUNTIME-001',
    secondInstanceCount: 0,
    userDataPath: e2eElectron.runtime.userDataPath,
    windowCount: 1,
  });
  expect(state.userDataPath.startsWith(e2eElectron.runRoot)).toBe(true);

  const allowedRoot = resolve(tmpdir(), 'eky-e2e');
  expect(isDescendant(e2eElectron.runRoot, allowedRoot)).toBe(true);
  for (const path of [
    state.userDataPath,
    e2eElectron.paths.workerRoot,
    e2eElectron.paths.artifactsRoot,
    e2eElectron.paths.supportBundlesRoot,
  ]) {
    expect(isDescendant(path, e2eElectron.runRoot)).toBe(true);
  }
  const activeWorkspace = readElectronE2eActiveWorkspace(state.userDataPath);
  for (const path of [
    activeWorkspace.databaseFilePath,
    join(state.userDataPath, 'runtime', 'logs'),
    activeWorkspace.documentsRoot,
  ]) {
    expect(existsSync(path)).toBe(true);
  }
  expect(
    existsSync(join(state.userDataPath, 'runtime', 'data', 'eky.sqlite')),
  ).toBe(false);

  const rendererBoundary = await e2eElectron.page.evaluate(() => ({
    e2eConfigVisible:
      'EKY_ELECTRON_E2E_CONFIG' in
      (globalThis as typeof globalThis & Record<string, unknown>),
    exposedDesktopKeys: Object.keys(
      (
        globalThis as typeof globalThis & {
          ekyDesktop?: Record<string, unknown>;
        }
      ).ekyDesktop ?? {},
    ).sort(),
  }));
  expect(rendererBoundary).toEqual({
    e2eConfigVisible: false,
    exposedDesktopKeys: [
      'cancelLocalUpdate',
      'chooseInvoicePdfArchiveDirectory',
      'configureWorkReportDesktopOAuth',
      'confirmLocalUpdate',
      'createEmptyWorkspace',
      'createEncryptedProfileBackup',
      'createManualRecoveryPoint',
      'createSupportBundle',
      'deleteWorkspace',
      'disableInvoicePdfArchive',
      'discardSelectedLocalUpdate',
      'getInvoicePdfArchiveStatus',
      'getLocalUpdateStatus',
      'getOperationalLogFailureStatus',
      'getProfileBackupStatus',
      'getWorkspaceManagementStatus',
      'importWorkspaceBackupAsNew',
      'inspectEncryptedProfileBackup',
      'onOperationalLogFailure',
      'onWorkReportPrepareLeave',
      'openInvoicePdf',
      'openInvoicePdfArchiveDirectory',
      'openOperationalLogFolder',
      'openWorkReportOwnerSetup',
      'openWorkReportPdf',
      'readWorkReportViewContext',
      'renameWorkspace',
      'replaceActiveWorkspaceFromBackup',
      'retryPendingInvoicePdfArchiveTasks',
      'saveWorkReportPdf',
      'selectLocalUpdate',
      'switchWorkspace',
    ],
  });
  // The development runtime has no admitted Windows pilot build pin.
  const setup = await e2eElectron.page.evaluate(() =>
    (window as typeof window & { ekyDesktop: { configureWorkReportDesktopOAuth(): Promise<unknown> } })
      .ekyDesktop.configureWorkReportDesktopOAuth());
  expect(setup).toBe('setupUnavailable');
  await e2eElectron.page.getByRole('button', { name: 'Oma yritys', exact: true }).click();
  await e2eElectron.page.getByRole('button', { name: 'Avaa yritysparin vahvistus' }).click();
  await expect(e2eElectron.page.getByText('Yritysparin vahvistus ei ole käytettävissä tässä työtilassa.', { exact: true })).toBeVisible();
});

test('DESK-RUNTIME-002 @critical identifies the approved Electron 44 runtime', async ({
  e2eElectron,
}) => {
  const runtimeVersions = await e2eElectron.electronApp.evaluate(() => ({
    chrome: process.versions.chrome,
    electron: process.versions.electron,
    napi: process.versions.napi,
    node: process.versions.node,
    v8: process.versions.v8,
  }));

  expect(runtimeVersions).toEqual({
    chrome: '152.0.7977.169',
    electron: '44.11.5',
    napi: '10',
    node: '24.22.3',
    v8: '15.2.124.45-electron.0',
  });

  const diagnosticsResponse = await e2eElectron.api.get(
    '/diagnostics/summary',
  );
  expect(diagnosticsResponse.status()).toBe(200);
  await expect(diagnosticsResponse.json()).resolves.toEqual(
    expect.objectContaining({
      appliedMigrationCount: 41,
      databaseHealth: 'ok',
      electronVersion: null,
      nodeVersion: 'v24.22.3',
    }),
  );
});

test('DESK-STARTUP-CONFIG-001 @critical @fault confines the startup proof to a missing synthetic directory', async () => {
  const runRoot = createE2eRunRoot();
  let verified = false;
  try {
    for (const backendStartupFault of [undefined, 'none', 'missingIncidentsDirectory'] as const) {
      const paths = createE2eWorkerPaths(runRoot, `DESK-STARTUP-CONFIG-${backendStartupFault === undefined ? 'DEFAULT' : backendStartupFault === 'none' ? 'NONE' : 'FAULT'}`);
      const originalPaths = { ...paths };
      const runtime = createElectronE2eRuntime({
        backendPort: 43123,
        ...(backendStartupFault === undefined ? {} : { backendStartupFault }),
        paths,
        scenarioId: 'DESK-STARTUP-CONFIG-001',
      });
      const environment = { EKY_E2E: '1', EKY_ELECTRON_E2E_RUN_ROOT: runtime.runtimeRoot };
      expect(readElectronE2eConfig(runtime.configPath, environment).startupMode).toBe('normal');
      const config = JSON.parse(readFileSync(paths.runtimeConfigPath, 'utf8'));
      expect(paths).toEqual(originalPaths);
      expect(config.paths).toEqual({
        artifactsRoot: paths.artifactsRoot,
        databaseFilePath: paths.databaseFilePath,
        documentsRoot: paths.documentsRoot,
        incidentsRoot: backendStartupFault === 'missingIncidentsDirectory'
          ? join(paths.incidentsRoot, 'missing-startup-probe') : paths.incidentsRoot,
        logsRoot: paths.logsRoot,
        supportBundlesRoot: paths.supportBundlesRoot,
        tempRoot: paths.tempRoot,
      });
      expect(existsSync(paths.incidentsRoot)).toBe(true);
      if (backendStartupFault === 'missingIncidentsDirectory') {
        expect(existsSync(config.paths.incidentsRoot)).toBe(false);
        let failure: unknown;
        try { readE2eBackendConfig(paths.runtimeConfigPath, environment); }
        catch (error) { failure = error; }
        expect(failure).toMatchObject({ code: 'ENOENT' });
      } else {
        expect(readE2eBackendConfig(paths.runtimeConfigPath, environment)).toEqual(config);
      }
    }
    verified = true;
  } finally {
    // No processes are started here; retain failed configuration evidence.
    if (verified) await removeE2eRunRoot(runRoot);
  }
});

function isDescendant(candidate: string, root: string): boolean {
  const relativePath = relative(root, candidate);
  return (
    relativePath !== '' &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)
  );
}
