import { generateKeyPairSync, sign } from 'node:crypto';

import { OAuth2Client } from 'google-auth-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkReportGoogleBrowserLogin } from './workReportGoogleBrowserLogin.js';
import { createWorkReportGoogleIdTokenVerifier } from './workReportGoogleIdTokenVerifier.js';

const clientId = '123-synthetic.apps.googleusercontent.com';
const nonce = Buffer.alloc(32, 7).toString('base64url');
const handoff = { status: 'codeReceived', authorizationCode: 'synthetic', clientId,
  codeVerifier: 'synthetic', redirectUri: 'http://127.0.0.1:4567/oauth/callback', nonce } as const;
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const certificates = { synthetic: keys.publicKey.export({ type: 'spki', format: 'pem' }).toString() };
const verify = createWorkReportGoogleIdTokenVerifier(clientId);
const lifetime = () => ({ signal: AbortSignal.timeout(30_000), isCurrent: () => true });
const seconds = () => Math.floor(Date.now() / 1000);
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function token(overrides: Record<string, unknown> = {}, key = keys.privateKey, alg = 'RS256') {
  const header = encode({ alg, kid: 'synthetic' });
  const claims = encode({ iss: 'https://accounts.google.com', aud: clientId, sub: 'synthetic-sub',
    iat: seconds() - 30, exp: seconds() + 600, nonce, ...overrides });
  const signed = header + '.' + claims;
  return signed + '.' + sign('RSA-SHA256', Buffer.from(signed), key).toString('base64url');
}

// Intercept only certificate I/O. The SDK still parses the certificate response and verifies the JWT.
const transportPrototype = Object.getPrototypeOf(new OAuth2Client().transporter);
let certificateRequests = 0;
beforeEach(() => {
  certificateRequests = 0;
  vi.spyOn(transportPrototype, '_defaultAdapter').mockImplementation(async (...args: unknown[]) => {
    const opts = args[0] as {url: URL, method?: string, redirect: string, maxContentLength: number,
      retryConfig: {retry: number}, signal: AbortSignal, headers: Headers};
    if (String(opts.url) !== 'https://www.googleapis.com/oauth2/v1/certs' || (opts.method ?? 'GET') !== 'GET' ||
        opts.redirect !== 'error' || opts.retryConfig.retry !== 0 || opts.maxContentLength !== 64 * 1024 ||
        !opts.signal || opts.headers.has('authorization')) throw Error('Unexpected certificate request');
    certificateRequests++;
    return { status: 200, data: certificates, headers: new Headers() };
  });
});
afterEach(() => { vi.restoreAllMocks(); });

describe('main Google ID-token verifier', () => {
  it.each(['https://accounts.google.com', 'accounts.google.com'])('accepts the Google issuer %s', async iss => {
    expect(await verify(token({ iss, azp: clientId }), handoff, lifetime())).toBe('verified');
    expect(certificateRequests).toBe(1);
  });

  it('binds a verified ID token to the nonce from the actual loopback browser return', async () => {
    let browserNonce: string | null = null;
    const exchange = lifetime();
    const browserLogin = createWorkReportGoogleBrowserLogin({ clientId, async openSystemBrowser(rawUrl) {
      const authorization = new URL(rawUrl);
      browserNonce = authorization.searchParams.get('nonce');
      const callback = new URL(authorization.searchParams.get('redirect_uri')!);
      if (callback.hostname !== '127.0.0.1') throw Error('Unexpected callback host');
      callback.searchParams.set('code', 'synthetic-code');
      callback.searchParams.set('state', authorization.searchParams.get('state')!);
      const response = await fetch(callback, { redirect: 'error', signal: exchange.signal });
      await response.text();
    } });
    const result = await browserLogin(exchange);
    if (result.status !== 'codeReceived') throw Error(result.status);
    expect(await verify(token({ nonce: browserNonce }), result, exchange)).toBe('verified');
    expect(await verify(token(), result, exchange)).toBe('googleIdTokenRejected');
  });

  it('uses the configured audience even if a handoff carries a different client', async () => {
    const other = '456-synthetic.apps.googleusercontent.com';
    expect(await verify(token({ aud: other }), { ...handoff, clientId: other }, lifetime())).toBe('googleIdTokenRejected');
    expect(certificateRequests).toBe(0);
    expect(() => createWorkReportGoogleIdTokenVerifier('')).toThrow('WORK_REPORT_GOOGLE_CLIENT_ID_INVALID');
  });

  it.each([
    ['another recipient', { aud: 'other' }], ['another authorized party', { azp: 'other' }],
    ['another issuer', { iss: 'example.invalid' }], ['a universe domain as issuer', { iss: 'googleapis.com' }],
    ['another nonce', { nonce: '0'.repeat(43) }], ['missing nonce', { nonce: undefined }],
    ['missing subject', { sub: undefined }], ['expired', { exp: seconds() - 1 }],
    ['future issue', { iat: seconds() + 60 }], ['malformed issue time', { iat: String(seconds() - 60) }],
    ['missing expiry', { exp: undefined }], ['long future expiration', { exp: seconds() + 90000 }],
  ] as const)('rejects %s', async (_case, claims) => {
    expect(await verify(token(claims), handoff, lifetime())).toBe('googleIdTokenRejected');
  });

  it('checks the signature and algorithm and suppresses provider error details', async () => {
    expect(await verify(token({}, otherKeys.privateKey), handoff, lifetime())).toBe('googleIdTokenRejected');
    expect(await verify(token({}, keys.privateKey, 'unsupported'), handoff, lifetime())).toBe('googleIdTokenRejected');
    const raw = token();
    vi.mocked(transportPrototype._defaultAdapter).mockRejectedValue(Error(raw));
    expect(await verify(raw, handoff, lifetime())).toBe('googleIdTokenRejected');
  });

  it('rejects missing, oversized or malformed input before certificate I/O', async () => {
    for (const value of [undefined, null, 1, {}, '', 'synthetic', 'a.b.c' + 'x'.repeat(65536)]) {
      expect(await verify(value, handoff, lifetime())).toBe('googleIdTokenRejected');
    }
    expect(await verify(token(), { ...handoff, nonce: '' }, lifetime())).toBe('googleIdTokenRejected');
    expect(certificateRequests).toBe(0);
  });

  it('rejects cancelled, changed and late handoffs', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await verify(token(), handoff, { signal: controller.signal, isCurrent: () => true })).toBe('googleIdTokenRejected');
    expect(await verify(token(), handoff, { ...lifetime(), isCurrent: () => false })).toBe('googleIdTokenRejected');
    expect(certificateRequests).toBe(0);
    const isCurrent = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    expect(await verify(token(), handoff, { ...lifetime(), isCurrent })).toBe('googleIdTokenRejected');
    const pending = new AbortController();
    vi.mocked(transportPrototype._defaultAdapter).mockImplementationOnce(async () => {
      pending.abort();
      return { status: 200, data: certificates, headers: new Headers() };
    });
    expect(await verify(token(), handoff, { signal: pending.signal, isCurrent: () => true })).toBe('googleIdTokenRejected');
  });
});
