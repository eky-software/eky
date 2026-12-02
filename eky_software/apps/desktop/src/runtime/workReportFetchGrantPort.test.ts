import { EventEmitter } from 'node:events';
import type { MessagePortMain } from 'electron';
import { expect, it, vi } from 'vitest';

import { startMainWorkReportFetchGrantPort, startUtilityWorkReportFetchGrantPort } from './workReportFetchGrantPort.js';

const scope = {
  workspaceId: '00000000-0000-4000-8000-000000000001',
  generationId: '00000000-0000-4000-8000-000000000002',
  actorId: 'local-owner',
  companyId: 'synthetic-company',
};
const grant = {
  bindingRevision: '00000000-0000-4000-8000-000000000003',
  revision: '00000000-0000-4000-8000-000000000004',
};

class TestPort extends EventEmitter {
  readonly start = vi.fn();
  readonly close = vi.fn(() => this.emit('close'));
  readonly postMessage = vi.fn<(value: unknown) => void>();
  asElectron(): MessagePortMain { return this as unknown as MessagePortMain; }
}

it('rechecks the live main decision every time with a closed actor and runtime scope', async () => {
  const main = new TestPort();
  const utility = new TestPort();
  main.postMessage.mockImplementation(data => utility.emit('message', { data }));
  utility.postMessage.mockImplementation(data => main.emit('message', { data }));
  const liveGrant = vi.fn().mockReturnValueOnce(grant).mockReturnValue(undefined);
  const receiver = startMainWorkReportFetchGrantPort(main.asElectron(), liveGrant);
  const sender = startUtilityWorkReportFetchGrantPort(utility.asElectron());
  try {
    await expect(sender.read({ ...scope, actorId: 'another-actor' })).resolves.toBeUndefined();
    expect(liveGrant).not.toHaveBeenCalled();
    await expect(sender.read(scope)).resolves.toEqual(grant);
    await expect(sender.read(scope)).resolves.toBeUndefined();
    expect(liveGrant).toHaveBeenCalledTimes(2);
  } finally { sender.close(); receiver.close(); }
});

it('closes the channel on an unexpected request value before reading authority', () => {
  const main = new TestPort();
  const read = vi.fn();
  startMainWorkReportFetchGrantPort(main.asElectron(), read);
  main.emit('message', { data: { ...scope, type: 'read', requestId: grant.revision, permissions: ['fetchWorkReports'] } });
  expect(read).not.toHaveBeenCalled();
  expect(main.close).toHaveBeenCalledOnce();
});

it('rejects a foreign reply and completes the pending request without a grant', async () => {
  const utility = new TestPort();
  const sender = startUtilityWorkReportFetchGrantPort(utility.asElectron());
  const pending = sender.read(scope);
  utility.emit('message', { data: { type: 'result', requestId: grant.bindingRevision, grant } });
  await expect(pending).resolves.toBeUndefined();
  await expect(sender.read(scope)).resolves.toBeUndefined();
  expect(utility.close).toHaveBeenCalledOnce();
});

it('times out a stalled grant request and admits no retry on that endpoint', async () => {
  vi.useFakeTimers();
  try {
    const utility = new TestPort();
    const sender = startUtilityWorkReportFetchGrantPort(utility.asElectron());
    const pending = expect(sender.read(scope)).rejects.toMatchObject({ code: 'WORK_REPORT_GRANT_UNAVAILABLE' });
    await vi.advanceTimersByTimeAsync(2_000);
    await pending;
    expect(sender.readConfirmedView()).toBeUndefined();
    expect(() => sender.readConfirmedView('fetch')).toThrow('WORK_REPORT_GRANT_UNAVAILABLE');
    await expect(sender.read(scope)).rejects.toMatchObject({ code: 'WORK_REPORT_GRANT_UNAVAILABLE' });
    expect(utility.postMessage).toHaveBeenCalledOnce();
    expect(utility.close).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

it('waits for the final write permit to be returned before acknowledging a revocation', async () => {
  const main = new TestPort();
  const utility = new TestPort();
  main.postMessage.mockImplementation(data => utility.emit('message', { data }));
  utility.postMessage.mockImplementation(data => main.emit('message', { data }));
  let currentGrant: typeof grant | undefined = grant;
  const receiver = startMainWorkReportFetchGrantPort(main.asElectron(), () => currentGrant);
  const sender = startUtilityWorkReportFetchGrantPort(utility.asElectron());
  try {
    const write = await sender.read(scope, grant);
    expect(write?.releaseWrite).toBeTypeOf('function');
    await expect(sender.read(scope, grant)).resolves.toBeUndefined();
    currentGrant = undefined;
    let acknowledged = false;
    const revoke = receiver.drainWrites().then(() => { acknowledged = true; });
    await expect(sender.read(scope)).resolves.toBeUndefined();
    expect(acknowledged).toBe(false);
    write?.releaseWrite?.();
    await revoke;
    expect(acknowledged).toBe(true);
    await expect(sender.read(scope, grant)).resolves.toBeUndefined();
  } finally { sender.close(); receiver.close(); }
});

it('withholds revocation acknowledgement when a write permit loses its channel', async () => {
  const main = new TestPort();
  const utility = new TestPort();
  main.postMessage.mockImplementation(data => utility.emit('message', { data }));
  utility.postMessage.mockImplementation(data => main.emit('message', { data }));
  const receiver = startMainWorkReportFetchGrantPort(main.asElectron(), () => grant);
  const sender = startUtilityWorkReportFetchGrantPort(utility.asElectron());
  try {
    const write = await sender.read(scope, grant);
    expect(write?.releaseWrite).toBeTypeOf('function');
    const revoke = expect(receiver.drainWrites()).rejects.toThrow('WORK_REPORT_WRITE_PERMIT_UNCONFIRMED');
    receiver.close();
    await revoke;
    await expect(receiver.drainWrites()).rejects.toThrow('WORK_REPORT_WRITE_PERMIT_UNCONFIRMED');
  } finally { sender.close(); receiver.close(); }
});

it('publishes only a confirmed view and acknowledges close and a new revision', async () => {
  const main = new TestPort();
  const utility = new TestPort();
  main.postMessage.mockImplementation(data => utility.emit('message', { data }));
  utility.postMessage.mockImplementation(data => main.emit('message', { data }));
  const receiver = startMainWorkReportFetchGrantPort(main.asElectron(), () => undefined);
  const sender = startUtilityWorkReportFetchGrantPort(utility.asElectron());
  const first = { companyId: scope.companyId, profileId: 'a'.repeat(64), revision: grant.revision };
  try {
    expect(sender.readConfirmedView()).toBeUndefined();
    await receiver.publishView(first);
    expect(sender.readConfirmedView()).toEqual(first);
    await receiver.publishView();
    expect(sender.readConfirmedView()).toBeUndefined();
    const bound = { ...first, workspaceId: scope.workspaceId, revision: grant.bindingRevision };
    await receiver.publishView(bound);
    expect(sender.readConfirmedView()).toEqual(bound);
  } finally { sender.close(); receiver.close(); }
  expect(sender.readConfirmedView()).toBeUndefined();
});

it('binds an outstanding write and its final grant recheck to the same office operation', async () => {
  const main = new TestPort(), utility = new TestPort();
  main.postMessage.mockImplementation(data => utility.emit('message', { data }));
  utility.postMessage.mockImplementation(data => main.emit('message', { data }));
  let identity = '';
  const receiver = startMainWorkReportFetchGrantPort(main.asElectron(), () => grant, () => identity);
  const sender = startUtilityWorkReportFetchGrantPort(utility.asElectron());
  expect(await sender.read(scope)).toEqual(grant);
  expect(await sender.read(scope,grant)).toBeUndefined();
  identity = 'private-operation-one';
  const first = await sender.read(scope,grant);
  expect(first?.releaseWrite).toEqual(expect.any(Function));
  expect(await sender.read(scope)).toEqual(grant);
  identity = 'private-operation-two';
  expect(await sender.read(scope)).toBeUndefined();
  identity = '';
  expect(await sender.read(scope)).toBeUndefined();
  first?.releaseWrite?.();
  await receiver.drainWrites();
  sender.close();
  receiver.close();
});

it('serializes status and write rechecks while making a fresh authority decision for every caller', async () => {
  const main = new TestPort(), utility = new TestPort();
  const wire: unknown[] = [];
  main.postMessage.mockImplementation(data => utility.emit('message', { data }));
  utility.postMessage.mockImplementation(data => { wire.push(data); });
  let current: typeof grant | undefined = grant;
  const read = vi.fn(() => current);
  const receiver = startMainWorkReportFetchGrantPort(main.asElectron(), read);
  const sender = startUtilityWorkReportFetchGrantPort(utility.asElectron());
  const deliver = () => { expect(wire).toHaveLength(1); main.emit('message', { data: wire.shift() }); };
  const status = sender.read(scope);
  const beginWrite = sender.read(scope, grant);
  const recheck = sender.read(scope);
  deliver();
  await expect(status).resolves.toEqual(grant);
  deliver();
  const permit = await beginWrite;
  expect(permit?.releaseWrite).toEqual(expect.any(Function));
  current = undefined;
  deliver();
  await expect(recheck).resolves.toBeUndefined();
  permit?.releaseWrite?.();
  deliver();
  await receiver.drainWrites();
  expect(read).toHaveBeenCalledTimes(3);
  sender.close(); receiver.close();
});

it('refuses excess local queue entries as unavailable and disposes all admitted waiters', async () => {
  const port = new TestPort();
  const sender = startUtilityWorkReportFetchGrantPort(port.asElectron());
  const accepted = Array.from({ length: 33 }, () => sender.read(scope));
  await expect(sender.read(scope)).rejects.toMatchObject({ code: 'WORK_REPORT_GRANT_UNAVAILABLE' });
  expect(port.postMessage).toHaveBeenCalledTimes(1);
  sender.close();
  expect(await Promise.all(accepted)).toEqual(Array(33).fill(undefined));
  expect(port.postMessage).toHaveBeenCalledTimes(1);
});

it('expires a queued caller without making the grant decision or closing a healthy active request', async () => {
  vi.useFakeTimers();
  try {
    const port = new TestPort();
    const sender = startUtilityWorkReportFetchGrantPort(port.asElectron());
    const first = sender.read(scope);
    const second = sender.read(scope);
    const queued = expect(sender.read(scope)).rejects.toMatchObject({ code: 'WORK_REPORT_GRANT_UNAVAILABLE' });
    const reply = (n: number) => {
      const request = port.postMessage.mock.calls[n]?.[0] as { requestId: string };
      port.emit('message', { data: { type: 'result', requestId: request.requestId, grant } });
    };
    await vi.advanceTimersByTimeAsync(1200); reply(0);
    await expect(first).resolves.toEqual(grant);
    await vi.advanceTimersByTimeAsync(800);
    await queued;
    expect(port.close).not.toHaveBeenCalled();
    reply(1);
    await expect(second).resolves.toEqual(grant);
    expect(port.postMessage).toHaveBeenCalledTimes(2);
    sender.close();
  } finally { vi.useRealTimers(); }
});
