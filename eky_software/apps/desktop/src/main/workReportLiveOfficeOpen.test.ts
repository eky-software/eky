import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import { createWorkReportLiveOfficeOpen } from './workReportLiveOfficeOpen.js';
import { WorkReportOfficeReadError } from './workReportOfficeReadClient.js';

function fixture() {
  const generationId = randomUUID();
  const workspace = { workspaceId: validateWorkspaceId(randomUUID()), localCompanyId: 'local',
    lineageIdentity: { formatVersion: 1 as const, profileId: 'a'.repeat(64) } };
  const cloud = { environmentId: 'demo-project', firebaseProjectId: 'demo-project', cloudCompanyId: 'company' };
  const binding = { ...workspace, formatVersion: 1 as const, revision: randomUUID(), cloud };
  const grant = { revision: randomUUID(), bindingRevision: binding.revision, isCurrent: vi.fn(() => true) };
  const member = { uid: 'office', source: cloud, actions: ['readCompany'] as const };
  const session = new AbortController();
  const lease = { ...cloud, uid: member.uid, idToken: 'a.b.c', purpose: 'confirmedOffice' as const,
    signal: session.signal, isCurrent: () => !session.signal.aborted };
  const reader = { checkAccess: vi.fn(async () => member),
    readPage: vi.fn(async () => ({ nextCursor: null, bytes: Buffer.from('[]') })) };
  const sessions = { getOfficeSession: vi.fn(async () => lease), renewAfterUnauthorized: vi.fn(async () => lease),
    rejectSession: vi.fn(async () => {}) };
  const document = randomUUID();
  const accepts = vi.fn((value: string) => value === document);
  const captureGrant = vi.fn(() => grant);
  const bindingCurrent = vi.fn(() => true);
  const runtime = vi.fn(() => ({ ...workspace, generationId }));
  const operation = new AbortController();
  const open = createWorkReportLiveOfficeOpen({ reader, sessions, signal: new AbortController().signal,
    captureBinding: () => ({ binding, isCurrent: bindingCurrent }), captureGrant, readReadyRuntime: runtime,
    acceptsOpeningDocument: accepts });
  return { open: (origin?: string) => open(randomUUID(), operation.signal, origin), document, bindingCurrent, grant,
    reader, sessions, accepts, operation, lease, session, runtime, workspace, member };
}

it('requires the original document, matching local permission and a server-verified workspace member', async () => {
  const f = fixture();
  expect(await f.open()).toBeUndefined();
  expect(await f.open(randomUUID())).toBeUndefined();
  f.bindingCurrent.mockReturnValueOnce(false);
  expect(await f.open(f.document)).toBeUndefined();
  f.grant.isCurrent.mockReturnValueOnce(false);
  expect(await f.open(f.document)).toBeUndefined();
  expect(f.sessions.getOfficeSession).not.toHaveBeenCalled();
  f.reader.checkAccess.mockResolvedValueOnce({ ...f.member, uid: 'other' });
  expect(await f.open(f.document)).toBeUndefined();
  expect(f.reader.readPage).not.toHaveBeenCalled();
});

it('checks the originating document again after the asynchronous membership check', async () => {
  const f = fixture();
  f.reader.checkAccess.mockImplementationOnce(async () => {
    f.accepts.mockReturnValue(false);
    return f.member;
  });
  expect(await f.open(f.document)).toBeUndefined();
});

it('discards a session retrieval error after the local grant changes', async () => {
  const f = fixture();
  f.sessions.getOfficeSession.mockImplementationOnce(async () => {
    f.grant.isCurrent.mockReturnValue(false);
    throw new Error('private detail');
  });
  expect(await f.open(f.document)).toBeUndefined();
  expect(f.reader.checkAccess).not.toHaveBeenCalled();
});

it('discards an invalid access response after the originating document changes', async () => {
  const f = fixture();
  f.reader.checkAccess.mockImplementationOnce(async () => {
    f.accepts.mockReturnValue(false);
    throw new WorkReportOfficeReadError('response_invalid');
  });
  expect(await f.open(f.document)).toBeUndefined();
  expect(f.reader.readPage).not.toHaveBeenCalled();
});

it('retains one epoch for a refreshed token and continues background pages until the workspace changes', async () => {
  const f = fixture();
  const first = await f.open(f.document);
  expect(first).toBeDefined();
  f.sessions.getOfficeSession.mockResolvedValue({ ...f.lease, idToken: 'a.b.d' });
  const next = await f.open(f.document);
  expect(next?.scope.session.generationId).toBe(first!.scope.session.generationId);
  f.accepts.mockReturnValue(false);
  expect(await first!.readPage(null, f.operation.signal, vi.fn())).toEqual(Buffer.from('[]'));
  f.runtime.mockReturnValue({ ...f.workspace, generationId: randomUUID() });
  expect(first!.isCurrent()).toBe(false);
  await expect(first!.readPage(null, f.operation.signal, vi.fn())).rejects.toMatchObject({ code: 'context_ended' });
  expect(f.reader.readPage).toHaveBeenCalledOnce();
});

it('propagates confirmed session revocation and closes active page authority on logout', async () => {
  const f = fixture();
  f.reader.checkAccess.mockRejectedValueOnce(new WorkReportOfficeReadError('user_disabled'));
  await expect(f.open(f.document)).rejects.toMatchObject({ code: 'user_disabled' });
  expect(f.sessions.rejectSession).toHaveBeenCalledWith(f.lease, 'user_disabled');
  const opened = await f.open(f.document);
  f.session.abort();
  expect(opened?.signal.aborted).toBe(true);
  expect(opened?.isCurrent()).toBe(false);
});

it('withdraws page access when the local grant is revoked while the office session is still valid', async () => {
  const f = fixture();
  const opened = await f.open(f.document);
  expect(opened).toBeDefined();
  f.grant.isCurrent.mockReturnValue(false);
  expect(f.lease.isCurrent()).toBe(true);
  await expect(opened!.readPage(null, f.operation.signal, vi.fn())).rejects.toMatchObject({ code: 'context_ended' });
  expect(f.reader.readPage).not.toHaveBeenCalled();
});
