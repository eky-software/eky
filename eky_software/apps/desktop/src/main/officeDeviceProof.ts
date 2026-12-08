import { spawn } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { isAbsolute } from 'node:path';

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
const unavailable = () => new Error('office_device_unavailable');

export function createOfficeDeviceProver(policy: Scope, sign: DigestSigner): DeviceProver {
  const { audience, environmentId, firebaseProjectId, cloudCompanyId, officeUid, generation, publicSpki } = policy;
  if (!Number.isSafeInteger(generation) || generation < 1 || typeof publicSpki !== 'string' ||
      !/^[A-Za-z0-9_-]{122}$/u.test(publicSpki) || typeof officeUid !== 'string' ||
      !officeUid || officeUid.length > 128 || /\p{Cs}/u.test(officeUid) ||
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(firebaseProjectId) || environmentId !== firebaseProjectId ||
      !/^[A-Za-z0-9_-]{1,128}$/u.test(cloudCompanyId) ||
      audience !== 'https://europe-north1-' + firebaseProjectId + '.cloudfunctions.net/officeReportRead') throw unavailable();
  const bytes = Buffer.from(publicSpki, 'base64url');
  if (bytes.length !== 91 || bytes.toString('base64url') !== publicSpki) throw unavailable();
  const key = createPublicKey({ key: bytes, format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' ||
      !key.export({ format: 'der', type: 'spki' }).equals(bytes)) throw unavailable();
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
    if (signal.aborted || age < -5 || age >= 45 || !Buffer.isBuffer(signature) || signature.length !== 64 ||
        !verify('sha256', message, { key, dsaEncoding: 'ieee-p1363' }, signature)) throw unavailable();
    return ['1', issued, nonce, signature.toString('base64url')].join('.');
  };
}

// The main process supplies an absolute path from its verified installation resources.
export function createNativeDigestSigner(executable: string): DigestSigner {
  return (digest, signal) => new Promise<Buffer>((resolve, reject) => {
    if (process.platform !== 'win32' || !isAbsolute(executable) || signal.aborted ||
        !Buffer.isBuffer(digest) || digest.length !== 32) { reject(unavailable()); return; }
    const child = spawn(executable, ['sign'], {
      env: { SystemRoot: process.env.SystemRoot }, shell: false, windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let bad = false;
    const output = Buffer.alloc(64);
    let used = 0;
    const abort = () => { bad = true; child.kill(); };
    const timeout = setTimeout(abort, 5000);
    signal.addEventListener('abort', abort, { once: true });
    child.on('error', () => { bad = true; });
    child.stdin.on('error', abort);
    child.stdout.on('error', abort);
    child.stdout.on('data', (chunk: Buffer) => {
      if (bad) return;
      if (used + chunk.length > output.length) { abort(); return; }
      used += chunk.copy(output, used);
    });
    child.once('close', (status) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      if (bad || signal.aborted || status !== 0 || used !== output.length) reject(unavailable());
      else resolve(output);
    });
    if (signal.aborted) abort();
    else child.stdin.end(digest);
  });
}
