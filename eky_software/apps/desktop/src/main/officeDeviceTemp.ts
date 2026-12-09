import { lstat, mkdtemp, realpath, rm } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { officeDeviceCleanupUnverified, officeDeviceUnavailable } from './officeDeviceNativeContract.js';

// Electron extracts a native ASAR member into its process TEMP. Give it a
// directory that only this invocation owns, without loading from that path.
export async function createOfficeDeviceTemp(root: string) {
  if (!isAbsolute(root) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/u.test(root))) {
    throw officeDeviceUnavailable();
  }
  const canonical = await realpath(root);
  if (relative(root, canonical) !== '' || !(await lstat(canonical)).isDirectory()) throw officeDeviceUnavailable();
  const path = await mkdtemp(join(canonical, 'eky-office-device-'));
  const owned = await lstat(path).catch(() => { throw officeDeviceCleanupUnverified(); });
  const created = await realpath(path).catch(() => { throw officeDeviceCleanupUnverified(); });
  if (!owned.isDirectory() || relative(path, created) !== '') throw officeDeviceCleanupUnverified();

  return {
    path,
    async remove() {
      const current = await lstat(path);
      if (!current.isDirectory() || current.dev !== owned.dev || current.ino !== owned.ino ||
          current.birthtimeMs !== owned.birthtimeMs || relative(path, await realpath(path)) !== '') {
        throw officeDeviceCleanupUnverified();
      }
      await rm(path, { recursive: true, maxRetries: 3, retryDelay: 40 });
      try {
        await lstat(path);
        throw officeDeviceCleanupUnverified();
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw officeDeviceCleanupUnverified();
      }
    },
  };
}
