import { join, resolve } from 'node:path';

import { app, BrowserWindow, ipcMain, MessageChannelMain, protocol, utilityProcess } from 'electron';

import { createDesktopBeforeQuitHandler } from '../src/main/desktopBeforeQuit.js';
import { createDesktopRecoveryStartup, type DesktopRecoveryStartupPort } from '../src/main/desktopRecoveryStartup.js';
import { readElectronE2eQuitLifecycle, startElectronE2eRecoveryComposition } from './electronE2eRecoveryComposition.js';
import {
  startDesktopComposition,
  type DesktopLifecycleHandle,
} from '../src/main/desktopComposition.js';
import { startDesktopBackend } from '../src/runtime/backendProcess.js';
import {
  runSafeDesktopStartup,
} from '../src/main/earlyStartup.js';
import {
  resolveElectronE2eWorkspaceStartup,
} from './electronE2eWorkspaceStartup.js';
import { createElectronE2eBackendController } from './electronE2eBackendProcess.js';
import { readElectronE2eConfig } from './electronE2eConfig.js';
import { createElectronE2eStartupExceptionCapture } from './electronE2eStartupException.js';
import { createElectronE2eNativeAdapters } from './electronE2eNativeAdapters.js';
import { createElectronE2eStartupHold } from './electronE2eStartupHold.js';
import { createElectronE2eStartupObservation } from './electronE2eStartupObservation.js';
import { createElectronSecretReplyHold } from './electronSecretReplyHold.js';
import { isElectronPdfPreviewUrl } from './electronPdfPreviewProbe.js';
import { createFirstStartProofAdmission, createFirstStartProofObserver } from './workspaceFirstStartProofObservation.js';
import { WorkspaceFirstStartLoadExperiment, type FirstStartLoadExperimentMode } from './workspaceFirstStartLoadExperiment.js';
import { assertProofSingleInstanceOwnership } from './workspaceManagementCompositionProofRuntime.js';
import { shutdownBeforeWorkspaceProof } from './workspaceProofInitialShutdown.js';
import { projectExceptionChain } from '../src/main/startupExceptionEvidence.js';
import type { WorkspaceAdoptionAcceptanceProofReply } from './workspaceAdoptionAcceptanceProof.js';
import type { WorkspaceOriginalInspectionProofReply } from './workspaceOriginalInspectionProof.js';
import { readSelectorTestRelease, usesSelectorTestBackend } from './electronSelectorTestRelease.js';
import { createElectronE2eRuntimeSessionFactory } from './electronE2eRuntimeSession.js';
import { createElectronE2eWorkReportPdfExportRoots } from './electronE2eWorkReportPdfExportRoots.js';
import { observeSelectorTestBackend } from './electronSelectorTestBackend.js';
import { createWorkspaceDeletionProof } from './workspaceDeletionProof.js';
import { createWorkspaceDeletionExecutionProof } from './workspaceDeletionExecutionProof.js';
import { isWorkspaceDeletionExecutionProofScenario, isWorkspaceDeletionProofScenario,
  workspaceDeletionPublicProofScenarioId, workspaceDeletionRecoveryProofScenarioId } from './workspaceDeletionProofProtocol.js';

protocol.registerSchemesAsPrivileged([
  {
    privileges: {
      bypassCSP: false,
      corsEnabled: false,
      secure: true,
      standard: true,
      stream: true,
      supportFetchAPI: true,
    },
    scheme: 'eky',
  },
]);

const configPath = process.env.EKY_ELECTRON_E2E_CONFIG;
if (configPath === undefined) {
  throw new Error('ELECTRON_E2E_CONFIG_MISSING');
}
const config = readElectronE2eConfig(configPath);
const recoveryStartup = config.scenarioId === workspaceDeletionRecoveryProofScenarioId
  ? createDesktopRecoveryStartup<DesktopLifecycleHandle>() : undefined;
const startupException = createElectronE2eStartupExceptionCapture(configPath);
app.setPath('userData', config.paths.userDataPath);
const selectorTestRelease = readSelectorTestRelease(config.scenarioId);
const e2eAppVersion = selectorTestRelease?.appVersion ?? app.getVersion();

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}

const backendRunnerPath = resolve(
  import.meta.dirname,
  'electronE2eBackendRunner.js',
);
const startupObservation = createElectronE2eStartupObservation();
const startupHold = createElectronE2eStartupHold(config);
const admitFirstStartProof = createFirstStartProofAdmission();
const backendController = createElectronE2eBackendController(
  config,
  backendRunnerPath,
  {
    fork: (modulePath, args, options) => utilityProcess.fork(modulePath, args, options),
    observeStartup: (checkpoint) => startupObservation.record(checkpoint),
    observeBackendStartupStage: (stage) => startupObservation.recordBackendStartupStage(stage),
    observeMigrationProgress: (ordinal, phase) => startupObservation.recordMigrationProgress(ordinal, phase),
  },
);
const nativeAdapters = createElectronE2eNativeAdapters(config);
const fetchFixture = config.scenarioId === 'DESK-WORK-REPORT-FETCH-001'
  ? (await import('./workReportFetchCloudFixture.js')).createWorkReportFetchCloudFixture(config) : undefined;
const pdfExportRootProof = config.scenarioId === 'DESK-WORK-REPORT-PDF-EXPORT-001'
  ? createElectronE2eWorkReportPdfExportRoots(config.paths) : undefined;
const deletionProof = isWorkspaceDeletionProofScenario(config.scenarioId)
  ? createWorkspaceDeletionProof({ scenarioId: config.scenarioId, ipcMain,
    showMessageBox: nativeAdapters.showMessageBox, sessionSecret: config.backend.sessionSecret })
  : undefined;
const selectorBackend = usesSelectorTestBackend(config.scenarioId)
  ? observeSelectorTestBackend(startDesktopBackend, () => startupObservation.record('backendReady')) : undefined;
const deletionExecutionProof = isWorkspaceDeletionExecutionProofScenario(config.scenarioId)
  ? createWorkspaceDeletionExecutionProof({ scenarioId: config.scenarioId, userDataRoot: config.paths.userDataPath,
    ...(config.scenarioId === workspaceDeletionRecoveryProofScenarioId ? { observationRuntimeInstanceId: config.runtimeInstanceId } : {}),
    sessionSecret: config.backend.sessionSecret, assertMainCurrent: assertProofSingleInstanceOwnership,
    backendIsRunning: () => selectorBackend?.snapshot().running ?? backendController.isRunning() })
  : undefined;
app.once('browser-window-created', () => {
  startupObservation.record('firstWindowCreated');
});
let lifecycle: DesktopLifecycleHandle | undefined;
let secondInstanceCount = 0;
let runtimeSessionCount = 0;
const createRuntimeSession = createElectronE2eRuntimeSessionFactory(config.backend.sessionSecret);
let secretReplyHold: ReturnType<typeof createElectronSecretReplyHold> | undefined;
let secretShutdownProof: Promise<void> | undefined;
let secretShutdownState: 'notStarted' | 'pending' | 'completed' | 'failed' = 'notStarted';
let adoptionProofRequested = false;
let originalInspectionProofRequested = false;

function requireSecretReplyHold() {
  if (secretReplyHold === undefined) throw new Error('ELECTRON_SECRET_REPLY_PROOF_UNAVAILABLE');
  return secretReplyHold;
}

async function runFirstStartProof(mode: FirstStartLoadExperimentMode) {
  admitFirstStartProof();
  const observation = createFirstStartProofObserver(config.paths.userDataPath, config.runtimeInstanceId);
  const experiment = new WorkspaceFirstStartLoadExperiment(mode, observation.record);
  let failed = false;
  try {
    observation.record('initialShutdownStarted');
    if (lifecycle === undefined) {
      throw new Error('WORKSPACE_FIRST_START_MIGRATION_LIFECYCLE_MISSING');
    }
    await shutdownBeforeWorkspaceProof(lifecycle);
    if (backendController.isRunning()) {
      throw new Error('WORKSPACE_FIRST_START_MIGRATION_BACKEND_RUNNING');
    }
    observation.record('initialShutdownCompleted');
    const { runWorkspaceFirstStartMigrationProof } = await import('./workspaceFirstStartMigrationProof.js');
    observation.record('proofStarted');
    const proof = await runWorkspaceFirstStartMigrationProof({
      observe: observation.record,
      loadExperiment: experiment,
      applicationPath: config.paths.applicationPath,
      appVersion: e2eAppVersion,
      resourcesPath: config.paths.resourcesPath,
      runtimeSessionSecret: config.backend.sessionSecret,
      startBackend: startDesktopBackend,
      userDataRoot: config.paths.userDataPath,
    });
    experiment.assertComplete();
    observation.record('proofCompleted');
    return { proof, loads: experiment.snapshot() };
  } catch (error) {
    failed = true;
    observation.record('proofFailed');
    throw error;
  } finally {
    try {
      experiment.dispose();
    } catch (error) {
      observation.record('loadExperimentCleanupFailed');
      if (!failed) throw error;
    } finally {
      observation.close();
    }
  }
}

function getPdfPreviewWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter(
    (window) =>
      !window.isDestroyed() &&
      !window.webContents.isDestroyed() &&
      isElectronPdfPreviewUrl(window.webContents.getURL()),
  );
}

if (hasSingleInstanceLock) {
  void runSafeDesktopStartup({
    observeStartupException: (error) => startupException?.(error, 'earlyStartup'),
    exitApplication: (code) => app.exit(code),
    loadRuntime: async () => ({ startDesktopComposition }),
    async onFailure(errorCode) {
      await startupException?.waitForDelivery();
      deletionProof?.closeChannel();
      deletionExecutionProof?.close();
      startupObservation.record('startupFailed');
      nativeAdapters.recordStartupFailure(errorCode, backendController.getStartupFailure());
      nativeAdapters.showErrorBox(
        'Eky ei käynnistynyt',
        'Paikallista testisovellusta ei voitu käynnistää turvallisesti.',
      );
    },
    async startRuntime() {
      startupObservation.record('compositionStarted');
      const compose = (recoveryPort?: DesktopRecoveryStartupPort) => startDesktopComposition({
        ...(pdfExportRootProof === undefined ? {} : {
          workReportPdfExport: {
            executable: join(config.paths.resourcesPath, 'desktop-runtime', 'workReportPdfExport', 'EkyWorkReportPdfExport.exe'),
            installationRoot: config.paths.resourcesPath,
            applicationRoot: config.paths.applicationPath,
            observeProtectedRoots: pdfExportRootProof.observe,
          },
        }),
        ...fetchFixture,
        observeStartupStage: signal => startupObservation.recordMainStartup(signal),
        observeRecoveryPointStartup: (stage, event) => startupObservation.recordRecoveryPointStartup(stage, event),
        ...(recoveryPort === undefined ? {} : { recoveryStartup: recoveryPort }),
        observeStartupException: (error, stage, secrets) => startupException?.(error, stage, secrets),
        assertSingleInstanceOwnership: assertProofSingleInstanceOwnership,
        appVersion: e2eAppVersion,
        applicationPath: config.paths.applicationPath,
        buildInfo: {
          appVersion: e2eAppVersion,
          buildCreatedAt: '2026-01-01T00:00:00.000Z',
          buildDirty: false,
          buildRevision: selectorTestRelease?.buildRevision ?? 'development',
          schemaVersion: 1,
        },
        dependencies: {
          ...(deletionProof === undefined && deletionExecutionProof === undefined ? {} : {
            createWorkspaceManagementCapability: deletionExecutionProof?.createCapability ?? deletionProof!.createCapability,
          }),
          createRuntimeSession: () => {
            runtimeSessionCount += 1;
            return createRuntimeSession();
          },
          openPath: nativeAdapters.openPath,
          showErrorBox: nativeAdapters.showErrorBox,
          showMessageBox: deletionProof?.showMessageBox ?? nativeAdapters.showMessageBox,
          showOpenDialog: nativeAdapters.showOpenDialog,
          showSaveDialog: nativeAdapters.showSaveDialog,
          resolveActiveWorkspace: async (userDataRoot, options) => {
            startupObservation.record('workspaceResolutionStarted');
            const selection = await resolveElectronE2eWorkspaceStartup(userDataRoot, options);
            if ('workspaceRoot' in selection) pdfExportRootProof?.bindWorkspace(selection.workspaceRoot);
            startupObservation.record('workspaceResolutionCompleted');
            return selection;
          },
          async startBackend(options) {
            startupObservation.record('backendStartRequested');
            if (selectorBackend !== undefined) return selectorBackend.startBackend(options);
            if (config.startupMode === 'backendStartFailure') {
              throw new Error('BACKEND_READINESS_TIMEOUT', { cause:
                new Error(`SYNTHETIC-E2E-STARTUP-ORIGINAL ${config.backend.sessionSecret}`,
                  { cause: new Error('SYNTHETIC-E2E-STARTUP-CAUSE') }) });
            }
            const delayedSecretProof = config.scenarioId === 'DESK-SECRET-DRAIN-001' ||
              config.scenarioId === 'DESK-SECRET-DRAIN-002';
            if (delayedSecretProof) {
              if (secretReplyHold !== undefined) throw new Error('ELECTRON_SECRET_REPLY_PROOF_REUSED');
              const channel = new MessageChannelMain();
              secretReplyHold = createElectronSecretReplyHold(
                options.secretBrokerPort, channel.port1, options.config.secretBrokerGenerationId,
              );
              options = { ...options, secretBrokerPort: channel.port2 };
            }
            let handle;
            try { handle = await backendController.startBackend(options); }
            catch (error) { secretReplyHold?.dispose(); throw error; }
            startupObservation.record('backendReady');
            if (!delayedSecretProof) return handle;
            return {
              ...handle,
              async stop() {
                try { return await handle.stop(); }
                finally { secretReplyHold?.dispose(); }
              },
            };
          },
        },
        quitApplication: () => app.quit(),
        requestWindowQuit: () => app.quit(),
        releaseInfo: selectorTestRelease,
        relaunchApplication() {
          if (config.relaunchMode !== 'playwrightManaged') {
            throw new Error('ELECTRON_E2E_RELAUNCH_MODE_INVALID');
          }
          nativeAdapters.recordWorkspaceRelaunchRequested();
          app.quit();
        },
        resourcesPath: config.paths.resourcesPath,
        runtimeInstanceId: config.runtimeInstanceId,
        ...(config.scenarioId === workspaceDeletionRecoveryProofScenarioId && deletionExecutionProof !== undefined
          ? { observeWorkspaceDeletionPhase: deletionExecutionProof.observePhase,
            observeWorkspaceDeletionDetail: deletionExecutionProof.observePhase,
            observeWorkspaceDeletionSlotIo: deletionExecutionProof.observeSlotIo } : {}),
        reportSmokeStage: async () => undefined,
        smokeConfiguration: {
          enabled: false,
          phase: 'initial',
          root: undefined,
          userDataPath: undefined,
        },
        userDataPath: config.paths.userDataPath,
        ...(deletionProof === undefined ? {} : { workspaceDeletionPublisher: deletionProof.publish }),
        ...(deletionExecutionProof === undefined || config.scenarioId === workspaceDeletionPublicProofScenarioId
          ? {} : { workspaceDeletionCommand: deletionExecutionProof.command }),
      });
      const publish = (value: DesktopLifecycleHandle | undefined) => {
        lifecycle = value;
        deletionProof?.register();
        deletionExecutionProof?.ready();
        if (recoveryStartup !== undefined) deletionExecutionProof?.registerRecoveryChannel();
        startupObservation.record('compositionCompleted');
      };
      if (recoveryStartup === undefined) publish(await compose());
      else await startElectronE2eRecoveryComposition({ startup: recoveryStartup, compose, publish });
    },
    async waitUntilReady() {
      startupObservation.record('waitingForAppReady');
      await app.whenReady();
      startupObservation.record('appReady');
      const pending = startupHold.afterAppReady();
      if (pending !== undefined) {
        await pending;
      }
    },
  });
}

app.on('activate', () => lifecycle?.focusApplicationWindow());
app.on('second-instance', () => {
  secondInstanceCount += 1;
  lifecycle?.focusApplicationWindow();
});
const handleBeforeQuit = createDesktopBeforeQuitHandler({
  closeStartupAdmission: () => recoveryStartup?.beforeQuit(),
  readLifecycle: () => readElectronE2eQuitLifecycle(lifecycle ?? recoveryStartup?.readLifecycle(),
    recoveryStartup === undefined ? undefined : deletionExecutionProof?.waitForPreparation),
  quitApplication: () => app.quit(),
  captureWorkReportClose: () => (lifecycle ?? recoveryStartup?.readLifecycle())?.captureWorkReportClose?.(),
  invalidateStartupReporting() {
    deletionExecutionProof?.markPhaseShutdown();
    deletionProof?.closeChannel();
    deletionExecutionProof?.close();
  },
});
app.on('before-quit', (event) => {
  void handleBeforeQuit(event);
});
app.on('window-all-closed', () => app.quit());

Object.assign(globalThis, {
  __EKY_ELECTRON_E2E__: Object.freeze({
    ...(pdfExportRootProof === undefined ? {} : {
      verifiedWorkReportPdfExportAttempts: pdfExportRootProof.verifiedAttempts,
    }),
    workspaceDeletionExecutionProof: deletionExecutionProof === undefined ? undefined : Object.freeze({
      execute: deletionExecutionProof.execute,
      snapshot: deletionExecutionProof.snapshot,
      readFailures: deletionExecutionProof.readFailures,
      readPhaseObservation: deletionExecutionProof.readPhaseObservation,
      prepareRecovery(request: unknown) {
        if (lifecycle === undefined) throw new Error('E2E_WORKSPACE_DELETION_LIFECYCLE_MISSING');
        return deletionExecutionProof.prepareRecovery(request, () => shutdownBeforeWorkspaceProof(lifecycle!));
      },
    }),
    workspaceDeletionProof: deletionProof === undefined ? undefined : Object.freeze({
      arm: deletionProof.arm,
      release: deletionProof.release,
      snapshot: deletionProof.snapshot,
      readFailures: deletionProof.readFailures,
      beginShutdown() {
        if (lifecycle === undefined) throw new Error('E2E_WORKSPACE_DELETION_LIFECYCLE_MISSING');
        deletionProof.beginShutdown(lifecycle);
      },
      waitForShutdown: deletionProof.waitForShutdown,
    }),
    secretReplyProof: Object.freeze({
      arm: (operation: 'setCompanyEmailSecret' | 'removeCompanyEmailSecret') => requireSecretReplyHold().arm(operation),
      release: () => requireSecretReplyHold().release(),
      snapshot: () => ({ ...requireSecretReplyHold().snapshot(), shutdown: secretShutdownState,
        backendRunning: backendController.isRunning() }),
      beginShutdown() {
        requireSecretReplyHold();
        if (lifecycle === undefined || secretShutdownProof !== undefined) {
          throw new Error('ELECTRON_SECRET_SHUTDOWN_PROOF_INVALID');
        }
        secretShutdownState = 'pending';
        secretShutdownProof = lifecycle.shutdown().then(
          () => { secretShutdownState = 'completed'; },
          error => { secretShutdownState = 'failed'; throw error; },
        );
        void secretShutdownProof.catch(() => undefined);
      },
      async waitForShutdown() {
        if (secretShutdownProof === undefined) throw new Error('ELECTRON_SECRET_SHUTDOWN_PROOF_INVALID');
        await secretShutdownProof;
      },
    }),
    startupHold: () => startupHold.snapshot(),
    startupObservation: () => startupObservation.snapshot(),
    backendIsRunning: () => selectorBackend?.snapshot().running ?? backendController.isRunning(),
    backendStartCount: () => selectorBackend?.snapshot().starts ?? backendController.getStartCount(),
    selectorBackendPort: () => selectorBackend?.snapshot().port,
    runtimeSessionCount: () => runtimeSessionCount,
    closePdfPreviewWindows: () => {
      for (const window of getPdfPreviewWindows()) {
        window.close();
      }
    },
    killBackendUnexpectedly: () => backendController.killUnexpectedly(),
    nativeAdapterSnapshot: () => nativeAdapters.snapshot(),
    pdfPreviewUrls: () =>
      getPdfPreviewWindows().map((window) => window.webContents.getURL()),
    processMetrics: () => {
      const metrics = app.getAppMetrics();
      return {
        backendIsRunning: backendController.isRunning(),
        backendStartCount: backendController.getStartCount(),
        processCount: metrics.length,
        totalWorkingSetSizeKilobytes: metrics.reduce(
          (total, metric) => total + metric.memory.workingSetSize,
          0,
        ),
        windowCount: BrowserWindow.getAllWindows().length,
      };
    },
    runtimeInstanceId: config.runtimeInstanceId,
    async runWorkspaceManagementCompositionProof() {
      const { runWorkspaceManagementCompositionProof } = await import(
        './workspaceManagementCompositionProof.js'
      );
      return runWorkspaceManagementCompositionProof({
        appVersion: e2eAppVersion,
        buildRevision: 'development',
        resourcesPath: config.paths.resourcesPath,
        userDataRoot: config.paths.userDataPath,
      });
    },
    async runWorkspaceMigrationInventoryProof() {
      if (lifecycle === undefined) {
        throw new Error('WORKSPACE_MIGRATION_INVENTORY_LIFECYCLE_MISSING');
      }
      await lifecycle.shutdown();
      if (backendController.isRunning()) {
        throw new Error('WORKSPACE_MIGRATION_INVENTORY_BACKEND_RUNNING');
      }
      const { runWorkspaceMigrationInventoryProof } = await import(
        './workspaceMigrationInventoryProof.js'
      );
      return runWorkspaceMigrationInventoryProof({
        appVersion: e2eAppVersion,
        buildRevision: 'development',
        resourcesPath: config.paths.resourcesPath,
        userDataRoot: config.paths.userDataPath,
      });
    },
    async runWorkspaceFirstStartMigrationProof() {
      return (await runFirstStartProof('observe')).proof;
    },
    async runWorkspaceFirstStartLoadOrderDiagnostic() {
      return runFirstStartProof('releaseAfterProtocolRemoval');
    },
    async runWorkspaceActivationMigrationProof(opening: 'selected' | 'selector' | 'selectorDeferred' = 'selected') {
      if (lifecycle === undefined) {
        throw new Error('WORKSPACE_ACTIVATION_MIGRATION_LIFECYCLE_MISSING');
      }
      await shutdownBeforeWorkspaceProof(lifecycle);
      if (backendController.isRunning()) {
        throw new Error('WORKSPACE_ACTIVATION_MIGRATION_BACKEND_RUNNING');
      }
      const { runWorkspaceActivationMigrationProof } = await import(
        './workspaceActivationMigrationProof.js'
      );
      return runWorkspaceActivationMigrationProof({
        opening,
        applicationPath: config.paths.applicationPath,
        appVersion: e2eAppVersion,
        resourcesPath: config.paths.resourcesPath,
        runtimeSessionSecret: config.backend.sessionSecret,
        startBackend: startDesktopBackend,
        userDataRoot: config.paths.userDataPath,
      });
    },
    async runWorkspaceStartupRecoveryProof() {
      const { runWorkspaceStartupRecoveryProof } = await import(
        './workspaceStartupRecoveryProof.js'
      );
      return runWorkspaceStartupRecoveryProof({
        appVersion: e2eAppVersion,
        resourcesPath: config.paths.resourcesPath,
        userDataRoot: config.paths.userDataPath,
      });
    },
    async runWorkspaceAdoptionAcceptanceProof(): Promise<WorkspaceAdoptionAcceptanceProofReply> {
      if (config.scenarioId !== 'DESK-WORKSPACE-ADOPTION-001' || adoptionProofRequested) {
        throw new Error('WORKSPACE_ADOPTION_PROOF_NOT_ADMITTED');
      }
      adoptionProofRequested = true;
      let first: ReturnType<typeof projectExceptionChain> | undefined;
      let failedRuntimeInstanceId = config.runtimeInstanceId;
      const observeFailure = (error: unknown, secrets: readonly string[] = [], runtimeInstanceId = config.runtimeInstanceId) => {
        if (first !== undefined) return;
        first = projectExceptionChain(error, [config.backend.sessionSecret, ...secrets]);
        failedRuntimeInstanceId = runtimeInstanceId;
      };
      try {
        if (lifecycle === undefined) throw new Error('WORKSPACE_ADOPTION_PROOF_LIFECYCLE_MISSING');
        await shutdownBeforeWorkspaceProof(lifecycle);
        if (backendController.isRunning()) throw new Error('WORKSPACE_ADOPTION_PROOF_BACKEND_RUNNING');
        const { runWorkspaceAdoptionAcceptanceProof } = await import('./workspaceAdoptionAcceptanceProof.js');
        const result = await runWorkspaceAdoptionAcceptanceProof({
          applicationPath: config.paths.applicationPath, appVersion: e2eAppVersion,
          resourcesPath: config.paths.resourcesPath, runtimeSessionSecret: config.backend.sessionSecret,
          userDataRoot: config.paths.userDataPath, startBackend: startDesktopBackend, observeFailure,
        });
        return { status: 'completed', result };
      } catch (error) {
        observeFailure(error);
        return { status: 'failed', runtimeInstanceId: failedRuntimeInstanceId, exception: first! };
      }
    },
    async runWorkspaceOriginalInspectionProof(): Promise<WorkspaceOriginalInspectionProofReply> {
      if (config.scenarioId !== 'DESK-WORKSPACE-ORIGINAL-001' || originalInspectionProofRequested) {
        throw new Error('WORKSPACE_ORIGINAL_PROOF_NOT_ADMITTED');
      }
      originalInspectionProofRequested = true;
      let first: ReturnType<typeof projectExceptionChain> | undefined;
      let failedRuntimeInstanceId = config.runtimeInstanceId;
      const observeFailure = (error: unknown, secrets: readonly string[] = [], runtimeInstanceId = config.runtimeInstanceId) => {
        if (first !== undefined) return;
        first = projectExceptionChain(error, [config.backend.sessionSecret, ...secrets]);
        failedRuntimeInstanceId = runtimeInstanceId;
      };
      try {
        if (lifecycle === undefined) throw new Error('WORKSPACE_ORIGINAL_PROOF_LIFECYCLE_MISSING');
        await shutdownBeforeWorkspaceProof(lifecycle);
        if (backendController.isRunning()) throw new Error('WORKSPACE_ORIGINAL_PROOF_BACKEND_RUNNING');
        const { runWorkspaceOriginalInspectionProof } = await import('./workspaceOriginalInspectionProof.js');
        const result = await runWorkspaceOriginalInspectionProof({
          applicationPath: config.paths.applicationPath, appVersion: e2eAppVersion,
          resourcesPath: config.paths.resourcesPath, runtimeSessionSecret: config.backend.sessionSecret,
          userDataRoot: config.paths.userDataPath, startBackend: startDesktopBackend, observeFailure,
        });
        return { status: 'completed', result };
      } catch (error) {
        observeFailure(error);
        return { status: 'failed', runtimeInstanceId: failedRuntimeInstanceId, exception: first! };
      }
    },
    scenarioId: config.scenarioId,
    secondInstanceCount: () => secondInstanceCount,
    userDataPath: config.paths.userDataPath,
    windowCount: () => BrowserWindow.getAllWindows().length,
  }),
});
