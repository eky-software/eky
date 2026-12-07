import type { ActorContext } from '@eky/auth';
import type { Permission } from '@eky/permissions';

import type { DatabaseConnection } from '../database/connection/createDatabaseConnection.js';
import { findLocalRuntimeIdentity } from '../database/localRuntimeIdentityReader.js';
import {
  receiveWorkReportPage, WorkReportReceptionError,
  type WorkReportOriginals, type ReceiveWorkReportPageDependencies,
} from '../modules/workReports/application/receiveWorkReportPage.js';
import { isWorkReportGrantUnavailable, type WorkReportLocalAuthorityRequest } from '../modules/workReports/application/workReportLocalAuthority.js';
import type { WorkReportSource } from '../modules/workReports/domain/workReportSource.js';
import { SqliteWorkReportOriginals } from '../modules/workReports/infrastructure/sqliteWorkReportOriginals.js';
import { parseBoundedWorkReportJson } from '../modules/workReports/infrastructure/workReportJson.js';
import type { ProfileMaintenanceState } from '../runtime/profileMaintenance/profileMaintenanceState.js';
import { createProfileBackupIdentity } from '../runtime/profileSnapshot/inspectSqliteProfileDatabase.js';

interface WorkspaceRuntime {
  readonly workspaceId: string;
  readonly generationId: string;
}

interface OfficeSource extends WorkReportSource {
  readonly firebaseProjectId: string;
}

interface ConfirmedBinding {
  readonly workspaceId: string;
  readonly revision: string;
  readonly localCompanyId: string;
  readonly profileId: string;
  readonly cloud: OfficeSource;
}

/** A projection from the private runtime and office-session owners. */
export interface WorkReportReceptionScope {
  readonly runtime: WorkspaceRuntime;
  readonly binding: ConfirmedBinding;
  readonly session: {
    readonly uid: string;
    readonly generationId: string;
  };
  readonly officeAccess: {
    readonly uid: string;
    readonly source: OfficeSource;
    readonly actions: readonly string[];
  };
  readonly readPage: () => Promise<Uint8Array>;
}

export type OpenDesktopWorkReportOffice = (operationId: string, signal: AbortSignal, openingDocument?: string) => Promise<{
  readonly runtime: WorkspaceRuntime;
  readCurrentOfficeScope(cursor: string | null, pageSignal: AbortSignal): WorkReportReceptionScope | undefined;
  readFailure(): string | undefined;
  close(): void;
} | Readonly<{ openFailure: string }> | undefined>;

export interface WorkReportFetchSnapshot extends WorkspaceRuntime {
  readonly viewRevision: string;
  readonly grantRevision: string;
  readonly bindingRevision: string;
}
export interface WorkReportReceptionOptions {
  readonly expectedSnapshot?: WorkReportFetchSnapshot;
  readonly round?: Pick<ReceiveWorkReportPageDependencies, 'progress' | 'onConfirmed' | 'observeFailure'>;
  readonly runtime: WorkspaceRuntime;
  readonly maintenance: ProfileMaintenanceState;
  // The backend's local authority owner changes the revision whenever this grant changes.
  readCurrentLocalFetchAuthority?(actor: ActorContext): {
    readonly revision: string;
    readonly permissions: readonly Permission[];
  } | undefined;
  readonly readDesktopWorkReportFetchGrant?: ReadDesktopWorkReportFetchGrant;
  readDesktopViewRevision?(request: WorkReportLocalAuthorityRequest): string | undefined;
  readCurrentOfficeScope(): WorkReportReceptionScope | undefined;
}

type DesktopWorkReportFetchGrant = Readonly<{ revision: string; bindingRevision: string }>;
export type ReadDesktopWorkReportFetchGrant = (
  scope: WorkspaceRuntime & Pick<ActorContext, 'actorId' | 'companyId'>,
  expectedWrite?: DesktopWorkReportFetchGrant,
) => Promise<(DesktopWorkReportFetchGrant & { releaseWrite?(): void }) | undefined>;

function sameRuntime(left: WorkspaceRuntime, right: WorkspaceRuntime): boolean {
  return left.workspaceId === right.workspaceId && left.generationId === right.generationId;
}

function sameOfficeSource(left: OfficeSource, right: OfficeSource): boolean {
  return left.environmentId === right.environmentId && left.firebaseProjectId === right.firebaseProjectId &&
    left.cloudCompanyId === right.cloudCompanyId;
}

/** The backend owns both the live connection and the final transaction admission. */
export function createWorkReportReceptionComposition(database: DatabaseConnection, options: WorkReportReceptionOptions) {
  const originals = new SqliteWorkReportOriginals(database);
  const runtime = { ...options.runtime };
  const writer: WorkReportOriginals = {
    writeScope: originals.writeScope,
    receive(input) {
      const release = options.maintenance.tryBeginBusinessWrite();
      if (release === undefined) {
        throw new WorkReportReceptionError({ stage: 'persistReport', reasonCode: 'WR_FETCH_CONTEXT_ENDED' });
      }
      try {
        return originals.receive(input);
      } finally {
        release();
      }
    },
  };

  const readDesktopGrant = options.readDesktopWorkReportFetchGrant;
  function desktopViewRevision(actor: ActorContext): string | undefined {
    return options.readDesktopViewRevision?.({ actor, verifiedLocalSession: true });
  }

  async function queryDesktopGrant(actor: ActorContext, expectedWrite?: DesktopWorkReportFetchGrant) {
    if (readDesktopGrant === undefined || !database.open) return undefined;
    try {
      if (desktopViewRevision(actor) === undefined) return undefined;
      return await readDesktopGrant({ ...runtime, actorId: actor.actorId, companyId: actor.companyId }, expectedWrite);
    } catch (error) {
      if (isWorkReportGrantUnavailable(error)) {
        throw new WorkReportReceptionError({ stage: 'fetchPage', reasonCode: 'WR_FETCH_INTERNAL_ERROR' });
      }
      return undefined;
    }
  }

  function readAuthorizedScope(
    actor: ActorContext,
    desktopGrant: DesktopWorkReportFetchGrant | undefined,
    expectedViewRevision: string | undefined,
  ) {
    const expected = options.expectedSnapshot;
    if (expected && (!sameRuntime(expected, runtime) || expected.viewRevision !== expectedViewRevision ||
        desktopGrant?.revision !== expected.grantRevision || desktopGrant.bindingRevision !== expected.bindingRevision)) return undefined;
    if (!database.open || runtime.workspaceId.length === 0 || runtime.generationId.length === 0) return undefined;
    try {
      const current = findLocalRuntimeIdentity(database);
      if (current === undefined || current.actorId !== actor.actorId || current.companyId !== actor.companyId) return undefined;
      const local = readDesktopGrant === undefined ? options.readCurrentLocalFetchAuthority?.(actor) : undefined;
      const localRevision = readDesktopGrant === undefined ? local?.revision : desktopGrant?.revision;
      if (localRevision === undefined || localRevision.length === 0) return undefined;
      if (readDesktopGrant === undefined &&
          (local?.permissions.includes('viewWorkReports') !== true || !local.permissions.includes('fetchWorkReports'))) return undefined;
      if (readDesktopGrant !== undefined &&
          (expectedViewRevision === undefined || desktopViewRevision(actor) !== expectedViewRevision)) return undefined;
      const scope = options.readCurrentOfficeScope();
      if (scope === undefined || !sameRuntime(runtime, scope.runtime)) return undefined;
      const { binding, session, officeAccess } = scope;
      if (binding.localCompanyId !== current.companyId ||
          binding.profileId !== createProfileBackupIdentity(current.companyId) || binding.workspaceId !== runtime.workspaceId ||
          (readDesktopGrant !== undefined && desktopGrant?.bindingRevision !== binding.revision) ||
          binding.revision.length === 0 || binding.cloud.firebaseProjectId.length === 0 ||
          session.uid.length === 0 || session.generationId.length === 0 ||
          officeAccess.uid !== session.uid || officeAccess.actions.length !== 1 || officeAccess.actions[0] !== 'readCompany' ||
          !sameOfficeSource(officeAccess.source, binding.cloud)) return undefined;
      return { scope, localRevision };
    } catch {
      return undefined;
    }
  }

  return async (request: WorkReportLocalAuthorityRequest): ReturnType<typeof receiveWorkReportPage> => {
    const actor = request.actor;
    const denied = {
      status: 'rejectedPage', imported: 0, alreadyReceived: 0,
      failure: { stage: 'admission', reasonCode: 'WR_FETCH_ACCESS_DENIED' },
    } as const;
    if (!request.verifiedLocalSession || actor?.authenticationMode !== 'local' || actor.actorId !== 'local-owner') {
      return denied;
    }
    const isWriteWindowCurrent = options.maintenance.captureBusinessWriteWindow();
    if (isWriteWindowCurrent === undefined) return denied;
    let viewRevision: string | undefined;
    if (readDesktopGrant !== undefined) {
      try { viewRevision = desktopViewRevision(actor); } catch { return denied; }
      if (viewRevision === undefined) return denied;
    }
    let desktopGrant: DesktopWorkReportFetchGrant | undefined;
    try { desktopGrant = readDesktopGrant === undefined ? undefined : await queryDesktopGrant(actor); }
    catch (error) {
      if (error instanceof WorkReportReceptionError) return { ...denied, failure: error.detail };
      throw error;
    }
    if (!isWriteWindowCurrent()) return denied;
    const authorized = readAuthorizedScope(actor, desktopGrant, viewRevision);
    if (authorized === undefined) return denied;

    const { scope, localRevision } = authorized;
    const { revision, cloud } = scope.binding;
    const expectedCloud = { ...cloud };
    const { uid, generationId } = scope.session;
    let current = true;
    const isCurrent = () => {
      if (!current) return false;
      const active = readAuthorizedScope(actor, desktopGrant, viewRevision);
      current = active !== undefined && isWriteWindowCurrent() &&
        active.localRevision === localRevision &&
        active.scope.binding.revision === revision && sameOfficeSource(active.scope.binding.cloud, expectedCloud) &&
        active.scope.session.uid === uid && active.scope.session.generationId === generationId;
      return current;
    };
    const revalidateDesktopGrant = async () => {
      if (!isCurrent()) return false;
      const next = await queryDesktopGrant(actor);
      current = next?.revision === localRevision && next.bindingRevision === revision && isCurrent();
      return current;
    };
    const acquireWritePermit = async () => {
      if (!isCurrent()) return undefined;
      const permit = await queryDesktopGrant(actor, { revision: localRevision, bindingRevision: revision });
      const release = permit?.releaseWrite;
      try {
        if (permit?.releaseWrite !== undefined && permit.revision === localRevision && permit.bindingRevision === revision &&
            await revalidateDesktopGrant()) return release;
      } catch (error) { release?.(); throw error; }
      release?.();
      current = false;
      return undefined;
    };

    return receiveWorkReportPage(actor, {
      ...options.round,
      authorizeReception: () => ({
        companyId: actor.companyId,
        source: { environmentId: expectedCloud.environmentId, cloudCompanyId: expectedCloud.cloudCompanyId },
        writeScope: writer.writeScope,
        isCurrent,
        ...(readDesktopGrant === undefined ? {} : { acquireWritePermit }),
      }),
      readPage: readDesktopGrant === undefined ? () => scope.readPage() : async () => {
        const bytes = await scope.readPage();
        await revalidateDesktopGrant();
        return bytes;
      },
      parseJson: parseBoundedWorkReportJson,
      originals: writer,
    });
  };
}
