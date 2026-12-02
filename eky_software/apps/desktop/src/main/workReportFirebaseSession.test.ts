import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { copyFile, mkdtemp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import * as https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkReportFirebaseSession } from './workReportFirebaseSession.js';
import { createWorkReportOfficeSetupSession } from './workReportOfficeSetupSession.js';
import { parseWorkReportWorkspaceBinding } from './workReportWorkspaceBinding.js';

vi.mock('node:os', async original => ({ ...await original<typeof import('node:os')>(), platform: () => 'win32' }));
vi.mock('node:https', async original => ({ ...await original<typeof https>(), request: vi.fn() }));
const cloud = { environmentId: 'test', firebaseProjectId: 'demo-office', cloudCompanyId: 'company-a' };
const binding = parseWorkReportWorkspaceBinding({ formatVersion: 1, revision: '11111111-1111-4111-8111-111111111111',
  workspaceId: '22222222-2222-4222-8222-222222222222', localCompanyId: 'company-a',
  lineageIdentity: { formatVersion: 1, profileId: 'a'.repeat(64) }, cloud })!;
const uid = 'synthetic-office';
const original = 'synthetic-first-refresh';
const rotated = 'synthetic+rotated&refresh';
const access = { uid, source: cloud, actions: ['readCompany'] };
const key = randomBytes(32);
let root: string;
let live: boolean;
let available: boolean;
let plaintexts: string[];
let requests: Array<{url: string; body: string; options: https.RequestOptions}>;
let reply: () => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
function token(claims = {}, signature = 'initial') {
  const iat = Math.floor(Date.now() / 1000);
  return 'synthetic.' + Buffer.from(JSON.stringify({ sub: uid, aud: cloud.firebaseProjectId,
    iss: 'https://securetoken.google.com/' + cloud.firebaseProjectId,
    firebase: { sign_in_provider: 'google.com' }, iat, exp: iat + 3600, ...claims })).toString('base64url') + '.' + signature;
}
const success = (overrides = {}) => ({ status: 200, body: { user_id: uid, project_id: '123456', token_type: 'Bearer',
  expires_in: '3600', id_token: token({}, 'renewed'), refresh_token: rotated, ...overrides } });
const safeStorage = {
  isEncryptionAvailable: () => available, isAsyncEncryptionAvailable: async () => available,
  async encryptStringAsync(value: string) {
    plaintexts.push(value);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const result = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), result]);
  },
  async decryptStringAsync(bytes: Buffer) {
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return { shouldReEncrypt: false, result: Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString() };
  },
};

const session = (options: Partial<Parameters<typeof createWorkReportFirebaseSession>[0]> = {}) =>
  createWorkReportFirebaseSession({ userDataRoot: root, uid, firebaseApiKey: 'test-key', firebaseProjectNumber: '123456',
    confirmed: { binding, isCurrent: () => live }, signal: new AbortController().signal, safeStorage, ...options });
const credentials = () => ({ idToken: token(), refreshToken: original });
const admit = (s: ReturnType<typeof session>) => s.admit(credentials(), async () => access);
const disk = async () => join(root, (await readdir(root))[0]!);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'eky-session-'));
  available = live = true;
  requests = []; plaintexts = []; reply = success;
  vi.mocked(https.request).mockImplementation(((url: URL, options: https.RequestOptions,
    receive: (res: IncomingMessage) => void) => {
    const request = new EventEmitter();
    return Object.assign(request, { end(body: string) {
      requests.push({ url: String(url), body, options });
      void Promise.resolve().then(reply).then(({ status, body: payload }) => {
        const result = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), { complete: true, statusCode: status,
          headers: { 'content-type': 'application/json', location: 'https://elsewhere.invalid/' } });
        receive(result as unknown as IncomingMessage);
      }, error => request.emit('error', error));
    } });
  }) as unknown as typeof https.request);
});
afterEach(async () => { await rm(root, { force: true, recursive: true }); vi.restoreAllMocks(); });

describe('confirmed office session', () => {
  it('exposes only the in-memory owner start/confirm lease before the pair exists', async () => {
    const setup = createWorkReportOfficeSetupSession({ uid, ...cloud, checkpoint: { isCurrent: () => live },
      signal: new AbortController().signal }, token());
    const first = setup.readOfficeSession()!;
    expect(first.purpose).toBe('ownerSetup');
    expect(Object.keys(setup).sort()).toEqual(['dispose', 'readOfficeSession']);
    expect(await readdir(root)).toEqual([]);
    live = false;
    expect(first.isCurrent()).toBe(false);
    expect(setup.readOfficeSession()).toBeUndefined();
    setup.dispose();
    expect(first.signal.aborted).toBe(true);
    expect(requests).toHaveLength(0);
  });
  it('admits the exact checked token and serves ordinary reads, then renews once after restart', async () => {
    const first = session();
    const userSignIn = vi.fn(credentials);
    const initial = userSignIn();
    const checkAccess = vi.fn(async () => access);
    const lease = await first.admit(initial, checkAccess);
    expect(checkAccess).toHaveBeenCalledExactlyOnceWith({ ...lease, purpose: 'accessCheck' });
    expect(await Promise.all([first.getOfficeSession(), first.getOfficeSession()])).toEqual([lease, lease]);
    expect(first.readOfficeSession()).toBe(lease);
    expect(requests).toHaveLength(0);
    expect(JSON.parse(plaintexts[0]!)).toMatchObject({ refreshToken: original });
    expect(plaintexts.join('')).not.toContain(initial.idToken);
    const slot = await disk();
    expect(await readFile(slot)).not.toContain(Buffer.from(original));
    first.dispose();
    expect(lease.isCurrent()).toBe(false);

    const restarted = session();
    const [a, b] = await Promise.all([restarted.getOfficeSession(), restarted.getOfficeSession()]);
    expect(a).toBe(b);
    expect(a.idToken).not.toBe(initial.idToken);
    expect(await restarted.getOfficeSession()).toBe(a);
    expect(userSignIn).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ url: 'https://securetoken.googleapis.com/v1/token?key=test-key',
      options: { method: 'POST', agent: false, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } });
    expect(Object.fromEntries(new URLSearchParams(requests[0]!.body))).toEqual({ grant_type: 'refresh_token', refresh_token: original });
    expect(JSON.parse(plaintexts[1]!)).toMatchObject({ refreshToken: rotated });
    const renewed = await Promise.all([restarted.renewAfterUnauthorized(a), restarted.renewAfterUnauthorized(a)]);
    expect(renewed[0]).toBe(renewed[1]);
    expect(await restarted.renewAfterUnauthorized(a)).toBe(renewed[0]);
    expect(requests).toHaveLength(2);
    expect(new URLSearchParams(requests[1]!.body).get('refresh_token')).toBe(rotated);
  });
  it('refreshes at expiry once for concurrent callers, with no new sign-in', async () => {
    const s = session();
    const iat = Math.floor(Date.now() / 1000);
    await s.admit({ idToken: token({ iat: iat - 3580, exp: iat + 20 }), refreshToken: original }, async () => access);
    expect(s.readOfficeSession()).toBeUndefined();
    expect(await Promise.all([s.getOfficeSession(), s.getOfficeSession()])).toEqual([
      expect.objectContaining({ purpose: 'confirmedOffice' }), expect.objectContaining({ purpose: 'confirmedOffice' }),
    ]);
    expect(requests).toHaveLength(1);
  });
  it('checks server-confirmed UID, pair and permission before writing', async () => {
    for (const invalid of [{ ...access, uid: 'wrong' }, { ...access, source: { ...cloud, cloudCompanyId: 'wrong' } },
      { ...access, source: { ...cloud, environmentId: 'wrong' } }, { ...access, actions: [] }]) {
      await expect(session().admit(credentials(), async () => invalid)).rejects.toMatchObject({ code: 'sign_in_required' });
    }
    expect(await readdir(root)).toEqual([]);
  });
  it('never uses a record from a different binding, workspace, company, project, lineage, revision or UID', async () => {
    const first = session();
    await admit(first);
    first.dispose();
    const originalBytes = await readFile(await disk());
    const otherId = '33333333-3333-4333-8333-333333333333';
    for (const change of [{ workspaceId: otherId }, { revision: otherId }, { localCompanyId: 'other' },
      { lineageIdentity: { ...binding.lineageIdentity, profileId: 'f'.repeat(64) } },
      { cloud: { ...cloud, environmentId: 'other' } }, { cloud: { ...cloud, firebaseProjectId: 'other-project' } },
      { cloud: { ...cloud, cloudCompanyId: 'other' } }]) {
      await expect(session({ confirmed: { binding: parseWorkReportWorkspaceBinding({ ...binding, ...change })!,
        isCurrent: () => true } }).getOfficeSession()).rejects.toMatchObject({ code: 'sign_in_required' });
    }
    const other = session({ uid: 'other' });
    await expect(other.getOfficeSession()).rejects.toMatchObject({ code: 'sign_in_required' });
    expect(requests).toHaveLength(0);
    await other.admit({ idToken: token({ sub: 'other' }), refreshToken: rotated }, async () => ({ ...access, uid: 'other' }));
    const files = await readdir(root);
    await Promise.all(files.map(path => writeFile(join(root, path), originalBytes)));
    await expect(session({ uid: 'other' }).getOfficeSession()).rejects.toMatchObject({ code: 'temporarily_unavailable' });
    expect(requests).toHaveLength(0);
  });
  it.each(['session_revoked', 'user_disabled', 'user_unavailable'] as const)('rejects a server-confirmed %s without renewal', async reason => {
    const s = session();
    const previous = await admit(s);
    await s.rejectSession(previous, reason);
    expect(previous.signal.aborted).toBe(true);
    await expect(s.getOfficeSession()).rejects.toMatchObject({ code: reason });
    await expect(session().getOfficeSession()).rejects.toMatchObject({ code: reason });
    expect(JSON.parse(plaintexts.at(-1)!)).not.toHaveProperty('refreshToken');
    expect(requests).toHaveLength(0);
  });
  it.each([['USER_DISABLED', 'user_disabled'], ['USER_NOT_FOUND', 'user_unavailable'], ['TOKEN_EXPIRED', 'sign_in_required'],
    ['INVALID_REFRESH_TOKEN', 'sign_in_required']])('stops an authenticated Secure Token %s response', async (provider, code) => {
    const s = session(); const lease = await admit(s);
    reply = () => ({ status: 400, body: { error: { code: 400, message: provider } } });
    await expect(s.renewAfterUnauthorized(lease)).rejects.toMatchObject({ code });
    await expect(s.getOfficeSession()).rejects.toMatchObject({ code });
    await expect(session().getOfficeSession()).rejects.toMatchObject({ code });
    expect(requests).toHaveLength(1);
  });
  it.each([['service', () => ({ status: 503, body: {} })], ['redirect', () => ({ status: 307, body: {} })],
    ['network', () => { throw Error(original); }], ['invalid body', () => ({ status: 400, body: { error: { message: 'USER_DISABLED' } } })],
    ['wrong uid', () => success({ user_id: 'wrong' })], ['wrong project', () => success({ project_id: '999' })],
    ['wrong issuer', () => success({ id_token: token({ iss: 'wrong' }) })],
    ['wrong subject', () => success({ id_token: token({ sub: 'wrong' }) })],
    ['expired', () => success({ id_token: token({ exp: 1 }) })]] as const)('retains protected data and fails closed on %s', async (_, provider) => {
    const s = session(); const lease = await admit(s);
    const path = await disk(), before = await readFile(path);
    reply = provider;
    await expect(s.renewAfterUnauthorized(lease)).rejects.toMatchObject({ message: 'temporarily_unavailable' });
    expect(await readFile(path)).toEqual(before);
    expect(s.readOfficeSession()).toBeUndefined();
    reply = success;
    await expect(s.getOfficeSession()).resolves.toMatchObject({ uid });
    expect(requests).toHaveLength(2);
  });
});

describe('disposal and protected storage', () => {
  it.each(['logout', 'switch'] as const)('suppresses a late renewal after %s', async action => {
    const s = session(); const lease = await admit(s);
    const before = await readFile(await disk());
    const started = gate(), complete = gate();
    reply = async () => { started.resolve(); await complete.promise; return success(); };
    const pending = s.renewAfterUnauthorized(lease);
    await started.promise;
    if (action === 'logout') await s.logout();
    else { live = false; s.dispose(); }
    expect(lease.isCurrent()).toBe(false);
    complete.resolve();
    await expect(pending).rejects.toMatchObject({ code: 'context_ended' });
    if (action === 'logout') expect(await readdir(root)).toEqual([]);
    else expect(await readFile(await disk())).toEqual(before);
    expect(plaintexts).toHaveLength(1);
  });
  it('does not publish rotation if logout wins while safeStorage is encrypting', async () => {
    const s = session(); const lease = await admit(s);
    const began = gate(), released = gate();
    const originalEncrypt = safeStorage.encryptStringAsync.bind(safeStorage);
    vi.spyOn(safeStorage, 'encryptStringAsync').mockImplementationOnce(async plain => {
      began.resolve(); await released.promise; return originalEncrypt(plain);
    });
    const pending = s.renewAfterUnauthorized(lease);
    await began.promise;
    await s.logout();
    released.resolve();
    await expect(pending).rejects.toMatchObject({ code: 'context_ended' });
    expect(await readdir(root)).toEqual([]);
  });
  it('retains the encrypted record on safeStorage failure and never stores plaintext', async () => {
    available = false;
    await expect(admit(session())).rejects.toMatchObject({ code: 'temporarily_unavailable' });
    expect(await readdir(root)).toEqual([]);
    available = true; const first = session(); await admit(first); first.dispose();
    available = false;
    await expect(session().getOfficeSession()).rejects.toMatchObject({ code: 'temporarily_unavailable' });
    expect(requests).toHaveLength(0);
    expect(plaintexts).toHaveLength(1);
  });
  it('reports failure to remove and retries logout; interrupted publication is never promoted', async () => {
    const s = session(); await admit(s);
    const path = await disk(); await copyFile(path, path + '.next');
    await expect(session().getOfficeSession()).rejects.toMatchObject({ code: 'temporarily_unavailable' });
    await rename(path, path + '.held'); await mkdir(path);
    await expect(s.logout()).rejects.toMatchObject({ code: 'remove_failed' });
    await expect(s.getOfficeSession()).rejects.toMatchObject({ code: 'sign_in_required' });
    await rm(path, { recursive: true }); await rename(path + '.held', path);
    await s.logout();
    expect(await readdir(root)).toEqual([]);
  });
});
