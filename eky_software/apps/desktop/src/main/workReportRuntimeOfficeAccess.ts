import { createNativeDigestSigner, createOfficeDeviceProver } from './officeDeviceProof.js';
import type { SafeStorageApi } from '../secrets/safeStorageStringProtector.js';
import { createWorkReportFirebaseSession, type WorkReportOfficeSession } from './workReportFirebaseSession.js';
import { WorkReportFirebaseSessionError } from './workReportFirebaseRefresh.js';
import type { createWorkReportGoogleSignIn } from './workReportGoogleSignIn.js';
import { createWorkReportLiveOfficeOpen } from './workReportLiveOfficeOpen.js';
import { createWorkReportOfficeReadClient } from './workReportOfficeReadClient.js';
import { createWorkReportOfficeSetupSession } from './workReportOfficeSetupSession.js';
import type { WorkReportPilotOfficeProfile } from './workReportPilotOfficeAccess.js';
import { sameWorkReportWorkspace, type ReadyWorkReportWorkspaceRuntime } from './workReportWorkspaceBinding.js';
import type { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';

type Store = ReturnType<typeof createWorkReportWorkspaceBindingStore>;
type Binding = NonNullable<ReturnType<Store['capture']>>;
type Checkpoint = NonNullable<ReturnType<Store['captureOwnerSetupCheckpoint']>>;
type Context = { signal: AbortSignal; isCurrent(): boolean };
type Credentials = { idToken: string; refreshToken: string };
type Options = {
  officeDevice?: { policy: import('./officeDeviceProof.js').OfficeDevicePolicy; signerPath: string; checkSigner(): Promise<void> };
  profile: WorkReportPilotOfficeProfile; userDataRoot: string; safeStorage: SafeStorageApi;
  signIn: ReturnType<typeof createWorkReportGoogleSignIn>; signal: AbortSignal;
  readReadyRuntime(): ReadyWorkReportWorkspaceRuntime | undefined;
  captureBinding: Store['capture'];
};

export function createWorkReportRuntimeOfficeAccess(options: Options) {
  const { profile } = options;
  const device = options.officeDevice;
  const nativeSigner = device && createNativeDigestSigner(device.signerPath);
  const deviceProver = device && nativeSigner && createOfficeDeviceProver({
    ...device.policy, environmentId: profile.environmentId, firebaseProjectId: profile.firebaseProjectId,
    cloudCompanyId: profile.cloudCompanyId,
    audience: 'https://europe-north1-' + profile.firebaseProjectId + '.cloudfunctions.net/officeReportRead',
  }, async (digest, signal) => {
    await device.checkSigner();
    if (signal.aborted) throw new Error('office_device_unavailable');
    return nativeSigner(digest, signal);
  });
  const office = createWorkReportOfficeReadClient({ ...profile, deviceProver });
  const closed = new AbortController();
  const signal = AbortSignal.any([closed.signal, options.signal]);
  let setup: ReturnType<typeof createWorkReportOfficeSetupSession> | undefined;
  let bound: { capture: Binding; session: ReturnType<typeof createWorkReportFirebaseSession> } | undefined;
  function fail(): never { throw new WorkReportFirebaseSessionError('context_ended'); }
  function currentBinding() {
    const selected = options.captureBinding();
    const ready = options.readReadyRuntime();
    if (signal.aborted || !selected || !ready || !selected.isCurrent() || !sameWorkReportWorkspace(selected.binding, ready)) return undefined;
    const { cloud } = selected.binding;
    return cloud.environmentId === profile.environmentId && cloud.firebaseProjectId === profile.firebaseProjectId &&
      cloud.cloudCompanyId === profile.cloudCompanyId ? selected : undefined;
  }
  function sessionFor(capture: Binding) {
    if (bound?.capture.isCurrent() && bound.capture.binding.revision === capture.binding.revision) return bound.session;
    bound?.session.dispose();
    const session = createWorkReportFirebaseSession({ userDataRoot: options.userDataRoot, safeStorage: options.safeStorage,
      uid: profile.uid, firebaseApiKey: profile.firebaseApiKey, firebaseProjectNumber: profile.firebaseProjectNumber, confirmed: capture, signal });
    bound = { capture, session };
    return session;
  }
  function reportSession() {
    const capture = currentBinding();
    if (!profile.officeReadServiceReady || !capture) return fail();
    return sessionFor(capture);
  }
  function readOfficeSession() {
    if (signal.aborted) return undefined;
    return setup?.readOfficeSession() ?? (currentBinding() && bound?.session.readOfficeSession());
  }
  function endOwnerSetup() { setup?.dispose(); setup = undefined; }
  const sessions = {
    readOfficeSession, endOwnerSetup,
    async restoreForOwner() {
      if (!profile.ownerConfirmationServiceReady || signal.aborted) return fail();
      if (readOfficeSession()) return true;
      const capture = currentBinding();
      if (!capture || !profile.officeReadServiceReady) return false;
      try { await sessionFor(capture).getOfficeSession(); return true; }
      catch (error) {
        if (error instanceof WorkReportFirebaseSessionError && (error.code === 'sign_in_required' || error.code === 'session_revoked')) return false;
        throw error;
      }
    },
    async beginOwnerSetup(checkpoint: Checkpoint, context: Context) {
      endOwnerSetup();
      const active = AbortSignal.any([signal, context.signal]);
      const isCurrent = () => !active.aborted && context.isCurrent() && checkpoint.isCurrent();
      if (!profile.ownerConfirmationServiceReady || !isCurrent()) return fail();
      const candidate = await options.signIn({ signal: active, isCurrent }, profile.uid);
      if (!isCurrent() || candidate.status !== 'firebaseCredentialsReceived') return fail();
      setup = createWorkReportOfficeSetupSession({ ...profile, checkpoint: { isCurrent }, signal: active }, candidate.idToken);
    },
    async admitAfterConfirmation(credentials: Credentials, selected: Binding, context: Context) {
      const capture = currentBinding();
      if (!profile.officeReadServiceReady || !capture || !selected.isCurrent() ||
          capture.binding.revision !== selected.binding.revision || context.signal.aborted || !context.isCurrent()) return fail();
      const isCurrent = () => !context.signal.aborted && context.isCurrent() && selected.isCurrent();
      await sessionFor(capture).admit(credentials, lease => office.checkAccess(lease, context), isCurrent);
    },
    getOfficeSession: () => reportSession().getOfficeSession(),
    renewAfterUnauthorized: (lease: WorkReportOfficeSession) => reportSession().renewAfterUnauthorized(lease),
    rejectSession: (lease: WorkReportOfficeSession, reason: 'session_revoked' | 'user_disabled' | 'user_unavailable') =>
      reportSession().rejectSession(lease, reason),
    logout: () => reportSession().logout(),
    dispose() { closed.abort(); endOwnerSetup(); bound?.session.dispose(); bound = undefined; },
  };
  return {
    ...sessions,
    createFetchOpener(captureGrant: Parameters<typeof createWorkReportLiveOfficeOpen>[0]['captureGrant'],
      acceptsOpeningDocument: (value: string) => boolean) {
      return createWorkReportLiveOfficeOpen({ sessions, signal, reader: office, readReadyRuntime: options.readReadyRuntime,
        captureBinding: options.captureBinding, captureGrant, acceptsOpeningDocument });
    },
  };

}
