import { officeDeviceBuildPin } from '../release/officeDeviceBuildPin.js';
import { isOfficeDeviceArchivePath } from './officeDeviceArchive.js';
import { officeDeviceDigestLength, officeDeviceUnavailable, readOfficeDeviceBuildPin } from './officeDeviceNativeContract.js';
import type { DigestSigner, OfficeDevicePolicy } from './officeDeviceProof.js';
import { createOfficeDeviceProcess } from './officeDeviceProcess.js';

type Profile = Readonly<{ environmentId: string; firebaseProjectId: string; cloudCompanyId: string; uid: string }>;
type PackagePaths = Readonly<{ applicationPath: string; resourcesPath: string }>;

export type InstalledOfficeDevice = Readonly<{
  policy: OfficeDevicePolicy;
  sign: DigestSigner;
  readPublic(signal: AbortSignal): Promise<Buffer>;
}>;

export function readInstalledOfficeDevice(
  { applicationPath, resourcesPath }: PackagePaths, profile: Profile, raw: unknown = officeDeviceBuildPin,
): InstalledOfficeDevice | undefined {
  if (!isOfficeDeviceArchivePath(applicationPath, resourcesPath)) return undefined;
  const pin = readOfficeDeviceBuildPin(raw);
  if (!pin || pin.environmentId !== profile.environmentId || pin.firebaseProjectId !== profile.firebaseProjectId ||
      pin.cloudCompanyId !== profile.cloudCompanyId || pin.policy.officeUid !== profile.uid) return undefined;

  const run = createOfficeDeviceProcess(applicationPath);
  return {
    policy: pin.policy,
    async sign(digest, signal) {
      if (!Buffer.isBuffer(digest) || digest.length !== officeDeviceDigestLength) throw officeDeviceUnavailable();
      return run({ op: 'sign', digest }, signal);
    },
    async readPublic(signal) {
      const bytes = await run({ op: 'readPublic' }, signal);
      if (!bytes.equals(pin.native.expectedSpki)) throw officeDeviceUnavailable();
      return bytes;
    },
  };
}
