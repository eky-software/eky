import { createPublicKey } from 'node:crypto';
import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';

export const officeDeviceDigestLength = 32;
export const officeDeviceSpkiLength = 91;
export const officeDeviceSignatureLength = 64;
export const officeDeviceNativeEntry = 'dist/native/officeDevice.node';
export const officeDeviceUtilityEntry = 'dist/main/officeDeviceUtility.js';

export const officeDeviceUnavailable = () => new Error('office_device_unavailable');
export const officeDeviceCleanupUnverified = () => new Error('office_device_cleanup_unverified');

export function parseOfficeDeviceSpki(encoded: unknown) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]{122}$/u.test(encoded)) throw officeDeviceUnavailable();
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.length !== officeDeviceSpkiLength || bytes.toString('base64url') !== encoded) throw officeDeviceUnavailable();
  const key = createPublicKey({ key: bytes, format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' ||
      !key.export({ format: 'der', type: 'spki' }).equals(bytes)) throw officeDeviceUnavailable();
  return { bytes, key };
}

export function readOfficeDeviceBuildPin(raw: unknown) {
  if (!isPlainDataRecord(raw) || !hasExactDataKeys(raw,
    ['version', 'environmentId', 'firebaseProjectId', 'cloudCompanyId', 'officeUid', 'generation', 'publicSpki', 'sha256', 'size']) ||
    raw.version !== 1 || typeof raw.environmentId !== 'string' || typeof raw.firebaseProjectId !== 'string' ||
    typeof raw.cloudCompanyId !== 'string' || typeof raw.officeUid !== 'string' ||
    typeof raw.generation !== 'number' || !Number.isSafeInteger(raw.generation) || raw.generation < 1 ||
    typeof raw.publicSpki !== 'string' || typeof raw.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(raw.sha256) ||
    typeof raw.size !== 'number' || !Number.isSafeInteger(raw.size) || raw.size < 512 || raw.size > 256 * 1024) return undefined;
  try {
    const { bytes } = parseOfficeDeviceSpki(raw.publicSpki);
    return {
      environmentId: raw.environmentId, firebaseProjectId: raw.firebaseProjectId, cloudCompanyId: raw.cloudCompanyId,
      policy: Object.freeze({ generation: raw.generation, publicSpki: raw.publicSpki, officeUid: raw.officeUid }),
      native: { expectedSpki: bytes, size: raw.size, sha256: raw.sha256 },
    };
  } catch { return undefined; }
}

export type OfficeDeviceOperation = { op: 'readPublic' } | { op: 'sign'; digest: Uint8Array };

export function parseOfficeDeviceOperation(value: unknown): OfficeDeviceOperation {
  if (isPlainDataRecord(value)) {
    if (value.op === 'readPublic' && hasExactDataKeys(value, ['op'])) return { op: 'readPublic' };
    if (value.op === 'sign' && hasExactDataKeys(value, ['op', 'digest']) &&
        value.digest instanceof Uint8Array && value.digest.byteLength === officeDeviceDigestLength) {
      return { op: 'sign', digest: Buffer.from(value.digest) };
    }
  }
  throw officeDeviceUnavailable();
}
