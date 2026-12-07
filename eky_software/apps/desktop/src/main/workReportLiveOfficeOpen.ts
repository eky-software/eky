import { randomUUID } from 'node:crypto';

import { validProjection, type OpenMainOfficeCapability } from '../runtime/workReportOfficeScope.js';
import { WorkReportOfficeReadError, type createWorkReportOfficeReadClient } from './workReportOfficeReadClient.js';
import { createWorkReportOfficeRoundPageReader } from './workReportOfficeRoundPageReader.js';
import { sameWorkReportWorkspace, type ReadyWorkReportWorkspaceRuntime } from './workReportWorkspaceBinding.js';
import type { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';
import type { createWorkReportWorkspaceFetchGrantStore } from './workReportWorkspaceFetchGrantStore.js';

type Sessions = Parameters<typeof createWorkReportOfficeRoundPageReader>[1];
type Options = {
  sessions: Sessions;
  reader: ReturnType<typeof createWorkReportOfficeReadClient>;
  signal: AbortSignal;
  captureBinding: ReturnType<typeof createWorkReportWorkspaceBindingStore>['capture'];
  captureGrant: ReturnType<typeof createWorkReportWorkspaceFetchGrantStore>['capture'];
  readReadyRuntime(): ReadyWorkReportWorkspaceRuntime | undefined;
  acceptsOpeningDocument(value: string): boolean;
};

/** Main-only attachment to the verified backend start. The document is needed at open;
 * completion, including background pages, belongs to the captured workspace and office session. */
export function createWorkReportLiveOfficeOpen(options: Options): OpenMainOfficeCapability {
  const sessionEpochs = new WeakMap<AbortSignal, string>();
  return async (_operationId, operationSignal, document) => {
    if (!document || !options.acceptsOpeningDocument(document) || operationSignal.aborted || options.signal.aborted) return undefined;
    const ready = options.readReadyRuntime();
    const binding = options.captureBinding();
    if (!ready || !binding?.isCurrent() || !sameWorkReportWorkspace(binding.binding, ready)) return undefined;
    const value = binding.binding;
    const grant = options.captureGrant({ actorId: 'local-owner', companyId: value.localCompanyId });
    if (!grant?.isCurrent() || grant.bindingRevision !== value.revision) return undefined;
    function localCurrent() {
      const now = options.readReadyRuntime();
      return !operationSignal.aborted && !options.signal.aborted && now !== undefined && ready !== undefined &&
        now.generationId === ready.generationId && sameWorkReportWorkspace(now, ready) &&
        binding?.isCurrent() === true && grant?.isCurrent() === true;
    }
    const openingLocalCurrent = () => localCurrent() && options.acceptsOpeningDocument(document);
    function failIfOpeningCurrent(error: unknown): undefined {
      if (openingLocalCurrent()) throw error;
      return undefined;
    }
    let lease;
    try {
      lease = await options.sessions.getOfficeSession();
    } catch (error) {
      return failIfOpeningCurrent(error);
    }
    const signal = AbortSignal.any([operationSignal, options.signal, lease.signal]);
    const isCurrent = () => !signal.aborted && localCurrent() && lease.isCurrent();
    const openingCurrent = () => isCurrent() && options.acceptsOpeningDocument(document);
    if (!openingCurrent() || lease.purpose !== 'confirmedOffice' || lease.firebaseProjectId !== value.cloud.firebaseProjectId ||
        lease.cloudCompanyId !== value.cloud.cloudCompanyId) return undefined;
    let officeAccess;
    try {
      officeAccess = await options.reader.checkAccess(lease, { signal, isCurrent: openingCurrent });
    } catch (error) {
      const wasCurrent = openingCurrent();
      let failure: unknown = error;
      if (isCurrent() && error instanceof WorkReportOfficeReadError &&
          (error.code === 'session_revoked' || error.code === 'user_disabled' || error.code === 'user_unavailable')) {
        try {
          await options.sessions.rejectSession(lease, error.code);
        } catch (sessionFailure) {
          failure = sessionFailure;
        }
      }
      if (!wasCurrent) return undefined;
      return failIfOpeningCurrent(failure);
    }
    if (!openingCurrent()) return undefined;
    let generationId = sessionEpochs.get(lease.signal);
    if (!generationId) { generationId = randomUUID(); sessionEpochs.set(lease.signal, generationId); }
    const scope = {
      runtime: { workspaceId: ready.workspaceId, generationId: ready.generationId },
      binding: { workspaceId: value.workspaceId, revision: value.revision, localCompanyId: value.localCompanyId,
        profileId: value.lineageIdentity.profileId, cloud: value.cloud },
      session: { uid: lease.uid, generationId }, officeAccess,
    };
    if (!validProjection(scope)) return undefined;
    const read = createWorkReportOfficeRoundPageReader(lease, options.sessions, options.reader, isCurrent);
    return { scope, signal, isCurrent, readPage: (cursor, pageSignal, rejectTerminal) =>
      read(cursor, AbortSignal.any([signal, pageSignal]), rejectTerminal) };
  };
}
