import { isCanonicalWorkReportUuid } from '../main/protocolPolicy.js';
import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';

type Source = Readonly<{ environmentId: string; firebaseProjectId: string; cloudCompanyId: string }>;
export interface OfficeProjection {
  readonly runtime: Readonly<{ workspaceId: string; generationId: string }>;
  readonly binding: Readonly<{ workspaceId: string; revision: string; localCompanyId: string; profileId: string; cloud: Source }>;
  readonly session: Readonly<{ uid: string; generationId: string }>;
  readonly officeAccess: Readonly<{ uid: string; source: Source; actions: readonly string[] }>;
}

export interface MainOfficeCapability {
  readonly scope: OfficeProjection;
  readonly signal: AbortSignal;
  isCurrent(): boolean;
  readPage(cursor: string | null, signal: AbortSignal, rejectTerminal: () => void): Promise<Uint8Array>;
}

export type OpenMainOfficeCapability = (
  operationId: string, signal: AbortSignal, openingDocument?: string,
) => Promise<MainOfficeCapability | undefined>;

export function uuid(value: unknown): value is string {
  return typeof value === 'string' && isCanonicalWorkReportUuid(value);
}

export function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return isPlainDataRecord(value) && hasExactDataKeys(value, keys);
}

export function validCursor(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && /^[A-Za-z0-9_.-]{1,512}$/u.test(value));
}

function validSource(value: unknown): value is Source {
  return record(value, ['environmentId', 'firebaseProjectId', 'cloudCompanyId']) &&
    typeof value.firebaseProjectId === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(value.firebaseProjectId) &&
    value.environmentId === value.firebaseProjectId && typeof value.cloudCompanyId === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value.cloudCompanyId);
}

export function validProjection(value: unknown): value is OfficeProjection {
  if (!record(value, ['runtime', 'binding', 'session', 'officeAccess'])) return false;
  const { runtime, binding, session, officeAccess } = value;
  return record(runtime, ['workspaceId','generationId']) && uuid(runtime.workspaceId) && uuid(runtime.generationId) &&
    record(binding, ['workspaceId','revision','localCompanyId','profileId','cloud']) &&
    binding.workspaceId === runtime.workspaceId && uuid(binding.revision) &&
    typeof binding.localCompanyId === 'string' && binding.localCompanyId.length > 0 && binding.localCompanyId.length <= 200 &&
    typeof binding.profileId === 'string' && /^[a-f0-9]{64}$/u.test(binding.profileId) && validSource(binding.cloud) &&
    record(session, ['uid','generationId']) && typeof session.uid === 'string' && session.uid.length > 0 && session.uid.length <= 128 &&
    typeof session.generationId === 'string' && session.generationId.length > 0 && session.generationId.length <= 128 &&
    record(officeAccess, ['uid','source','actions']) && officeAccess.uid === session.uid &&
    validSource(officeAccess.source) && officeAccess.source.firebaseProjectId === binding.cloud.firebaseProjectId &&
    officeAccess.source.cloudCompanyId === binding.cloud.cloudCompanyId &&
    Array.isArray(officeAccess.actions) && officeAccess.actions.length === 1 && officeAccess.actions[0] === 'readCompany';
}
