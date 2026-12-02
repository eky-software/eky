import { randomUUID } from 'node:crypto';

import { workReportIdPattern } from '../domain/workReportV1.js';

export type WorkReportFetchAuthority = Readonly<{
  // The runtime owner supplies the same key for the same actor, workspace and
  // grant revision. A closed or replaced authority can never be revived.
  key: string;
  isCurrent(): boolean;
}>;

type AdmissionCode = 'WR_INVALID_REQUEST' | 'WR_FORBIDDEN' | 'WR_FETCH_UNAVAILABLE' |
  'WR_FETCH_NOT_FOUND' | 'WR_FETCH_ALREADY_REGISTERED' | 'WR_FETCH_BUSY' | 'WR_FETCH_START_PERMIT_INVALID';

export class WorkReportFetchAdmissionError extends Error {
  constructor(readonly code: AdmissionCode) { super(code); }
}

interface OperationRegistry<Snapshot extends object> {
  lookup(operationId: string): { authorityKey: string; snapshot: Snapshot } | undefined;
  hasUnsettledOperation(): boolean;
  // Synchronously register the operation and own its runner before returning.
  // A runner failure after registration must be visible in its retained status.
  register(authority: WorkReportFetchAuthority, operationId: string): Snapshot;
}

const permitLifetimeMs = 60_000;

export function isFetchId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && workReportIdPattern.test(value);
}

export function createWorkReportFetchAdmission<Snapshot extends object>(
  operations: OperationRegistry<Snapshot>, now: () => number = () => performance.now(),
) {
  let current: { scope: WorkReportFetchAuthority; operationId: string; value: string; expires: number } | undefined;
  let closed = false;

  function assertOpen(scope: WorkReportFetchAuthority) {
    if (closed) throw new WorkReportFetchAdmissionError('WR_FETCH_UNAVAILABLE');
    if (!scope.isCurrent()) throw new WorkReportFetchAdmissionError('WR_FORBIDDEN');
  }

  function existing(scope: WorkReportFetchAuthority, operationId: string) {
    assertOpen(scope);
    if (!isFetchId(operationId)) throw new WorkReportFetchAdmissionError('WR_INVALID_REQUEST');
    const found = operations.lookup(operationId);
    if (found && found.authorityKey !== scope.key) throw new WorkReportFetchAdmissionError('WR_FETCH_NOT_FOUND');
    if (!found && operations.hasUnsettledOperation()) throw new WorkReportFetchAdmissionError('WR_FETCH_BUSY');
    return found;
  }

  function expire(time: number) {
    if (current && (time >= current.expires || !current.scope.isCurrent())) current = undefined;
  }

  return {
    prepare(scope: WorkReportFetchAuthority, operationId: string) {
      if (existing(scope, operationId)) throw new WorkReportFetchAdmissionError('WR_FETCH_ALREADY_REGISTERED');
      const time = now();
      expire(time);
      if (current && current.scope.key !== scope.key) throw new WorkReportFetchAdmissionError('WR_FETCH_NOT_FOUND');
      if (!current || current.operationId !== operationId) {
        current = { scope, operationId, value: randomUUID(), expires: time + permitLifetimeMs };
      }
      return { operationId, startPermit: current.value };
    },
    start(scope: WorkReportFetchAuthority, operationId: string, startPermit: string) {
      if (!isFetchId(startPermit)) throw new WorkReportFetchAdmissionError('WR_INVALID_REQUEST');
      const found = existing(scope, operationId);
      if (found) return { created: false, snapshot: found.snapshot };
      expire(now());
      if (!current || current.scope.key !== scope.key || current.operationId !== operationId || current.value !== startPermit) {
        throw new WorkReportFetchAdmissionError('WR_FETCH_START_PERMIT_INVALID');
      }
      current = undefined;
      return { created: true, snapshot: operations.register(scope, operationId) };
    },
    close() { closed = true; current = undefined; },
  };
}
