import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const source = fileURLToPath(new URL('../native/work-report-pdf-export/', import.meta.url));
const inputs = ['writer.vcxproj', 'request.hpp', 'request.cpp', 'main.cpp', 'export.cpp'];
export const workReportPdfWriterName = 'EkyWorkReportPdfExport.exe';
export const workReportPdfWriterDirectory = 'workReportPdfExport';
const byteLimit = 262_144;
const buildCommandOptions = { windowsHide: true, timeout: 120_000, maxBuffer: 1_048_576 };
const visualStudioToolchains = [
  ['[17.0,18.0)', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64'],
  // Visual Studio 2026's default component supplies a newer toolset.
  ['[18.0,19.0)', 'Microsoft.VisualStudio.Component.VC.14.44.17.14.x86.x64'],
];

async function executableDigest(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.nlink !== 1 || info.size < 256 || info.size > byteLimit) throw Error('WR_PDF_NATIVE_SIZE');
  const bytes = await readFile(path);
  const pe = bytes.readUInt32LE(0x3c);
  if (bytes.length !== info.size || bytes.readUInt16LE() !== 0x5a4d || pe < 64 || pe > bytes.length - 96 ||
      bytes.readUInt32LE(pe) !== 0x4550 || bytes.readUInt16LE(pe + 4) !== 0x8664 ||
      bytes.readUInt16LE(pe + 24) !== 0x20b || (bytes.readUInt16LE(pe + 22) & 0x2002) !== 0x0002) {
    throw Error('WR_PDF_NATIVE_IMAGE');
  }
  const after = await lstat(path);
  if (!after.isFile() || after.nlink !== 1 ||
      ['dev', 'ino', 'size', 'ctimeMs', 'mtimeMs'].some((key) => after[key] !== info[key])) {
    throw Error('WR_PDF_NATIVE_CHANGED');
  }
  return createHash('sha256').update(bytes).digest('hex');
}

export async function verifyWorkReportPdfWriter(directory, expectedDigest) {
  if (!(await lstat(directory)).isDirectory()) throw Error('WR_PDF_NATIVE_INVENTORY');
  const entries = await readdir(directory, { withFileTypes: true });
  if (entries.length !== 1 || entries[0].name !== workReportPdfWriterName || !entries[0].isFile() ||
      await executableDigest(join(directory, workReportPdfWriterName)) !== expectedDigest) {
    throw Error('WR_PDF_NATIVE_INVENTORY');
  }
}

export async function locateWorkReportPdfMsbuild(programFiles, execute = exec) {
  if (!programFiles || !isAbsolute(programFiles)) throw Error('WR_PDF_NATIVE_TOOLCHAIN');
  const locator = join(programFiles, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  for (const [versionRange, component] of visualStudioToolchains) {
    const { stdout } = await execute(locator, ['-latest', '-products', '*', '-version', versionRange, '-requires',
      component, '-property', 'installationPath'], buildCommandOptions);
    const install = stdout.trim();
    if (install === '') continue;
    if (!isAbsolute(install) || /[\r\n]/u.test(install)) throw Error('WR_PDF_NATIVE_TOOLCHAIN');
    return join(install, 'MSBuild', 'Current', 'Bin', 'MSBuild.exe');
  }
  throw Error('WR_PDF_NATIVE_TOOLCHAIN');
}

export async function prepareWorkReportPdfWriter(directory) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('WR_PDF_NATIVE_PLATFORM');
  const msbuild = await locateWorkReportPdfMsbuild(process.env['ProgramFiles(x86)']);
  const work = await mkdtemp(join(tmpdir(), 'eky-pdf-build-'));
  try {
    for (const input of inputs) await copyFile(join(source, input), join(work, input), constants.COPYFILE_EXCL);
    await exec(msbuild, ['writer.vcxproj', '/nologo', '/verbosity:minimal', '/nodeReuse:false',
      '/p:Configuration=Release', '/p:Platform=x64', '/p:ImportDirectoryBuildProps=false',
      '/p:ImportDirectoryBuildTargets=false'], { ...buildCommandOptions, cwd: work });
    const compiled = join(work, 'out', workReportPdfWriterName);
    const digest = await executableDigest(compiled);
    await mkdir(directory, { recursive: true });
    await copyFile(compiled, join(directory, workReportPdfWriterName), constants.COPYFILE_EXCL);
    await verifyWorkReportPdfWriter(directory, digest);
    return digest;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 4 || process.argv[2] !== '--output' || !isAbsolute(process.argv[3])) {
    throw Error('WR_PDF_NATIVE_ARGUMENTS');
  }
  console.log(await prepareWorkReportPdfWriter(process.argv[3]));
}
