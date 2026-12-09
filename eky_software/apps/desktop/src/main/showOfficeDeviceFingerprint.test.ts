import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { showOfficeDeviceFingerprint } from './showOfficeDeviceFingerprint.js';

vi.mock('node:crypto', async importOriginal => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomBytes: vi.fn() };
});

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const spki = publicKey.export({ format: 'der', type: 'spki' });
const share = 'eky.work-report-office-device-local-possession.v1\0';
const hash = (value: Buffer) => createHash('sha256').update(value).digest();

function fixture() {
  const first = Buffer.alloc(32, 21);
  const second = Buffer.alloc(32, 31);
  const messages = [first, second].map(nonce => Buffer.concat([Buffer.from(share), nonce]));
  vi.mocked(randomBytes as (size: number) => Buffer).mockReset().mockReturnValueOnce(first).mockReturnValueOnce(second);
  const controller = new AbortController();
  const signDigest = vi.fn<(digest: Buffer, signal: AbortSignal) => Promise<Buffer>>().mockImplementation(async digest => {
    const message = messages.find(candidate => hash(candidate).equals(digest));
    if (!message) throw new Error('test challenge mismatch');
    return sign('sha256', message, { key: privateKey, dsaEncoding: 'ieee-p1363' });
  });
  const device = { readPublic: vi.fn(async (_signal: AbortSignal) => spki), sign: signDigest,
    policy: { publicSpki: spki.toString('base64url'), generation: 1, officeUid: 'office' } };
  const options = {
    device, window: { isDestroyed: vi.fn(() => false) }, isCurrent: vi.fn(() => true), signal: controller.signal,
    showMessage: vi.fn(async (_options: unknown) => undefined),
  };
  return { options, controller, challenges: messages.map(hash) };
}

it('displays the pinned fingerprint only after verified independent local challenges', async () => {
  const { options, challenges } = fixture();
  await expect(showOfficeDeviceFingerprint(options)).resolves.toBe(true);
  await expect(showOfficeDeviceFingerprint(options)).resolves.toBe(true);
  expect(options.device.sign.mock.calls).toEqual(challenges.map(digest => [digest, options.signal]));
  const fingerprint = hash(spki).toString('hex').toUpperCase().match(/../g)!.join(':');
  expect(options.showMessage).toHaveBeenCalledTimes(2);
  expect(options.showMessage).toHaveBeenCalledWith(expect.objectContaining({
    signal: options.signal,
    detail: expect.stringContaining([0, 24, 48, 72].map(start => fingerprint.slice(start, start + 23)).join('\n')),
  }));
});

it('rejects a public-key mismatch or signature from the wrong key before displaying', async () => {
  const { options } = fixture();
  options.device.readPublic.mockResolvedValueOnce(Buffer.alloc(91));
  await expect(showOfficeDeviceFingerprint(options)).rejects.toThrow('office_device_unavailable');
  expect(options.device.sign).not.toHaveBeenCalled();
  options.device.sign.mockResolvedValueOnce(Buffer.alloc(64));
  await expect(showOfficeDeviceFingerprint(options)).rejects.toThrow('office_device_unavailable');
  expect(options.showMessage).not.toHaveBeenCalled();
});

it('does not present a fingerprint if ownership ends during proof', async () => {
  const { options, controller } = fixture();
  options.device.sign.mockImplementationOnce(async () => {
    controller.abort();
    return Buffer.alloc(64);
  });
  await expect(showOfficeDeviceFingerprint(options)).resolves.toBe(false);
  expect(options.showMessage).not.toHaveBeenCalled();
});
