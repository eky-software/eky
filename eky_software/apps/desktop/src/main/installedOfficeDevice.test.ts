import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readInstalledOfficeDevice } from './installedOfficeDevice.js';

const profile = { environmentId: 'demo-office', firebaseProjectId: 'demo-office',
  cloudCompanyId: 'synthetic-company', uid: 'synthetic-office' };

it('matches the office profile and verifies the installed helper bytes before use', async () => {
  const root = await mkdtemp(join(tmpdir(), 'eky-installed-device-'));
  try {
    const dir = join(root, 'desktop-runtime', 'officeDevice');
    await mkdir(dir, { recursive: true });
    const exe = join(dir, 'OfficeDeviceSigner.exe');
    const original = Buffer.alloc(512, 0x5a);
    await writeFile(exe, original, { flag: 'wx' });
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pin = { version: 1, generation: 1, environmentId: profile.environmentId,
      firebaseProjectId: profile.firebaseProjectId, cloudCompanyId: profile.cloudCompanyId,
      officeUid: profile.uid, publicSpki: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
      size: original.length, sha256: createHash('sha256').update(original).digest('hex') };
    expect(readInstalledOfficeDevice(root, profile, undefined)).toBeUndefined();
    expect(readInstalledOfficeDevice(root, { ...profile, uid: 'other' }, pin)).toBeUndefined();
    expect(readInstalledOfficeDevice(root, { ...profile, cloudCompanyId: 'other' }, pin)).toBeUndefined();
    expect(readInstalledOfficeDevice(root, profile, { ...pin, extra: true })).toBeUndefined();
    const device = readInstalledOfficeDevice(root, profile, pin);
    if (!device) throw Error('Expected the synthetic build pin to be accepted');
    expect(device.signerPath).toBe(exe);
    await expect(device.checkSigner()).resolves.toBeUndefined();
    const changed = Buffer.from(original);
    changed[changed.length - 1] = 0xff;
    await writeFile(exe, changed);
    await expect(device.checkSigner()).rejects.toThrow('office_device_unavailable');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
