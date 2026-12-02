import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';
import type { createWorkReportGoogleSignIn } from './workReportGoogleSignIn.js';
import { postWorkReportHttpsJson } from './workReportHttpsJson.js';
import type { WorkReportOwnerSetupPort } from './workReportOwnerSetup.js';

type OfficeSession = Readonly<{
  uid: string;
  firebaseProjectId: string;
  cloudCompanyId: string;
  idToken: string;
  signal: AbortSignal;
  isCurrent(): boolean;
}>;

type Options = Readonly<{
  // Main supplies this trusted deployment configuration, plus the office session captured for this workspace.
  firebaseProjectId: string;
  cloudCompanyId: string;
  readOfficeSession(): OfficeSession | undefined;
  freshGoogleSignIn: ReturnType<typeof createWorkReportGoogleSignIn>;
}>;

const maxEnvelopeBytes = 4096;
const unavailable = () => Error('WORK_REPORT_OWNER_CONFIRMATION_UNAVAILABLE');

export function createWorkReportOwnerApprovalClient(options: Options): WorkReportOwnerSetupPort['verifyApproval'] {
  const { firebaseProjectId, cloudCompanyId } = options;
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(firebaseProjectId) ||
      !/^[A-Za-z0-9_-]{1,128}$/u.test(cloudCompanyId)) throw unavailable();
  const endpoint = 'https://europe-north1-' + firebaseProjectId +
    '.cloudfunctions.net/ownerWorkspaceConfirmation/v1/owner/workspace-confirmations/';
  return async (intent, signal, workspaceCurrent, onApprovedCredentials) => {
    try {
      const session = options.readOfficeSession();
      if (!session || session.firebaseProjectId !== firebaseProjectId || session.cloudCompanyId !== cloudCompanyId) throw unavailable();
      const active = AbortSignal.any([signal, session.signal]);
      const isCurrent = () => !active.aborted && workspaceCurrent() && session.isCurrent();
      const body = JSON.stringify(intent);
      if (Buffer.byteLength(body) > maxEnvelopeBytes) throw unavailable();
      async function post(step: 'start' | 'confirm', idToken: string) {
        if (!isCurrent() || idToken.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(idToken)) throw unavailable();
        const deadline = AbortSignal.any([active, AbortSignal.timeout(30_000)]);
        const reply = await postWorkReportHttpsJson(endpoint + step, body, 'application/json', deadline,
          maxEnvelopeBytes, 'Bearer ' + idToken);
        if (deadline.aborted || !isCurrent() || !isPlainDataRecord(reply) || reply.responseVersion !== 1) throw unavailable();
        return reply;
      }

      const started = await post('start', session.idToken);
      if (!hasExactDataKeys(started, ['responseVersion', 'started']) || started.started !== true) throw unavailable();
      const fresh = await options.freshGoogleSignIn({ signal: active, isCurrent }, session.uid);
      if (fresh.status !== 'firebaseCredentialsReceived') throw unavailable();
      const reply = await post('confirm', fresh.idToken);
      if (!hasExactDataKeys(reply, ['responseVersion', 'action', 'intentVersion', 'intentDigest']) ||
          reply.action !== 'confirmWorkspacePair' || reply.intentVersion !== 2 || reply.intentDigest !== intent.intentDigest) throw unavailable();
      onApprovedCredentials?.({ idToken: fresh.idToken, refreshToken: fresh.refreshToken });
      return { action: reply.action, intentVersion: reply.intentVersion, intentDigest: reply.intentDigest };
    } catch {
      // Neither identity provider nor network exceptions may reach the renderer or logs.
      throw unavailable();
    }
  };
}
