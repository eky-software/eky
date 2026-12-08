import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import * as https from 'node:https';
import { Readable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DeviceProver } from './officeDeviceProof.js';
import { createWorkReportOfficeReadClient } from './workReportOfficeReadClient.js';

vi.mock('node:https', async original => ({ ...await original<typeof https>(), request: vi.fn() }));
const config = { firebaseProjectId: 'demo-eky-work-reports', cloudCompanyId: 'pilot' };
const source = { environmentId: config.firebaseProjectId, cloudCompanyId: config.cloudCompanyId };
const access = { responseVersion: 1, uid: 'office', source: { ...source, firebaseProjectId: config.firebaseProjectId }, actions: ['readCompany'] };
const page = { responseVersion: 1, source, items: [], nextCursor: null };
const proof = ['1', '1234567890', 'a'.repeat(43), 'b'.repeat(86)].join('.');
function fixture(deviceProver: DeviceProver | null = async () => proof) {
  const client = createWorkReportOfficeReadClient({ ...config, deviceProver: deviceProver ?? undefined });
  const workspace = new AbortController();
  const office = new AbortController();
  const context = { signal: workspace.signal, isCurrent: () => true };
  const session = { ...config, uid: 'office', purpose: 'confirmedOffice' as const, idToken: 'test.office.ticket',
    signal: office.signal, isCurrent: () => true };
  return { client, workspace, office, context, session,
    access: () => client.checkAccess(session, context), page: (cursor: string | null = null) => client.readPage(session, context, cursor) };
}
let chunks: Buffer[];
let status: number;
let extraHeaders: Record<string, string[]>;
let beforeBody: () => void;
beforeEach(() => {
  chunks = [Buffer.from(JSON.stringify(access))]; status = 200; extraHeaders = {};
  beforeBody = () => {};
  vi.clearAllMocks();
  vi.mocked(https.request).mockImplementation(((_url: string, _options: https.RequestOptions, callback: (res: IncomingMessage) => void) =>
    Object.assign(new EventEmitter(), { end() {
      const content = Readable.from((async function* () { beforeBody(); for (const part of chunks) yield part; })());
      callback(Object.assign(content, { statusCode: status, complete: true,
        headersDistinct: { 'content-type': ['application/json'], 'cache-control': ['no-store'], ...extraHeaders },
      }) as unknown as IncomingMessage);
    } })) as typeof https.request);
});
function body(value: unknown) { chunks = [Buffer.from(JSON.stringify(value))]; }

it.each([
  [{ ...access, uid: 'other' }, 'source_mismatch'],
  [{ ...access, source: { ...access.source, environmentId: 'other' } }, 'source_mismatch'],
  [{ ...access, source: { ...access.source, firebaseProjectId: 'other' } }, 'source_mismatch'],
  [{ ...access, source: { ...access.source, cloudCompanyId: 'other' } }, 'source_mismatch'],
  [{ ...access, source: { ...access.source, extra: true } }, 'response_invalid'],
  [{ ...access, actions: ['readCompany', 'readOwn'] }, 'response_invalid'],
  [{ ...access, extra: true }, 'response_invalid'],
  [{ ...access, responseVersion: 2 }, 'unsupported_response_version'],
])('validates the exact access envelope and session identity %#', async (payload, code) => {
  body(payload); await expect(fixture().access()).rejects.toMatchObject({ code });
});

it.each([
  [{ ...page, source: { ...source, cloudCompanyId: 'other' } }, 'source_mismatch'],
  [{ ...page, source: { ...source, environmentId: 'other' } }, 'source_mismatch'],
  [{ ...page, source: access.source }, 'response_invalid'],
  [{ ...page, extra: true }, 'response_invalid'],
  [{ ...page, items: Array(21).fill({}) }, 'response_invalid'],
  [{ ...page, nextCursor: 'next' }, 'pagination_invalid'],
  [{ ...page, items: [{}], nextCursor: 'x'.repeat(513) }, 'pagination_invalid'],
  [{ ...page, items: [{}], nextCursor: 'a/b' }, 'pagination_invalid'],
  [{ ...page, items: [{}], nextCursor: 'last' }, 'pagination_invalid'],
])('validates the page envelope and opaque continuation %#', async (payload, code) => {
  body(payload); await expect(fixture().page('last')).rejects.toMatchObject({ code });
});

it.each(['access', 'page'] as const)('accepts exactly the %s byte cap and stops a chunked overrun', async route => {
  const value = route === 'access' ? access : page;
  const limit = route === 'access' ? 4096 : 1024 * 1024;
  const raw = JSON.stringify(value).padEnd(limit, ' ');
  chunks = [Buffer.from(raw)];
  await expect(fixture()[route]()).resolves.toBeDefined();
  chunks.push(Buffer.from(' '));
  await expect(fixture()[route]()).rejects.toMatchObject({ code: 'response_invalid' });
  extraHeaders = { 'content-length': [String(limit + 1)] };
  chunks = [Buffer.alloc(0)];
  await expect(fixture()[route]()).rejects.toMatchObject({ code: 'response_invalid' });
});
it.each([
  [401, 'unauthorized'], [401, 'session_revoked'], [401, 'user_disabled'], [401, 'user_unavailable'],
  [403, 'forbidden'], [403, 'context_mismatch'], [400, 'invalid_cursor'], [400, 'invalid_request'],
  [500, 'stored_report_invalid'], [500, 'internal_error'], [503, 'service_unavailable'],
])('classifies %i %s without returning raw server diagnostics or retrying', async (httpStatus, code) => {
  status = Number(httpStatus); body({ responseVersion: 1, error: { code, message: 'private detail' } });
  await expect(fixture().page()).rejects.toMatchObject({ code, message: code });
  expect(https.request).toHaveBeenCalledTimes(1);
});
it.each([['3600', 3600], ['3601', undefined], ['0', undefined], ['2 seconds', undefined]])(
  'bounds the rate limit hint %#', async (value, expected) => {
    status = 429; body({ responseVersion: 1, error: { code: 'rate_limited', message: '' } });
    extraHeaders = { 'retry-after': [String(value)] };
    await expect(fixture().access()).rejects.toMatchObject({ code: 'rate_limited', retryAfterSeconds: expected });
    expect(https.request).toHaveBeenCalledTimes(1);
  });
it.each([
  [302, access], [401, { responseVersion: 1, error: { code: 'unknown', message: 'private' } }],
  [503, { responseVersion: 1, error: { code: 'unauthorized', message: 'private' } }],
  [403, { responseVersion: 1, error: { code: 'forbidden', message: 'private', extra: true } }],
])('closes unknown or mismatched HTTP responses %#', async (httpStatus, value) => {
  status = Number(httpStatus); body(value);
  await expect(fixture().access()).rejects.toMatchObject({ code: 'response_invalid', message: 'response_invalid' });
  expect(https.request).toHaveBeenCalledTimes(1);
});
it('treats a non-JSON platform 401 on the access check as an invalid response', async () => {
  status = 401;
  extraHeaders = { 'content-type': ['text/html'] };
  chunks = [Buffer.from('<p>private platform response</p>')];
  await expect(fixture().access()).rejects.toMatchObject({ code: 'response_invalid', message: 'response_invalid' });
  expect(https.request).toHaveBeenCalledTimes(1);
});
it.each(['garbled', 'type', 'encoding', 'duplicate', 'length', 'cache'])('rejects invalid transport or JSON %s', async kind => {
  if (kind === 'garbled') chunks = [Buffer.from([0xff])];
  if (kind === 'type') extraHeaders = { 'content-type': ['text/html'] };
  if (kind === 'encoding') extraHeaders = { 'content-encoding': ['gzip'] };
  if (kind === 'duplicate') chunks = [Buffer.from(JSON.stringify(access).replace('"uid":', '"uid":"other","uid":'))];
  if (kind === 'length') extraHeaders = { 'content-length': ['1'] };
  if (kind === 'cache') extraHeaders = { 'cache-control': ['public'] };
  await expect(fixture().access()).rejects.toMatchObject({ code: 'response_invalid' });
});
it.each(['workspace', 'office', 'workspace-generation', 'office-generation'])('discards the in-flight result after %s ends', async kind => {
  const f = fixture();
  let current = true;
  if (kind === 'workspace-generation') f.context.isCurrent = () => current;
  if (kind === 'office-generation') f.session.isCurrent = () => current;
  beforeBody = () => { if (kind === 'workspace' || kind === 'office') f[kind].abort(); else current = false; };
  body(page);
  await expect(f.page()).rejects.toMatchObject({ code: 'context_ended' });
  expect(https.request).toHaveBeenCalledTimes(1);
});
it('stops a queued parallel GET when its workspace changes; sends no second token', async () => {
  const f = fixture();
  await f.access();
  const queued = f.page();
  f.workspace.abort();
  await expect(queued).rejects.toMatchObject({ code: 'context_ended' });
  expect(https.request).toHaveBeenCalledTimes(1);
});
it('rejects an invalid cursor, another project/company or setup-only page lease before transport', async () => {
  const f = fixture();
  await expect(f.page('not a cursor')).rejects.toMatchObject({ code: 'invalid_cursor' });
  for (const alternate of [{ firebaseProjectId: 'another' }, { cloudCompanyId: 'other' }]) {
    await expect(f.client.checkAccess({ ...f.session, ...alternate }, f.context)).rejects.toMatchObject({ code: 'source_mismatch' });
  }
  for (const purpose of ['ownerSetup', 'accessCheck'] as const) {
    await expect(f.client.readPage({ ...f.session, purpose }, f.context, null)).rejects.toMatchObject({ code: 'forbidden' });
  }
  expect(https.request).not.toHaveBeenCalled();
});

it('requires typed deployment identifiers, a string UID and a recognized lease purpose', async () => {
  for (const identifier of [undefined, null, 123456]) {
    for (const field of ['firebaseProjectId', 'cloudCompanyId']) {
      expect(() => createWorkReportOfficeReadClient({ ...config, [field]: identifier })).toThrow('source_mismatch');
    }
  }
  const f = fixture();
  for (const uid of [undefined, null, 123]) {
    await expect(f.client.checkAccess({ ...f.session, uid: uid as unknown as string }, f.context)).rejects.toMatchObject({ code: 'unauthorized' });
  }
  await expect(f.client.checkAccess({ ...f.session, purpose: 'unknown' as 'ownerSetup' }, f.context)).rejects.toMatchObject({ code: 'forbidden' });
  expect(https.request).not.toHaveBeenCalled();
});

it.each(['access', 'page'] as const)('sends %s with proof bound to the exact route, cursor and session', async route => {
  const prove = vi.fn<DeviceProver>().mockResolvedValue(proof);
  const f = fixture(prove);
  if (route === 'access') {
    await f.access();
  } else {
    body(page);
    await f.page('next-page');
  }
  expect(prove).toHaveBeenCalledOnce();
  expect(prove).toHaveBeenCalledWith({
    uid: f.session.uid, token: f.session.idToken,
    path: route === 'access' ? '/v1/office/report-access' : '/v1/office/work-reports',
    cursor: route === 'access' ? null : 'next-page',
  }, expect.any(AbortSignal));
  expect(https.request).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    headers: expect.objectContaining({ 'X-Eky-Office-Device-Proof': proof }),
  }), expect.any(Function));
});

it.each(['access', 'page'] as const)('blocks %s before HTTP on missing, broken or malformed proof', async route => {
  for (const prove of [null, async () => { throw Error('test failure'); }, async () => 'invalid']) {
    await expect(fixture(prove)[route]()).rejects.toMatchObject({ code: 'forbidden' });
  }
  expect(https.request).not.toHaveBeenCalled();
});

it.each(['access', 'page'] as const)('blocks %s when authorization changes during signing', async route => {
  let current = true;
  const f = fixture(async () => { current = false; return proof; });
  f.context.isCurrent = () => current;
  await expect(f[route]()).rejects.toMatchObject({ code: 'context_ended' });
  expect(https.request).not.toHaveBeenCalled();
});
