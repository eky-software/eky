import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createPackage, createPackageWithOptions } from '@electron/asar';
import { readOfficeDeviceProfile, stageOfficeDevice, verifyPackagedOfficeDevice } from './stageOfficeDevice.mjs';

const rejected = { message: 'OFFICE_DEVICE_BUILD_INVALID' };
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'eky-device-profile-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = join(root, '.eky-local', 'work-reports', 'pilot-office-device.json');
  const app = join(root, 'app');
  const member = join(app, 'dist', 'release', 'officeDeviceBuildPin.js');
  const runtime = join(root, 'resources', 'desktop-runtime');
  await Promise.all([dirname(file), dirname(member), runtime].map(path => mkdir(path, { recursive: true })));
  const publicSpki = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey
    .export({ type: 'spki', format: 'der' }).toString('base64url');
  return { root, file, app, member, runtime, publicSpki };
}

test('device input accepts only one bounded regular file containing a canonical P-256 key and generation', async t => {
  const { root, file, publicSpki } = await fixture(t);
  const input = JSON.stringify({ version: 1, generation: 1, publicSpki });
  await assert.rejects(readOfficeDeviceProfile(root), rejected);
  for (const text of [input.replace('"version":1', '"version":1,"version":1'), input.replace('"generation":1','"generation":2'),
    input.replace(publicSpki, 'x'.repeat(122)), input.replace(publicSpki, publicSpki + '='),
    input.replace('"version":1', '"version":1,"privateKey":"synthetic"'), ' '.repeat(512) + input]) {
    await writeFile(file, text);
    await assert.rejects(readOfficeDeviceProfile(root), rejected);
  }
  await writeFile(file, input);
  assert.deepEqual(await readOfficeDeviceProfile(root), { generation: 1, publicSpki });
  await link(file, join(dirname(file), 'fixture-link'));
  await assert.rejects(readOfficeDeviceProfile(root), rejected);
});

test('generic stage removes a stale pin, verifies disabled ASAR and rejects any included signer', async t => {
  const { root, app, member, runtime } = await fixture(t);
  await writeFile(member, 'stale pin');
  const options = { applicationStage: app, desktopRuntimeStage: runtime };
  assert.equal(await stageOfficeDevice(options), undefined);
  assert.equal(await readFile(member, 'utf8'), 'export const officeDeviceBuildPin = undefined;\n');
  await assert.rejects(stageOfficeDevice({ ...options, officeProfile: { officeReadServiceReady: true } }), rejected);
  await assert.rejects(stageOfficeDevice({ ...options, deviceProfile: {} }), rejected);
  await createPackage(app, join(root, 'resources', 'app.asar'));
  await verifyPackagedOfficeDevice(root, undefined);
  await mkdir(join(runtime, 'officeDevice'));
  await assert.rejects(verifyPackagedOfficeDevice(root, undefined), rejected);
});

test('commissioned package binds the ASAR pin to exact packed native module bytes and the commissioned identity', async t => {
  const { root, app, member, publicSpki } = await fixture(t);
  const bytes = Buffer.alloc(512, 0x37);
  const pin = { version: 1, environmentId: 'demo-office', firebaseProjectId: 'demo-office',
    cloudCompanyId: 'fixture', officeUid: 'fixture-user', generation: 1, publicSpki,
    sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
  await writeFile(member, 'export const officeDeviceBuildPin = ' + JSON.stringify(pin) + ';\n');
  const directory = join(app, 'dist', 'native');
  await mkdir(directory);
  const signer = join(directory, 'officeDevice.node');
  await writeFile(signer, bytes);
  const archive = join(root, 'resources', 'app.asar');
  await createPackage(app, archive);
  await assert.rejects(verifyPackagedOfficeDevice(root, pin), rejected);
  const worker = join(app, 'dist', 'main', 'officeDeviceUtility.js');
  await mkdir(dirname(worker));
  await writeFile(worker, '// synthetic utility fixture');
  await createPackageWithOptions(app, archive, { unpack: '**/officeDeviceUtility.js' });
  await assert.rejects(verifyPackagedOfficeDevice(root, pin), rejected);
  await createPackageWithOptions(app, archive, {});
  await verifyPackagedOfficeDevice(root, pin);
  await createPackageWithOptions(app, archive, { unpack: '**/*.node' });
  await assert.rejects(verifyPackagedOfficeDevice(root, pin), rejected);
  await createPackage(app, archive);
  await assert.rejects(verifyPackagedOfficeDevice(root, { ...pin, officeUid: 'other' }), rejected);
  bytes[bytes.length - 1] ^= 1;
  await writeFile(signer, bytes);
  await createPackage(app, archive);
  await assert.rejects(verifyPackagedOfficeDevice(root, pin), rejected);
});
