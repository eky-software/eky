import { lstat, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative } from 'node:path';
import { officeDeviceNativeEntry, officeDeviceUnavailable, officeDeviceUtilityEntry } from './officeDeviceNativeContract.js';

// Electron handles the virtual ASAR entries. Inspect the physical archive
// separately so a directory named app.asar cannot serve those entries.
const electronRequire = createRequire(import.meta.url);

export function isOfficeDeviceArchivePath(applicationPath: string, resourcesPath: string) {
  return isAbsolute(applicationPath) && isAbsolute(resourcesPath) &&
    relative(join(resourcesPath, 'app.asar'), applicationPath) === '';
}

export async function assertPackedOfficeDeviceEntry(
  archive: string, entry: typeof officeDeviceUtilityEntry | typeof officeDeviceNativeEntry,
) {
  const physical = (electronRequire('original-fs') as typeof import('node:fs')).promises;
  const archiveStat = await physical.lstat(archive);
  if (!archiveStat.isFile() || archiveStat.nlink !== 1 || relative(archive, await physical.realpath(archive)) !== '') {
    throw officeDeviceUnavailable();
  }
  const splitEntry = join(archive + '.unpacked', entry);
  try {
    await physical.lstat(splitEntry);
    throw officeDeviceUnavailable();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw officeDeviceUnavailable();
  }
  const path = join(archive, entry);
  const stat = await lstat(path);
  if (!stat.isFile() || relative(path, await realpath(path)) !== '') throw officeDeviceUnavailable();
  return { path, size: stat.size };
}
