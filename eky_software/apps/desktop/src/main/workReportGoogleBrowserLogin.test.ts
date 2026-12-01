import { createHash } from 'node:crypto';
import { request, type IncomingHttpHeaders, type RequestOptions } from 'node:http';
import { connect, createServer } from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWorkReportGoogleBrowserLogin } from './workReportGoogleBrowserLogin.js';

const clientId = '123456-synthetic.apps.googleusercontent.com';
const controllers: AbortController[] = [];

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.abort();
  vi.useRealTimers();
});

describe('Work Reports Google browser return', () => {
  it('bounds Google authorization to code, state, nonce, S256 and the bound loopback socket', async () => {
    const login = prepareLogin();
    const attempt = await login.begin();
    const authorizeUrl = attempt.authorizeUrl;
    const redirectUri = attempt.redirect;
    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(authorizeUrl.searchParams.get('client_id')).toBe(clientId);
    expect(authorizeUrl.searchParams.get('response_type')).toBe('code');
    expect(authorizeUrl.searchParams.get('scope')).toBe('openid email');
    expect(authorizeUrl.searchParams.get('prompt')).toBe('select_account');
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(redirectUri.origin).toBe(`http://127.0.0.1:${redirectUri.port}`);
    expect(redirectUri.pathname).toBe('/oauth/callback');
    expect(Number(redirectUri.port)).toBeGreaterThan(0);
    expect([...authorizeUrl.searchParams.keys()].sort()).toEqual([
      'client_id', 'code_challenge', 'code_challenge_method', 'nonce', 'prompt', 'redirect_uri', 'response_type', 'scope', 'state',
    ]);

    const successfulReturn = callbackUrl(attempt);
    successfulReturn.searchParams.set('iss', 'https://accounts.google.com');
    successfulReturn.searchParams.set('scope', 'openid email https://www.googleapis.com/auth/userinfo.email');
    successfulReturn.searchParams.set('authuser', '0');
    successfulReturn.searchParams.set('prompt', 'none');
    const response = await send(successfulReturn);
    expect(response.status).toBe(200);
    expect(response.headers).toMatchObject({
      'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close',
    });
    expect(response.body).toBe('Palaa EKY-sovellukseen. Voit sulkea tämän välilehden.');

    const result = await attempt.result;
    expect(result).toMatchObject({ status: 'codeReceived', authorizationCode: '4/synthetic-code', clientId,
      nonce: authorizeUrl.searchParams.get('nonce'), redirectUri: redirectUri.href });
    if (result.status !== 'codeReceived') throw new Error('Expected synthetic code');
    expect(result.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect([result.nonce, result.codeVerifier, attempt.state]).toEqual(expect.arrayContaining([
      expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u),
    ]));
    expect(new Set([result.nonce, result.codeVerifier, attempt.state]).size).toBe(3);
    expect(authorizeUrl.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(result.codeVerifier, 'ascii').digest('base64url'),
    );
    await expectPortReleased(redirectUri);
    await expect(send(successfulReturn)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  it('rejects foreign targets, duplicate fields, body, bad state and oversized requests before consuming the attempt', async () => {
    const attempt = await prepareLogin().begin();
    const valid = callbackUrl(attempt);
    const path = valid.pathname + valid.search;
    const cases = [
      { method: 'POST' },
      { method: 'HEAD' },
      { headers: { Host: 'localhost:' + valid.port } },
      { headers: { Host: '127.0.0.1:' + (Number(valid.port) + 1) } },
      { headers: { 'Content-Length': '0' } },
      { headers: { 'Content-Length': '4', Expect: '100-continue' }, body: 'data' },
      { headers: { 'Transfer-Encoding': 'chunked' }, body: 'data' },
      { path: '/oauth/other' + valid.search },
      { path: '/oauth/%63allback' + valid.search },
      { path: valid.href },
      { path: path + '#fragment' },
      { path: path + '&%73tate=' + attempt.state },
      { path: path + '&code=other' },
      { path: path + '&extra=1&extra=2' },
      { path: path + '&error=access_denied' },
      { path: path + '&scope=%F0%80%80%80' },
      { path: path + '&scope=' + 'A'.repeat(2049) },
      { path: path + '&id_token=synthetic' },
      { path: path + '&iss=https%3A%2F%2Finvalid.example' },
      { path: valid.pathname + '?code=synthetic' },
      { path: valid.pathname + '?state=' + 'a'.repeat(43) + '&code=synthetic' },
    ];
    for (const { body, ...options } of cases) {
      const response = await send(valid, options, body);
      expect(response.status).toBe(400);
      expect(response.body).not.toContain(attempt.state);
      expect(response.body).not.toContain('synthetic');
    }
    expect(await rawRequest(valid, `GET ${path} HTTP/1.1\r\nHost: ${valid.host}\r\nHost: ${valid.host}\r\n\r\n`))
      .toContain('HTTP/1.1 400');
    expect(await rawRequest(valid, `GET ${path}&a=${'a'.repeat(8192)} HTTP/1.1\r\nHost: ${valid.host}\r\n\r\n`)).toBe('');
    expect(await rawRequest(valid, `GET ${path} HTTP/1.1\r\nHost: ${valid.host}\r\nX-Long: ${'a'.repeat(8192)}\r\n\r\n`)).toBe('');
    expect((await send(valid)).status).toBe(200);
    expect(await attempt.result).toMatchObject({ status: 'codeReceived' });
    await expectPortReleased(valid);
  });

  it('consumes at most one callback and admits only one attempt for its main owner', async () => {
    const login = prepareLogin();
    const attempt = await login.begin();
    expect(await login.run(lifetime().workspace)).toEqual({ status: 'alreadyInProgress' });
    const winner = callbackUrl(attempt, 'first');
    const competing = callbackUrl(attempt, 'second');

    const responses = await Promise.allSettled([send(winner), send(competing)]);
    expect(responses.filter(item => item.status === 'fulfilled' && item.value.status === 200)).toHaveLength(1);
    const index = responses.findIndex(item => item.status === 'fulfilled' && item.value.status === 200);
    expect(await attempt.result).toMatchObject({ status: 'codeReceived', authorizationCode: ['first', 'second'][index] });
    await expectPortReleased(attempt.redirect);

    const fresh = await login.begin();
    expect(fresh.state).not.toBe(attempt.state);
    expect(fresh.authorizeUrl.searchParams.get('nonce')).not.toBe(attempt.authorizeUrl.searchParams.get('nonce'));
    expect(fresh.authorizeUrl.searchParams.get('code_challenge')).not.toBe(attempt.authorizeUrl.searchParams.get('code_challenge'));
    const oldState = callbackUrl(fresh);
    oldState.searchParams.set('state', attempt.state);
    expect((await send(oldState)).status).toBe(400);
    fresh.controller.abort();
    expect(await fresh.result).toEqual({ status: 'cancelled' });
    await expectPortReleased(fresh.redirect);
  });

  it('closes for a state-matched Google denial without returning input text or a code', async () => {
    const attempt = await prepareLogin().begin();
    const denied = new URL(attempt.redirect);
    denied.search = new URLSearchParams({ state: attempt.state, error: 'access_denied', error_description: 'synthetic <script>' }).toString();
    const response = await send(denied);
    expect(response.status).toBe(400);
    expect(response.body).not.toContain('synthetic');
    expect(await attempt.result).toEqual({ status: 'providerRejected' });
    await expectPortReleased(attempt.redirect);
  });

  it('rejects workspace replacement both before admission and before handoff', async () => {
    let current = true;
    const attempt = await prepareLogin().begin(() => current);
    current = false;
    expect((await send(callbackUrl(attempt))).status).toBe(400);
    expect(await attempt.result).toEqual({ status: 'workspaceChanged' });
    await expectPortReleased(attempt.redirect);

    const isCurrent = vi.fn().mockReturnValue(false)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true);
    const duringClose = await prepareLogin().begin(isCurrent);
    expect((await send(callbackUrl(duringClose))).status).toBe(200);
    expect(await duringClose.result).toEqual({ status: 'workspaceChanged' });
    await expectPortReleased(duringClose.redirect);
  });

  it('closes synchronously initiated cancellation, including a cancellation while bind is pending', async () => {
    const open = vi.fn(async () => {});
    const run = createWorkReportGoogleBrowserLogin({ clientId, openSystemBrowser: open });
    const { workspace, controller } = lifetime();
    const pending = run(workspace);
    controller.abort();
    expect(await pending).toEqual({ status: 'cancelled' });
    expect(open).not.toHaveBeenCalled();
    expect(await run(workspace)).toEqual({ status: 'cancelled' });
  });

  it('closes a cancelled or expired attempt and outstanding incomplete request sockets', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const attempt = await prepareLogin().begin();
    const socket = connect(Number(attempt.redirect.port), '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => { socket.write('GET /oauth/'); resolve(); });
      socket.once('error', reject);
    });
    const closed = new Promise<void>(resolve => socket.once('close', () => resolve()));
    await vi.advanceTimersByTimeAsync(5000);
    await closed;
    await vi.advanceTimersByTimeAsync(295000);
    expect(await attempt.result).toEqual({ status: 'expired' });
    await expectPortReleased(attempt.redirect);
  });

  it('closes the listener when system browser launch fails', async () => {
    let redirect: URL | undefined;
    const open = vi.fn(async (url: string) => {
      redirect = new URL(new URL(url).searchParams.get('redirect_uri')!);
      throw new Error('Private synthetic browser exception');
    });
    const run = createWorkReportGoogleBrowserLogin({ clientId, openSystemBrowser: open });
    expect(await run(lifetime().workspace)).toEqual({ status: 'browserUnavailable' });
    expect(open).toHaveBeenCalledOnce();
    expect(redirect).toBeDefined();
    await expectPortReleased(redirect!);
  });
});

function lifetime(isCurrent = () => true) {
  const controller = new AbortController();
  controllers.push(controller);
  return { controller, workspace: { signal: controller.signal, isCurrent } };
}

function prepareLogin() {
  let opened: (url: URL) => void;
  const run = createWorkReportGoogleBrowserLogin({
    clientId,
    async openSystemBrowser(url) { opened(new URL(url)); },
  });
  return {
    run,
    async begin(isCurrent?: () => boolean) {
      const { controller, workspace } = lifetime(isCurrent);
      const browser = new Promise<URL>(resolve => { opened = resolve; });
      const result = run(workspace);
      const authorizeUrl = await Promise.race([browser, result.then(() => {
        throw new Error('Attempt closed before opening browser');
      })]);
      return { authorizeUrl, redirect: new URL(authorizeUrl.searchParams.get('redirect_uri')!),
        state: authorizeUrl.searchParams.get('state')!, result, controller };
    },
  };
}

function callbackUrl(attempt: Awaited<ReturnType<ReturnType<typeof prepareLogin>['begin']>>, code = '4/synthetic-code') {
  const url = new URL(attempt.redirect);
  url.search = new URLSearchParams({ state: attempt.state, code }).toString();
  return url;
}

function send(url: URL, options?: RequestOptions, body?: string) {
  return new Promise<{ status: number | undefined; headers: IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const outgoing = request(url, { agent: false, ...options }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { text += chunk; });
      response.once('end', () => resolve({ status: response.statusCode, headers: response.headers, body: text }));
      response.once('error', reject);
    });
    outgoing.once('error', reject);
    outgoing.end(body);
  });
}

function rawRequest(url: URL, data: string) {
  return new Promise<string>((resolve, reject) => {
    const socket = connect(Number(url.port), '127.0.0.1');
    let response = '';
    socket.setEncoding('utf8');
    socket.once('connect', () => socket.write(data));
    socket.on('data', (chunk: string) => { response += chunk; });
    socket.once('close', () => resolve(response));
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ECONNRESET') reject(error);
    });
  });
}

function expectPortReleased(url: URL) {
  return new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen({ host: '127.0.0.1', port: Number(url.port), exclusive: true }, () => {
      probe.close(error => { if (error === undefined) resolve(); else reject(error); });
    });
  });
}
