import { generateKeyPairSync } from 'node:crypto';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { readInstalledOfficeDevice } from './installedOfficeDevice.js';

const processBoundary = vi.hoisted(() => ({ run: vi.fn(), create: vi.fn() }));
vi.mock('./officeDeviceProcess.js', () => ({ createOfficeDeviceProcess: processBoundary.create }));
const profile = { environmentId: 'demo-office', firebaseProjectId: 'demo-office',
  cloudCompanyId: 'synthetic-company', uid: 'synthetic-office' };
const resourcesPath = resolve('synthetic-package', 'resources');
const paths = { resourcesPath, applicationPath: join(resourcesPath, 'app.asar') };
const spki = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'der' });
const pin = { version: 1, generation: 1, environmentId: profile.environmentId,
  firebaseProjectId: profile.firebaseProjectId, cloudCompanyId: profile.cloudCompanyId, officeUid: profile.uid,
  publicSpki: spki.toString('base64url'), size: 153_600, sha256: 'a'.repeat(64) };

it('admits only the pinned package, profile, exact schema and canonical P-256 key', () => {
  processBoundary.create.mockClear();
  expect(readInstalledOfficeDevice(paths, profile)).toBeUndefined();
  expect(readInstalledOfficeDevice({ ...paths, applicationPath: join(resourcesPath, 'app') }, profile, pin)).toBeUndefined();
  expect(readInstalledOfficeDevice({ ...paths, applicationPath: 'app.asar' }, profile, pin)).toBeUndefined();
  expect(readInstalledOfficeDevice(paths, { ...profile, uid: 'other' }, pin)).toBeUndefined();
  expect(readInstalledOfficeDevice(paths, { ...profile, cloudCompanyId: 'other' }, pin)).toBeUndefined();
  expect(readInstalledOfficeDevice(paths, profile, { ...pin, extra: true })).toBeUndefined();
  expect(readInstalledOfficeDevice(paths, profile, { ...pin, size: 256 * 1024 + 1 })).toBeUndefined();
  expect(readInstalledOfficeDevice(paths, profile, { ...pin, publicSpki: 'A'.repeat(122) })).toBeUndefined();
  expect(processBoundary.create).not.toHaveBeenCalled();
});

it('passes only fixed operation parameters and requires the pinned readback', async () => {
  processBoundary.run.mockReset();
  processBoundary.create.mockReturnValue(processBoundary.run);
  const device = readInstalledOfficeDevice(paths, profile, pin)!;
  const signal = new AbortController().signal;
  expect(processBoundary.create).toHaveBeenLastCalledWith(paths.applicationPath);
  await expect(device.sign(Buffer.alloc(31), signal)).rejects.toThrow('office_device_unavailable');
  expect(processBoundary.run).not.toHaveBeenCalled();
  processBoundary.run.mockResolvedValueOnce(Buffer.alloc(64));
  await expect(device.sign(Buffer.alloc(32, 1), signal)).resolves.toHaveLength(64);
  expect(processBoundary.run).toHaveBeenLastCalledWith({ op: 'sign', digest: Buffer.alloc(32, 1) }, signal);
  processBoundary.run.mockResolvedValueOnce(Buffer.alloc(91));
  await expect(device.readPublic(signal)).rejects.toThrow('office_device_unavailable');
  processBoundary.run.mockResolvedValueOnce(spki);
  await expect(device.readPublic(signal)).resolves.toEqual(spki);
});
