import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { officeDeviceBuildPin } from '../release/officeDeviceBuildPin.js';
import { assertPackedOfficeDeviceEntry, isOfficeDeviceArchivePath } from './officeDeviceArchive.js';
import {
  officeDeviceNativeEntry, officeDeviceSignatureLength, officeDeviceUnavailable,
  parseOfficeDeviceOperation, readOfficeDeviceBuildPin,
} from './officeDeviceNativeContract.js';

type OfficeDeviceAddon = { readPublic(): Buffer; sign(digest: Buffer, expectedSpki: Buffer): Buffer };
const loadAddon = createRequire(import.meta.url);
const archive = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

async function run(value: unknown) {
  const operation = parseOfficeDeviceOperation(value);
  const pin = readOfficeDeviceBuildPin(officeDeviceBuildPin)?.native;
  if (process.platform !== 'win32' || !isOfficeDeviceArchivePath(archive, process.resourcesPath) || !pin) {
    throw officeDeviceUnavailable();
  }
  const { path, size } = await assertPackedOfficeDeviceEntry(archive, officeDeviceNativeEntry);
  if (size !== pin.size) throw officeDeviceUnavailable();
  const bytes = await readFile(path);
  if (bytes.length !== pin.size || createHash('sha256').update(bytes).digest('hex') !== pin.sha256) {
    throw officeDeviceUnavailable();
  }

  // Electron's ASAR-aware native loader verifies the packed entry as it
  // materializes its OS loader file. Keep the requested path inside app.asar.
  const addon = loadAddon(path) as Partial<OfficeDeviceAddon>;
  if (typeof addon.readPublic !== 'function' || typeof addon.sign !== 'function') throw officeDeviceUnavailable();
  if (operation.op === 'sign') {
    const signature = addon.sign(Buffer.from(operation.digest), pin.expectedSpki);
    if (!Buffer.isBuffer(signature) || signature.length !== officeDeviceSignatureLength) throw officeDeviceUnavailable();
    return signature;
  }
  const spki = addon.readPublic();
  if (!Buffer.isBuffer(spki) || !spki.equals(pin.expectedSpki)) throw officeDeviceUnavailable();
  return spki;
}

const parent = process.parentPort;
if (parent) {
  parent.once('message', ({ data }) => {
    void run(data).then(result => {
      parent.once('message', ({ data: confirmation }) => process.exit(confirmation === 'received' ? 0 : 1));
      parent.postMessage(result);
    }).catch(() => process.exit(1));
  });
}
