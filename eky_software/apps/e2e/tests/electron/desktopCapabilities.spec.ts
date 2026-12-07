import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  readFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { request as requestFactory } from '@playwright/test';

import { readElectronOperationalEvents } from '../../src/assertions/readElectronOperationalEvents.js';
import { readElectronStartupObservation } from '../../src/electron/readElectronMainState.js';
import { parseElectronE2eStartupObservation } from '../../../desktop/e2e/electronE2eStartupObservation.js';
import {
  closeElectronPdfPreviews,
  killElectronBackendUnexpectedly,
  readElectronNativeAdapterSnapshot,
  readElectronPdfPreviewUrls,
  readElectronProcessMetrics,
  runElectronWorkspaceActivationMigrationProof,
  runElectronWorkspaceFirstStartMigrationProof,
  runElectronWorkspaceManagementCompositionProof,
  runElectronWorkspaceMigrationInventoryProof,
  runElectronWorkspaceStartupRecoveryProof,
  runElectronWorkspaceAdoptionAcceptanceProof,
  runElectronWorkspaceOriginalInspectionProof,
} from '../../src/electron/electronMainCapabilities.js';
import { createElectronE2eRuntime } from '../../src/environment/createElectronE2eRuntime.js';
import { assertElectronLaunchPlatform } from '../../src/environment/assertElectronLaunchPrerequisites.js';
import { createE2eRunRoot } from '../../src/environment/createE2eRunRoot.js';
import { createE2eWorkerPaths } from '../../src/environment/createE2eWorkerPaths.js';
import { reserveLoopbackPort } from '../../src/environment/reserveLoopbackPort.js';
import { readElectronE2eActiveWorkspace } from '../../src/environment/readElectronE2eActiveWorkspace.js';
import { waitForLoopbackPortRelease } from '../../src/environment/waitForLoopbackPortRelease.js';
import { createE2eFixtureLifetime } from '../../src/environment/e2eFixtureLifetime.js';
import { DirectElectronRunFailure, runOwnedWindowsElectron } from '../../src/environment/runOwnedWindowsElectron.js';
import { removeE2eRunRoot } from '../../src/environment/removeE2eRunRoot.js';
import { test, expect, finishIsolatedElectronTest, reportElectronLifecycleEvidence } from '../../src/fixtures/isolatedElectronTest.js';
import { captureElectronStartupObservation } from '../../src/fixtures/launchElectronRuntime.js';
import { createApprovedInvoiceWithPdf } from '../../src/journeys/invoicingApiJourney.js';

const repositoryRoot = resolve(import.meta.dirname, '../../../..');
const desktopPackageVersion = readDesktopPackageVersion();

function readDesktopPackageVersion(): string {
  const packageMetadata = JSON.parse(
    readFileSync(join(repositoryRoot, 'apps/desktop/package.json'), 'utf8'),
  ) as { readonly version?: unknown };
  if (typeof packageMetadata.version !== 'string') {
    throw new Error('Desktop package version is unavailable.');
  }
  return packageMetadata.version;
}

test('DESK-WORKSPACE-MANAGEMENT-001 @critical @recovery proves the production composition with isolated utility candidates', async ({
  e2eElectron,
}) => {
  const proof = await runElectronWorkspaceManagementCompositionProof(
    e2eElectron.electronApp,
  );

  expect(proof).toEqual({
    activeWorkspacePreservedDuringCreate: true,
    activeWorkspacePreservedDuringImport: true,
    candidateAppVersion: desktopPackageVersion,
    candidateProcessesReleased: true,
    createdWorkspaceCount: 2,
    importedWorkspaceValidated: true,
    importedWorkspaceCount: 1,
    modeledMaximumBackendOwners: 1,
    modeledMaximumSqliteOwners: 1,
    noOpSwitchPreservedRuntime: true,
    renamePersisted: true,
    renamePreservedRuntime: true,
    replacementAcceptedAfterRestart: true,
    replacementFaultsRolledBack: true,
    replacementLifecycleOrdered: true,
    replacementPreservedUnrelatedWorkspaces: true,
    sharedLeaseBlockedConcurrentOperation: true,
    sourceBackupPreserved: true,
    switchJournalPersisted: true,
    switchRequestedRelaunch: true,
    unresolvedOperationBlockedMutation: true,
  });
  expect(proof.candidateAppVersion).toMatch(/^\d+\.\d+\.\d+$/u);
  expect(proof.candidateAppVersion).not.toBe('0.1.0-alpha.1');
});

test('DESK-WORKSPACE-MIGRATION-INVENTORY-001 @critical @recovery @security inventories workspaces and recovers only an owned local journal', async ({
  e2eElectron,
}) => {
  const exposedBridgeKeys = await e2eElectron.page.evaluate(() =>
    Object.keys(
      (window as typeof window & { ekyDesktop?: Record<string, unknown> })
        .ekyDesktop ?? {},
    ),
  );
  expect(
    exposedBridgeKeys.filter((key) => /migration|inventory/iu.test(key)),
  ).toEqual([]);

  const proof = await runElectronWorkspaceMigrationInventoryProof(
    e2eElectron.electronApp,
  );

  expect(proof).toEqual({
    activeRuntimeCount: 0,
    activeWorkspacePreserved: true,
    artifactRootsPreserved: true,
    backendStoppedBeforeInventory: true,
    candidateProcessesReleased: true,
    databaseSnapshotsPreserved: true,
    inspectedWorkspaceCount: 3,
    inventoryStatuses: [
      'current',
      'compatiblePending',
      'invalidHistory',
    ],
    maximumActiveRuntimeCount: 1,
    migrationSidecarsAbsent: true,
    observerSucceeded: true,
    ownedHotJournalRecovered: true,
    recoveredInventoryReadOnly: true,
    registryPreserved: true,
    untrustedInventoryInputsPreserved: true,
    untrustedInventoryProcessesReleased: true,
    untrustedInventoryRegistrySlotsPreserved: true,
    untrustedInventoryRejected: true,
    untrustedInventoryStoppedBeforeLaterWorkspaces: true,
  });
});

test('DESK-WORKSPACE-FIRST-START-001 @critical @recovery @security migrates only the active workspace before accepting a new build', async ({
  e2eElectron,
}) => {
  const exposedBridgeKeys = await e2eElectron.page.evaluate(() =>
    Object.keys(
      (window as typeof window & { ekyDesktop?: Record<string, unknown> })
        .ekyDesktop ?? {},
    ),
  );
  expect(
    exposedBridgeKeys.filter((key) =>
      /firstStart|migration|inventory/iu.test(key),
    ),
  ).toEqual([]);

  const proof = await runElectronWorkspaceFirstStartMigrationProof(
    e2eElectron.electronApp,
  );

  expect(proof).toEqual({
    activePointerPreserved: true,
    allCurrentCompletedWithoutJournal: true,
    allCurrentRegistryPreserved: true,
    artifactRootsPreserved: true,
    backendStartCount: 4,
    backendStoppedAfterProof: true,
    candidateProcessesReleased: true,
    directSetupRecoveryCleared: true,
    exactAcceptedRestartSkippedInventory: true,
    invalidPassiveWorkspaceQuarantined: true,
    migrationJournalCleared: true,
    mixedActiveWorkspaceMigrated: true,
    passiveCompatibleWorkspacePreserved: true,
    preparedBeforeBackend: true,
    relaunchCount: 2,
    targetAcceptedAfterRegistryTransition: true,
  });
});

for (const [opening, caseId] of [
  ['selected', 'DESK-WORKSPACE-ACTIVATION-001'],
  ['selector', 'DESK-SELECTOR-OPEN-001'],
  ['selectorDeferred', 'DESK-SELECTOR-DEFERRED-001'],
] as const) {
  test(`${caseId} @critical @recovery @security migrates a compatible workspace from ${opening} through controlled activation`, async ({
    e2eElectron,
  }) => {
    const exposedBridgeKeys = await e2eElectron.page.evaluate(() =>
      Object.keys(
        (window as typeof window & { ekyDesktop?: Record<string, unknown> })
          .ekyDesktop ?? {},
      ),
    );
    expect(
      exposedBridgeKeys.filter((key) => /activation|migration|inventory/iu.test(key)),
    ).toEqual([]);

    const proof = await runElectronWorkspaceActivationMigrationProof(
      e2eElectron.electronApp,
      opening,
    );

    expect(proof).toEqual({
      ...(opening !== 'selected' ? { selectorOpeningVerified: true } : {}),
      ...(opening === 'selectorDeferred' ? { deferredBusinessVerified: true } : {}),
      activationJournalsCleared: true,
      artifactRootsPreserved: true,
      backendStartCount: 7,
      backendStoppedAfterProof: true,
      businessDataPreserved: true,
      candidateProcessesReleased: true,
      compatibleTargetMigratedOnlyOnActivation: true,
      currentTargetPreserved: true,
      faultTargetPreserved: true,
      invalidTargetQuarantined: true,
      invalidTargetRejectedBeforeBackend: true,
      migrationRecoveryPointCreated: true,
      registryRecoveredAfterFault: true,
      relaunchCount: opening === 'selected' ? 3 : 4,
      secondTargetStartupIdempotent: true,
      switchJournalsCleared: true,
      targetAcceptedAfterValidation: true,
      targetLifecycleWithheldUntilReady: true,
    });
  });
}

test('DESK-WORKSPACE-STARTUP-001 @critical @recovery rejects an unaccepted build and recovers interrupted workspaces', async ({
  e2eElectron,
}) => {
  const processMetricsBefore = await readElectronProcessMetrics(
    e2eElectron.electronApp,
  );
  const proof = await runElectronWorkspaceStartupRecoveryProof(
    e2eElectron.electronApp,
  );
  const processMetricsAfter = await readElectronProcessMetrics(
    e2eElectron.electronApp,
  );

  expect(proof).toEqual({
    admissionRejectedBeforeWorkspaceResolution: true,
    admissionSideEffectsAbsent: true,
    historicalCopyDiscarded: true,
    publishedCreationRecovered: true,
    publishedImportRecovered: true,
    historicalJournalCleared: true,
    legacyArtifactsPreserved: true,
    readoptionArtifactsMatch: true,
    registryPublishedOnlyAfterAcceptance: true,
    relaunchCount: 1,
  });
  expect(processMetricsAfter).toMatchObject({
    backendIsRunning: processMetricsBefore.backendIsRunning,
    backendStartCount: processMetricsBefore.backendStartCount,
    processCount: processMetricsBefore.processCount,
    windowCount: processMetricsBefore.windowCount,
  });
  expect(processMetricsAfter.totalWorkingSetSizeKilobytes).toBeGreaterThan(0);
  expect(processMetricsAfter.backendIsRunning).toBe(true);
});

test('DESK-WORKSPACE-ADOPTION-001 @critical @recovery accepts legacy bytes through the real main and backend owners', async ({
  e2eElectron,
}, testInfo) => {
  const proof = await runElectronWorkspaceAdoptionAcceptanceProof(e2eElectron.electronApp, testInfo);
  expect(proof).toEqual({
    registryAbsentBeforeBackend: true,
    bindingMatchesAcceptedProfile: true,
    journalCleared: true,
    sourceBytesPreserved: true,
    businessAndPdfPreservedAfterRestart: true,
    backendExitAndReservationReleased: true,
    backendStarts: 2,
  });
});

test('DESK-WORKSPACE-ORIGINAL-001 @critical @recovery @security recovers original bytes through the real main inspection and restart', async ({
  e2eElectron,
}, testInfo) => {
  const proof = await runElectronWorkspaceOriginalInspectionProof(e2eElectron.electronApp, testInfo);
  expect(proof).toEqual({
    originalRecoveredBeforeBackend: true,
    inspectionMetadataCleared: true,
    journalCleared: true,
    businessAndPdfPreservedAfterRestart: true,
    backendExitAndReservationReleased: true,
    backendStarts: 2,
  });
});

test('DESK-PDF-001 @critical opens one isolated invoice PDF preview', async ({
  e2eElectron,
}) => {
  const invoice = await createApprovedInvoiceWithPdf(e2eElectron.api);

  await openInvoicePdf(e2eElectron.page, invoice.invoiceId);
  const expectedUrl = `eky://app/invoices/${invoice.invoiceId}/pdf`;
  await expect
    .poll(() => readElectronPdfPreviewUrls(e2eElectron.electronApp))
    .toEqual([expectedUrl]);
  await expect.poll(() => e2eElectron.electronApp.windows().length).toBe(2);

  const previewPage = e2eElectron.electronApp
    .windows()
    .find((page) => page.url() === expectedUrl);
  expect(previewPage).toBeDefined();
  expect(
    await previewPage?.evaluate(() => ({
      processType: typeof (window as typeof window & { process?: unknown })
        .process,
      requireType: typeof (window as typeof window & { require?: unknown })
        .require,
      popupDenied: window.open('data:text/plain,blocked') === null,
    })),
  ).toEqual({
    popupDenied: true,
    processType: 'undefined',
    requireType: 'undefined',
  });

  await openInvoicePdf(e2eElectron.page, invoice.invoiceId);
  await expect.poll(() => e2eElectron.electronApp.windows().length).toBe(2);

  await closeElectronPdfPreviews(e2eElectron.electronApp);
  await expect.poll(() => e2eElectron.electronApp.windows().length).toBe(1);
});

test('DESK-STARTUP-OBSERVATION-001 @diagnostic-contract reads bounded main checkpoints through the existing private channel', async ({
  e2eElectron,
}) => {
  const startup = parseElectronE2eStartupObservation(
    await readElectronStartupObservation(e2eElectron.electronApp),
  );
  expect(startup).toBeDefined();
  if (startup?.schemaVersion !== 5) throw new Error('Expected the current Electron startup observation.');
  expect(startup?.truncated).toBe(false);
  expect(startup?.backendStartup).toEqual({
    status: 'observed', stage: 'readyNotification', elapsedMs: expect.any(Number),
  });
  const { lastEntered, lastReturned } = startup.migrationProgress;
  expect(lastEntered).not.toBeNull();
  expect(lastReturned).toEqual({
    ordinal: lastEntered?.ordinal,
    elapsedMs: expect.any(Number),
    enteredElapsedMs: lastEntered?.elapsedMs,
  });
  if (startup.backendStartup.status === 'observed') {
    expect(lastReturned!.elapsedMs).toBeLessThanOrEqual(startup.backendStartup.elapsedMs);
  }
  const initialCheck = startup.phaseTimings.schedulerInitialCheck;
  expect(initialCheck).toEqual({ enteredElapsedMs: expect.any(Number), returnedElapsedMs: expect.any(Number) });
  expect(initialCheck!.returnedElapsedMs).toBeGreaterThanOrEqual(initialCheck!.enteredElapsedMs!);
  expect(startup.sampledElapsedMs).toBeGreaterThanOrEqual(initialCheck!.returnedElapsedMs!);
  const checkpoints = startup!.checkpoints.map((entry) => entry.checkpoint);
  expect(checkpoints.filter((checkpoint) => checkpoint === 'firstWindowCreated'))
    .toHaveLength(1);
  let previousIndex = -1;
  for (const checkpoint of [
    'backendStartRequested', 'backendForkRequested', 'backendForkReturned',
    'backendReadinessWaitStarted',
    'backendProcessSpawned', 'backendStartMessageSent', 'backendReadyReceived',
    'backendReady', 'firstWindowCreated',
  ] as const) {
    expect(checkpoints.filter((value) => value === checkpoint)).toHaveLength(1);
    const index = checkpoints.indexOf(checkpoint);
    expect(index).toBeGreaterThan(previousIndex);
    previousIndex = index;
  }
  expect(checkpoints).not.toContain('backendReadinessTimedOut');
  if (startup!.backendStartup.status === 'observed') {
    const ready = startup!.checkpoints.find((entry) => entry.checkpoint === 'backendReadyReceived')!;
    expect(startup!.backendStartup.elapsedMs).toBeLessThanOrEqual(ready.elapsedMs);
  }
});

test('DESK-SECRET-001 @critical @security persists only encrypted SMTP secret state', async ({
  e2eElectron,
}) => {
  const secret = `synthetic-safe-storage-${Date.now()}-Aa1!`;
  const secretPath = readElectronE2eActiveWorkspace(
    e2eElectron.runtime.userDataPath,
  ).emailSecretFilePath;
  const customerResponse = await e2eElectron.api.post('/customers', {
    data: {
      businessId: '1234567-8',
      city: 'Testikaupunki',
      comment: '',
      customerNumber: 'DESK-SECRET-1',
      customerNumberMode: 'manual',
      customerType: 'company',
      email: '',
      hourlyRateOverrideCents: null,
      managedByCustomerId: '',
      name: 'Synthetic Restart Marker Oy',
      phone: '',
      postalCode: '00100',
      status: 'active',
      streetAddress: 'Testikatu 1',
    },
  });
  expect(customerResponse.status()).toBe(201);

  const setResponse = await e2eElectron.api.put(
    '/company-settings/email-secret',
    { data: { secret } },
  );
  expect(setResponse.status()).toBe(200);
  await expect(setResponse.json()).resolves.toEqual({
    emailSecretStatus: { configured: true },
  });
  expect(existsSync(secretPath)).toBe(true);
  expect(readFileSync(secretPath, 'utf8')).not.toContain(secret);
  expect(
    await e2eElectron.page.evaluate((marker) => {
      const serializedBridge = JSON.stringify(
        (window as typeof window & { ekyDesktop?: unknown }).ekyDesktop,
      );
      return (
        document.documentElement.textContent?.includes(marker) === true ||
        serializedBridge.includes(marker)
      );
    }, secret),
  ).toBe(false);

  const restart = await e2eElectron.restart();
  expect(e2eElectron.runtime.runtimeInstanceId).not.toBe(
    restart.previousRuntimeInstanceId,
  );
  const statusResponse = await e2eElectron.api.get(
    '/company-settings/email-secret',
  );
  expect(statusResponse.status()).toBe(200);
  await expect(statusResponse.json()).resolves.toEqual({
    emailSecretStatus: { configured: true },
  });
  const customersResponse = await e2eElectron.api.get('/customers');
  expect(customersResponse.status()).toBe(200);
  expect(await customersResponse.text()).toContain('DESK-SECRET-1');

  const staleSession = await requestFactory.newContext({
    baseURL: `http://127.0.0.1:${String(e2eElectron.runtime.backendPort)}`,
    extraHTTPHeaders: {
      Accept: 'application/json',
      'x-eky-local-session': restart.previousSessionSecret,
    },
  });
  try {
    expect((await staleSession.get('/company-settings')).status()).toBe(401);
  } finally {
    await staleSession.dispose();
  }

  const removeResponse = await e2eElectron.api.delete(
    '/company-settings/email-secret',
  );
  expect(removeResponse.status()).toBe(200);
  await expect(removeResponse.json()).resolves.toEqual({
    emailSecretStatus: { configured: false },
  });
  for (const path of [secretPath, `${secretPath}.next`, `${secretPath}.backup`]) {
    expect(existsSync(path)).toBe(false);
  }
  expect(
    JSON.stringify(
      readElectronOperationalEvents(
        join(e2eElectron.runtime.userDataPath, 'runtime', 'logs'),
      ),
    ),
  ).not.toContain(secret);
});

test('DESK-SUPPORT-001 @critical and DESK-LOGFOLDER-001 use owned local paths', async ({
  e2eElectron,
}) => {
  const secret = `support-bundle-secret-${Date.now()}-Aa1!`;
  expect(
    (
      await e2eElectron.api.put('/company-settings/email-secret', {
        data: { secret },
      })
    ).status(),
  ).toBe(200);

  await e2eElectron.page.evaluate(() => {
    window.open('https://example.invalid/support-event');
  });
  const supportResult = await e2eElectron.page.evaluate(async () => {
    const bridge = (
      window as typeof window & {
        ekyDesktop?: {
          createSupportBundle(): Promise<string>;
          openOperationalLogFolder(): Promise<void>;
        };
      }
    ).ekyDesktop;
    if (bridge === undefined) {
      throw new Error('Desktop bridge is unavailable.');
    }
    await bridge.openOperationalLogFolder();
    return bridge.createSupportBundle();
  });
  expect(supportResult).toBe('created');
  expect(existsSync(e2eElectron.runtime.supportBundlePath)).toBe(true);

  const nativeSnapshot = await readElectronNativeAdapterSnapshot(
    e2eElectron.electronApp,
  );
  expect(nativeSnapshot.openedPaths).toEqual([
    join(e2eElectron.runtime.userDataPath, 'runtime', 'logs'),
  ]);
  expect(nativeSnapshot.saveDialogCount).toBe(1);
  expect(nativeSnapshot.messageBoxCount).toBe(1);

  const document = readSupportBundle(e2eElectron.runtime.supportBundlePath);
  expect(document.manifest.supportBundleFormatVersion).toBe(2);
  expect(document.manifest.truncatedSections).not.toContain(
    'diagnosticEvents',
  );
  expect(document.diagnosticEvents).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        eventName: 'applicationWindow.newWindowBlocked',
      }),
    ]),
  );
  expect(document.incidentSummaries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        errorCode: 'DESKTOP_SECURITY_EVENT_BLOCKED',
        eventName: 'applicationWindow.newWindowBlocked',
      }),
    ]),
  );
  assertSupportBundleChecksums(document);
  expect(JSON.stringify(document)).not.toContain(secret);
  expect(JSON.stringify(document)).not.toContain(
    e2eElectron.runtime.sessionSecret,
  );

  runSupportInspector(e2eElectron.runtime.supportBundlePath);
  const legacyPath = join(
    e2eElectron.paths.supportBundlesRoot,
    'legacy-support-bundle.ekysupport',
  );
  copyFileSync(e2eElectron.runtime.supportBundlePath, legacyPath);
  runSupportInspector(legacyPath);
});

test('DESK-BACKEND-EXIT-001 @fault closes safely and permits a fresh runtime', async ({
  e2eElectron,
}) => {
  const closed = e2eElectron.electronApp.waitForEvent('close');
  await killElectronBackendUnexpectedly(e2eElectron.electronApp);
  await closed;

  const serializedEvents = JSON.stringify(
    readElectronOperationalEvents(
      join(
        e2eElectron.runtime.userDataPath,
        'runtime',
        'logs',
        'desktop',
      ),
    ),
  );
  expect(serializedEvents).toContain('backendProcess.unexpectedExit');
  expect(serializedEvents).not.toContain('node_modules');
  expect(serializedEvents).not.toContain('stack');
  expect(readFileSync(e2eElectron.runtime.observationsPath, 'utf8')).toContain(
    '"operation":"showErrorBox"',
  );

  await e2eElectron.restart();
  const health = await e2eElectron.api.get('/health');
  expect(health.status()).toBe(200);
});

test('DESK-RESTART-001 @critical @recovery preserves data and rotates the runtime session', async ({
  e2eElectron,
}) => {
  const customerNumber = `DESK-RESTART-${Date.now()}`;
  const createResponse = await e2eElectron.api.post('/customers', {
    data: {
      businessId: '7654321-8',
      city: 'Testikaupunki',
      comment: '',
      customerNumber,
      customerNumberMode: 'manual',
      customerType: 'company',
      email: '',
      hourlyRateOverrideCents: null,
      managedByCustomerId: '',
      name: 'Synthetic Recovery Marker Oy',
      phone: '',
      postalCode: '00100',
      status: 'active',
      streetAddress: 'Palautumiskatu 1',
    },
  });
  expect(createResponse.status()).toBe(201);

  let pendingReadSettled = false;
  const finishStartupCapture = captureElectronStartupObservation(() =>
    e2eElectron.electronApp.evaluate(() => {
      Object.assign(globalThis, { __EKY_E2E_BLOCKED_STARTUP_READ__: true });
      return new Promise<unknown>(() => undefined);
    }).finally(() => { pendingReadSettled = true; }),
  );
  expect(await e2eElectron.electronApp.evaluate(() => (
    globalThis as typeof globalThis & { __EKY_E2E_BLOCKED_STARTUP_READ__?: boolean }
  ).__EKY_E2E_BLOCKED_STARTUP_READ__)).toBe(true);
  expect(pendingReadSettled).toBe(false);
  const restart = await e2eElectron.restart();
  expect(pendingReadSettled).toBe(true);
  expect(finishStartupCapture()).toEqual({ status: 'unavailable' });
  expect(e2eElectron.runtime.runtimeInstanceId).not.toBe(
    restart.previousRuntimeInstanceId,
  );

  const health = await e2eElectron.api.get('/health');
  expect(health.status()).toBe(200);
  const customersResponse = await e2eElectron.api.get('/customers');
  expect(customersResponse.status()).toBe(200);
  expect(await customersResponse.text()).toContain(customerNumber);

  const staleSession = await requestFactory.newContext({
    baseURL: `http://127.0.0.1:${String(e2eElectron.runtime.backendPort)}`,
    extraHTTPHeaders: {
      Accept: 'application/json',
      'x-eky-local-session': restart.previousSessionSecret,
    },
  });
  try {
    expect((await staleSession.get('/company-settings')).status()).toBe(401);
  } finally {
    await staleSession.dispose();
  }
});

test('DESK-BOOTFAIL-001 @fault exposes only an allowlisted startup failure', async ({}, testInfo) => {
  assertElectronLaunchPlatform();
  const lifetime = createE2eFixtureLifetime(testInfo.timeout);
  const runRoot = createE2eRunRoot();
  const paths = createE2eWorkerPaths(runRoot, 'DESK-BOOTFAIL-001');
  const backendPort = await reserveLoopbackPort();
  const runtime = createElectronE2eRuntime({
    backendPort,
    paths,
    scenarioId: 'DESK-BOOTFAIL-001',
    startupMode: 'backendStartFailure',
  });

  let failure: { error: unknown } | undefined;
  let processTreeVerified = false;
  try {
    const result = await runOwnedWindowsElectron({ runtime, runRoot, lifetime, timeoutMilliseconds: 30_000, expectedExitCode: 1 });
    processTreeVerified = true;
    expect(result.exitCode).toBe(1);
    expect(result.output).not.toContain('node_modules');
    expect(result.output).not.toContain('Users\\');
    expect(result.output).not.toContain(' at ');

    const serializedEvents = JSON.stringify(
      readElectronOperationalEvents(
        join(runtime.userDataPath, 'runtime', 'logs', 'desktop'),
      ),
    );
    expect(serializedEvents).toContain('desktop.bootstrapFailed');
    expect(serializedEvents).toContain('BACKEND_READINESS_TIMEOUT');
    expect(serializedEvents).not.toContain('node_modules');
    expect(readFileSync(runtime.observationsPath, 'utf8')).toContain(
      '"operation":"showErrorBox"',
    );
  } catch (error) {
    failure = { error };
    if (error instanceof DirectElectronRunFailure) processTreeVerified = error.processTree === 'stopped';
  } finally {
    await finishIsolatedElectronTest({ failure, testAlreadyFailed: testInfo.errors.length > 0,
      disposeApi: async () => {},
      closeRuntime: async () => { if (!processTreeVerified) throw new Error('E2E_ELECTRON_RUNTIME_CLEANUP_UNVERIFIED'); },
      releasePort: () => waitForLoopbackPortRelease(backendPort), removeRoot: () => removeE2eRunRoot(runRoot),
      report: cleanup => reportElectronLifecycleEvidence(testInfo, {
        launch: [], observationsTruncated: false, cleanup: { ...cleanup, api: 'notStarted' },
      }),
    });
  }
});

async function openInvoicePdf(
  page: import('@playwright/test').Page,
  invoiceId: string,
): Promise<void> {
  await page.evaluate(async (id) => {
    const bridge = (
      window as typeof window & {
        ekyDesktop?: { openInvoicePdf(invoiceId: string): Promise<void> };
      }
    ).ekyDesktop;
    if (bridge === undefined) {
      throw new Error('Desktop bridge is unavailable.');
    }
    await bridge.openInvoicePdf(id);
  }, invoiceId);
}

interface SupportBundleDocument {
  database: unknown;
  diagnosticEvents: unknown[];
  incidentSummaries: unknown[];
  manifest: {
    sectionChecksums: Record<string, string>;
    supportBundleFormatVersion: number;
    truncatedSections: string[];
  };
  operationalSummary: unknown;
  runtimeSummary: unknown;
  system: unknown;
}

function readSupportBundle(path: string): SupportBundleDocument {
  return JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as
    SupportBundleDocument;
}

function assertSupportBundleChecksums(document: SupportBundleDocument): void {
  for (const sectionName of [
    'database',
    'diagnosticEvents',
    'incidentSummaries',
    'operationalSummary',
    'runtimeSummary',
    'system',
  ] as const) {
    expect(document.manifest.sectionChecksums[sectionName]).toBe(
      createHash('sha256')
        .update(JSON.stringify(document[sectionName]), 'utf8')
        .digest('hex'),
    );
  }
}

function runSupportInspector(path: string): void {
  execFileSync(
    process.execPath,
    [
      join(repositoryRoot, 'apps/desktop/scripts/inspect-support-bundle.mjs'),
      path,
    ],
    {
      cwd: repositoryRoot,
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 15_000,
      windowsHide: true,
    },
  );
}
