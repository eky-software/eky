import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseStrictJsonObjectBytes } from '../installer/windows-acceptance-harness/strictJsonObject.mjs';

const errorCode = 'OFFICE_DEVICE_BUILD_INVALID';
const invalid = () => Error(errorCode);
const directoryName = 'officeDevice';
const binary = 'officeDevice.node';
const nativeMember = join('dist', 'native', binary);
const maximumModuleBytes = 256 * 1024;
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

// Copy verified Node-API C headers into an isolated build directory. The private
// producer stages this SDK input from its offline build cache, outside the payload.
const headerPins = Object.freeze({
  'node_api.h': '2d4560831e525b47b060ec8a0864ab73993df9e20215ce9f0fe7b24cd31af32a',
  'node_api_types.h': 'a25356630d3058f0a0c8937d9f297e9471e037fda58c2696d8a505c2bd99cb00',
  'js_native_api.h': '5895df50c378dde419fab4569805e6e273e47ff9f23b6885f74d86c9c22f3f83',
  'js_native_api_types.h': '4f19cb90d240765cc0961d92a1ee20f65fdc50db7de1ab0a5cb6bc227224e1a0',
});

async function compileModule(repositoryRoot, target) {
  const toolRoot = process.env.VCToolsInstallDir;
  if (process.platform !== 'win32' || process.arch !== 'x64' || !toolRoot || !isAbsolute(toolRoot)) throw invalid();
  const compiler = join(toolRoot, 'bin', 'Hostx64', 'x64', 'cl.exe');
  const work = await mkdtemp(join(tmpdir(), 'eky-office-device-'));
  try {
    const headers = join(repositoryRoot, '.eky-local', 'office-device-sdk');
    for (const [name, expected] of Object.entries(headerPins)) {
      const bytes = await boundedRegularFile(join(headers, name), 100, 262144);
      if (hash(bytes) !== expected) throw invalid();
      await writeFile(join(work, name), bytes, { flag: 'wx' });
    }
    const source = fileURLToPath(new URL('../native/office-device/officeDevice.cc', import.meta.url));
    const input = await boundedRegularFile(source, 128, 65536);
    await writeFile(join(work, 'officeDevice.cc'), input, { flag: 'wx' });
    execFileSync(compiler, ['/nologo', '/std:c++17', '/O2', '/MT', '/W4', '/WX', '/EHsc', '/GS', '/guard:cf',
      '/LD', '/I.', 'officeDevice.cc', '/link', '/OUT:' + binary, '/MACHINE:X64', '/DYNAMICBASE', '/NXCOMPAT', '/GUARD:CF', '/Brepro'],
      { cwd: work, windowsHide: true, timeout: 60000, maxBuffer: 65536, stdio: ['ignore', 'pipe', 'pipe'] });
    const bytes = await boundedRegularFile(join(work, binary), 512, maximumModuleBytes);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes, { flag: 'wx' });
    return { sha256: hash(bytes), size: bytes.length };
  } finally { await rm(work, { recursive: true, force: true }); }
}

export async function stageOfficeDevice({ applicationStage, repositoryRoot, officeProfile, deviceProfile }) {
  const target = join(applicationStage, pinMember);
  await writeFile(target, moduleSource(undefined));
  if (!officeProfile?.officeReadServiceReady) {
    if (deviceProfile !== undefined) throw invalid();
    return undefined;
  }
  if (!deviceProfile) throw invalid();
  try {
    const identity = await compileModule(repositoryRoot, join(applicationStage, nativeMember));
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
    try { await lstat(directory); throw invalid(); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
    const parent = statFile(archive, join('dist'), false);
    const nativeDir = parent.files?.native;
    if (!pin) {
      if (nativeDir !== undefined) throw invalid();
      return;
    }
    if (!nativeDir?.files || Object.keys(nativeDir.files).length !== 1) throw invalid();
    const workerPath = join('dist', 'main', 'officeDeviceUtility.js');
    const worker = statFile(archive, workerPath, false);
    if ('files' in worker || 'link' in worker || worker.unpacked || worker.size < 1 ||
        worker.size > 65536 || worker.integrity?.algorithm !== 'SHA256' ||
        hash(extractFile(archive, workerPath, false)) !== worker.integrity.hash) throw invalid();
    const module = statFile(archive, nativeMember, false);
    if ('files' in module || 'link' in module || module.unpacked || module.size !== pin.size ||
        module.size < 512 || module.size > maximumModuleBytes || module.integrity?.algorithm !== 'SHA256' ||
        module.integrity.hash !== pin.sha256 || hash(extractFile(archive, nativeMember, false)) !== pin.sha256) throw invalid();
  } catch { throw invalid(); } finally { uncache(archive); }
}
