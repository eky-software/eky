import { workReportFirebaseExpiry } from './workReportFirebaseClaims.js';

interface SetupOptions {
  uid: string;
  firebaseProjectId: string;
  cloudCompanyId: string;
  checkpoint: { isCurrent(): boolean };
  signal: AbortSignal;
}

// Main passes only the ID token from explicit office sign-in. Before the pair is
// confirmed, only ownerApprovalClient may start or confirm an owner intent.
export function createWorkReportOfficeSetupSession(options: SetupOptions, idToken: string) {
  const { uid, firebaseProjectId, cloudCompanyId, checkpoint } = options;
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, options.signal, AbortSignal.timeout(5 * 60_000)]);
  const expires = workReportFirebaseExpiry(idToken, uid, firebaseProjectId);
  function isCurrent() { return !signal.aborted && Date.now() < expires && checkpoint.isCurrent(); }
  if (!uid.length || uid.length > 128 || /[\u0000-\u001f\u007f]/u.test(uid) || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(firebaseProjectId) ||
      !/^[\w-]{1,128}$/u.test(cloudCompanyId) || !isCurrent()) throw Error('WORK_REPORT_SETUP_SESSION_UNAVAILABLE');
  const lease = Object.freeze({ purpose: 'ownerSetup' as const, uid, firebaseProjectId, cloudCompanyId, idToken, signal, isCurrent });
  return { readOfficeSession: () => isCurrent() ? lease : undefined, dispose: () => controller.abort() };
}
