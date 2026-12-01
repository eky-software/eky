import { readWorkReportFirebaseClaims } from './workReportFirebaseClaims.js';
import { createWorkReportGoogleBrowserLogin, type WorkReportGoogleBrowserResult } from './workReportGoogleBrowserLogin.js';
import { createWorkReportGoogleIdTokenVerifier } from './workReportGoogleIdTokenVerifier.js';
import { exchangeWorkReportGoogleCode, exchangeWorkReportGoogleCredential } from './workReportTokenEndpoint.js';

type WorkspaceLifetime = Parameters<ReturnType<typeof createWorkReportGoogleBrowserLogin>>[0];
type ExchangeLifetime = WorkspaceLifetime & { requireCurrent: () => void };
type ExchangeFailure = 'tokenExchangeRejected' | 'googleIdTokenRejected' | 'expired' | 'cancelled' | 'workspaceChanged';
type FirebaseCandidate = Readonly<{
  // Private main handoff for server-side identity, membership and workspace checks.
  status: 'firebaseCredentialsReceived'; idToken: string; refreshToken: string;
}>;
type ExchangeResult = FirebaseCandidate | { status: ExchangeFailure };
type SignInResult = Exclude<WorkReportGoogleBrowserResult, { status: 'codeReceived' }> | ExchangeResult;

type MainOptions = Readonly<{
  clientId: string;
  firebaseApiKey: string;
  firebaseProjectId: string;
  readDesktopClientSecret: (expectedClientId: string) => Promise<string | undefined>;
  openSystemBrowser: (url: string) => Promise<void>;
}>;

const exchangeTimeoutMs = 30_000;

export function createWorkReportGoogleSignIn(options: MainOptions) {
  const { clientId, firebaseProjectId, firebaseApiKey, readDesktopClientSecret } = options;
  const browser = createWorkReportGoogleBrowserLogin(options);
  const verify = createWorkReportGoogleIdTokenVerifier(clientId);
  if (typeof firebaseProjectId !== 'string' || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(firebaseProjectId) ||
      typeof firebaseApiKey !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/u.test(firebaseApiKey)) throw Error('WORK_REPORT_FIREBASE_CONFIGURATION_INVALID');
  let busy = false;
  return async (workspace: WorkspaceLifetime, expectedUid: string): Promise<SignInResult> => {
    if (busy) return { status: 'alreadyInProgress' };
    if (typeof expectedUid !== 'string' || !expectedUid.length || expectedUid.length > 128 ||
        /[\u0000-\u001f\u007f]/u.test(expectedUid)) return { status: 'tokenExchangeRejected' };
    busy = true;
    try {
      const handoff = await browser(workspace);
      if (handoff.status !== 'codeReceived') return handoff;
      return await withExchangeDeadline(workspace, async lifetime => {
        const { signal, requireCurrent } = lifetime;
        requireCurrent();
        const secret = await readDesktopClientSecret(clientId);
        requireCurrent();
        if (typeof secret !== 'string' || !/^[\x21-\x7e]{1,2048}$/u.test(secret)) return { status: 'tokenExchangeRejected' };
        const google = await exchangeWorkReportGoogleCode(new URLSearchParams({
          grant_type: 'authorization_code', code: handoff.authorizationCode, client_id: clientId,
          client_secret: secret, redirect_uri: handoff.redirectUri, code_verifier: handoff.codeVerifier,
        }), signal);
        requireCurrent();
        if (google.error !== undefined) return { status: 'tokenExchangeRejected' };
        const googleIdToken = google.id_token;
        if (typeof googleIdToken !== 'string' || await verify(googleIdToken, handoff, lifetime) !== 'verified') {
          return { status: 'googleIdTokenRejected' };
        }
        requireCurrent();
        const firebase = await exchangeWorkReportGoogleCredential(googleIdToken, firebaseApiKey, signal);
        requireCurrent();
        return readFirebaseCandidate(firebase, expectedUid, firebaseProjectId);
      });
    } catch {
      return { status: 'tokenExchangeRejected' };
    } finally {
      busy = false;
    }
  };
}

async function withExchangeDeadline(workspace: WorkspaceLifetime, run: (lifetime: ExchangeLifetime) => Promise<ExchangeResult>): Promise<ExchangeResult> {
  const expires = performance.now() + exchangeTimeoutMs;
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), exchangeTimeoutMs);
  const signal = AbortSignal.any([workspace.signal, deadline.signal]);
  function unavailable(): ExchangeFailure | undefined {
    if (workspace.signal.aborted) return 'cancelled';
    if (deadline.signal.aborted || performance.now() >= expires) return 'expired';
    try {
      if (workspace.isCurrent()) return undefined;
    } catch { /* Lost runtime authority. */ }
    return 'workspaceChanged';
  }
  const isCurrent = () => unavailable() === undefined;
  function requireCurrent() {
    if (!isCurrent()) throw Error('TOKEN_EXCHANGE_ENDED');
  }
  // The protected store and verifier can settle after cancellation. Stop waiting now
  // and make their continuations recheck the same abort signal and runtime generation.
  let cancelWait!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    cancelWait = () => reject(Error('TOKEN_EXCHANGE_ENDED'));
    signal.addEventListener('abort', cancelWait, { once: true });
  });
  try {
    const result = await Promise.race([stopped, run({ signal, isCurrent, requireCurrent })]);
    const failure = unavailable();
    return failure ? { status: failure } : result;
  } catch {
    return { status: unavailable() ?? 'tokenExchangeRejected' };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancelWait);
    deadline.abort();
  }
}

function readFirebaseCandidate(body: Record<string, unknown>, uid: string, projectId: string): FirebaseCandidate {
  const { idToken, refreshToken } = body;
  if (body.providerId !== 'google.com' || body.localId !== uid ||
      (body.isNewUser !== undefined && body.isNewUser !== false) ||
      (body.needConfirmation !== undefined && body.needConfirmation !== false) ||
      (body.needEmail !== undefined && body.needEmail !== false) ||
      body.errorMessage !== undefined || body.pendingToken !== undefined || body.mfaPendingCredential !== undefined ||
      body.tenantId !== undefined ||
      typeof refreshToken !== 'string' || !/^[\x21-\x7e]+$/u.test(refreshToken) ||
      typeof idToken !== 'string' || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(idToken)) {
    throw Error('FIREBASE_CREDENTIAL_REJECTED');
  }
  readWorkReportFirebaseClaims(idToken, uid, projectId);
  return { status: 'firebaseCredentialsReceived', idToken, refreshToken };
}
