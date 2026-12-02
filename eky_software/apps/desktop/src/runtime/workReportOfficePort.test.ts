import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { MessagePortMain } from 'electron';
import { expect, it, vi } from 'vitest';
import { startMainWorkReportOfficePort, startUtilityWorkReportOfficePort } from './workReportOfficePort.js';

class Port extends EventEmitter {
  start() {}
  close() { this.emit('close'); }
  postMessage = vi.fn<(value: unknown) => void>();
  get handle() { return this as unknown as MessagePortMain; }
}
function fixture(read = async (): Promise<Uint8Array> => new Uint8Array(1)) {
  const main = new Port(), utility = new Port();
  main.postMessage.mockImplementation(data => utility.emit('message', { data: structuredClone(data) }));
  utility.postMessage.mockImplementation(data => main.emit('message', { data: structuredClone(data) }));
  const runtime = { workspaceId: randomUUID(), generationId: randomUUID() };
  const localCompanyId = 'local-company';
  const source = { environmentId: 'demo-project', firebaseProjectId: 'demo-project', cloudCompanyId: 'company' };
  const scope = { runtime, binding: { workspaceId: runtime.workspaceId, revision: randomUUID(), localCompanyId,
    profileId: 'a'.repeat(64), cloud: source }, session: { uid: 'office', generationId: randomUUID() },
    officeAccess: { uid: 'office', source, actions: ['readCompany'] } };
  const lifetime = new AbortController();
  const capability = { scope, signal: lifetime.signal, isCurrent: () => !lifetime.signal.aborted, readPage: vi.fn(read) };
  const host = startMainWorkReportOfficePort(main.handle, async () => capability, runtime.generationId);
  const client = startUtilityWorkReportOfficePort(utility.handle);
  const request = new AbortController(), id = randomUUID();
  return { main, utility, capability, request, lifetime, client, host, open: () => client.open(id, request.signal),
    grant: { ...runtime, companyId: localCompanyId, actorId: 'local-owner' } };
}
it('grants writes only within the captured workspace and operation and releases a bounded copy', async () => {
  const largeBacking = new Uint8Array(8192);
  const f = fixture(async () => largeBacking.subarray(5,15));
  expect(f.host.grantIdentity(f.grant)).toBe('');
  const opening = f.open();
  // Status/replay keeps the local grant while this operation is awaiting
  // membership. An empty identity cannot authorize a main write lease.
  expect(f.host.grantIdentity(f.grant)).toBe('');
  const op = (await opening)!;
  expect(f.host.grantIdentity(f.grant)).toEqual(expect.any(String));
  expect(f.host.grantIdentity({ ...f.grant, workspaceId:randomUUID() })).toBeUndefined();
  const bytes = await op.readCurrentOfficeScope('opaque',f.request.signal)!.readPage();
  expect(bytes.buffer.byteLength).toBe(10);
  expect(f.capability.readPage).toHaveBeenCalledTimes(1);
  op.close();
  expect(op.readCurrentOfficeScope(null,f.request.signal)).toBeUndefined();
  expect(f.host.grantIdentity(f.grant)).toBe('');
});
it.each(['binding','session','officeAccess'] as const)('rejects extra fields on %s before IPC publication', async key => {
  const f = fixture();
  Object.assign(f.capability.scope[key], { unexpected: 'private-value' });
  expect(await f.open()).toBeUndefined();
  expect(JSON.stringify(f.main.postMessage.mock.calls)).not.toContain('private-value');
});
it.each([
  ['rate_limited','WR_FETCH_RATE_LIMITED'], ['context_ended','WR_FETCH_CONTEXT_ENDED'], ['unknown','WR_FETCH_INTERNAL_ERROR'],
])('propagates a fixed error code for %s', async (code, expected) => {
  const f = fixture(async () => { throw Object.assign(new Error('private detail'),{code}); });
  const op = (await f.open())!;
  await expect(op.readCurrentOfficeScope(null,f.request.signal)!.readPage()).rejects.toThrow('WORK_REPORT_OFFICE_UNAVAILABLE');
  expect(op.readFailure()).toBe(expected);
  expect(JSON.stringify(f.main.postMessage.mock.calls)).not.toContain('private detail');
});
it('rejects an oversized page in main before serializing any page bytes', async () => {
  const f = fixture(async () => new Uint8Array(1024*1024+1));
  const op = (await f.open())!;
  await expect(op.readCurrentOfficeScope(null,f.request.signal)!.readPage()).rejects.toThrow();
  expect(op.readFailure()).toBe('WR_FETCH_RESPONSE_INVALID');
  expect(f.main.postMessage.mock.calls.some(([data]) => Object.hasOwn(data as object,'bytes'))).toBe(false);
});
it('rejects an aborted operation and ignores its late page even when the same operation ID is presented again', async () => {
  let release!: (bytes: Uint8Array) => void;
  const f = fixture(() => new Promise(resolve => { release = resolve; }));
  const op = (await f.open())!;
  const page = op.readCurrentOfficeScope(null,f.request.signal)!.readPage();
  op.close();
  const next = (await f.open())!;
  release(new Uint8Array(1));
  await expect(page).rejects.toThrow();
  expect(next.readFailure()).toBeUndefined();
  expect(f.main.postMessage.mock.calls.some(([data]) => Object.hasOwn(data as object,'bytes'))).toBe(false);
  f.lifetime.abort();
  expect(next.readCurrentOfficeScope(null,f.request.signal)).toBeUndefined();
});
