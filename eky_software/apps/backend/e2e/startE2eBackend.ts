import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { startServer, type StartedServer } from '../src/http/server.js';
export { CompanyEmailSecretStoreError } from '../src/modules/companySettings/ports/companyEmailSecretStoreError.js';
import { resolveOperationalRuntimeIdentity } from '../src/observability/operationalRuntimeIdentity.js';
import {
  applyE2eBackendRuntimePathOverrides,
  readE2eBackendConfig,
  type E2eBackendConfig,
  type E2eBackendRuntimePathOverrides,
} from './e2eBackendConfig.js';
import { E2eCompanyEmailSecretStore } from './e2eCompanyEmailSecretStore.js';
import { E2eFakeSmtpProvider } from './e2eFakeSmtpProvider.js';
import { createE2eInvoiceDocumentStorage } from './e2eInvoiceDocumentStorage.js';
import { createE2eOperationalLogger } from './e2eOperationalLogger.js';
import {
  observeE2eStartupLogs,
  type E2eStartupLogObserver,
} from './e2eStartupLogObserver.js';
import { readE2eWorkReportRecipient } from './e2eWorkReportRecipient.js';
import { installE2eDatabaseFault } from './installE2eDatabaseFault.js';
import { ProfileMaintenanceState } from '../src/runtime/profileMaintenance/profileMaintenanceState.js';
import type { MigrationStartupObserver } from '../src/database/migration/migrationStartupObservation.js';
import type { ProfileSnapshotRuntimeService } from '../src/runtime/profileSnapshot/profileSnapshotTypes.js';

interface E2eBackendSecretReader {
  getSecret(companyId: string): Promise<string | null>;
}

interface E2eBackendSecretStore {
  hasSecret(companyId: string): Promise<boolean>;
  removeSecret(companyId: string, operationId?: string): Promise<void>;
  setSecret(input: { companyId: string; operationId?: string; secret: string }): Promise<void>;
}

interface E2eDeliveredInvoiceArchiveTaskSink {
  queueDeliveredInvoiceArchiveTask(input: {
    createdAt: string;
    deliveryEventId: string;
    documentId: string;
    expectedPdfSha256: string;
    expectedPdfSize: number;
    invoiceId: string;
    invoiceKind: 'credit' | 'standard';
    invoiceNumber: string;
  }): Promise<void>;
}

export interface StartE2eBackendOptions {
  companyEmailSecretReader?: E2eBackendSecretReader;
  companyEmailSecretStore?: E2eBackendSecretStore;
  sealCompanyEmailSecretAdmission?: () => void;
  deliveredInvoiceArchiveTaskSink?: E2eDeliveredInvoiceArchiveTaskSink;
  observeStartupLog?: E2eStartupLogObserver;
  observeMigrationStartup?: MigrationStartupObserver;
  profileSnapshotStagingRoot?: string;
  runtimePaths?: E2eBackendRuntimePathOverrides;
  runtimeSessionSecret?: string;
  runtimeInstanceId?: string;
}

export interface E2eProfileSnapshotRuntime {
  maintenance: ProfileMaintenanceState;
  service: ProfileSnapshotRuntimeService;
}

export async function startE2eBackend(
  configPath: string,
  options: StartE2eBackendOptions = {},
): Promise<{
  config: E2eBackendConfig;
  profileSnapshotRuntime?: E2eProfileSnapshotRuntime;
  server: StartedServer;
}> {
  const sourceConfig = readE2eBackendConfig(configPath);
  if (
    options.runtimeSessionSecret !== undefined &&
    options.runtimeSessionSecret !== sourceConfig.backend.sessionSecret
  ) {
    throw new Error('E2E backend runtime session does not match.');
  }
  const config =
    options.runtimePaths === undefined
      ? sourceConfig
      : applyE2eBackendRuntimePathOverrides(
          sourceConfig,
          configPath,
          options.runtimePaths,
        );
  // The fixture belongs to the isolated test, not to the selected workspace.
  const confirmedRecipient =
    options.runtimePaths !== undefined && options.runtimeSessionSecret !== undefined
      ? readE2eWorkReportRecipient(sourceConfig)
      : undefined;
  const operationalIdentity = resolveOperationalRuntimeIdentity({
    appVersion: '0.0.0-e2e',
    operationalIdentity: {
      appVersion: '0.0.0-e2e',
      buildRevision: 'development',
      runtimeInstanceId: options.runtimeInstanceId ?? randomUUID(),
    },
  });
  const operationalLogger = observeE2eStartupLogs(
    createE2eOperationalLogger({
      faultPlan: config.faultPlan,
      logsRoot: config.paths.logsRoot,
      operationalIdentity,
    }),
    options.observeStartupLog,
  );
  const fakeSmtpProvider = new E2eFakeSmtpProvider(config.faultPlan, {
    operationalIdentity,
    operationalLogger,
  });
  const emailSecretStore = new E2eCompanyEmailSecretStore();
  const companyEmailSecretReader =
    options.companyEmailSecretReader ?? emailSecretStore;
  const companyEmailSecretStore =
    options.companyEmailSecretStore ?? emailSecretStore;
  const profileSnapshotStagingRoot = options.profileSnapshotStagingRoot;
  let profileMaintenanceState: ProfileMaintenanceState | undefined;
  let profileSnapshotService: ProfileSnapshotRuntimeService | undefined;
  const profileSnapshotAppOptions = (() => {
    if (profileSnapshotStagingRoot === undefined) {
      return {};
    }
    profileMaintenanceState = new ProfileMaintenanceState();
    return {
      migrationsDirectory: fileURLToPath(
        new URL('../src/database/migrations/', import.meta.url),
      ),
      profileMaintenanceState,
      profileSnapshotServiceRegistration: {
        register(service: ProfileSnapshotRuntimeService) {
          profileSnapshotService = service;
        },
        stagingRoot: profileSnapshotStagingRoot,
      },
    };
  })();

  const server = await startServer({
    appOptions: {
      appVersion: operationalIdentity.appVersion,
      companyEmailSecretReader,
      companyEmailSecretStore,
      ...(confirmedRecipient === undefined
        ? {}
        : { confirmedWorkReportRecipient: () => confirmedRecipient }),
      ...((sourceConfig.scenarioId === 'DESK-WORK-REPORT-PDF-001' ||
        sourceConfig.scenarioId === 'DESK-WORK-REPORT-PDF-EXPORT-001') && confirmedRecipient !== undefined
        ? { workReportPdf: { mode: 'synthetic' } as const }
        : {}),
      ...(options.sealCompanyEmailSecretAdmission === undefined
        ? {}
        : { sealCompanyEmailSecretAdmission: options.sealCompanyEmailSecretAdmission }),
      ...(options.deliveredInvoiceArchiveTaskSink === undefined
        ? {}
        : {
            deliveredInvoiceArchiveTaskSink:
              options.deliveredInvoiceArchiveTaskSink,
          }),
      databaseFilePath: config.paths.databaseFilePath,
      invoiceDocumentStorageRoot: config.paths.documentsRoot,
      invoicingInfrastructureAdapters: {
        invoiceDocumentStorage: createE2eInvoiceDocumentStorage(
          config.paths.documentsRoot,
          config.faultPlan,
        ),
        invoiceSmtpDeliveryProvider: fakeSmtpProvider,
        invoiceSmtpTestDeliveryProvider: fakeSmtpProvider,
      },
      operationalIdentity,
      operationalLogger,
      ...(options.observeMigrationStartup === undefined
        ? {} : { migrationStartupObserver: options.observeMigrationStartup }),
      operationalLogsRoot: config.paths.logsRoot,
      ...profileSnapshotAppOptions,
      runtimeTrust: {
        mode: 'localSession',
        sessionSecret: config.backend.sessionSecret,
      },
    },
    hostname: config.backend.host,
    port: config.backend.port,
  });

  try {
    // Startup attests the real schema first. Install synchronously before the
    // next I/O turn can serve health or business requests from this test.
    installE2eDatabaseFault({
      databaseFilePath: config.paths.databaseFilePath,
      faultPlan: config.faultPlan,
    });
    if (profileMaintenanceState !== undefined && profileSnapshotService === undefined) {
      throw new Error('E2E profile snapshot runtime was not registered.');
    }
  } catch (error) {
    try {
      await server.close();
    } catch (closeError) {
      throw new AggregateError([error, closeError], 'E2E backend preparation and cleanup failed.', { cause: error });
    }
    throw error;
  }

  return {
    config,
    ...(profileMaintenanceState === undefined ||
    profileSnapshotService === undefined
      ? {}
      : {
          profileSnapshotRuntime: {
            maintenance: profileMaintenanceState,
            service: profileSnapshotService,
          },
        }),
    server,
  };
}
