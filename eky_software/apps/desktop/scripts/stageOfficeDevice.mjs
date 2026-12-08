import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, open, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseStrictJsonObjectBytes } from '../installer/windows-acceptance-harness/strictJsonObject.mjs';

const errorCode = 'OFFICE_DEVICE_BUILD_INVALID';
const invalid = () => Error(errorCode);
const directoryName = 'officeDevice';
const binary = 'OfficeDeviceSigner.exe';
const source = 'OfficeDeviceSigner.cs';
const pinMember = join('dist', 'release', 'officeDeviceBuildPin.js');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const moduleSource = pin => 'export const officeDeviceBuildPin = ' + (pin ? JSON.stringify(pin) : 'undefined') + ';\n';

async function boundedRegularFile(path, minimum, maximum) {
  const before = await lstat(path);
  if (!before.isFile() || before.nlink !== 1 || before.size < minimum || before.size > maximum ||
      relative(path, await realpath(path)) !== '') throw invalid();
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
  try {
    const same = stat => stat.isFile() && stat.nlink === 1 &&
      ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].every(key => stat[key] === before[key]);
    if (!same(await file.stat())) throw invalid();
    const bytes = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== before.size || !same(await file.stat()) || !same(await lstat(path))) throw invalid();
    return bytes.subarray(0, offset);
  } finally { await file.close(); }
}

export async function readOfficeDeviceProfile(repositoryRoot) {
  try {
    const path = join(repositoryRoot, '.eky-local', 'work-reports', 'pilot-office-device.json');
    const raw = parseStrictJsonObjectBytes(await boundedRegularFile(path, 1, 512), { errorCode, maximumBytes: 512 });
    if (Object.keys(raw).length !== 3 || raw.version !== 1 || raw.generation !== 1 ||
        typeof raw.publicSpki !== 'string' || !/^[A-Za-z0-9_-]{122}$/u.test(raw.publicSpki)) throw invalid();
    const bytes = Buffer.from(raw.publicSpki, 'base64url');
    const key = createPublicKey({ key: bytes, type: 'spki', format: 'der' });
    if (bytes.length !== 91 || bytes.toString('base64url') !== raw.publicSpki || key.asymmetricKeyType !== 'ec' ||
        key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' || !key.export({ type: 'spki', format: 'der' }).equals(bytes)) throw invalid();
    return Object.freeze({ generation: raw.generation, publicSpki: raw.publicSpki });
  } catch { throw invalid(); }
}

async function compileSigner(directory, expectedKey) {
  const systemRoot = process.env.SystemRoot;
  if (process.platform !== 'win32' || process.arch !== 'x64' || !systemRoot || !isAbsolute(systemRoot)) throw invalid();
  const work = await mkdtemp(join(tmpdir(), 'eky-office-device-'));
  try {
    const input = fileURLToPath(new URL('../native/office-device/OfficeDeviceSigner.cs', import.meta.url));
    await copyFile(input, join(work, source), constants.COPYFILE_EXCL);
    const compiler = join(systemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    const options = { cwd: work, windowsHide: true, timeout: 30_000, maxBuffer: 65_536,
      input: Buffer.alloc(0), stdio: ['pipe', 'pipe', 'pipe'] };
    execFileSync(compiler, ['/nologo', '/target:exe', '/platform:x64', '/checked+', '/optimize+', '/noconfig',
      '/reference:System.Core.dll', '/reference:System.dll', '/out:' + binary, source], options);
    const executable = join(work, binary);
    const bytes = await boundedRegularFile(executable, 512, 131072);
    const key = execFileSync(executable, ['read-public'], { ...options, env: { SystemRoot: systemRoot }, timeout: 30_000, maxBuffer: 1024 });
    if (!key.equals(Buffer.from(expectedKey, 'base64url'))) throw invalid();
    await mkdir(directory);
    await writeFile(join(directory, binary), bytes, { flag: 'wx' });
    return { sha256: hash(bytes), size: bytes.length };
  } finally { await rm(work, { recursive: true, force: true }); }
}

export async function stageOfficeDevice({ applicationStage, desktopRuntimeStage, officeProfile, deviceProfile }) {
  const target = join(applicationStage, pinMember);
  await writeFile(target, moduleSource(undefined));
  if (!officeProfile?.officeReadServiceReady) {
    if (deviceProfile !== undefined) throw invalid();
    return undefined;
  }
  if (!deviceProfile) throw invalid();
  try {
    const identity = await compileSigner(join(desktopRuntimeStage, directoryName), deviceProfile.publicSpki);
    const pin = Object.freeze({ version: 1, environmentId: officeProfile.environmentId,
      firebaseProjectId: officeProfile.firebaseProjectId, cloudCompanyId: officeProfile.cloudCompanyId,
      officeUid: officeProfile.uid, ...deviceProfile, ...identity });
    await writeFile(target, moduleSource(pin));
    return pin;
  } catch { throw invalid(); }
}

export async function verifyPackagedOfficeDevice(packagedPath, pin) {
  const resources = join(packagedPath, 'resources');
  const archive = join(resources, 'app.asar');
  const directory = join(resources, 'desktop-runtime', directoryName);
  const { extractFile, statFile, uncache } = await import('@electron/asar');
  uncache(archive);
  try {
    const entry = statFile(archive, pinMember, false);
    const expected = Buffer.from(moduleSource(pin));
    if ('files' in entry || 'link' in entry || entry.unpacked || entry.size !== expected.length ||
        !extractFile(archive, pinMember, false).equals(expected)) throw invalid();
    if (pin === undefined) {
      try { await lstat(directory); } catch (error) { if (error?.code === 'ENOENT') return; throw error; }
      throw invalid();
    }
    const names = await readdir(directory);
    if (names.length !== 1 || names[0] !== binary) throw invalid();
    const bytes = await boundedRegularFile(join(directory, binary), pin.size, pin.size);
    if (hash(bytes) !== pin.sha256) throw invalid();
  } catch { throw invalid(); } finally { uncache(archive); }
}
