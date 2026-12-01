import type { WorkReportFetchAuthority } from '../modules/workReports/application/workReportFetchAdmission.js';
import type { WorkReportLocalAuthorityRequest } from '../modules/workReports/application/workReportLocalAuthority.js';
import type { ReadDesktopWorkReportFetchGrant } from './workReportReceptionComposition.js';

export interface AdmittedWorkReportFetch {
  readonly workspaceId: string;
  readonly generationId: string;
  readonly viewRevision: string;
  readonly grantRevision: string;
  readonly bindingRevision: string;
}

/** The HTTP actor comes from runtimeTrust. Workspace and grants come from the backend's private main channel. */
export function createWorkReportFetchAuthority(options: {
  readonly generationId: string;
  readView(request: WorkReportLocalAuthorityRequest): { workspaceId: string; revision: string } | undefined;
  captureWriteWindow(): (() => boolean) | undefined;
  readGrant: ReadDesktopWorkReportFetchGrant;
}) {
  const admissions = new WeakMap<WorkReportFetchAuthority, AdmittedWorkReportFetch>();
  let lastWindow: (() => boolean) | undefined;
  let windowGeneration = 0;
  let grantRead = 0;
  let lastPublishedRead = 0;
  let grantEpoch = 0;
  let published: { signature: string; epoch: number } | undefined;
  async function authorize(request: WorkReportLocalAuthorityRequest): Promise<WorkReportFetchAuthority | undefined> {
    const actor = request.actor;
    if (!request.verifiedLocalSession || actor?.actorId !== 'local-owner' || actor.authenticationMode !== 'local') return undefined;
    if (!lastWindow?.()) {
      lastWindow = options.captureWriteWindow();
      if (lastWindow) windowGeneration++;
    }
    const window = lastWindow;
    if (!window) return undefined;
    const view = options.readView(request);
    if (!view) return undefined;
    const sameView = () => {
      if (!window()) return false;
      const latest = options.readView(request);
      return latest !== undefined && latest.workspaceId === view.workspaceId && latest.revision === view.revision;
    };
    const { workspaceId } = view;
    const { generationId } = options;
    const read = ++grantRead;
    const grant = await options.readGrant({ workspaceId, generationId, actorId: actor.actorId, companyId: actor.companyId });
    if (!sameView() || read < lastPublishedRead) return undefined;
    lastPublishedRead = read;
    if (!grant) {
      published = undefined;
      return undefined;
    }
    const signature = JSON.stringify([actor.actorId, actor.companyId, workspaceId, generationId, windowGeneration,
      view.revision, grant.revision, grant.bindingRevision]);
    if (published?.signature !== signature) published = { signature, epoch: ++grantEpoch };
    const lease = published;
    const admitted: AdmittedWorkReportFetch = Object.freeze({
      workspaceId, generationId, viewRevision: view.revision, grantRevision: grant.revision, bindingRevision: grant.bindingRevision,
    });
    const scope = Object.freeze({ key: String(lease.epoch), isCurrent: () => published === lease && sameView() });
    admissions.set(scope, admitted);
    return scope;
  }
  return { authorize, snapshot: (authority: WorkReportFetchAuthority) => admissions.get(authority) };
}
