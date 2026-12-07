import { Hono } from 'hono';

import {
  createRuntimeTrustMiddleware,
  resolveRuntimeTrust,
  type BackendEnvironment,
  type RuntimeTrust,
} from './runtimeTrust.js';

import { workReportFetchMaintenanceResponse, workReportFetchPath } from '../modules/workReports/http/workReportFetchStartRoutes.js';
import { observeWorkReportOfficeOpenFailure } from '../composition/workReportOfficeOpenFailureObserver.js';
import { createWorkReportFetchRuntime } from './workReportFetchRuntime.js';
import type { DatabaseConnection } from '../database/connection/createDatabaseConnection.js';
import { readLocalRuntimeIdentity } from '../database/localRuntimeIdentityReader.js';
import {
  createConfirmedWorkReportViewReader,
  createWorkReportsComposition,
  type ReadConfirmedWorkReportRecipient,
  type WorkReportPdfOwnerOptions,
} from '../composition/workReportsComposition.js';
import {
  createWorkReportReceptionComposition, type OpenDesktopWorkReportOffice, type ReadDesktopWorkReportFetchGrant, type WorkReportReceptionOptions,
} from '../composition/workReportReceptionComposition.js';
import type { RunWorkReportReceiptRetentionBatch } from '../modules/workReports/application/workReportReceiptRetention.js';
import { resolveMigrationsDirectory, runMigrations } from '../database/migration/runMigrations.js';
import { MigrationRunError } from '../database/migration/migrationRunError.js';
import {
  observeMigrationStartupStep,
  type MigrationStartupObserver,
} from '../database/migration/migrationStartupObservation.js';
import { openAttestedMigrationDatabase } from '../database/migration/openAttestedMigrationDatabase.js';
import {
  recoverOwnedLocalDatabase,
  type OwnedLocalDatabaseRecovery,
} from '../database/connection/recoverOwnedLocalDatabase.js';
import {
  inspectMigrationStartupState,
  type MigrationStartupInspection,
  type MigrationStartupPolicy,
} from '../database/migration/inspectMigrationStartupState.js';
import { createCompanySettingsComposition } from '../composition/companySettingsComposition.js';
import { createCustomersComposition } from '../composition/customersComposition.js';
import { createActivityComposition } from '../composition/activityComposition.js';
import { createDiagnosticsComposition } from '../composition/diagnosticsComposition.js';
import {
  createInvoicingComposition,
  type InvoicingInfrastructureAdapters,
} from '../composition/invoicingComposition.js';
import type { CompanyEmailSecretReader } from '../modules/companySettings/ports/companyEmailSecretReader.js';
import type { CompanyEmailSecretStore } from '../modules/companySettings/ports/companyEmailSecretStore.js';
import {
  noOpDeliveredInvoiceArchiveTaskSink,
  type DeliveredInvoiceArchiveTaskSink,
} from '../modules/invoicing/ports/deliveredInvoiceArchiveTaskSink.js';
import { createBackendOperationalEvent } from '../observability/createOperationalEvent.js';
import type { OperationalRuntimeIdentity } from '../observability/operationalEvent.js';
import { resolveOperationalRuntimeIdentity } from '../observability/operationalRuntimeIdentity.js';
import { maintainBusinessAuditRetention } from '../observability/application/maintainBusinessAuditRetention.js';
import { createBackendOperationalLogger } from '../observability/infrastructure/createBackendOperationalLogger.js';
import { maintainOperationalLogs } from '../observability/infrastructure/operationalLogRetention.js';
import {
  noOpOperationalLogger,
  type OperationalLogger,
} from '../observability/operationalLogger.js';
import {
  createOperationalLoggingMiddleware,
  logUnknownRoute,
  writeHttpOperationalEvent,
} from './operationalLogging.js';
import {
  handleUnexpectedHttpError,
  type HttpRequestFailureObserver,
} from './handleUnexpectedHttpError.js';
import { SqliteCompanySettingsAuditRetention } from '../modules/companySettings/infrastructure/sqliteCompanySettingsAuditRetention.js';
import { SqliteCustomerAuditRetention } from '../modules/customers/infrastructure/sqliteCustomerAuditRetention.js';
import { SqliteInvoiceSettingsAuditRetention } from '../modules/invoicing/infrastructure/sqliteInvoiceSettingsAuditRetention.js';
import { createProfileMaintenanceMiddleware } from './profileMaintenance.js';
import { workReportMaintenanceResponse } from '../modules/workReports/http/workReportMutationRoutes.js';
import { workReportPdfMaintenanceResponse, workReportPdfRoutePath } from '../modules/workReports/http/workReportPdfRoutes.js';
import { ProfileMaintenanceState } from '../runtime/profileMaintenance/profileMaintenanceState.js';
import { createConsistentProfileSnapshotService } from '../runtime/profileSnapshot/createConsistentProfileSnapshot.js';
import type { ProfileSnapshotServiceRegistration } from '../runtime/profileSnapshot/profileSnapshotTypes.js';
import { createActiveProfileInspectionContextReader } from '../runtime/profileSnapshot/activeProfileInspectionContext.js';
import { createProfileBackupIdentity } from '../runtime/profileSnapshot/inspectSqliteProfileDatabase.js';
import { SqliteInvoiceBackupArtifactCatalog } from '../modules/invoicing/infrastructure/sqliteInvoiceBackupArtifactCatalog.js';
import {
  selectInvoiceBackupArtifactCatalogSchema,
  type InvoiceBackupArtifactCatalogSchema,
} from '../modules/invoicing/infrastructure/selectInvoiceBackupArtifactCatalogSchema.js';

const defaultAppVersion = '0.0.0';

export type CreateWorkReportReception = (
  options: Omit<WorkReportReceptionOptions, 'maintenance' | 'readDesktopWorkReportFetchGrant' | 'readDesktopViewRevision'>,
) => ReturnType<typeof createWorkReportReceptionComposition>;

export interface CreateAppOptions {
  appVersion?: string;
  architecture?: string;
  buildCreatedAt?: string;
  buildDirty?: boolean;
  companyEmailSecretReader?: CompanyEmailSecretReader;
  companyEmailSecretStore?: CompanyEmailSecretStore;
  sealCompanyEmailSecretAdmission?: () => void;
  registerCompanyEmailSecretShutdown?: (assertSettled: () => void) => void;
  registerDiagnosticShutdown?: (close: () => Promise<void>) => void;
  deliveredInvoiceArchiveTaskSink?: DeliveredInvoiceArchiveTaskSink;
  databaseFilePath?: string;
  httpRequestFailureObserver?: HttpRequestFailureObserver;
  electronVersion?: string;
  invoiceDocumentStorageRoot?: string;
  invoicingInfrastructureAdapters?: InvoicingInfrastructureAdapters;
  migrationsDirectory?: string;
  migrationStartupPolicy?: MigrationStartupPolicy;
  migrationStartupObserver?: MigrationStartupObserver;
  ownedLocalDatabaseRecovery?: OwnedLocalDatabaseRecovery;
  operationalLogger?: OperationalLogger;
  operationalIdentity?: Readonly<OperationalRuntimeIdentity>;
  operationalLogsRoot?: string;
  platform?: string;
  profileMaintenanceState?: ProfileMaintenanceState;
  profileSnapshotServiceRegistration?: ProfileSnapshotServiceRegistration;
  runtimeTrust?: RuntimeTrust;
  registerWorkReportWorkspaceIdentity?: (identity: Readonly<{ companyId: string; profileId: string }>) => void;
  openDesktopWorkReportOffice?: OpenDesktopWorkReportOffice;
  readDesktopWorkReportFetchGrant?: ReadDesktopWorkReportFetchGrant;
  readDesktopWorkReportConfirmedView?: (purpose?: 'fetch') => Readonly<{ companyId: string; profileId: string; revision: string; workspaceId?: string }> | undefined;
  registerWorkReportFetchShutdown?: (close: () => Promise<void>) => void;
  registerWorkReportReceptionRuntime?: (create: CreateWorkReportReception) => void;
  confirmedWorkReportRecipient?: ReadConfirmedWorkReportRecipient;
  workReportPdf?: WorkReportPdfOwnerOptions;
  registerWorkReportReceiptRetention?: (runBatch: RunWorkReportReceiptRetentionBatch, checkpointOnClose?: () => void) => void;
  beforeMigrations?: (
    inspection: Readonly<MigrationStartupInspection>,
  ) => Promise<void>;
}

export async function createApp(
  options: CreateAppOptions = {},
): Promise<Hono<BackendEnvironment>> {
  const appVersion = options.appVersion ?? defaultAppVersion;
  const migrationsDirectory = resolveMigrationsDirectory(options.migrationsDirectory);
  const operationalIdentity = resolveOperationalRuntimeIdentity({
    appVersion,
    ...(options.operationalIdentity === undefined
      ? {}
      : { operationalIdentity: options.operationalIdentity }),
  });
  const operationalLogger =
    options.operationalLogger ??
    (options.operationalLogsRoot === undefined
      ? noOpOperationalLogger
      : createBackendOperationalLogger(
          options.operationalLogsRoot,
          operationalIdentity,
        ));
  operationalLogger.write(
    createBackendOperationalEvent(
      { eventName: 'backend.starting' },
      operationalIdentity,
    ),
  );

  if (options.operationalLogsRoot !== undefined) {
    const retention = maintainOperationalLogs({
      logsRoot: options.operationalLogsRoot,
    });
    operationalLogger.write(
      createBackendOperationalEvent(
        {
          deletedByteCount: retention.deletedByteCount,
          deletedFileCount: retention.deletedFileCount,
          eventName: 'operationalLog.retentionCompleted',
          ...(retention.oldestRemainingMonth === undefined
            ? {}
            : { oldestRemainingMonth: retention.oldestRemainingMonth }),
        },
        operationalIdentity,
      ),
    );
  }

  operationalLogger.write(
    createBackendOperationalEvent(
      { eventName: 'database.opening' },
      operationalIdentity,
    ),
  );
  const databaseStartedAt = Date.now();
  let database: DatabaseConnection;
  try {
    if (options.ownedLocalDatabaseRecovery !== undefined) {
      if (options.databaseFilePath === undefined) throw new Error('LOCAL_DATABASE_RECOVERY_FAILED');
      await recoverOwnedLocalDatabase(options.databaseFilePath, options.ownedLocalDatabaseRecovery);
    }
    database = openAttestedMigrationDatabase({
      allowCreate: true,
      allowEmpty: true,
      ...(options.databaseFilePath === undefined ? {} : { databaseFilePath: options.databaseFilePath }),
      migrationsDirectory,
      policy: options.beforeMigrations === undefined
        ? 'runnerBaseline'
        : options.migrationStartupPolicy ?? 'exactCurrentManifest',
    });
    operationalLogger.write(
      createBackendOperationalEvent(
        {
          durationMs: Date.now() - databaseStartedAt,
          eventName: 'database.opened',
        },
        operationalIdentity,
      ),
    );
  } catch (error) {
    if (error instanceof MigrationRunError) {
      writeMigrationFailure(operationalLogger, operationalIdentity, error, Date.now() - databaseStartedAt);
      throw new Error('Database migrations could not be completed.', { cause: error });
    }
    operationalLogger.write(
      createBackendOperationalEvent(
        {
          durationMs: Date.now() - databaseStartedAt,
          errorCode: 'DATABASE_OPEN_FAILED',
          eventName: 'database.openFailed',
          sideEffectState: options.ownedLocalDatabaseRecovery === undefined ? 'none' : 'unknown',
          stage: 'open',
        },
        operationalIdentity,
      ),
    );
    throw new Error('Database could not be opened.', { cause: error });
  }

  const profileMaintenanceState =
    options.profileMaintenanceState ?? new ProfileMaintenanceState();
  let catalogMigrationPolicy: MigrationStartupPolicy = options.beforeMigrations === undefined
    ? 'exactCurrentManifest' : options.migrationStartupPolicy ?? 'exactCurrentManifest';

  if (options.profileSnapshotServiceRegistration !== undefined) {
    if (options.invoiceDocumentStorageRoot === undefined) {
      database.close();
      throw new Error(
        'Profile snapshot runtime paths must be configured.',
      );
    }
    registerProfileSnapshotServices({
      database,
      invoiceDocumentStorageRoot: options.invoiceDocumentStorageRoot,
      migrationsDirectory,
      profileMaintenanceState,
      readCatalogMigrationPolicy: () => catalogMigrationPolicy,
      registration: options.profileSnapshotServiceRegistration,
    });
  }

  if (options.beforeMigrations !== undefined) {
    try {
      const inspection = inspectMigrationStartupState(
        database,
        migrationsDirectory,
        options.migrationStartupPolicy,
      );
      await options.beforeMigrations(Object.freeze({
        appliedMigrationCount: inspection.appliedMigrationCount,
        migrationChainIdentity: inspection.migrationChainIdentity,
        pendingMigrationCount: inspection.pendingMigrationCount,
        profileState: inspection.profileState,
      }));
    } catch {
      database.close();
      throw new Error(
        'Database migration startup gate could not be completed.',
      );
    } finally {
      // Restore compatibility belongs to the admitted gate, not the running business backend.
      catalogMigrationPolicy = 'exactCurrentManifest';
    }
  }

  const migrationStartedAt = Date.now();
  let invoiceCatalogSchema: InvoiceBackupArtifactCatalogSchema;
  operationalLogger.write(
    createBackendOperationalEvent(
      { eventName: 'migration.started', stage: 'startup' },
      operationalIdentity,
    ),
  );
  try {
    await runMigrations(
      database,
      {
        migrationsDirectory,
        ...(options.migrationStartupObserver === undefined
          ? {} : { observeStartup: options.migrationStartupObserver }),
        releaseIdentity: {
          appVersion: operationalIdentity.appVersion,
          buildRevision: operationalIdentity.buildRevision,
        },
      },
    );
    const current = observeMigrationStartupStep(options.migrationStartupObserver, 'postRunInspection', () =>
      inspectMigrationStartupState(database, migrationsDirectory),
    );
    if (current.pendingMigrationCount !== 0) {
      throw new Error('MIGRATION_STARTUP_INSPECTION_FAILED');
    }
    observeMigrationStartupStep(options.migrationStartupObserver, 'identityRead', () =>
      readLocalRuntimeIdentity(database),
    );
    invoiceCatalogSchema = selectInvoiceBackupArtifactCatalogSchema(current);
    operationalLogger.write(
      createBackendOperationalEvent(
        {
          durationMs: Date.now() - migrationStartedAt,
          eventName: 'migration.completed',
          stage: 'startup',
        },
        operationalIdentity,
      ),
    );
  } catch (error) {
    writeMigrationFailure(operationalLogger, operationalIdentity, error, Date.now() - migrationStartedAt);
    database.close();
    throw new Error('Database migrations could not be completed.');
  }

  try {
    const integrityResult: unknown = database.pragma('quick_check', {
      simple: true,
    });

    if (integrityResult !== 'ok') {
      throw new Error('Database integrity check failed.');
    }
  } catch {
    operationalLogger.write(
      createBackendOperationalEvent(
        {
          errorCode: 'DATABASE_INTEGRITY_CHECK_FAILED',
          eventName: 'database.integrityCheckFailed',
          sideEffectState: 'none',
          stage: 'startup',
        },
        operationalIdentity,
      ),
    );
    database.close();
    throw new Error('Database integrity could not be verified.');
  }

  try {
    const retention = await maintainBusinessAuditRetention(new Date(), {
      companySettingsAuditRetention:
        new SqliteCompanySettingsAuditRetention(database),
      customerAuditRetention: new SqliteCustomerAuditRetention(database),
      invoiceSettingsAuditRetention:
        new SqliteInvoiceSettingsAuditRetention(database),
    });
    operationalLogger.write(
      createBackendOperationalEvent(
        {
          deletedEventCount: retention.deletedEventCount,
          eventName: 'businessAudit.retentionCompleted',
        },
        operationalIdentity,
      ),
    );
  } catch {
    operationalLogger.write(
      createBackendOperationalEvent(
        {
          errorCode: 'BUSINESS_AUDIT_RETENTION_FAILED',
          eventName: 'businessAudit.retentionFailed',
          sideEffectState: 'unknown',
          stage: 'startup',
        },
        operationalIdentity,
      ),
    );
  }

  const localRuntimeIdentity = readLocalRuntimeIdentity(database);
  const runtimeTrust = resolveRuntimeTrust(options.runtimeTrust);
  const isWorkReportLocalSession = runtimeTrust.mode === 'localSession';
  const readDesktopView = options.readDesktopWorkReportConfirmedView;
  const readConfirmedWorkReportRecipient: ReadConfirmedWorkReportRecipient | undefined = !isWorkReportLocalSession
    ? undefined
    : readDesktopView === undefined ? options.confirmedWorkReportRecipient : () => {
      const confirmed = readDesktopView();
      if (confirmed === undefined || confirmed.companyId !== localRuntimeIdentity.companyId ||
          confirmed.profileId !== createProfileBackupIdentity(localRuntimeIdentity.companyId)) return undefined;
      return { databaseFilePath: database.name, companyId: confirmed.companyId, revision: confirmed.revision };
    };
  let fetchRuntime: ReturnType<typeof createWorkReportFetchRuntime> | undefined;
  if (isWorkReportLocalSession) {
    options.registerWorkReportWorkspaceIdentity?.(Object.freeze({
      companyId: localRuntimeIdentity.companyId,
      profileId: createProfileBackupIdentity(localRuntimeIdentity.companyId),
    }));
    const readGrant = options.readDesktopWorkReportFetchGrant;
    const reception: CreateWorkReportReception = receptionOptions => createWorkReportReceptionComposition(database, {
      ...receptionOptions,
      maintenance: profileMaintenanceState,
      ...(readGrant === undefined ? {} : {
        readDesktopViewRevision: createConfirmedWorkReportViewReader(database, readConfirmedWorkReportRecipient),
        readDesktopWorkReportFetchGrant: (scope, expectedWrite) => scope.generationId === operationalIdentity.runtimeInstanceId
          ? readGrant(scope, expectedWrite) : Promise.resolve(undefined),
      }),
    });
    options.registerWorkReportReceptionRuntime?.(reception);
    fetchRuntime = createWorkReportFetchRuntime(database, operationalIdentity.runtimeInstanceId,
      profileMaintenanceState, readConfirmedWorkReportRecipient, options, reception,
      observeWorkReportOfficeOpenFailure(operationalLogger, operationalIdentity));
    options.registerWorkReportFetchShutdown?.(fetchRuntime.close);
  }
  const app = new Hono<BackendEnvironment>();
  app.onError((error, context) =>
    handleUnexpectedHttpError(error, context, options.httpRequestFailureObserver),
  );

  app.use(
    '*',
    createOperationalLoggingMiddleware({
      ...(options.httpRequestFailureObserver === undefined
        ? {}
        : { httpRequestFailureObserver: options.httpRequestFailureObserver }),
      operationalIdentity,
      operationalLogger,
    }),
  );
  app.use(workReportFetchPath + '/*', async (context, next) => {
    context.header('Cache-Control', 'no-store');
    await next();
  });
  app.use(workReportPdfRoutePath, async (context, next) => {
    context.header('Cache-Control', 'no-store');
    await next();
  });
  app.use(
    '*',
    createRuntimeTrustMiddleware(
      runtimeTrust,
      localRuntimeIdentity,
      {
        invalidSession(correlationId) {
          writeHttpOperationalEvent(
            { correlationId, eventName: 'runtimeSession.invalid' },
            { operationalIdentity, operationalLogger },
          );
        },
        missingSession(correlationId) {
          writeHttpOperationalEvent(
            { correlationId, eventName: 'runtimeSession.missing' },
            { operationalIdentity, operationalLogger },
          );
        },
      },
    ),
  );
  app.use('*', createProfileMaintenanceMiddleware(profileMaintenanceState, context =>
    workReportPdfMaintenanceResponse(context) ?? workReportFetchMaintenanceResponse(context) ?? workReportMaintenanceResponse(context)));

  app.get('/health', (context) => {
    return context.json({ status: 'ok' });
  });

  const customersComposition = createCustomersComposition({
    database,
    operationalIdentity,
    operationalLogger,
  });
  const companySettingsComposition = createCompanySettingsComposition({
    database,
    operationalIdentity,
    operationalLogger,
    ...(options.companyEmailSecretStore === undefined
      ? {}
      : { companyEmailSecretStore: options.companyEmailSecretStore }),
    ...(options.companyEmailSecretReader === undefined
      ? {}
      : { companyEmailSecretReader: options.companyEmailSecretReader }),
    ...(options.sealCompanyEmailSecretAdmission === undefined
      ? {}
      : { sealCompanyEmailSecretAdmission: options.sealCompanyEmailSecretAdmission }),
  });

  options.registerCompanyEmailSecretShutdown?.(
    companySettingsComposition.assertEmailSecretOperationsSettled,
  );

  if (fetchRuntime) app.route('/', fetchRuntime.routes);
  app.route('/', customersComposition.routes);
  app.route('/', companySettingsComposition.routes);
  app.route('/', createWorkReportsComposition(database,
    readConfirmedWorkReportRecipient,
    isWorkReportLocalSession && options.registerWorkReportReceiptRetention !== undefined ? {
      identity: localRuntimeIdentity,
      maintenance: profileMaintenanceState,
      register: options.registerWorkReportReceiptRetention,
    } : undefined,
    isWorkReportLocalSession ? options.workReportPdf : undefined,
  ));

  const invoicingComposition = createInvoicingComposition({
    schema: invoiceCatalogSchema,
    companyEmailSecretReader: companySettingsComposition.companyEmailSecretReader,
    customerAccessReader: customersComposition.customerAccessReader,
    deliveredInvoiceArchiveTaskSink:
      options.deliveredInvoiceArchiveTaskSink ??
      noOpDeliveredInvoiceArchiveTaskSink,
    invoiceCustomerTaxProfileReader:
      customersComposition.invoiceCustomerTaxProfileReader,
    database,
    ...(options.invoicingInfrastructureAdapters === undefined
      ? {}
      : {
          infrastructureAdapters:
            options.invoicingInfrastructureAdapters,
        }),
    invoiceEmailSettingsReader:
      companySettingsComposition.invoiceEmailSettingsReader,
    operationalLogger,
    operationalIdentity,
    ...(options.invoiceDocumentStorageRoot === undefined
      ? {}
      : { invoiceDocumentStorageRoot: options.invoiceDocumentStorageRoot }),
  });

  app.route('/', invoicingComposition.routes);
  app.route(
    '/',
    createActivityComposition({
      companySettingsActivityReader:
        companySettingsComposition.companySettingsActivityReader,
      customerActivityReader: customersComposition.customerActivityReader,
      invoiceActivityReader: invoicingComposition.invoiceActivityReader,
    }),
  );
  app.route(
    '/',
    createDiagnosticsComposition({
      buildCreatedAt:
        options.buildCreatedAt ?? new Date().toISOString(),
      buildDirty: options.buildDirty ?? true,
      database,
      electronVersion: options.electronVersion ?? null,
      operationalIdentity,
      operationalLogsRoot: options.operationalLogsRoot,
      ...(options.registerDiagnosticShutdown === undefined ? {} : { registerDiagnosticShutdown: options.registerDiagnosticShutdown }),
      ...(options.httpRequestFailureObserver === undefined ? {} : { failureObserver: options.httpRequestFailureObserver }),
      runtimeArchitecture: options.architecture ?? process.arch,
      runtimeNodeVersion: process.version,
      runtimePlatform: options.platform ?? process.platform,
    }),
  );

  app.notFound((context) => {
    logUnknownRoute({
      operationalIdentity,
      correlationId: context.get('correlationId'),
      operationalLogger,
    });
    return context.json({ error: 'Not found.' }, 404);
  });

  return app;
}

function writeMigrationFailure(
  logger: OperationalLogger,
  identity: Readonly<OperationalRuntimeIdentity>,
  error: unknown,
  durationMs: number,
): void {
  const failure = error instanceof MigrationRunError ? error : {
    completedMigrationCount: 0,
    errorCode: 'MIGRATION_RUN_FAILED',
    failureStage: 'unknown' as const,
    sideEffectState: 'unknown' as const,
  };
  logger.write(createBackendOperationalEvent({
    completedMigrationCount: failure.completedMigrationCount,
    durationMs,
    errorCode: failure.errorCode,
    eventName: 'migration.failed',
    failureStage: failure.failureStage,
    sideEffectState: failure.sideEffectState,
  }, identity));
}

function registerProfileSnapshotServices(input: {
  database: DatabaseConnection;
  invoiceDocumentStorageRoot: string;
  migrationsDirectory: string;
  profileMaintenanceState: ProfileMaintenanceState;
  readCatalogMigrationPolicy(): MigrationStartupPolicy;
  registration: ProfileSnapshotServiceRegistration;
}): void {
  const snapshotService = createConsistentProfileSnapshotService({
    catalog: {
      listAuthoritativeArtifacts: () => {
        const history = inspectMigrationStartupState(
          input.database, input.migrationsDirectory, input.readCatalogMigrationPolicy(),
        );
        readLocalRuntimeIdentity(input.database);
        return new SqliteInvoiceBackupArtifactCatalog(
          input.database, selectInvoiceBackupArtifactCatalogSchema(history),
        ).listAuthoritativeArtifacts();
      },
    },
    database: input.database,
    invoiceDocumentStorageRoot: input.invoiceDocumentStorageRoot,
    maintenanceState: input.profileMaintenanceState,
    stagingRoot: input.registration.stagingRoot,
  });
  const activeContextReader = createActiveProfileInspectionContextReader(input.database);
  input.registration.register({
    readProfileInspectionContext: () => activeContextReader.readProfileInspectionContext(),
    createProfileSnapshot: (request) =>
      snapshotService.createProfileSnapshot(request),
  });
}
