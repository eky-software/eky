import { createHash, randomBytes, verify } from 'node:crypto';
import { officeDeviceSignatureLength, officeDeviceUnavailable as unavailable, parseOfficeDeviceSpki } from './officeDeviceNativeContract.js';

export type OfficeDevicePolicy = Readonly<{
  generation: number; officeUid: string; publicSpki: string;
}>;
type Scope = OfficeDevicePolicy & Readonly<{
  audience: string; environmentId: string; firebaseProjectId: string; cloudCompanyId: string;
}>;
export type OfficeDeviceRequest = Readonly<{
  uid: string; path: '/v1/office/report-access' | '/v1/office/work-reports';
  cursor: string | null; token: string;
}>;
export type DeviceProver = (input: OfficeDeviceRequest, signal: AbortSignal) => Promise<string>;
export type DigestSigner = (digest: Buffer, signal: AbortSignal) => Promise<Buffer>;
const sha = (input: Buffer | string) => createHash('sha256').update(input).digest();

export function createOfficeDeviceProver(policy: Scope, sign: DigestSigner): DeviceProver {
  const { audience, environmentId, firebaseProjectId, cloudCompanyId, officeUid, generation, publicSpki } = policy;
  if (!Number.isSafeInteger(generation) || generation < 1 || typeof officeUid !== 'string' ||
      !officeUid || officeUid.length > 128 || /\p{Cs}/u.test(officeUid) ||
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(firebaseProjectId) || environmentId !== firebaseProjectId ||
      !/^[A-Za-z0-9_-]{1,128}$/u.test(cloudCompanyId) ||
      audience !== 'https://europe-north1-' + firebaseProjectId + '.cloudfunctions.net/officeReportRead') throw unavailable();
  const { bytes, key } = parseOfficeDeviceSpki(publicSpki);
  const keyId = sha(bytes).toString('base64url');
  return async ({ uid, path, cursor, token }, signal) => {
    if (signal.aborted || uid !== officeUid ||
        (path !== '/v1/office/report-access' && path !== '/v1/office/work-reports') ||
        (cursor !== null && (path !== '/v1/office/work-reports' || !/^[A-Za-z0-9_.-]{1,512}$/u.test(cursor))) ||
        typeof token !== 'string' || token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(token)) throw unavailable();
    const issued = Math.floor(Date.now() / 1000);
    const nonce = randomBytes(32).toString('base64url');
    const message = Buffer.from(JSON.stringify(['eky.work-report-office-device-proof','1', audience, environmentId,
      firebaseProjectId, cloudCompanyId, officeUid, generation, keyId, 'GET', path,
      cursor === null ? null : sha(cursor).toString('base64url'), sha(token).toString('base64url'), issued, nonce]));
    const signature = await sign(sha(message), signal);
    const age = Math.floor(Date.now() / 1000) - issued;
    if (signal.aborted || age < -5 || age >= 45 || !Buffer.isBuffer(signature) || signature.length !== officeDeviceSignatureLength ||
        !verify('sha256', message, { key, dsaEncoding: 'ieee-p1363' }, signature)) throw unavailable();
    return ['1', issued, nonce, signature.toString('base64url')].join('.');
  };
}
