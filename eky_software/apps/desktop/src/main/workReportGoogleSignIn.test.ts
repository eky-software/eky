import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import * as https from 'node:https';
import type { RequestOptions } from 'node:https';
import { Readable } from 'node:stream';

import { OAuth2Client } from 'google-auth-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as browser from './workReportGoogleBrowserLogin.js';
import { createWorkReportGoogleSignIn } from './workReportGoogleSignIn.js';

vi.mock('node:https', async original => ({ ...await original<typeof https>(), request: vi.fn() }));
const clientId = '123-synthetic.apps.googleusercontent.com';
const firebaseProjectId = 'synthetic-project';
const uid = 'synthetic-office';
const firebaseApiKey = 'synthetic-project-api-key';
const nonce = 'a'.repeat(43);
const secret = 'synthetic+&=secret';
const googleEndpoint = 'https://oauth2.googleapis.com/token';
const firebaseEndpoint = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=' + firebaseApiKey;
const handoff = { status: 'codeReceived', authorizationCode: 'synthetic+&=code', clientId,
  codeVerifier: 'x'.repeat(43), nonce, redirectUri: 'http://127.0.0.1:12345/oauth/callback' } as const;
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
function googleToken(claims = {}) {
  const iat = Math.floor(Date.now() / 1000);
  const signed = encode({ kid: 'test', alg: 'RS256' }) + '.' +
    encode({ iss: 'accounts.google.com', iat, exp: iat + 650, aud: clientId, nonce, sub: 'synthetic-google', ...claims });
  return signed + '.' + sign('RSA-SHA256', Buffer.from(signed), keys.privateKey).toString('base64url');
}
const claims = { aud: firebaseProjectId, iss: 'https://securetoken.google.com/' + firebaseProjectId, sub: uid,
  firebase: { sign_in_provider: 'google.com' } };
function firebaseToken(overrides = {}) {
  return 'synthetic.' + encode({ ...claims, ...overrides }) + '.synthetic';
}
const firebase = { providerId: 'google.com', localId: uid, idToken: firebaseToken(), refreshToken: 'synthetic-refresh' };
function message(chunks: Buffer[], statusCode = 200, headers = {}, complete = true) {
  return Object.assign(Readable.from(chunks), {
    statusCode, headers: { 'content-type': 'application/json; charset=UTF-8', ...headers }, complete,
  }) as unknown as IncomingMessage;
}
const json = (value: unknown) => message([Buffer.from(JSON.stringify(value))]);
type Outbound = { url: string; options: RequestOptions; body: string };
type Provider = (call: Outbound) => IncomingMessage | Promise<IncomingMessage>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
let requests: Outbound[];
let googleReply: Provider;
let firebaseReply: Provider;
let readSecret: ReturnType<typeof vi.fn<(id: string) => Promise<string | undefined>>>;
let active: boolean;
let workspace: { signal: AbortSignal; isCurrent: () => boolean };
let controller: AbortController;
const transport = Object.getPrototypeOf(new OAuth2Client().transporter);
const certificate = { status: 200, data: { test: keys.publicKey.export({ type: 'spki', format: 'pem' }).toString() }, headers: new Headers() };
function normalEntry(openSystemBrowser: (url: string) => Promise<void> = async () => { throw Error('unexpected browser'); }) {
  return createWorkReportGoogleSignIn({ clientId, firebaseApiKey, firebaseProjectId, readDesktopClientSecret: readSecret, openSystemBrowser });
}
beforeEach(() => {
  requests = [];
  active = true;
  controller = new AbortController();
  workspace = { signal: controller.signal, isCurrent: () => active };
  readSecret = vi.fn(async () => secret);
  googleReply = () => json({ id_token: googleToken(), access_token: 'synthetic-unused' });
  firebaseReply = () => json(firebase);
  vi.spyOn(browser, 'createWorkReportGoogleBrowserLogin').mockReturnValue(async () => handoff);
  vi.spyOn(transport, '_defaultAdapter').mockResolvedValue(certificate);
  // All provider traffic stays in process. Unexpected hosts never reach the network.
  const fakeRequest = (url: URL | string, options: RequestOptions, received: (message: IncomingMessage) => void) => {
    const request = new EventEmitter();
    return Object.assign(request, { end(body: string) {
      const call = { url: String(url), body, options };
      requests.push(call);
      const provider = call.url === googleEndpoint ? googleReply : call.url === firebaseEndpoint ? firebaseReply : undefined;
      if (!provider) throw Error('unexpected host');
      void Promise.resolve().then(() => provider(call)).then(received, error => request.emit('error', error));
    } });
  };
  vi.mocked(https.request).mockImplementation(fakeRequest as unknown as typeof https.request);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('desktop main Google code exchange', () => {
  it('uses the actual browser callback, its S256 challenge and nonce, and the verified token alone at Firebase', async () => {
    vi.mocked(browser.createWorkReportGoogleBrowserLogin).mockRestore();
    let challenge = '';
    let redirectUri = '';
    let expectedGoogleToken = '';
    googleReply = call => {
      const form = new URLSearchParams(call.body);
      expect([...form.keys()].sort()).toEqual(['client_id','client_secret','code','code_verifier','grant_type','redirect_uri']);
      expect(Object.fromEntries(form)).toMatchObject({
        grant_type: 'authorization_code', client_id: clientId, client_secret: secret, code: handoff.authorizationCode, redirect_uri: redirectUri,
      });
      expect(createHash('sha256').update(form.get('code_verifier')!).digest('base64url')).toBe(challenge);
      return json({ id_token: expectedGoogleToken, access_token: 'synthetic-unused' });
    };
    const login = normalEntry(async raw => {
      const params = new URL(raw).searchParams;
      expect(params.get('code_challenge_method')).toBe('S256');
      challenge = params.get('code_challenge')!;
      expectedGoogleToken = googleToken({ nonce: params.get('nonce') });
      redirectUri = params.get('redirect_uri')!;
      const callback = new URL(redirectUri);
      if (callback.hostname !== '127.0.0.1') throw Error('unexpected callback');
      callback.searchParams.set('state', params.get('state')!);
      callback.searchParams.set('code', handoff.authorizationCode);
      const response = await fetch(callback, { redirect: 'error', signal: workspace.signal });
      await response.text();
    });
    expect(await login(workspace, uid)).toEqual({ status: 'firebaseCredentialsReceived', idToken: firebase.idToken, refreshToken: firebase.refreshToken });
    expect(readSecret).toHaveBeenCalledExactlyOnceWith(clientId);
    expect(requests.map(item => item.url)).toEqual([googleEndpoint, firebaseEndpoint]);
    const [googleRequest, firebaseRequest] = requests;
    expect(googleRequest!.options).toMatchObject({ method: 'POST', agent: false, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    expect(firebaseRequest!.options).toMatchObject({ method: 'POST', agent: false, headers: { 'Content-Type': 'application/json' } });
    expect(firebaseRequest!.options.signal).toBe(googleRequest!.options.signal);
    expect(JSON.parse(firebaseRequest!.body)).toEqual({ requestUri: 'http://localhost', returnSecureToken: true,
      postBody: new URLSearchParams({ id_token: expectedGoogleToken, providerId: 'google.com' }).toString() });
  });
  it.each([['nonce', { nonce: 'wrong' }], ['audience', { aud: 'wrong' }], ['issuer', { iss: 'wrong' }], ['expiry', { exp: 1 }]])(
    'rejects an actual SDK verification failure for %s before Firebase', async (_, bad) => {
      googleReply = () => json({ id_token: googleToken(bad as object) });
      expect(await normalEntry()(workspace, uid)).toEqual({ status: 'googleIdTokenRejected' });
      expect(requests.map(item => item.url)).toEqual([googleEndpoint]);
    });
  it('rejects a mismatched signature and contradictory Google error before Firebase', async () => {
    const signed = googleToken().split('.');
    signed[2] = Buffer.alloc(256, 9).toString('base64url');
    googleReply = () => json({ id_token: signed.join('.') });
    expect(await normalEntry()(workspace, uid)).toEqual({ status: 'googleIdTokenRejected' });
    googleReply = () => json({ error: 'synthetic', id_token: googleToken() });
    expect(await normalEntry()(workspace, uid)).toEqual({ status: 'tokenExchangeRejected' });
    expect(requests.map(item => item.url)).toEqual([googleEndpoint, googleEndpoint]);
  });
  it('accepts exactly 64 KiB of chunked JSON and ignores unused provider fields', async () => {
    const original = Buffer.from(JSON.stringify({ id_token: googleToken() }));
    googleReply = () => message([original, Buffer.alloc(65536 - original.length, ' ')]);
    expect(await normalEntry()(workspace, uid)).toEqual({ status: 'firebaseCredentialsReceived',
      idToken: firebase.idToken, refreshToken: firebase.refreshToken });
  });
  it('does not send credentials on a protected-store failure, denied callback, or missing expected UID', async () => {
    readSecret.mockRejectedValue(Error(secret));
    expect(await normalEntry()(workspace, uid)).toEqual({ status: 'tokenExchangeRejected' });
    vi.mocked(browser.createWorkReportGoogleBrowserLogin).mockReturnValue(async () => ({ status: 'providerRejected' }));
    expect(await normalEntry()(workspace, uid)).toEqual({ status: 'providerRejected' });
    expect(await normalEntry()(workspace, '')).toEqual({ status: 'tokenExchangeRejected' });
    expect(readSecret).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(0);
  });
  for (const stage of ['google', 'firebase']) {
    for (const [problem, getResponse] of [
      ['redirect', () => message([], 307, { location: 'https://example.invalid/' })],
      ['HTTP error', () => message([Buffer.from(secret)], 503)],
      ['malformed JSON', () => message([Buffer.from('!')])],
      ['oversize declared length', () => message([], 200, { 'content-length': '65537' })],
      ['oversize chunked stream', () => message([Buffer.alloc(32_768), Buffer.alloc(32_768), Buffer.alloc(1)])],
      ['truncated stream', () => message([], 200, {}, false)],
      ['unexpected encoding', () => message([], 200, { 'content-encoding': 'gzip' })],
      ['connection failure', () => { throw Error(secret); }],
    ] as const) {
      it('closes ' + stage + ' ' + problem + ' with no retry', async () => {
        if (stage === 'google') googleReply = getResponse; else firebaseReply = getResponse;
        expect(await normalEntry()(workspace, uid)).toEqual({ status: 'tokenExchangeRejected' });
        expect(requests.map(item => item.url)).toEqual(stage === 'google' ? [googleEndpoint] : [googleEndpoint, firebaseEndpoint]);
      });
    }
  }
  it.each([
    { localId: 'other' }, { providerId: 'other' }, { isNewUser: true }, { needConfirmation: true }, { pendingToken: 'pending' },
    { refreshToken: '' }, { idToken: 'broken' }, { idToken: firebaseToken({ sub: 'other' }) },
    { idToken: firebaseToken({ aud: 'other' }) }, { idToken: firebaseToken({ iss: 'other' }) },
    { idToken: firebaseToken({ firebase: { sign_in_provider: 'other' } }) },
  ])('closes an inconsistent or incomplete Firebase candidate %#', async changes => {
    firebaseReply = () => json({ ...firebase, ...changes });
    expect(await normalEntry()(workspace, uid)).toEqual({ status: 'tokenExchangeRejected' });
  });
  it('rechecks runtime generation after verification and before returning a candidate', async () => {
    vi.mocked(transport._defaultAdapter).mockImplementationOnce(async () => { active = false; return certificate; });
    expect(await normalEntry()(workspace, uid)).toEqual({ status: 'workspaceChanged' });
    expect(requests.map(item => item.url)).toEqual([googleEndpoint]);
    active = true;
    firebaseReply = () => { active = false; return json(firebase); };
    expect(await normalEntry()(workspace, uid)).toEqual({ status: 'workspaceChanged' });
  });
  it('cancels immediately, discards a late secret and excludes overlapping browser attempts', async () => {
    const entered = deferred<void>();
    const store = deferred<string>();
    readSecret.mockImplementationOnce(async () => { entered.resolve(); return store.promise; });
    const login = normalEntry();
    const pending = login(workspace, uid);
    await entered.promise;
    expect(await login(workspace, uid)).toEqual({ status: 'alreadyInProgress' });
    controller.abort();
    expect(await pending).toEqual({ status: 'cancelled' });
    store.resolve(secret);
    await new Promise(resolve => setImmediate(resolve));
    expect(requests).toHaveLength(0);
  });
  it('honors the same 30 seconds across Google, verifier and late Firebase responses', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout','performance'] });
    const receiving = deferred<void>();
    const late = deferred<IncomingMessage>();
    googleReply = () => { vi.advanceTimersByTime(19_000); return json({ id_token: googleToken() }); };
    vi.mocked(transport._defaultAdapter).mockImplementationOnce(async () => { vi.advanceTimersByTime(10_000); return certificate; });
    firebaseReply = async () => { receiving.resolve(); return late.promise; };
    const pending = normalEntry()(workspace, uid);
    await receiving.promise;
    expect(requests[1]!.options.signal!.aborted).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(await pending).toEqual({ status: 'expired' });
    expect(requests[1]!.options.signal!.aborted).toBe(true);
    late.resolve(json(firebase));
    expect(requests).toHaveLength(2);
  });
});
