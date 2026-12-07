import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { reportElectronE2eBackendFailure } from './electronE2eBackendFailure.js';

import { CompanyEmailSecretBrokerClient } from '../src/secrets/secretBrokerClient.js';
import { SecretBrokerError } from '../src/secrets/secretBrokerErrors.js';
import { createUtilitySecretBrokerTransport } from '../src/secrets/electronSecretBrokerTransport.js';
import { InvoicePdfArchiveBrokerClient } from '../src/invoicePdfArchive/invoicePdfArchiveBrokerClient.js';
import { createInvoicePdfArchiveBrokerTransport } from '../src/invoicePdfArchive/electronInvoicePdfArchiveBrokerTransport.js';
import { startProfileSnapshotBrokerBackend } from '../src/profileBackup/profileSnapshotBrokerBackend.js';
import { createProfileSnapshotBrokerTransport } from '../src/profileBackup/electronProfileSnapshotBrokerTransport.js';
import {
  desktopBackendReadinessTimeoutMilliseconds,
  parseDesktopBackendCommand,
  type DesktopBackendPrepareMessage,
  type DesktopBackendStartMessage,
} from '../src/runtime/backendMessages.js';
import { acquireWorkspaceProcessReservation, type WorkspaceProcessReservation } from '../src/runtime/workspaceProcessReservation.js';
import {
  electronE2eModuleImportReturnedStage,
  reportElectronE2eBackendProgress,
  reportElectronE2eMigrationProgress,
  type ElectronE2eBackendFailureStage,
  type ElectronE2eBackendLogStage,
  type ElectronE2eBackendObservationStage,
  type ElectronE2eMigrationPhase,
} from './electronE2eBackendStatus.js';

interface E2eBackendServer {
  close(): Promise<void>;
  port: number;
}

interface StartE2eBackend {
  (
    configPath: string,
    options: {
      companyEmailSecretReader: Pick<CompanyEmailSecretBrokerClient, 'getSecret'>;
      companyEmailSecretStore: Pick<CompanyEmailSecretBrokerClient, 'hasSecret' | 'setSecret' | 'removeSecret'>;
      sealCompanyEmailSecretAdmission(): void;
      deliveredInvoiceArchiveTaskSink: InvoicePdfArchiveBrokerClient;
      observeStartupLog?: (stage: ElectronE2eBackendLogStage) => void;
      observeMigrationStartup?: (stage: string, phase: ElectronE2eMigrationPhase, ordinal?: number) => void;
      profileSnapshotStagingRoot: string;
      runtimePaths: {
        databaseFilePath: string;
        documentsRoot: string;
        logsRoot: string;
      };
      runtimeSessionSecret: string;
      runtimeInstanceId: string;
    },
  ): Promise<{
    profileSnapshotRuntime?: {
      maintenance: Parameters<
        typeof startProfileSnapshotBrokerBackend
      >[0]['maintenance'];
      service: Parameters<
        typeof startProfileSnapshotBrokerBackend
      >[0]['snapshot'];
    };
    server: E2eBackendServer;
  }>;
}

const parentPort = process.parentPort;
const reportStartupStage = (stage: ElectronE2eBackendObservationStage): void =>
  reportElectronE2eBackendProgress(stage, (progress) => parentPort.postMessage(progress));
let server: E2eBackendServer | undefined;
let secretBrokerClient: CompanyEmailSecretBrokerClient | undefined;
let invoicePdfArchiveBrokerClient: InvoicePdfArchiveBrokerClient | undefined;
let profileSnapshotBrokerHandle: { close(): void } | undefined;
let startAttempted = false;
let writingImportStarted = false;
let prepared: DesktopBackendPrepareMessage['reservation'] | undefined;
let reservation: WorkspaceProcessReservation | undefined;
let reservationReady = false;
let startupTask: Promise<void> | undefined;
let shutdownTask: Promise<void> | undefined;
let failed = false;
const cancellation = new AbortController();
const readinessTimer = setTimeout(() => {
  reportBoundaryFailure();
}, desktopBackendReadinessTimeoutMilliseconds);

function assertCurrent(): void {
  if (cancellation.signal.aborted || reservation === undefined || reservation.invalidated.aborted) {
    throw new Error('ELECTRON_E2E_BACKEND_BOUNDARY_INVALID');
  }
}

function reportBoundaryFailure(): void {
  if (failed) return;
  failed = true;
  reportElectronE2eBackendFailure({
    error: new Error('ELECTRON_E2E_BACKEND_BOUNDARY_INVALID'), stage: 'boundaryValidation',
    brokers: {}, send: status => parentPort.postMessage(status),
  });
  void shutdown();
}

parentPort.on('message', (event) => {
  const command = parseCommand(event.data);
  if (command?.type === 'shutdown') {
    void shutdown();
    return;
  }
  if (command?.type === 'prepare') {
    if (prepared !== undefined || startAttempted || cancellation.signal.aborted || process.env.EKY_E2E !== '1') {
      reportBoundaryFailure();
      return;
    }
    prepared = command.reservation;
    startupTask = (async () => {
      reservation = await acquireWorkspaceProcessReservation({
        userDataRoot: command.reservation.userDataRoot, expectedIdentity: command.reservation.identity,
        signal: cancellation.signal,
      });
      assertCurrent();
      reservation.invalidated.addEventListener('abort', reportBoundaryFailure, { once: true });
      await reservation.assertOwned();
      assertCurrent();
      reservationReady = true;
      parentPort.postMessage({ type: 'reservationReady', reservation: command.reservation });
    })().catch(() => {
      if (!cancellation.signal.aborted) reportBoundaryFailure();
    });
    return;
  }
  if (command?.type !== 'start' || startAttempted || !reservationReady ||
      command.generationId !== prepared?.generationId || cancellation.signal.aborted) {
    reportBoundaryFailure();
    return;
  }
  startAttempted = true;

  startupTask = (async () => {
    let startupStage: ElectronE2eBackendFailureStage = 'boundaryValidation';
    try {
      reportStartupStage(startupStage);
      if (process.env.EKY_E2E !== '1' || event.ports.length !== 3) {
        throw new Error('ELECTRON_E2E_BACKEND_BOUNDARY_INVALID');
      }
      assertCurrent();
      await reservation!.assertOwned();
      assertCurrent();
      const brokerPort = event.ports[0];
      const archiveBrokerPort = event.ports[1];
      const profileSnapshotBrokerPort = event.ports[2];
      if (
        brokerPort === undefined ||
        archiveBrokerPort === undefined ||
        profileSnapshotBrokerPort === undefined
      ) {
        throw new Error('ELECTRON_E2E_SECRET_BROKER_MISSING');
      }
      startupStage = 'brokerClientCreation';
      reportStartupStage(startupStage);
      secretBrokerClient = new CompanyEmailSecretBrokerClient(
        createUtilitySecretBrokerTransport(brokerPort),
        { generationId: command.config.secretBrokerGenerationId },
      );
      invoicePdfArchiveBrokerClient = new InvoicePdfArchiveBrokerClient(
        createInvoicePdfArchiveBrokerTransport(archiveBrokerPort),
      );
      const repositoryRoot = resolve(import.meta.dirname, '../../../..');
      const modulePath = resolve(
        repositoryRoot,
        'apps/desktop/e2e-backend-stage/e2e-dist/e2e/startE2eBackend.js',
      );
      startupStage = 'moduleImport';
      reportStartupStage(startupStage);
      writingImportStarted = true;
      const module = (await import(pathToFileURL(modulePath).href)) as {
        startE2eBackend?: StartE2eBackend;
        CompanyEmailSecretStoreError?: new (effect: 'noEffect' | 'unknown') => Error;
      };
      reportStartupStage(electronE2eModuleImportReturnedStage);
      if (typeof module.startE2eBackend !== 'function' ||
          typeof module.CompanyEmailSecretStoreError !== 'function') {
        throw new Error('ELECTRON_E2E_BACKEND_MODULE_INVALID');
      }
      const SecretStoreError = module.CompanyEmailSecretStoreError;
      const useSecretBroker = async <Result>(operation: () => Promise<Result>): Promise<Result> => {
        try { return await operation(); }
        catch (error) {
          throw new SecretStoreError(error instanceof SecretBrokerError ? error.effect : 'unknown');
        }
      };
      assertCurrent();
      await reservation!.assertOwned();
      assertCurrent();

      startupStage = 'backendStart';
      reportStartupStage(startupStage);
      const started = await module.startE2eBackend(command.configPath, {
        companyEmailSecretReader: {
          getSecret: companyId => useSecretBroker(() => secretBrokerClient!.getSecret(companyId)),
        },
        sealCompanyEmailSecretAdmission: () => secretBrokerClient!.sealAdmission(),
        companyEmailSecretStore: {
          hasSecret: companyId => useSecretBroker(() => secretBrokerClient!.hasSecret(companyId)),
          setSecret: input => useSecretBroker(() => secretBrokerClient!.setSecret(input)),
          removeSecret: (companyId, operationId) =>
            useSecretBroker(() => secretBrokerClient!.removeSecret(companyId, operationId)),
        },
        deliveredInvoiceArchiveTaskSink: invoicePdfArchiveBrokerClient,
        observeStartupLog: reportStartupStage,
        observeMigrationStartup: (stage, phase, ordinal) => reportElectronE2eMigrationProgress(
          stage, phase, progress => parentPort.postMessage(progress), ordinal,
        ),
        profileSnapshotStagingRoot:
          command.config.profileSnapshotStagingRoot,
        runtimeInstanceId: command.config.runtimeInstanceId,
        runtimePaths: {
          databaseFilePath: command.config.databaseFilePath,
          documentsRoot: command.config.invoiceDocumentStorageRoot,
          logsRoot: command.config.operationalLogsRoot,
        },
        runtimeSessionSecret: command.config.runtimeSessionSecret,
      });
      server = started.server;
      assertCurrent();
      if (started.profileSnapshotRuntime === undefined) {
        throw new Error('ELECTRON_E2E_PROFILE_SNAPSHOT_RUNTIME_MISSING');
      }
      startupStage = 'profileSnapshotBrokerStart';
      reportStartupStage(startupStage);
      profileSnapshotBrokerHandle = startProfileSnapshotBrokerBackend({
        maintenance: started.profileSnapshotRuntime.maintenance,
        snapshot: started.profileSnapshotRuntime.service,
        transport: createProfileSnapshotBrokerTransport(
          profileSnapshotBrokerPort,
        ),
      });
      startupStage = 'readyNotification';
      reportStartupStage(startupStage);
      await reservation!.assertOwned();
      assertCurrent();
      clearTimeout(readinessTimer);
      parentPort.postMessage({ port: server.port, type: 'ready' });
    } catch (error) {
      failed = true;
      reportElectronE2eBackendFailure({
        error,
        stage: startupStage,
        brokers: {
          ...(secretBrokerClient === undefined ? {} : { secretBroker: secretBrokerClient }),
          ...(invoicePdfArchiveBrokerClient === undefined ? {} : { invoicePdfArchiveBroker: invoicePdfArchiveBrokerClient }),
          ...(profileSnapshotBrokerHandle === undefined ? {} : { profileSnapshotBroker: profileSnapshotBrokerHandle }),
        },
        send: (status) => parentPort.postMessage(status),
      });
      void shutdown();
    }
  })();
});

function shutdown(): Promise<void> {
  cancellation.abort();
  clearTimeout(readinessTimer);
  shutdownTask ??= Promise.resolve().then(async () => {
    if (writingImportStarted) await startupTask?.catch(() => { failed = true; });
    try { await server?.close(); } catch { failed = true; }
    try { secretBrokerClient?.assertSettled(); } catch { failed = true; }
    for (const broker of [secretBrokerClient, invoicePdfArchiveBrokerClient, profileSnapshotBrokerHandle]) {
      try { broker?.close(); } catch { failed = true; }
    }
    // Keep exclusion until the utility process actually exits.
    process.exit(failed ? 1 : 0);
  });
  return shutdownTask;
}

type RunnerCommand =
  | DesktopBackendPrepareMessage
  | { type: 'shutdown' }
  | {
      config: DesktopBackendStartMessage['config'];
      configPath: string;
      generationId: string;
      type: 'start';
    };

function parseCommand(value: unknown): RunnerCommand | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const command = value as Record<string, unknown>;
  if (command.type === 'shutdown' || command.type === 'prepare') {
    const parsed = parseDesktopBackendCommand(command);
    return parsed?.type === 'shutdown' || parsed?.type === 'prepare' ? parsed : undefined;
  }
  if (
    command.type === 'start' &&
    Object.keys(command).length === 4 &&
    typeof command.configPath === 'string'
  ) {
    const parsed = parseDesktopBackendCommand({
      config: command.config,
      generationId: command.generationId,
      type: 'start',
    });
    if (parsed?.type !== 'start') {
      return undefined;
    }
    return {
      config: parsed.config,
      configPath: command.configPath,
      generationId: parsed.generationId,
      type: 'start',
    };
  }
  return undefined;
}
