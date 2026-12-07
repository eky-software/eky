import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

import {
  request as requestFactory,
  test as base,
  type APIRequestContext,
  type ElectronApplication,
  type Page,
  type TestInfo,
} from '@playwright/test';

import {
  createElectronE2eRuntime,
  resolveElectronE2eApplicationPath,
  type ElectronE2eRuntime,
} from '../environment/createElectronE2eRuntime.js';
import { assertElectronLaunchPlatform, assertElectronLaunchPrerequisites } from '../environment/assertElectronLaunchPrerequisites.js';
import { createElectronEnvironment } from '../environment/createElectronEnvironment.js';
import { listElectronE2eProfileDirectories } from '../environment/createElectronE2eProfile.js';
import { createE2eRunRoot } from '../environment/createE2eRunRoot.js';
import { createE2eWorkerPaths } from '../environment/createE2eWorkerPaths.js';
import type { E2eWorkerPaths } from '../environment/e2eEnvironmentTypes.js';
import { createE2eFixtureLifetime } from '../environment/e2eFixtureLifetime.js';
import { DirectElectronRunFailure, runOwnedWindowsElectron } from '../environment/runOwnedWindowsElectron.js';
import {
  startOwnedWindowsElectronBridge,
  type ElectronBridgeCleanupEvidence,
  type OwnedWindowsElectronBridge,
} from '../environment/startOwnedWindowsElectronBridge.js';
import {
  E2eBackendStartupFailure,
} from '../environment/startE2eBackendProcess.js';
import { reserveLoopbackPort } from '../environment/reserveLoopbackPort.js';
import { removeE2eRunRoot } from '../environment/removeE2eRunRoot.js';
import { resolveElectronE2eExecutable } from '../environment/resolveElectronE2eExecutable.js';
import { waitForLoopbackPortRelease } from '../environment/waitForLoopbackPortRelease.js';
import { readElectronStartupObservation, readSelectorTestBackendPort } from '../electron/readElectronMainState.js';
import type { ElectronWorkspaceBackupFixture } from '../workspaces/createElectronWorkspaceBackupFixture.js';
import { readE2eScenarioId } from './readE2eScenarioId.js';
import { closeOwnedWindowsElectronRuntime } from './closeOwnedWindowsElectronRuntime.js';
import {
  captureElectronStartupObservation,
  launchElectronRuntime,
  type ElectronLaunchObservation,
} from './launchElectronRuntime.js';
import { createElectronLaunchFailureCapture, readObservedElectronLaunchExitCode } from './captureElectronLaunchFailure.js';
import { recordElectronFixtureStartupTiming, type ElectronFixtureLaunchTiming } from './recordElectronFixtureStartupTiming.js';
import { ELECTRON_E2E_PROCESS_CONNECT_TIMEOUT_MILLISECONDS } from './electronLaunchBudgets.js';
import { captureFirstStartProof } from './captureFirstStartProof.js';
import { reportFixtureProcessOutput, reportStartupProcessOutput } from './reportStartupProcessOutput.js';
import type { FirstStartProofCapture } from '../../../desktop/e2e/workspaceFirstStartProofObservation.js';
import { recordElectronEvidenceFailure } from '../../scripts/electronLifecycleProjection.mjs';
import type { LegacyInvoiceProfile } from '../data/createLegacyInvoiceProfile.js';
import type { receiveWorkReportJointDemo } from '../data/receiveWorkReportJointDemo.js';
import { readWorkReportJointOfficeControl } from '../data/workReportJointHandoff.js';
import { e2eWorkReportJointDemoScenario, isE2eWorkReportRecipientScenario } from '../../../backend/e2e/e2eWorkReportRecipient.js';
import {
  reportElectronLifecycleEvidence,
  type ElectronCleanupResult,
  type ElectronPreparationFailureEvidence,
} from './reportElectronLifecycleEvidence.js';
import { assertElectronSelectorFixtureCombination, prepareElectronSelectorProfile, type ElectronSelectorProfileState } from '../../../desktop/e2e/electronSelectorProfileFixture.js';
import { runElectronSelectorRecoveryStartup } from './runElectronSelectorRecoveryStartup.js';
import { usesSelectorTestBackend } from '../../../desktop/e2e/electronSelectorTestRelease.js';
import { isWorkspaceDeletionExecutionProofScenario, isWorkspaceDeletionProofScenario } from '../../../desktop/e2e/workspaceDeletionProofProtocol.js';
import { captureWorkspaceDeletionFailure, shouldCaptureWorkspaceDeletionFailure, selectWorkspaceDeletionPhaseObservation } from './captureWorkspaceDeletionFailure.js';
import { captureElectronPrivateCloseFailure, reportElectronCloseFailure, reportElectronStartupException,
  type ElectronPrivateCloseFailure } from './reportElectronPrivateFailure.js';

export { reportElectronLifecycleEvidence } from './reportElectronLifecycleEvidence.js';

export interface IsolatedElectronHarness {
  api: APIRequestContext;
  electronApp: ElectronApplication;
  selectWorkspaceDeletionObservationRuntime(): void;
  launchSecondInstance(): Promise<void>;
  page: Page;
  paths: E2eWorkerPaths;
  performRelaunchingOperation(
    operation: () => Promise<void>,
    options?: { expectSelectorRecovery: true },
  ): Promise<{
    previousRuntimeInstanceId: string;
    previousSessionSecret: string;
  }>;
  restart(options?: { afterStop?: () => void }): Promise<{
    previousRuntimeInstanceId: string;
    previousSessionSecret: string;
  }>;
  runRoot: string;
  runtime: ElectronE2eRuntime;
  workspaceBackupFixture?: Readonly<ElectronWorkspaceBackupFixture>;
  legacyInvoiceProfile?: Readonly<LegacyInvoiceProfile>;
  jointWorkReportOriginals?: Awaited<ReturnType<typeof receiveWorkReportJointDemo>>;
}

interface IsolatedElectronFixtures {
  e2eElectron: IsolatedElectronHarness;
}

interface IsolatedElectronOptions {
  e2eElectronStartupMode: 'normal' | 'backendStartFailure';
  e2eBackendStartupFault: 'none' | 'missingIncidentsDirectory';
  e2eContainmentTimeoutMilliseconds: number | undefined;
  e2eDialogMode: 'accept' | 'cancel';
  e2eNativeOpenDialogMode: 'accept' | 'cancel';
  e2eNativeOpenDialogPurpose:
    | 'invoicePdfArchive'
    | 'workspaceBackupImport'
    | 'workspaceBackupReplacement';
  e2eWorkspaceBackupFixture: 'activeReplacement' | 'none' | 'synthetic';
  e2eLegacyInvoiceProfile: 'none' | 'sent';
  e2eWorkReportProfile: 'none' | 'received' | 'jointDemo' | 'fetch';
  e2eSelectorProfile: 'none' | ElectronSelectorProfileState;
}

const MAX_ELECTRON_LAUNCH_OBSERVATIONS = 64;
interface ElectronOutputGeneration {
  bridge: Pick<OwnedWindowsElectronBridge, 'readStdout' | 'readStderr'> | undefined;
  generation: number;
}

export const test = base.extend<
  IsolatedElectronFixtures & IsolatedElectronOptions
>({
  e2eElectronStartupMode: ['normal', { option: true }],
  e2eBackendStartupFault: ['none', { option: true }],
  e2eContainmentTimeoutMilliseconds: [undefined, { option: true }],
  e2eDialogMode: ['accept', { option: true }],
  e2eNativeOpenDialogMode: ['accept', { option: true }],
  e2eNativeOpenDialogPurpose: ['invoicePdfArchive', { option: true }],
  e2eWorkspaceBackupFixture: ['none', { option: true }],
  e2eLegacyInvoiceProfile: ['none', { option: true }],
  e2eWorkReportProfile: ['none', { option: true }],
  e2eSelectorProfile: ['none', { option: true }],
  e2eElectron: async (
    {
      e2eElectronStartupMode,
      e2eBackendStartupFault,
      e2eContainmentTimeoutMilliseconds,
      e2eDialogMode,
      e2eNativeOpenDialogMode,
      e2eNativeOpenDialogPurpose,
      e2eWorkspaceBackupFixture,
      e2eLegacyInvoiceProfile,
      e2eWorkReportProfile,
      e2eSelectorProfile,
    },
    use,
    testInfo,
  ) => {
    assertElectronLaunchPlatform();
    const lifetime = createE2eFixtureLifetime(
      e2eContainmentTimeoutMilliseconds === undefined ? testInfo.timeout : e2eContainmentTimeoutMilliseconds,
    );
    const scenarioId = readE2eScenarioId(testInfo.title);
    const fetchScenario = scenarioId === 'DESK-WORK-REPORT-FETCH-001';
    if (fetchScenario !== (e2eWorkReportProfile === 'fetch')) throw new Error('WORK_REPORT_FETCH_SCENARIO_REQUIRED');
    const jointDemo = e2eWorkReportProfile === 'jointDemo';
    if (jointDemo !== (scenarioId === e2eWorkReportJointDemoScenario)) {
      throw new Error('WR_JOINT_SCENARIO_REQUIRED');
    }
    const jointInput = jointDemo ? readWorkReportJointOfficeControl() : undefined;
    if (e2eWorkReportProfile !== 'none' &&
      ((!fetchScenario && !isE2eWorkReportRecipientScenario(scenarioId)) ||
        e2eLegacyInvoiceProfile !== 'none' ||
        e2eWorkspaceBackupFixture !== 'none' || e2eSelectorProfile !== 'none' ||
        e2eElectronStartupMode !== 'normal' || e2eBackendStartupFault !== 'none')) {
      throw new Error('WORK_REPORT_PROFILE_FIXTURE_CONFLICT');
    }
    const runRoot = createE2eRunRoot();
    const paths = createE2eWorkerPaths(runRoot, scenarioId);
    if (e2eLegacyInvoiceProfile !== 'none' && e2eWorkspaceBackupFixture !== 'none') {
      throw new Error('Legacy invoice and backup fixtures cannot share a profile.');
    }
    assertElectronSelectorFixtureCombination({ scenarioId, state: e2eSelectorProfile,
      hasLegacyInvoiceProfile: e2eLegacyInvoiceProfile !== 'none', backup: e2eWorkspaceBackupFixture,
      nativeDialogPurpose: e2eNativeOpenDialogPurpose });
    if (
      e2eWorkspaceBackupFixture === 'synthetic' &&
      e2eNativeOpenDialogPurpose !== 'workspaceBackupImport' &&
      e2eNativeOpenDialogPurpose !== 'workspaceBackupReplacement'
    ) {
      throw new Error(
        'Synthetic workspace backup requires a workspace backup dialog purpose.',
      );
    }
    if (
      e2eWorkspaceBackupFixture === 'activeReplacement' &&
      e2eNativeOpenDialogPurpose !== 'workspaceBackupReplacement'
    ) {
      throw new Error(
        'Active workspace backup requires the replacement dialog purpose.',
      );
    }
    const workspaceBackupFixture = await prepareElectronFixture({
      stage: 'workspaceBackup',
      prepare: async () => {
        if (e2eWorkspaceBackupFixture !== 'synthetic' && e2eWorkspaceBackupFixture !== 'activeReplacement') return undefined;
        const { createElectronWorkspaceBackupFixture, createElectronActiveWorkspaceReplacementFixture } =
          await import('../workspaces/createElectronWorkspaceBackupFixture.js');
        return e2eWorkspaceBackupFixture === 'synthetic'
          ? await createElectronWorkspaceBackupFixture({
              lifetime,
              backupPath: join(paths.artifactsRoot, 'workspace-import-source.ekybackup'),
              runRoot,
            })
          : await createElectronActiveWorkspaceReplacementFixture({
              lifetime,
              backupPath: join(paths.artifactsRoot, 'active-workspace-replacement.ekybackup'),
              paths,
              runRoot,
              scenarioId,
            });
      },
      report: async (preparation, error) => {
        await reportStartupProcessOutput(testInfo, 'backend-startup', () =>
          error instanceof E2eBackendStartupFailure ? error.readPrivateOutput() : undefined);
        await reportElectronLifecycleEvidence(testInfo, {
          launch: [],
          observationsTruncated: false,
          cleanup: { api: 'notStarted', runtime: 'notStarted', port: 'notStarted', runRoot: 'retained' },
          preparation,
        });
      },
    });
    let backendPort = await reserveLoopbackPort();
    let runtime = createElectronE2eRuntime({
      startupMode: e2eElectronStartupMode,
      backendPort,
      backendStartupFault: e2eBackendStartupFault,
      dialogMode: e2eDialogMode,
      nativeOpenDialogMode: e2eNativeOpenDialogMode,
      nativeOpenDialogPurpose: e2eNativeOpenDialogPurpose,
      paths,
      scenarioId,
      ...(workspaceBackupFixture === undefined
        ? {}
        : { workspaceBackupPath: workspaceBackupFixture.backupPath }),
    });
    if (
      e2eWorkspaceBackupFixture === 'activeReplacement' &&
      workspaceBackupFixture !== undefined
    ) {
      seedLegacyWorkspaceForActiveReplacement({
        fixture: workspaceBackupFixture,
        sourceDocumentsRoot: paths.documentsRoot,
        userDataPath: runtime.userDataPath,
      });
    }
    const legacyInvoiceProfile = await prepareElectronFixture({
      stage: 'legacyInvoiceProfile',
      prepare: async () => {
        if (e2eLegacyInvoiceProfile !== 'sent') return undefined;
        const { createLegacyInvoiceProfile } = await import('../data/createLegacyInvoiceProfile.js');
        return createLegacyInvoiceProfile({ runRoot, userDataPath: runtime.userDataPath });
      },
      report: async (preparation) => {
        await reportElectronLifecycleEvidence(testInfo, {
          launch: [], observationsTruncated: false,
          cleanup: { api: 'notStarted', runtime: 'notStarted', port: 'notStarted', runRoot: 'retained' },
          preparation,
        });
      },
    });
    const workReportRecipient = e2eWorkReportProfile === 'none' ? undefined
      : await prepareElectronFixture({
        stage: 'workReportProfile',
        prepare: async () => {
          const { createWorkReportWorkspaceA } = await import('../data/createWorkReportProfile.js');
          return createWorkReportWorkspaceA({
            backendConfigPath: paths.runtimeConfigPath,
            runRoot,
            userDataPath: runtime.userDataPath,
            startEmpty: jointDemo || fetchScenario,
          });
        },
        async report(preparation) {
          await reportElectronLifecycleEvidence(testInfo, {
            launch: [],
            observationsTruncated: false,
            cleanup: { api: 'notStarted', runtime: 'notStarted', port: 'notStarted', runRoot: 'retained' },
            preparation,
          });
        },
      });
    let api: APIRequestContext | undefined;
    let electronApp: ElectronApplication | undefined;
    let windowsBridge: OwnedWindowsElectronBridge | undefined;
    let ownership: Readonly<ElectronBridgeCleanupEvidence> | undefined;
    let absentRuntimeInstanceId: string | undefined;
    let applicationClosed = false;
    let connectionPending = false;
    let runtimeCleanupUnverified = false;
    let publicCloseFailure: Parameters<typeof reportElectronLifecycleEvidence>[1]['publicCloseFailure'];
    let privateCloseFailure: ElectronPrivateCloseFailure | undefined;
    let portReleaseUnverified = false;
    let selectorBackendPort: number | undefined;
    let selectorBackendPortUnobserved = false;
    let failure: { error: unknown } | undefined;
    const launchObservations: ElectronLaunchObservation[] = [];
    let observationsTruncated = false;
    let startupGeneration = 0;
    const launchFailureCapture = createElectronLaunchFailureCapture();
    let initialStartupTiming: ElectronFixtureLaunchTiming | undefined;
    let firstFailedStartupTiming: ElectronFixtureLaunchTiming | undefined;
    let currentOutput: ElectronOutputGeneration = { bridge: undefined, generation: 0 };
    let firstFailedLaunch: typeof currentOutput | undefined;
    let firstStartProof: FirstStartProofCapture = { status: 'notRequested' };
    let phaseObservation: ReturnType<typeof selectWorkspaceDeletionPhaseObservation> | undefined;

    async function launchCurrentRuntime() {
      if (windowsBridge !== undefined || runtimeCleanupUnverified || portReleaseUnverified) {
        throw new Error('E2E_ELECTRON_RUNTIME_CLEANUP_UNVERIFIED');
      }
      assertElectronRuntimeLaunchPrerequisites(runtime, runRoot);
      const currentStartupGeneration = ++startupGeneration;
      const timing: ElectronFixtureLaunchTiming = { startupGeneration: currentStartupGeneration, firstWindow: null };
      initialStartupTiming ??= timing;
      currentOutput = { bridge: undefined, generation: currentStartupGeneration };
      connectionPending = true;
      electronApp = undefined;
      applicationClosed = false;
      ownership = undefined;
      absentRuntimeInstanceId = undefined;
      selectorBackendPortUnobserved = usesSelectorTestBackend(scenarioId);
      const launched = await launchElectronRuntime({
        async launch() {
          // Retain cleanup ownership before awaiting Playwright admission.
          windowsBridge = startOwnedWindowsElectronBridge({
            repositoryRoot: resolve(import.meta.dirname, '../../../..'),
            runRoot,
            runtimeRoot: runtime.runtimeRoot,
            runtimeConfigPath: runtime.configPath,
            environment: createElectronEnvironment({
              configPath: runtime.configPath,
              profile: runtime.profile,
              runRoot: runtime.runtimeRoot,
            }),
            lifetime,
            startupDeadline: performance.now() + ELECTRON_E2E_PROCESS_CONNECT_TIMEOUT_MILLISECONDS,
            redactedValues: [runtime.sessionSecret],
          });
          currentOutput.bridge = windowsBridge;
          return windowsBridge.application;
        },
        readWorkloadState: () => windowsBridge?.readObservedWorkloadState() ?? 'unavailable',
        connected(application, child) {
          electronApp = application;
          connectionPending = false;
          application.on('close', () => { applicationClosed = true; });
          child.stdout?.resume();
          child.stderr?.resume();
        },
        observe(observation) {
          if (observation.status === 'failed') {
            firstFailedLaunch ??= { ...currentOutput };
            firstFailedStartupTiming ??= timing;
          }
          const application = electronApp;
          const readStartup = () => application === undefined
            ? Promise.resolve(undefined)
            : readElectronStartupObservation(application);
          launchFailureCapture.observe(observation, {
            runRoot,
            startupGeneration: currentStartupGeneration,
            artifactsRoot: paths.artifactsRoot,
            userDataPath: runtime.userDataPath,
            runtimeInstanceId: runtime.runtimeInstanceId,
          }, readStartup, readObservedElectronLaunchExitCode(windowsBridge));
          if (timing === initialStartupTiming && observation.phase === 'domContentLoaded' &&
              observation.status === 'completed') {
            timing.finishStartup = captureElectronStartupObservation(readStartup);
          }
          if (launchObservations.length < MAX_ELECTRON_LAUNCH_OBSERVATIONS) {
            launchObservations.push(observation);
          } else {
            observationsTruncated = true;
          }
        },
        observeFirstWindowTiming(value) { timing.firstWindow = value; },
      });
      if (selectorBackendPortUnobserved) {
        selectorBackendPort = await readSelectorTestBackendPort(launched.electronApp);
        selectorBackendPortUnobserved = false;
      }
      return launched;
    }

    async function closeCurrentRuntime(alreadyClosed = false): Promise<void> {
      const closingRuntimeInstanceId = runtime.runtimeInstanceId;
      const closingApplication = electronApp;
      phaseObservation?.beginClose(closingApplication, closingRuntimeInstanceId);
      try {
        if (windowsBridge !== undefined) {
          try {
            await closeOwnedWindowsElectronRuntime({
              ...(electronApp === undefined ? {} : { application: electronApp }),
              alreadyClosed: alreadyClosed || applicationClosed,
              owner: windowsBridge,
              lifetime,
              observePublicCloseFailure(reason, error) {
                publicCloseFailure ??= Object.freeze({ startupGeneration, reason });
                privateCloseFailure ??= captureElectronPrivateCloseFailure({
                  runtimeInstanceId: runtime.runtimeInstanceId, startupGeneration, reason, error,
                  workload: windowsBridge!.readObservedWorkloadState(),
                  bridge: windowsBridge!.readCleanupEvidence().bridge, applicationClosed,
                  secrets: [runtime.sessionSecret],
                });
              },
            });
          } finally {
            ownership = windowsBridge.readCleanupEvidence();
            absentRuntimeInstanceId = ownership.owner.status === 'processTreeAbsent'
              ? closingRuntimeInstanceId : undefined;
          }
          windowsBridge = undefined;
          electronApp = undefined;
          connectionPending = false;
        } else if (electronApp !== undefined) {
          throw new Error('E2E_ELECTRON_RUNTIME_CLEANUP_UNVERIFIED');
        }
        if (connectionPending || runtimeCleanupUnverified) {
          throw new Error('E2E_ELECTRON_RUNTIME_CLEANUP_UNVERIFIED');
        }
      } catch {
        runtimeCleanupUnverified = true;
        throw new Error('E2E_ELECTRON_RUNTIME_CLEANUP_UNVERIFIED');
      } finally {
        phaseObservation?.finishClose(closingApplication, closingRuntimeInstanceId);
      }
    }

    async function releaseCurrentPort(): Promise<void> {
      try {
        await waitForLoopbackPortRelease(backendPort);
        if (selectorBackendPort !== undefined && selectorBackendPort !== backendPort) {
          await waitForLoopbackPortRelease(selectorBackendPort);
        }
        if (portReleaseUnverified || selectorBackendPortUnobserved) {
          throw new Error('E2E_ELECTRON_PORT_RELEASE_UNVERIFIED');
        }
        selectorBackendPort = undefined;
      } catch {
        portReleaseUnverified = true;
        throw new Error('E2E_ELECTRON_PORT_RELEASE_UNVERIFIED');
      }
    }

    try {
      let jointWorkReportOriginals: IsolatedElectronHarness['jointWorkReportOriginals'];
      if (jointInput !== undefined && workReportRecipient !== undefined) {
        const { receiveWorkReportJointDemo } = await import('../data/receiveWorkReportJointDemo.js');
        jointWorkReportOriginals = await receiveWorkReportJointDemo({
          ...jointInput, recipient: workReportRecipient, runRoot,
          signal: AbortSignal.timeout(lifetime.readRemainingWorkMilliseconds()),
        });
      }
      if (e2eSelectorProfile !== 'none') {
        await prepareElectronSelectorProfile(
          { runRoot, userDataPath: runtime.userDataPath, state: e2eSelectorProfile },
          createElectronEnvironment({ configPath: runtime.configPath, profile: runtime.profile, runRoot: runtime.runtimeRoot }),
        );
      }
      const launched = await launchCurrentRuntime();
      api = await createElectronApi(selectorBackendPort ?? backendPort, runtime.sessionSecret);

      async function prepareNextRuntime(): Promise<void> {
        backendPort = await reserveLoopbackPort();
        runtime = createElectronE2eRuntime({
          ...(fetchScenario ? { afterRuntimeShutdown: true } : {}),
          startupMode: e2eElectronStartupMode,
          backendPort,
          backendStartupFault: e2eBackendStartupFault,
          dialogMode: e2eDialogMode,
          nativeOpenDialogMode: e2eNativeOpenDialogMode,
          nativeOpenDialogPurpose: e2eNativeOpenDialogPurpose,
          paths,
          scenarioId,
          ...(workspaceBackupFixture === undefined
            ? {}
            : { workspaceBackupPath: workspaceBackupFixture.backupPath }),
        });
        ownership = undefined;
        absentRuntimeInstanceId = undefined;
      }

      async function launchNextRuntime(): Promise<void> {
        await prepareNextRuntime();
        const restarted = await launchCurrentRuntime();
        api = await createElectronApi(selectorBackendPort ?? backendPort, runtime.sessionSecret);
        harness.api = api;
        harness.electronApp = restarted.electronApp;
        harness.page = restarted.page;
        harness.runtime = runtime;
      }

      const harness: IsolatedElectronHarness = {
        api,
        electronApp: launched.electronApp,
        selectWorkspaceDeletionObservationRuntime() {
          if (scenarioId !== 'DESK-DELETE-RECOVERY-001' || phaseObservation !== undefined || electronApp === undefined) {
            throw new Error('E2E_WORKSPACE_DELETION_OBSERVATION_INVALID');
          }
          phaseObservation = selectWorkspaceDeletionPhaseObservation({ application: electronApp,
            runtimeInstanceId: runtime.runtimeInstanceId, scenarioId, testInfo });
        },
        async launchSecondInstance() {
          if (runtimeCleanupUnverified) throw new Error('E2E_ELECTRON_RUNTIME_CLEANUP_UNVERIFIED');
          try {
            await runOwnedWindowsElectron({ runtime, runRoot, lifetime, timeoutMilliseconds: 15_000, expectedExitCode: 0 });
          } catch (error) {
            if (error instanceof DirectElectronRunFailure && error.processTree !== 'stopped') {
              runtimeCleanupUnverified = true;
            }
            throw error;
          }
        },
        page: launched.page,
        paths,
        async performRelaunchingOperation(operation, options) {
          const previousRuntimeInstanceId = runtime.runtimeInstanceId;
          const previousSessionSecret = runtime.sessionSecret;
          const previousRelaunchCount = countWorkspaceRelaunchRequests(
            runtime.observationsPath,
          );
          const previousApplication = harness.electronApp;
          const previousPage = harness.page;
          const closeWaiter = createElectronApplicationCloseWaiter(
            previousApplication,
          );

          try {
            await operation();
          } catch (error) {
            if (!previousPage.isClosed()) {
              closeWaiter.cancel();
              throw error;
            }
          }
          const closeResult = await closeWaiter.promise;
          if (closeResult === 'timedOut') {
            throw new Error('Electron workspace relaunch did not close.');
          }
          await harness.api.dispose();
          await closeCurrentRuntime(true);
          await releaseCurrentPort();
          if (
            countWorkspaceRelaunchRequests(runtime.observationsPath) !==
            previousRelaunchCount + 1
          ) {
            throw new Error(
              'Workspace operation did not request exactly one relaunch.',
            );
          }

          if (options?.expectSelectorRecovery === true) {
            await prepareNextRuntime();
            currentOutput = { bridge: undefined, generation: ++startupGeneration };
            try {
              await runElectronSelectorRecoveryStartup({
                runtime, runRoot, lifetime, scenarioId,
                readRelaunchCount: () => countWorkspaceRelaunchRequests(runtime.observationsPath),
                captureOutput(output) { currentOutput.bridge = output; },
              });
              absentRuntimeInstanceId = runtime.runtimeInstanceId;
            } catch (error) {
              if (error instanceof DirectElectronRunFailure && error.processTree === 'stopped') {
                absentRuntimeInstanceId = runtime.runtimeInstanceId;
              }
              firstFailedLaunch ??= { ...currentOutput };
              if (!(error instanceof DirectElectronRunFailure) || error.processTree !== 'stopped') {
                runtimeCleanupUnverified = true;
              }
              throw error;
            }
            await releaseCurrentPort();
          }
          await launchNextRuntime();
          return { previousRuntimeInstanceId, previousSessionSecret };
        },
        async restart(options) {
          const previousRuntimeInstanceId = runtime.runtimeInstanceId;
          const previousSessionSecret = runtime.sessionSecret;

          await harness.api.dispose();
          await closeCurrentRuntime();
          await releaseCurrentPort();
          options?.afterStop?.();
          await launchNextRuntime();

          return { previousRuntimeInstanceId, previousSessionSecret };
        },
        runRoot,
        runtime,
        ...(legacyInvoiceProfile === undefined ? {} : { legacyInvoiceProfile }),
        ...(jointWorkReportOriginals === undefined ? {} : { jointWorkReportOriginals }),
        ...(workspaceBackupFixture === undefined
          ? {}
          : { workspaceBackupFixture }),
      };

      await use(harness);
    } catch (error) {
      failure = { error };
    } finally {
      if ((isWorkspaceDeletionProofScenario(scenarioId) || isWorkspaceDeletionExecutionProofScenario(scenarioId)) &&
          shouldCaptureWorkspaceDeletionFailure(testInfo.status, testInfo.expectedStatus,
            failure !== undefined || testInfo.errors.length > 0)) {
        await captureWorkspaceDeletionFailure({ application: electronApp,
          runtimeInstanceId: runtime.runtimeInstanceId, testInfo });
      }
      let launchFailureEvidence: ReturnType<typeof launchFailureCapture.finish> | undefined;
      await finishIsolatedElectronTest({
        failure,
        testAlreadyFailed: testInfo.errors.length > 0,
        captureFailureBeforeCleanup() {
          launchFailureCapture.captureBackendFailure({
            runRoot,
            userDataPath: runtime.userDataPath,
            runtimeInstanceId: runtime.runtimeInstanceId,
          });
        },
        disposeApi: async () => {
          await api?.dispose();
        },
        closeRuntime: closeCurrentRuntime,
        releasePort: releaseCurrentPort,
        captureEvidence() {
          launchFailureEvidence = launchFailureCapture.finish();
          recordElectronFixtureStartupTiming(testInfo, initialStartupTiming, firstFailedStartupTiming, launchFailureEvidence);
          if (scenarioId === 'DESK-WORKSPACE-FIRST-START-001' || scenarioId === 'DESK-FIRST-START-LOAD-ORDER-001') {
            firstStartProof = captureFirstStartProof(runtime.userDataPath, runtime.runtimeInstanceId);
          }
        },
        reportEvidenceFailure: (kind) => recordElectronEvidenceFailure(testInfo, kind),
        removeRoot: () => removeE2eRunRoot(runRoot),
        async report(cleanup) {
          const failed = failure !== undefined || testInfo.errors.length > 0 || cleanup.runRoot !== 'removed';
          await phaseObservation?.reportFailure(shouldCaptureWorkspaceDeletionFailure(testInfo.status, testInfo.expectedStatus, failed));
          if (shouldCaptureWorkspaceDeletionFailure(testInfo.status, testInfo.expectedStatus, failed)) {
            await reportElectronStartupException({ runRoot, artifactsRoot: paths.artifactsRoot,
              runtimeInstanceId: runtime.runtimeInstanceId, testInfo, secrets: [runtime.sessionSecret],
              absentRuntimeInstanceId });
            if (privateCloseFailure !== undefined) {
              await reportElectronCloseFailure({ failure: privateCloseFailure, testInfo, secrets: [runtime.sessionSecret] });
            }
          }
          await reportElectronFixtureCompletion(testInfo, {
            failed,
            currentOutput, firstFailedLaunch,
            evidence: {
              launch: launchObservations, observationsTruncated, cleanup,
              ...(ownership === undefined ? {} : { ownership }),
              ...(publicCloseFailure === undefined ? {} : { publicCloseFailure }),
              ...launchFailureEvidence,
              ...(firstStartProof.status === 'notRequested' ? {} : { firstStartProof }),
            },
          });
        },
      });
    }
  },
});

export async function reportElectronFixtureCompletion(testInfo: TestInfo, input: {
  failed: boolean;
  currentOutput: Readonly<ElectronOutputGeneration>;
  firstFailedLaunch: Readonly<ElectronOutputGeneration> | undefined;
  evidence: Parameters<typeof reportElectronLifecycleEvidence>[1];
}): Promise<void> {
  let reportingFailed = false;
  try {
    if (input.failed || input.evidence.firstStartProof !== undefined) {
      await reportElectronLifecycleEvidence(testInfo, input.evidence);
    }
  } catch (error) {
    reportingFailed = true;
    throw error;
  } finally {
    if (input.failed || reportingFailed || input.firstFailedLaunch !== undefined) {
      const generations = input.firstFailedLaunch !== undefined && input.firstFailedLaunch.generation !== input.currentOutput.generation
        ? [input.firstFailedLaunch, input.currentOutput] : [input.currentOutput];
      await reportFixtureProcessOutput(testInfo, 'electron', generations.map(({ bridge, generation }) => ({
        name: 'nativeOwner', role: generation === input.currentOutput.generation ? 'current' : 'firstLaunchFailure', generation,
        read: () => bridge === undefined ? undefined : { stdout: bridge.readStdout(), stderr: bridge.readStderr() },
      })));
    }
  }
}

function seedLegacyWorkspaceForActiveReplacement(input: {
  readonly fixture: Readonly<ElectronWorkspaceBackupFixture>;
  readonly sourceDocumentsRoot: string;
  readonly userDataPath: string;
}): void {
  const legacyRuntimeRoot = join(input.userDataPath, 'runtime');
  if (existsSync(legacyRuntimeRoot)) {
    throw new Error('Electron E2E legacy workspace source already exists.');
  }
  const dataRoot = join(legacyRuntimeRoot, 'data');
  const storageRoot = join(legacyRuntimeRoot, 'storage');
  const documentsRoot = join(storageRoot, 'invoices');
  mkdirSync(dataRoot, { mode: 0o700, recursive: true });
  mkdirSync(storageRoot, { mode: 0o700, recursive: true });
  copyFileSync(
    input.fixture.sourceDatabaseFilePath,
    join(dataRoot, 'eky.sqlite'),
  );
  cpSync(input.sourceDocumentsRoot, documentsRoot, { recursive: true });
}

export async function prepareElectronFixture<T>(input: {
  stage: ElectronPreparationFailureEvidence['stage'];
  prepare(): Promise<T>;
  report(evidence: ElectronPreparationFailureEvidence, error: unknown): Promise<void>;
}): Promise<T> {
  try {
    return await input.prepare();
  } catch (error) {
    try {
      await input.report({
        stage: input.stage,
        backend: error instanceof E2eBackendStartupFailure ? error.evidence : null,
      }, error);
    } catch {
      // Reporting cannot replace the original preparation failure.
    }
    throw error;
  }
}

export async function finishIsolatedElectronTest(input: {
  failure: { error: unknown } | undefined;
  testAlreadyFailed: boolean;
  captureFailureBeforeCleanup?(): void;
  disposeApi(): Promise<void>;
  closeRuntime(): Promise<void>;
  releasePort(): Promise<void>;
  captureEvidence?(): void;
  removeRoot(): Promise<void>;
  report(result: Readonly<ElectronCleanupResult>): Promise<void>;
  reportEvidenceFailure?(kind: 'captureFailed' | 'reportFailed'): void;
}): Promise<void> {
  const result: ElectronCleanupResult = {
    api: 'completed',
    runtime: 'completed',
    port: 'released',
    runRoot: 'retained',
  };
  const reportEvidenceFailure = (kind: 'captureFailed' | 'reportFailed'): void => {
    try { input.reportEvidenceFailure?.(kind); } catch {
      // Secondary metadata cannot replace the original failure.
    }
  };
  let captureFailed = false;
  if (input.failure !== undefined || input.testAlreadyFailed) {
    try { input.captureFailureBeforeCleanup?.(); } catch {
      captureFailed = true;
      reportEvidenceFailure('captureFailed');
    }
  }
  try {
    await input.disposeApi();
  } catch {
    result.api = 'failed';
  }
  try {
    await input.closeRuntime();
  } catch {
    result.runtime = 'unverified';
  }
  try {
    await input.releasePort();
  } catch {
    result.port = 'unverified';
  }
  const cleanupVerified =
    result.api === 'completed' &&
    result.runtime === 'completed' &&
    result.port === 'released';
  try { input.captureEvidence?.(); } catch {
    captureFailed = true;
    reportEvidenceFailure('captureFailed');
  }
  // Preserve failed-attempt sources independently of report delivery. A report-only
  // error after successful deletion cannot restore that otherwise successful root.
  if (
    cleanupVerified && input.failure === undefined &&
    !input.testAlreadyFailed && !captureFailed
  ) {
    try {
      await input.removeRoot();
      result.runRoot = 'removed';
    } catch {
      result.runRoot = 'removalFailed';
    }
  }
  let reportFailed = false;
  try {
    await input.report(Object.freeze(result));
  } catch {
    reportFailed = true;
    reportEvidenceFailure('reportFailed');
  }
  // Playwright records body failures before fixture teardown. Never replace
  // that failure, or a setup exception, with a secondary cleanup exception.
  if (input.failure !== undefined) throw input.failure.error;
  if (input.testAlreadyFailed) return;
  if (!cleanupVerified || result.runRoot === 'removalFailed') {
    throw new Error(
      `E2E_ELECTRON_CLEANUP_FAILED runtime=${result.runtime} port=${result.port} root=${result.runRoot}`,
    );
  }
  if (captureFailed || reportFailed) {
    throw new Error('E2E_ELECTRON_EVIDENCE_FAILED');
  }
}

function createElectronApi(
  backendPort: number,
  sessionSecret: string,
): Promise<APIRequestContext> {
  return requestFactory.newContext({
    baseURL: `http://127.0.0.1:${String(backendPort)}`,
    extraHTTPHeaders: {
      Accept: 'application/json',
      'x-eky-local-session': sessionSecret,
    },
  });
}

function createElectronApplicationCloseWaiter(
  electronApp: ElectronApplication,
): {
  cancel(): void;
  promise: Promise<'cancelled' | 'closed' | 'timedOut'>;
} {
  let settled = false;
  let closeListener: (() => void) | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let resolveWaiter:
    | ((result: 'cancelled' | 'closed' | 'timedOut') => void)
    | undefined;
  const promise = new Promise<'cancelled' | 'closed' | 'timedOut'>((resolve) => {
    resolveWaiter = resolve;
    timeout = setTimeout(() => {
      settled = true;
      resolve('timedOut');
    }, 30_000);
    closeListener = () => {
      settled = true;
      clearTimeout(timeout);
      resolve('closed');
    };
    electronApp.once('close', closeListener);
  });
  return {
    cancel() {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (closeListener !== undefined) {
        electronApp.off('close', closeListener);
      }
      resolveWaiter?.('cancelled');
    },
    promise,
  };
}

function countWorkspaceRelaunchRequests(observationsPath: string): number {
  if (!existsSync(observationsPath)) return 0;
  let count = 0;
  for (const line of readFileSync(observationsPath, 'utf8').split(/\r?\n/u)) {
    if (line === '') continue;
    try {
      const parsed = JSON.parse(line) as unknown;
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        (parsed as Record<string, unknown>).operation ===
          'workspaceRelaunchRequested'
      ) {
        count += 1;
      }
    } catch {
      throw new Error('Electron E2E observations are invalid.');
    }
  }
  return count;
}

function assertElectronRuntimeLaunchPrerequisites(
  runtime: ElectronE2eRuntime,
  runRoot: string,
): void {
  assertElectronLaunchPrerequisites({
    applicationPath: resolveElectronE2eApplicationPath(),
    configPath: runtime.configPath,
    cwd: runRoot,
    executablePath: resolveElectronE2eExecutable(),
    profileDirectories: listElectronE2eProfileDirectories(runtime.profile),
    runRoot,
  });
}

export { expect } from '@playwright/test';
