import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import * as https from 'node:https';
import { Readable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
import { createWorkReportOwnerApprovalClient } from './workReportOwnerApprovalClient.js';

vi.mock('node:https', async original => ({ ...await original<typeof https>(), request: vi.fn() }));
const project = 'demo-eky-work-reports';
const intent = { intentVersion: 2 as const, attemptId: '10000000-0000-4000-a000-000000000001',
  intentContextDigest: 'e'.repeat(64), intentDigest: 'f'.repeat(64) };
const started = { responseVersion: 1, started: true };
const approved = { responseVersion: 1, action: 'confirmWorkspacePair', intentVersion: 2, intentDigest: intent.intentDigest };
const closed = 'WORK_REPORT_OWNER_CONFIRMATION_UNAVAILABLE';
let replies: { status: number; body: unknown }[];
const calls: { url: string; body: string; authorization: string }[] = [];

beforeEach(() => {
  replies = [started, approved].map(body => ({ status: 200, body }));
  calls.length = 0;
  vi.mocked(https.request).mockImplementation(((url: string, options: https.RequestOptions,
    callback: (response: IncomingMessage) => void) => Object.assign(new EventEmitter(), {
    end(body: string) {
      calls.push({ url, body, authorization: String(options.headers && 'Authorization' in options.headers ? options.headers.Authorization : undefined) });
      const reply = replies.shift()!;
      const bytes = Buffer.from(JSON.stringify(reply.body));
      const response = Object.assign(Readable.from([bytes]), { complete: true, statusCode: reply.status,
        headers: { 'content-type': 'application/json', location: 'https://elsewhere.invalid/' } });
      callback(response as unknown as IncomingMessage);
    },
  })) as typeof https.request);
});

function fixture() {
  const session = new AbortController();
  const operation = new AbortController();
  const state = { current: true, cloudCompanyId: 'demo-company' };
  const freshGoogleSignIn = vi.fn(async () => ({ status: 'firebaseCredentialsReceived' as const,
    idToken: 'new.id.token', refreshToken: 'synthetic-private-refresh' }));
  const client = createWorkReportOwnerApprovalClient({ firebaseProjectId: project, cloudCompanyId: 'demo-company',
    readOfficeSession: () => ({ firebaseProjectId: project, cloudCompanyId: state.cloudCompanyId, uid: 'owner',
      idToken: 'office.id.token', signal: session.signal, isCurrent: () => !session.signal.aborted }), freshGoogleSignIn });
  return { open: () => client(intent, operation.signal, () => state.current), state, session, operation, freshGoogleSignIn };
}

it('starts with the office session and confirms the identical intent with a fresh login for the same uid', async () => {
  const f = fixture();
  await expect(f.open()).resolves.toEqual({ action: approved.action, intentVersion: 2, intentDigest: intent.intentDigest });
  expect(f.freshGoogleSignIn).toHaveBeenCalledWith(expect.objectContaining({ signal: expect.any(AbortSignal) }), 'owner');
  const root = 'https://europe-north1-demo-eky-work-reports.cloudfunctions.net/ownerWorkspaceConfirmation/v1/owner/workspace-confirmations/';
  expect(calls).toEqual([
    { url: root + 'start', body: JSON.stringify(intent), authorization: 'Bearer office.id.token' },
    { url: root + 'confirm', body: JSON.stringify(intent), authorization: 'Bearer new.id.token' },
  ]);
});

it.each([
  [302, started], [401, { error: 'private-detail' }], [200, { responseVersion: 1, started: false }],
  [200, { ...started, extra: 'private-detail' }], [200, { ...started, extra: 'x'.repeat(4097) }],
])('stops before opening Google for an invalid start', async (status, body) => {
  replies[0] = { status: Number(status), body };
  const f = fixture();
  await expect(f.open()).rejects.toThrow(/^WORK_REPORT_OWNER_CONFIRMATION_UNAVAILABLE$/);
  expect(f.freshGoogleSignIn).not.toHaveBeenCalled();
  expect(calls).toHaveLength(1);
});

it.each([approved.intentDigest.slice(1), 'e'.repeat(64)])('requires the exact approved intent digest', async digest => {
  replies[1] = { status: 200, body: { ...approved, intentDigest: digest } };
  await expect(fixture().open()).rejects.toThrow(closed);
});

it('rejects an office session for another company before sending either token', async () => {
  const f = fixture();
  f.state.cloudCompanyId = 'other';
  await expect(f.open()).rejects.toThrow(closed);
  expect(calls).toHaveLength(0);
});

it.each(['switch', 'logout', 'cancel'])('stops a pending owner login after %s', async kind => {
  const f = fixture();
  f.freshGoogleSignIn.mockImplementationOnce(async () => {
    if (kind === 'switch') f.state.current = false;
    if (kind === 'logout') f.session.abort();
    if (kind === 'cancel') f.operation.abort();
    return { status: 'firebaseCredentialsReceived', idToken: 'new.id.token', refreshToken: 'synthetic-private-refresh' };
  });
  await expect(f.open()).rejects.toThrow(closed);
  expect(calls).toHaveLength(1);
});
