import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { createOfficeDeviceProver, type OfficeDeviceRequest } from './officeDeviceProof.js';

const nonce = Buffer.alloc(32, 0x5a);
vi.mock('node:crypto', async original => ({
  ...await original<typeof import('node:crypto')>(), randomBytes: (length: number) => {
    if (length !== 32) throw Error('Unexpected nonce size');
    return Buffer.alloc(length, 0x5a);
  },
}));

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const der = publicKey.export({ format: 'der', type: 'spki' });
const policy = {
  officeUid: 'unit-office', generation: 1, publicSpki: der.toString('base64url'),
  firebaseProjectId: 'demo-office', environmentId: 'demo-office', cloudCompanyId: 'synthetic-company',
  audience: 'https://europe-north1-demo-office.cloudfunctions.net/officeReportRead',
};
const now = 1_800_000_000;
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest();
afterEach(() => vi.restoreAllMocks());

it.each(['/v1/office/report-access', '/v1/office/work-reports'] as const)('signs the protocol digest for %s', async path => {
  vi.spyOn(Date, 'now').mockReturnValue(now * 1000);
  const input = {
    uid: policy.officeUid, token: 'test.office.token', path,
    cursor: path === '/v1/office/work-reports' ? 'test-cursor' : null,
  };
  const message = JSON.stringify(['eky.work-report-office-device-proof', '1', policy.audience,
    policy.environmentId, policy.firebaseProjectId, policy.cloudCompanyId, policy.officeUid, policy.generation,
    digest(der).toString('base64url'), 'GET', path, input.cursor && digest(input.cursor).toString('base64url'),
    digest(input.token).toString('base64url'), now, nonce.toString('base64url')]);
  const signature = sign('sha256', Buffer.from(message), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  const prove = createOfficeDeviceProver(policy, async hash => {
    expect(hash).toEqual(digest(message));
    return signature;
  });
  const signed = await prove(input, new AbortController().signal);
  expect(signed).toBe(['1', now, nonce.toString('base64url'), signature.toString('base64url')].join('.'));
});

it('rejects an invalid signature and stops invalid scope before signing', async () => {
  const input: OfficeDeviceRequest = {
    uid: policy.officeUid, token: 'test.office.token', cursor: null, path: '/v1/office/report-access',
  };
  const signer = vi.fn().mockResolvedValue(Buffer.alloc(64));
  const prove = createOfficeDeviceProver(policy, signer);
  await expect(prove({ ...input, uid: 'another-office' }, new AbortController().signal)).rejects.toThrow();
  await expect(prove({ ...input, cursor: 'not-for-access' }, new AbortController().signal)).rejects.toThrow();
  await expect(prove(input, AbortSignal.abort())).rejects.toThrow();
  expect(signer).not.toHaveBeenCalled();
  await expect(prove(input, new AbortController().signal)).rejects.toThrow();
  expect(signer).toHaveBeenCalledOnce();
});
