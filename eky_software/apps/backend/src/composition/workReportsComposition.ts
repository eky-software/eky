import { isAbsolute, resolve } from 'node:path';

import type { DatabaseConnection } from '../database/connection/createDatabaseConnection.js';
import { findLocalRuntimeIdentity } from '../database/localRuntimeIdentityReader.js';
import { createWorkReportPdfPreparation } from '../modules/workReports/application/prepareWorkReportPdfContent.js';
import {
  createWorkReportLocalAuthority, type WorkReportLocalAuthorityRequest,
} from '../modules/workReports/application/workReportLocalAuthority.js';
import { workReportMutationKey } from '../modules/workReports/application/workReportMutationAdmission.js';
import { createWorkReportMutationService } from '../modules/workReports/application/workReportMutationService.js';
import type { WorkReportPdfRenderer } from '../modules/workReports/application/workReportPdfRendering.js';
import { createWorkReportReadService } from '../modules/workReports/application/workReportReadService.js';
import {
  createWorkReportRetiredReceipts, type RunWorkReportReceiptRetentionBatch, type WorkReportReceiptKey,
} from '../modules/workReports/application/workReportReceiptRetention.js';
import { createWorkReportMutationRoutes } from '../modules/workReports/http/workReportMutationRoutes.js';
import { createWorkReportPdfRoutes } from '../modules/workReports/http/workReportPdfRoutes.js';
import { createWorkReportReadRoutes } from '../modules/workReports/http/workReportReadRoutes.js';
import { createWorkReportPdfRenderer } from '../modules/workReports/infrastructure/pdf/renderWorkReportPdf.js';
import { SqliteWorkReportDetails } from '../modules/workReports/infrastructure/sqliteWorkReportDetails.js';
import { SqliteWorkReportList } from '../modules/workReports/infrastructure/sqliteWorkReportList.js';
import { SqliteWorkReportMutations } from '../modules/workReports/infrastructure/sqliteWorkReportMutations.js';
import { assertWorkReportLocalReadAvailable, SqliteWorkReportOriginals } from '../modules/workReports/infrastructure/sqliteWorkReportOriginals.js';
import { createSqliteWorkReportReceiptElapsedClock } from '../modules/workReports/infrastructure/sqliteWorkReportReceiptElapsedClock.js';
import { SqliteWorkReportReceiptRetention } from '../modules/workReports/infrastructure/sqliteWorkReportReceiptRetention.js';
import type { LocalRuntimeIdentity } from '../infrastructure/identity/localRuntimeIdentity.js';
import type { ProfileMaintenanceState } from '../runtime/profileMaintenance/profileMaintenanceState.js';
import { createWorkReportReceiptRetentionClock } from '../runtime/workReportReceiptRetentionSchedule.js';

export type ReadConfirmedWorkReportRecipient = () =>
  Readonly<{ databaseFilePath: string; companyId: string; revision?: string }> | undefined;

export function createConfirmedWorkReportLocalAuthority(
  database: DatabaseConnection,
  readConfirmedRecipient?: ReadConfirmedWorkReportRecipient,
) {
  return createWorkReportLocalAuthority(actor => {
    if (!matchesConfirmedWorkspace(database, readConfirmedRecipient, actor.companyId)) return false;
    const current = findLocalRuntimeIdentity(database);
    return current?.actorId === actor.actorId && current.companyId === actor.companyId;
  });
}

export function createConfirmedWorkReportViewReader(
  database: DatabaseConnection,
  readConfirmedRecipient?: ReadConfirmedWorkReportRecipient,
) {
  return (request: WorkReportLocalAuthorityRequest): string | undefined => {
    const selected = readConfirmedRecipient?.();
    if (!selected?.revision) return undefined;
    const authorize = createConfirmedWorkReportLocalAuthority(database, () => selected);
    return authorize(request, 'view')?.permissions.includes('viewWorkReports') === true ? selected.revision : undefined;
  };
}

function matchesConfirmedWorkspace(
  database: DatabaseConnection,
  readConfirmedRecipient: ReadConfirmedWorkReportRecipient | undefined,
  companyId: string,
): boolean {
  const confirmed = readConfirmedRecipient?.();
  return confirmed !== undefined && confirmed.companyId === companyId &&
    isAbsolute(confirmed.databaseFilePath) && isAbsolute(database.name) &&
    resolve(confirmed.databaseFilePath) === resolve(database.name);
}

/** A renderer override for trusted, in-process synthetic tests only. */
export interface WorkReportPdfOwnerOptions {
  readonly mode: 'synthetic';
  readonly createRenderer?: () => WorkReportPdfRenderer;
}

export function createWorkReportsComposition(
  database: DatabaseConnection,
  readConfirmedRecipient?: ReadConfirmedWorkReportRecipient,
  retention?: {
    identity: LocalRuntimeIdentity;
    maintenance: ProfileMaintenanceState;
    register(runBatch: RunWorkReportReceiptRetentionBatch, checkpointOnClose: () => void): void;
  },
  pdf?: WorkReportPdfOwnerOptions,
) {
  const retired = createWorkReportRetiredReceipts();
  const details = new SqliteWorkReportDetails(database);
  const authorize = createConfirmedWorkReportLocalAuthority(database, readConfirmedRecipient);
  const clock = readConfirmedRecipient === undefined ? undefined : createWorkReportReceiptRetentionClock();
  const elapsed = clock === undefined ? undefined : createSqliteWorkReportReceiptElapsedClock(database);
  const service = createWorkReportReadService({
    list: new SqliteWorkReportList(database),
    originals: new SqliteWorkReportOriginals(database),
    readDetail: (actor, reportId) => details.read(actor, reportId),
    authorize,
  });
  const mutationService = createWorkReportMutationService(
    authorize,
    new SqliteWorkReportMutations(database, clock && elapsed && {
      receiptClock: { recordCommitTime: clock.recordCommitTime, elapsed },
    }),
    retired.isRetired,
  );
  if (retention !== undefined && clock !== undefined && elapsed !== undefined) {
    const { identity, maintenance } = retention;
    const scope = (key: WorkReportReceiptKey) =>
      workReportMutationKey(identity.companyId, key.actorId, key.reportId, key.mutationId);
    const store = new SqliteWorkReportReceiptRetention(database, {
      now: clock.nowForRetention,
      observeElapsed: elapsed.observe,
    });
    const isCurrentWorkspace = () => {
      if (!database.open || !matchesConfirmedWorkspace(database, readConfirmedRecipient, identity.companyId)) return false;
      const current = findLocalRuntimeIdentity(database);
      return current?.companyId === identity.companyId && current.actorId === identity.actorId &&
        current.installationId === identity.installationId;
    };
    let sweepWindow: (() => boolean) | undefined;
    retention.register(({ isCurrent: isRunning, after }) => {
      // A completed maintenance transition must not revive an earlier sweep.
      if (after === undefined) sweepWindow = maintenance.captureBusinessWriteWindow();
      const isInSweepWindow = sweepWindow;
      const isCurrent = () => isRunning() && isInSweepWindow?.() === true && isCurrentWorkspace();
      if (!isCurrent()) {
        sweepWindow = undefined;
        return { status: 'unavailable', deleted: 0 };
      }
      const release = maintenance.tryBeginBusinessWrite();
      if (release === undefined) return { status: 'unavailable', deleted: 0 };
      try {
        return store.pruneBatch({
          companyId: identity.companyId,
          isCurrent,
          isProtected: key => mutationService.isReceiptResolutionProtected(scope(key)),
          reserveRetired: keys => retired.reserve(keys.map(scope)),
          ...(after === undefined ? {} : { after }),
        });
      } finally {
        release();
      }
    }, () => {
      if (!isCurrentWorkspace() || database.inTransaction) return;
      const release = maintenance.tryBeginBusinessWrite();
      if (release === undefined) return;
      try {
        assertWorkReportLocalReadAvailable(database);
        database.transaction(() => { elapsed.observe(); }).immediate();
      } finally {
        release();
      }
    });
  }
  const preparePdf = createWorkReportPdfPreparation({
    authorize,
    readSnapshot: (actor, reportId, select) => details.readSnapshot(actor, reportId, select),
  });
  const syntheticRenderer = pdf?.mode === 'synthetic' ? pdf.createRenderer : undefined;
  const renderPdf = readConfirmedRecipient === undefined
    ? undefined : (syntheticRenderer ?? createWorkReportPdfRenderer)();
  return createWorkReportReadRoutes(service)
    .route('/', createWorkReportMutationRoutes(mutationService))
    .route('/', createWorkReportPdfRoutes({ authorize, prepare: preparePdf, render: renderPdf }));
}
