import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createWorkReportFetchAdmission } from './workReportFetchAdmission.js';

function fixture() {
  const a = randomUUID(), b = randomUUID();
  let clock = 0, busy = false;
  const stop = new AbortController();
  const scope = { key: 'office-A-generation-1', isCurrent: () => !stop.signal.aborted };
  const other = { key: 'office-B-generation-2', isCurrent: () => true };
  const data = new Map<string, { authorityKey: string; snapshot: { operationId: string } }>();
  const register = vi.fn((authority: typeof scope, operationId: string) => {
    const snapshot = { operationId };
    data.set(operationId, { authorityKey: authority.key, snapshot });
    busy = true;
    return snapshot;
  });
  const gate = createWorkReportFetchAdmission({
    lookup: id => data.get(id), hasUnsettledOperation: () => busy, register,
  }, () => clock);
  return { a, b, scope, other, stop, data, register, gate, setTime: (n: number) => { clock = n; },
    settled: () => { busy = false; } };
}

describe('work report fetch start admission', () => {
  it('reuses a permit without extending its original monotonic deadline', () => {
    const { a, scope, gate, setTime } = fixture();
    const first = gate.prepare(scope, a);
    setTime(59_999);
    expect(gate.prepare(scope, a)).toEqual(first);
    setTime(60_000);
    expect(() => gate.start(scope, a, first.startPermit)).toThrow('WR_FETCH_START_PERMIT_INVALID');
    expect(gate.prepare(scope, a).startPermit).not.toBe(first.startPermit);
  });

  it('does not revive a delayed start after replacement, completion and result eviction', () => {
    const { a, b, scope, gate, data, settled, register } = fixture();
    const old = gate.prepare(scope, a), next = gate.prepare(scope, b);
    expect(gate.start(scope, b, next.startPermit).created).toBe(true);
    expect(() => gate.prepare(scope, a)).toThrow('WR_FETCH_BUSY');
    settled(); data.clear();
    expect(() => gate.start(scope, a, old.startPermit)).toThrow('WR_FETCH_START_PERMIT_INVALID');
    expect(() => gate.start(scope, b, next.startPermit)).toThrow('WR_FETCH_START_PERMIT_INVALID');
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('returns retained status before busy checks and preserves a second outstanding permit', () => {
    const { a, b, scope, gate, settled, register } = fixture();
    const first = gate.prepare(scope, a);
    const initial = gate.start(scope, a, first.startPermit);
    expect(gate.start(scope, a, randomUUID())).toEqual({ created: false, snapshot: initial.snapshot });
    settled();
    const next = gate.prepare(scope, b);
    expect(() => gate.prepare(scope, a)).toThrow('WR_FETCH_ALREADY_REGISTERED');
    expect(gate.start(scope, a, randomUUID()).created).toBe(false);
    expect(gate.start(scope, b, next.startPermit).created).toBe(true);
    expect(register).toHaveBeenCalledTimes(2);
  });

  it('keeps another actor from replacing the permit or discovering retained status', () => {
    const { a, b, scope, other, gate } = fixture();
    const first = gate.prepare(scope, a);
    expect(() => gate.prepare(other, b)).toThrow('WR_FETCH_NOT_FOUND');
    expect(() => gate.start(other, a, first.startPermit)).toThrow('WR_FETCH_START_PERMIT_INVALID');
    gate.start(scope, a, first.startPermit);
    expect(() => gate.start(other, a, randomUUID())).toThrow('WR_FETCH_NOT_FOUND');
  });

  it('does not accept a new generation reusing the same key after the old authority ended', () => {
    const { a, scope, stop, gate } = fixture();
    const pending = gate.prepare(scope, a);
    stop.abort();
    expect(() => gate.start(scope, a, pending.startPermit)).toThrow('WR_FORBIDDEN');
    expect(() => gate.start({ key: scope.key, isCurrent: () => true }, a, pending.startPermit))
      .toThrow('WR_FETCH_START_PERMIT_INVALID');
  });

  it('rejects invalid IDs even for a retained operation and never restores a consumed permit after a throw', () => {
    const { a, scope, gate, register } = fixture();
    expect(() => gate.prepare(scope, a.toUpperCase())).toThrow('WR_INVALID_REQUEST');
    const first = gate.prepare(scope, a);
    register.mockImplementationOnce(() => { throw Error('synthetic'); });
    expect(() => gate.start(scope, a, first.startPermit)).toThrow('synthetic');
    expect(() => gate.start(scope, a, first.startPermit)).toThrow('WR_FETCH_START_PERMIT_INVALID');
    const again = gate.prepare(scope, a);
    gate.start(scope, a, again.startPermit);
    expect(() => gate.start(scope, a, 'bad')).toThrow('WR_INVALID_REQUEST');
  });

  it('permanently closes this runtime to pending and new requests', () => {
    const { a, b, scope, gate, register } = fixture();
    const pending = gate.prepare(scope, a);
    gate.close();
    expect(() => gate.prepare(scope, b)).toThrow('WR_FETCH_UNAVAILABLE');
    expect(() => gate.start(scope, a, pending.startPermit)).toThrow('WR_FETCH_UNAVAILABLE');
    expect(register).not.toHaveBeenCalled();
  });
});
