import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MessageBoxOptions, MessageBoxReturnValue } from 'electron';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDesktopProfilePaths } from '../runtime/desktopProfilePaths.js';
import { deriveWorkspaceRoot } from '../workspaces/registry/deriveWorkspaceRoot.js';
import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import { createWorkReportOwnerApprovalClient } from './workReportOwnerApprovalClient.js';
import { createWorkReportOwnerSetup } from './workReportOwnerSetup.js';
import * as httpsJson from './workReportHttpsJson.js';
import * as reader from './workReportOfficeReadClient.js';
import { createWorkReportRuntimeOfficeAccess } from './workReportRuntimeOfficeAccess.js';
import type { createWorkReportGoogleSignIn } from './workReportGoogleSignIn.js';
import { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';
import { createWorkReportWorkspaceFetchGrantStore } from './workReportWorkspaceFetchGrantStore.js';

vi.mock('node:os', async original => ({ ...await original<typeof import('node:os')>(), platform: () => 'win32' }));
const profile = { uid: 'synthetic-office', clientId: '123-synthetic.apps.googleusercontent.com', firebaseProjectId: 'demo-office',
  firebaseProjectNumber: '123456', cloudCompanyId: 'cloud-company', environmentId: 'demo-office', firebaseApiKey: 'synthetic',
  displayName: 'Pilotti Oy', ownerConfirmationServiceReady: true, officeReadServiceReady: true };
const cloud = { environmentId: profile.environmentId, firebaseProjectId: profile.firebaseProjectId, cloudCompanyId: profile.cloudCompanyId };
const runtime = { workspaceId: validateWorkspaceId('11111111-1111-4111-8111-111111111111'), generationId: 'generation-one',
  localCompanyId: 'local-company', lineageIdentity: { formatVersion: 1 as const, profileId: 'a'.repeat(64) } };
let root: string;
let live = true;
function credentials(sequence: number) {
  const iat = Math.floor(Date.now() / 1000);
  const payload = { iat, exp: iat + 3600, sub: profile.uid, aud: profile.firebaseProjectId,
    iss: 'https://securetoken.google.com/' + profile.firebaseProjectId, firebase: { sign_in_provider: 'google.com' } };
  return { status: 'firebaseCredentialsReceived' as const,
    idToken: 'synthetic.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.' + sequence,
    refreshToken: 'synthetic-refresh-' + sequence };
}
beforeEach(async () => {
  live = true; root = await mkdtemp(join(tmpdir(), 'eky-office-runtime-'));
  const work = deriveWorkspaceRoot(root, runtime.workspaceId, 1).workspaceRoot;
  await mkdir(createDesktopProfilePaths(work).runtimeRoot, { recursive: true });
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); vi.restoreAllMocks(); });
function fixture() {
  const events: string[] = [], protectedValues = new Map<string, string>();
  const readReadyRuntime = () => live ? runtime : undefined;
  const binding = createWorkReportWorkspaceBindingStore({ userDataPath: root, workspaceId: runtime.workspaceId, readReadyRuntime });
  const grant = createWorkReportWorkspaceFetchGrantStore({ userDataPath: root, workspaceId: runtime.workspaceId, captureBinding: binding.capture });
  const access = vi.fn<ReturnType<typeof reader.createWorkReportOfficeReadClient>['checkAccess']>(async lease => {
    events.push('access'); expect(lease.purpose).toBe('accessCheck');
    return { source: cloud, uid: profile.uid, actions: ['readCompany'] };
  });
  vi.spyOn(reader, 'createWorkReportOfficeReadClient').mockReturnValue({ checkAccess: access, readPage: vi.fn() });
  let count = 0;
  const signIn = vi.fn<ReturnType<typeof createWorkReportGoogleSignIn>>(async (context, uid) => {
    expect(context.isCurrent()).toBe(true); expect(uid).toBe(profile.uid); events.push('signIn'); return credentials(++count);
  });
  const lifetime = new AbortController();
  const office = createWorkReportRuntimeOfficeAccess({ profile, userDataRoot: root, readReadyRuntime,
    captureBinding: binding.capture, signIn, signal: lifetime.signal, safeStorage: {
      isEncryptionAvailable: () => true, isAsyncEncryptionAvailable: async () => true,
      async encryptStringAsync(value) { const bytes = randomBytes(16); protectedValues.set(bytes.toString('hex'), value); return bytes; },
      async decryptStringAsync(bytes) { return { result: protectedValues.get(bytes.toString('hex'))!, shouldReEncrypt: false }; },
    } });
  const http = vi.spyOn(httpsJson, 'postWorkReportHttpsJson').mockImplementation(async (url, body, _ct, _sig, _max, auth) => {
    const isStart = String(url).endsWith('/start'); events.push(isStart ? 'start' : 'confirm');
    expect(auth?.endsWith(isStart ? '.1' : '.2')).toBe(true);
    return isStart ? { responseVersion: 1, started: true } :
      { responseVersion: 1, action: 'confirmWorkspacePair', intentVersion: 2, intentDigest: JSON.parse(body).intentDigest };
  });
  const verifyApproval = createWorkReportOwnerApprovalClient({ ...profile, readOfficeSession: office.readOfficeSession, freshGoogleSignIn: signIn });
  const prompt = vi.fn<(options: MessageBoxOptions) => Promise<MessageBoxReturnValue>>(async options => {
    events.push(options.checkboxLabel ? 'pairDialog' : 'signInDialog');
    expect(options.detail).toContain('Paikallinen yritys\nPaikallinen Oy\n\nPilviyritys\nPilotti Oy');
    return { response: 1, checkboxChecked: true };
  });
  const owner = createWorkReportOwnerSetup({ binding, fetchGrant: grant, readReadyRuntime, office,
    readLocalCompanyName: async () => 'Paikallinen Oy', showConfirmation: prompt, port: { readCloudCompany: () => profile, verifyApproval } });
  return { office, owner, binding, grant, lifetime, prompt, access, signIn, http, events, protectedValues };
}
it('requires separate visible office and owner sign-ins, then checks access before publishing the second credential', async () => {
  const f = fixture();
  expect(f.office.readOfficeSession()).toBeUndefined();
  expect(await f.owner.open()).toEqual({ status: 'confirmed', fetchGranted: true });
  expect(f.events).toEqual(['signInDialog', 'signIn', 'pairDialog', 'start', 'signIn', 'confirm', 'access']);
  expect([...f.protectedValues.values()]).toHaveLength(1);
  expect(JSON.parse([...f.protectedValues.values()][0]!)).toMatchObject({ refreshToken: 'synthetic-refresh-2' });
  const lease = await f.office.getOfficeSession();
  expect(f.office.readOfficeSession()).toBe(lease); expect(lease.purpose).toBe('confirmedOffice');
  expect(await f.office.getOfficeSession()).toBe(lease); expect(f.signIn).toHaveBeenCalledTimes(2);
  live = false;
  expect(lease.isCurrent()).toBe(false); expect(f.office.readOfficeSession()).toBeUndefined();
  f.lifetime.abort();
});
it('cancels the sign-in prompt without sending a request, opening Google or persisting a grant', async () => {
  const f = fixture(); f.prompt.mockResolvedValueOnce({ response: 0, checkboxChecked: false });
  expect(await f.owner.open()).toEqual({ status: 'cancelled' });
  expect(f.signIn).not.toHaveBeenCalled(); expect(f.http).not.toHaveBeenCalled(); expect(f.binding.capture()).toBeUndefined();
});
it('discards setup credentials when the pair is cancelled after the first explicit sign-in', async () => {
  const f = fixture(); f.prompt.mockResolvedValueOnce({ response: 1, checkboxChecked: false })
    .mockResolvedValueOnce({ response: 0, checkboxChecked: true });
  expect(await f.owner.open()).toEqual({ status: 'cancelled' }); expect(f.signIn).toHaveBeenCalledTimes(1);
  expect(f.office.readOfficeSession()).toBeUndefined(); expect(f.access).not.toHaveBeenCalled();
  expect((await readdir(root)).filter(p => p.endsWith('.dat'))).toEqual([]);
});
it('retains the confirmed pair but denies persistence and local fetch after cloud membership rejection', async () => {
  const f = fixture(); f.access.mockRejectedValueOnce(Error('forbidden'));
  expect(await f.owner.open()).toEqual({ status: 'bindingConfirmedFetchUnavailable' });
  expect(f.binding.capture()?.isCurrent()).toBe(true); expect(f.protectedValues.size).toBe(0);
  expect(f.grant.capture({ actorId: 'local-owner', companyId: runtime.localCompanyId })).toBeUndefined();
});
it('honors unchecked local fetch permission without retaining a refresh token or making access requests', async () => {
  const f = fixture(); f.prompt.mockResolvedValue({ response: 1, checkboxChecked: false });
  expect(await f.owner.open()).toEqual({ status: 'confirmed', fetchGranted: false });
  expect(f.access).not.toHaveBeenCalled(); expect(f.protectedValues.size).toBe(0);
});
it('drops the candidate if runtime authority changes during the access check', async () => {
  const f = fixture(); f.access.mockImplementationOnce(async () => {
    live = false; return { source: cloud, uid: profile.uid, actions: ['readCompany'] };
  });
  expect(await f.owner.open()).toEqual({ status: 'bindingConfirmedFetchUnavailable' }); expect(f.protectedValues.size).toBe(0);
  expect(f.office.readOfficeSession()).toBeUndefined();
});
