import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { net, protocol } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { maximumBackendRequestBodyBytes } from './protocolPolicy.js';
import { registerApplicationProtocol } from './applicationProtocol.js';

vi.mock('electron', () => ({ net: { fetch: vi.fn() }, protocol: { handle: vi.fn() } }));
vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }));

const webRoot = resolve('synthetic-web');
const dispatch = (method: string, path: string) => {
  const handle = vi.mocked(protocol.handle).mock.calls.at(-1)?.[1];
  if (handle === undefined) throw new Error('TEST_PROTOCOL_NOT_REGISTERED');
  return handle(new Request(`eky://app${path}`, { method }));
};

beforeEach(() => vi.resetAllMocks());

describe('selector application protocol', () => {
  it('serves the existing static app with its security headers and no backend', async () => {
    vi.mocked(readFile).mockResolvedValue(Buffer.from('<main>selector</main>'));
    registerApplicationProtocol({ mode: 'selector', webRoot });
    const response = await dispatch('GET', '/index.html#workspace-selector');
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<main>selector</main>');
    expect(readFile).toHaveBeenCalledWith(resolve(webRoot, 'index.html'));
    expect(response.headers.get('content-security-policy')).toContain("connect-src 'self'");
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['GET', '/health'], ['GET', '/customers'], ['POST', '/customers'],
    ['GET', '/company-settings'], ['PUT', '/company-settings'],
    ['GET', '/company-settings/email-secret'], ['DELETE', '/company-settings/email-secret'],
    ['GET', '/diagnostics/events'], ['GET', '/activity'],
    ['POST', '/invoices/invoice-1/email/smtp/send'],
    ['POST', '/invoice-drafts/draft-1/approve'],
  ])('denies %s %s without reading static files or contacting a backend', async (method, path) => {
    registerApplicationProtocol({ mode: 'selector', webRoot });
    const response = await dispatch(method, path);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Avaa yritys ennen tämän toiminnon käyttämistä.' });
    expect(readFile).not.toHaveBeenCalled();
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it('keeps unknown mutations and foreign origins closed', async () => {
    registerApplicationProtocol({ mode: 'selector', webRoot });
    expect((await dispatch('POST', '/unknown')).status).toBe(405);
    const handle = vi.mocked(protocol.handle).mock.calls[0]![1];
    expect((await handle(new Request('eky://foreign/index.html'))).status).toBe(404);
    expect(readFile).not.toHaveBeenCalled();
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it('preserves the ordinary business proxy and main-owned credentials', async () => {
    const release = vi.fn();
    const begin = vi.fn(() => ({ release }));
    vi.mocked(net.fetch).mockResolvedValue(Response.json({ status: 'ok' }));
    registerApplicationProtocol({ backendOrigin: 'http://127.0.0.1:12345', runtimeSessionSecret: 'a'.repeat(43),
      webRoot, backendRequestAdmission: { begin } });
    expect((await dispatch('GET', '/health')).status).toBe(200);
    expect(net.fetch).toHaveBeenCalledWith('http://127.0.0.1:12345/health', expect.objectContaining({
      method: 'GET', headers: expect.any(Headers),
    }));
    const headers = vi.mocked(net.fetch).mock.calls[0]![1]!.headers as Headers;
    expect(headers.get('x-eky-local-session')).toBe('a'.repeat(43));
    expect(begin).toHaveBeenCalledWith('GET');
    expect(release).toHaveBeenCalledOnce();
  });
});


describe('local business request transport', () => {
  function registerWorkspace(port: number) {
    registerApplicationProtocol({ backendOrigin: `http://127.0.0.1:${port}`, runtimeSessionSecret: 'a'.repeat(43), webRoot });
    return vi.mocked(protocol.handle).mock.calls.at(-1)![1];
  }

  it('bypasses the inner cache when reading settings in each workspace', async () => {
    for (const port of [12345, 12346]) {
      vi.mocked(net.fetch).mockResolvedValueOnce(Response.json({ workspace: port }));
      const handle = registerWorkspace(port);
      const response = await handle(new Request('eky://app/company-settings'));
      expect(net.fetch).toHaveBeenLastCalledWith(`http://127.0.0.1:${port}/company-settings`, expect.objectContaining({ cache: 'no-store' }));
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ workspace: port });
    }
  });

  it.each([undefined, '1'])('stops reading an over-limit body with declared length %s', async declaredLength => {
    const handle = registerWorkspace(12345);
    const cancelled = vi.fn();
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        if (pulls === 1) controller.enqueue(new Uint8Array(maximumBackendRequestBodyBytes));
        else if (pulls === 2) controller.enqueue(Uint8Array.of(1));
        else controller.close();
      },
      cancel: cancelled,
    }, { highWaterMark: 0 });
    const init = { method: 'PUT', body, duplex: 'half', headers: new Headers() };
    if (declaredLength !== undefined) init.headers.set('content-length', declaredLength);
    const response = await handle(new Request('eky://app/company-settings', init));
    expect(response.status).toBe(413);
    expect(cancelled).toHaveBeenCalledOnce();
    expect(pulls).toBe(2);
    expect(net.fetch).not.toHaveBeenCalled();
  });

  it('forwards exactly the allowed bytes at the limit', async () => {
    const handle = registerWorkspace(12345);
    const body = new Uint8Array(maximumBackendRequestBodyBytes);
    body[body.length - 1] = 123;
    vi.mocked(net.fetch).mockResolvedValue(Response.json({ saved: true }));
    const response = await handle(new Request('eky://app/company-settings', { method: 'PUT', body }));
    expect(response.status).toBe(200);
    const sent = vi.mocked(net.fetch).mock.calls[0]![1]!.body;
    expect(Buffer.from(await new Response(sent).arrayBuffer()).equals(body)).toBe(true);
  });
});
