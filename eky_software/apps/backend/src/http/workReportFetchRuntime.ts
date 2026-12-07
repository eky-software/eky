import type { Context } from 'hono';
import type { DatabaseConnection } from '../database/connection/createDatabaseConnection.js';
import { createWorkReportFetchAuthority } from '../composition/workReportFetchAuthority.js';
import { createConfirmedWorkReportViewReader, type ReadConfirmedWorkReportRecipient } from '../composition/workReportsComposition.js';
import { createWorkReportFetchAdmission, type WorkReportFetchAuthority } from '../modules/workReports/application/workReportFetchAdmission.js';
import { createWorkReportFetchOperations, type ObserveOfficeOpenFailure } from '../modules/workReports/application/workReportFetchOperations.js';
import { createWorkReportFetchPageRunner } from '../modules/workReports/application/workReportFetchPageRunner.js';
import { createWorkReportFetchStartRoutes } from '../modules/workReports/http/workReportFetchStartRoutes.js';
import type { ProfileMaintenanceState } from '../runtime/profileMaintenance/profileMaintenanceState.js';
import type { CreateAppOptions, CreateWorkReportReception } from './app.js';
import { openAdmittedWorkReportReception } from './openAdmittedWorkReportReception.js';
import type { BackendEnvironment } from './runtimeTrust.js';

export function createWorkReportFetchRuntime(
  db: DatabaseConnection, generationId: string, maintenance: ProfileMaintenanceState,
  recipient: ReadConfirmedWorkReportRecipient | undefined,
  options: Pick<CreateAppOptions, 'readDesktopWorkReportConfirmedView' | 'readDesktopWorkReportFetchGrant' | 'openDesktopWorkReportOffice'>,
  reception: CreateWorkReportReception, observeOpenFailure: ObserveOfficeOpenFailure,
) {
  const views = createConfirmedWorkReportViewReader(db, recipient);
  const scopes = createWorkReportFetchAuthority({
    generationId,
    captureWriteWindow: () => maintenance.captureBusinessWriteWindow(),
    readGrant: (scope) => options.readDesktopWorkReportFetchGrant?.(scope) ?? Promise.resolve(undefined),
    readView(request) {
      const view = options.readDesktopWorkReportConfirmedView?.('fetch');
      if (!view?.workspaceId || !db.open || views(request) !== view.revision) return undefined;
      return { workspaceId: view.workspaceId, revision: view.revision };
    },
  });
  // Only the verified start request can hand its context to the freshly registered runner.
  const starts = new WeakMap<WorkReportFetchAuthority, Context<BackendEnvironment>>();
  const operations = createWorkReportFetchOperations(createWorkReportFetchPageRunner(async (run, scope, firstPageSignal) => {
    const context = starts.get(scope);
    starts.delete(scope);
    const expected = scopes.snapshot(scope);
    if (!context || !expected || !run.isCurrent()) return undefined;
    return openAdmittedWorkReportReception(context, run.operationId, firstPageSignal, reception,
      options.openDesktopWorkReportOffice, expected, { isCurrent: run.isCurrent });
  }), undefined, observeOpenFailure);
  const admission = createWorkReportFetchAdmission(operations);
  const routes = createWorkReportFetchStartRoutes({
    admission, operations,
    async authorize(request, startContext) {
      const scope = await scopes.authorize(request);
      if (scope && startContext) starts.set(scope, startContext);
      return scope;
    },
  });
  return { routes, close() { admission.close(); return operations.close(); } };
}
