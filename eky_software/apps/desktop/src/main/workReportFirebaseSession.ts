import { platform } from 'node:os';

import type { SafeStorageApi } from '../secrets/safeStorageStringProtector.js';
import { workReportFirebaseExpiry } from './workReportFirebaseClaims.js';
import { createWorkReportFirebaseCredentialStore, validWorkReportRefreshToken } from './workReportFirebaseCredentialStore.js';
import { refreshWorkReportFirebaseCredential, WorkReportFirebaseSessionError } from './workReportFirebaseRefresh.js';
import { parseWorkReportWorkspaceBinding, type WorkReportWorkspaceBindingV1 } from './workReportWorkspaceBinding.js';

export type WorkReportOfficeSession = Readonly<{
  purpose: 'confirmedOffice'; uid: string; cloudCompanyId: string; firebaseProjectId: string; idToken: string; signal: AbortSignal; isCurrent(): boolean;
}>;
type Terminal = 'session_revoked' | 'user_disabled' | 'user_unavailable' | 'sign_in_required';
type CheckSession = Omit<WorkReportOfficeSession, 'purpose'> & { readonly purpose: 'accessCheck' };
type Access = Readonly<{ uid: string; source: WorkReportWorkspaceBindingV1['cloud']; actions: readonly string[] }>;
type Options = Readonly<{
  // All fields are supplied by main from the installation, trusted pilot configuration,
  // pre-approved office identity, and workspaceBindingStore.capture() for the ready runtime.
  userDataRoot: string; safeStorage: SafeStorageApi; uid: string; firebaseApiKey: string; firebaseProjectNumber: string;
  confirmed: { binding: WorkReportWorkspaceBindingV1; isCurrent(): boolean }; signal: AbortSignal;
}>;

const fail = (code: ConstructorParameters<typeof WorkReportFirebaseSessionError>[0]): never => {
  throw new WorkReportFirebaseSessionError(code);
};

export function createWorkReportFirebaseSession(options: Options) {
  const binding = parseWorkReportWorkspaceBinding(options.confirmed.binding);
  if (platform() !== 'win32' || !binding || !options.confirmed.isCurrent() || options.signal.aborted ||
      !/^[1-9]\d{0,19}$/u.test(options.firebaseProjectNumber) || !/^[\w-]{1,256}$/u.test(options.firebaseApiKey) ||
      !options.uid.length || options.uid.length > 128 || /[\u0000-\u001f\u007f]/u.test(options.uid)) return fail('context_ended');
  const { uid } = options;
  const { firebaseProjectId, cloudCompanyId, environmentId } = binding.cloud;
  const store = createWorkReportFirebaseCredentialStore(options.userDataRoot, options.safeStorage, binding, uid);
  const disposed = new AbortController();
  let epoch = new AbortController();
  let active = AbortSignal.any([disposed.signal, options.signal, epoch.signal]);
  let memory: { lease: WorkReportOfficeSession; expires: number } | undefined;
  let refreshing: Promise<WorkReportOfficeSession> | undefined;
  let clearing: Promise<void> | undefined;
  let admitting = false;
  let terminal: Terminal | undefined;
  const issued = new WeakSet<WorkReportOfficeSession>();

  function isCurrent(signal: AbortSignal) {
    return !signal.aborted && signal === active && options.confirmed.isCurrent();
  }
  function assertCurrent(signal: AbortSignal) {
    if (!isCurrent(signal)) fail('context_ended');
  }
  function invalidate() {
    epoch.abort();
    memory = undefined;
    refreshing = undefined;
    epoch = new AbortController();
    active = AbortSignal.any([disposed.signal, options.signal, epoch.signal]);
  }
  function createLease(idToken: string, signal: AbortSignal, lifetimeMs = 3_600_000) {
    const expires = workReportFirebaseExpiry(idToken, uid, firebaseProjectId);
    const lease = Object.freeze({ purpose: 'confirmedOffice' as const, uid, cloudCompanyId, firebaseProjectId,
      idToken, signal, isCurrent: () => isCurrent(signal) });
    return { lease, expires: Math.min(expires, Date.now() + lifetimeMs) };
  }
  function readOfficeSession() {
    return memory && memory.expires > Date.now() + 30_000 && isCurrent(memory.lease.signal) ? memory.lease : undefined;
  }
  function stop(reason: Terminal): Promise<void> {
    if (clearing) return reason === 'sign_in_required' && terminal !== reason ?
      clearing.then(() => stop(reason)) : clearing;
    invalidate();
    terminal = reason;
    const signal = active;
    const check = () => assertCurrent(signal);
    const removal = reason === 'sign_in_required' ? store.clear(check) :
      store.block(reason, check).catch(async () => { check(); await store.clear(check); });
    clearing = removal.catch(() => {
      assertCurrent(signal);
      return fail('remove_failed');
    }).finally(() => { clearing = undefined; });
    return clearing;
  }

  async function refresh(signal: AbortSignal) {
    try {
      const stored = await store.read(() => assertCurrent(signal));
      assertCurrent(signal);
      if (typeof stored === 'object') { terminal = stored.blocked; return fail(terminal); }
      if (stored === undefined) return fail('sign_in_required');
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
      let credentials;
      try {
        credentials = await refreshWorkReportFirebaseCredential({ ...options, firebaseProjectId }, stored, deadline);
      } catch (error) {
        assertCurrent(signal);
        if (error instanceof WorkReportFirebaseSessionError &&
            (error.code === 'user_disabled' || error.code === 'user_unavailable' || error.code === 'sign_in_required')) {
          await stop(error.code);
        }
        throw error;
      }
      assertCurrent(signal);
      deadline.throwIfAborted();
      const updated = createLease(credentials.idToken, signal, credentials.lifetimeMs);
      function checkResponse() {
        deadline.throwIfAborted();
        assertCurrent(signal);
        if (updated.expires <= Date.now()) fail('temporarily_unavailable');
      }
      if (stored !== credentials.refreshToken) await store.write(credentials.refreshToken, checkResponse);
      checkResponse();
      memory = updated;
      issued.add(updated.lease);
      return updated.lease;
    } catch (error) {
      if (error instanceof WorkReportFirebaseSessionError) throw error;
      assertCurrent(signal);
      return fail('temporarily_unavailable');
    }
  }
  function getOfficeSession(): Promise<WorkReportOfficeSession> {
    if (!isCurrent(active)) return Promise.reject(new WorkReportFirebaseSessionError('context_ended'));
    if (terminal || admitting) return Promise.reject(new WorkReportFirebaseSessionError(terminal ?? 'temporarily_unavailable'));
    const cached = readOfficeSession();
    if (cached) return Promise.resolve(cached);
    if (!refreshing) {
      const signal = active;
      refreshing = refresh(signal).finally(() => { if (active === signal) refreshing = undefined; });
    }
    return refreshing;
  }

  return {
    readOfficeSession, getOfficeSession,
    // Only explicit login supplies initial credentials. Verify cloud access with these exact
    // credentials before committing anything, independently of local owner approval.
    async admit(credentials: { idToken: string; refreshToken: string },
      checkAccess: (session: CheckSession) => Promise<Access>, admissionCurrent: () => boolean = () => true) {
      if (admitting || clearing) return fail('temporarily_unavailable');
      assertCurrent(active);
      invalidate();
      const signal = active;
      admitting = true;
      try {
        if (!validWorkReportRefreshToken(credentials.refreshToken)) return fail('sign_in_required');
        const updated = createLease(credentials.idToken, signal);
        const access = await checkAccess(Object.freeze({ ...updated.lease, purpose: 'accessCheck' }));
        assertCurrent(signal);
        if (access.uid !== uid || access.source.firebaseProjectId !== firebaseProjectId ||
            access.source.environmentId !== environmentId || access.source.cloudCompanyId !== cloudCompanyId ||
            access.actions.length !== 1 || access.actions[0] !== 'readCompany') return fail('sign_in_required');
        function checkAdmission() {
          assertCurrent(signal);
          if (!admissionCurrent()) fail('context_ended');
          if (updated.expires <= Date.now()) fail('sign_in_required');
        }
        checkAdmission();
        await store.write(credentials.refreshToken, checkAdmission);
        checkAdmission();
        terminal = undefined;
        memory = updated;
        issued.add(updated.lease);
        return updated.lease;
      } catch (error) {
        if (error instanceof WorkReportFirebaseSessionError) throw error;
        assertCurrent(signal);
        return fail('temporarily_unavailable');
      } finally { admitting = false; }
    },
    async renewAfterUnauthorized(lease: WorkReportOfficeSession) {
      if (!issued.has(lease) || !isCurrent(lease.signal)) return fail('context_ended');
      // Several reads may reject the preceding token after its replacement has arrived.
      if (memory?.lease === lease) memory = undefined;
      return getOfficeSession();
    },
    async rejectSession(lease: WorkReportOfficeSession, reason: Exclude<Terminal, 'sign_in_required'>) {
      if (!issued.has(lease) || !isCurrent(lease.signal)) return fail('context_ended');
      await stop(reason);
    },
    logout: () => stop('sign_in_required'),
    dispose() { disposed.abort(); invalidate(); },
  };
}
