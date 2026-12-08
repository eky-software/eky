import { createHash, createPublicKey } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';
import { officeDeviceBuildPin } from '../release/officeDeviceBuildPin.js';

type Profile = Readonly<{ environmentId: string; firebaseProjectId: string; cloudCompanyId: string; uid: string }>;
const unavailable = () => new Error('office_device_unavailable');
const binary = 'OfficeDeviceSigner.exe';
export function readInstalledOfficeDevice(resources: string, profile: Profile, raw: unknown = officeDeviceBuildPin) {
  if (!isAbsolute(resources) || !isPlainDataRecord(raw) || !hasExactDataKeys(raw,
    ['version','environmentId','firebaseProjectId','cloudCompanyId','officeUid','generation','publicSpki','sha256','size']) ||
    raw.version !== 1 || raw.environmentId !== profile.environmentId || raw.firebaseProjectId !== profile.firebaseProjectId ||
    raw.cloudCompanyId !== profile.cloudCompanyId || raw.officeUid !== profile.uid ||
    typeof raw.generation !== 'number' || !Number.isSafeInteger(raw.generation) || raw.generation < 1 ||
    typeof raw.publicSpki !== 'string' || !/^[A-Za-z0-9_-]{122}$/u.test(raw.publicSpki) ||
    typeof raw.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(raw.sha256) ||
    typeof raw.size !== 'number' || !Number.isSafeInteger(raw.size) || raw.size < 512 || raw.size > 131072) return undefined;
  try {
    const input=Buffer.from(raw.publicSpki, 'base64url');
    const key=createPublicKey({key:input,format:'der',type:'spki'});
    if (input.length !== 91 || input.toString('base64url') !== raw.publicSpki || key.asymmetricKeyType !== 'ec' ||
        key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' || !key.export({format:'der',type:'spki'}).equals(input)) return undefined;
  } catch { return undefined; }
  const signerPath = join(resources, 'desktop-runtime', 'officeDevice', binary);
  const sha256 = raw.sha256;
  const size = raw.size;
  // The per-user MSI installs under LocalAppData/Programs/Eky, writable by the current user.
  // Check the helper against the packaged pin before each use. Code running as that user
  // can replace both the helper and the app containing the pin.
  async function checkSigner() {
    for (const dir of [resources, join(resources, 'desktop-runtime'), join(resources, 'desktop-runtime', 'officeDevice')]) {
      if (!(await lstat(dir)).isDirectory() || relative(dir, await realpath(dir)) !== '') throw unavailable();
    }
    const before = await lstat(signerPath);
    if (!before.isFile() || before.nlink !== 1 || before.size !== size || relative(signerPath,await realpath(signerPath)) !== '') throw unavailable();
    const file = await open(signerPath,'r');
    try {
      const current = await file.stat();
      if (!current.isFile() || current.size !== size || current.nlink !== 1 || current.ino !== before.ino || current.dev !== before.dev) throw unavailable();
      const bytes = Buffer.alloc(size+1);
      const {bytesRead}=await file.read(bytes,0,bytes.length,0);
      if (bytesRead !== size || createHash('sha256').update(bytes.subarray(0,size)).digest('hex') !== sha256) throw unavailable();
    } finally { await file.close(); }
  }
  return { signerPath, checkSigner, policy:Object.freeze({generation: raw.generation,publicSpki:raw.publicSpki,officeUid:profile.uid}) };
}
