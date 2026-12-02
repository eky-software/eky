import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, link, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  locateWorkReportPdfMsbuild,
  prepareWorkReportPdfWriter,
  verifyWorkReportPdfWriter,
  workReportPdfWriterName,
} from './prepareWorkReportPdfExportNative.mjs';

const execute = promisify(execFile);
const pdf = Buffer.from('%PDF-1.4\n%EKY synthetic work report\n%%EOF\n');
function u32(n) { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(n); return bytes; }
function sized(bytes) { return Buffer.concat([u32(bytes.length), bytes]); }
function frame(destination, roots, content = pdf) {
  return Buffer.concat([Buffer.from('EKYPDF1\n'), u32(roots.length), sized(Buffer.from(destination)),
    ...roots.map((root) => sized(Buffer.from(root))), sized(content)]);
}

const programFiles = join(tmpdir(), 'synthetic-program-files');
const vswhere = join(programFiles, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
const visualStudio17Query = ['-latest', '-products', '*', '-version', '[17.0,18.0)',
  '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'];
const visualStudio18Query = ['-latest', '-products', '*', '-version', '[18.0,19.0)',
  '-requires', 'Microsoft.VisualStudio.Component.VC.14.44.17.14.x86.x64', '-property', 'installationPath'];

test('uses Visual Studio 17 when the supported C++ component is present', async () => {
  const installation = join(tmpdir(), 'visual-studio-17');
  const lookups = [];
  const msbuild = await locateWorkReportPdfMsbuild(programFiles, async (executable, args) => {
    lookups.push(args);
    assert.equal(executable, vswhere);
    return { stdout: installation + '\r\n' };
  });

  assert.deepEqual(lookups, [visualStudio17Query]);
  assert.equal(msbuild, join(installation, 'MSBuild', 'Current', 'Bin', 'MSBuild.exe'));
});

test('accepts Visual Studio 18 only through its v143 x64 component query', async () => {
  const installation = join(tmpdir(), 'visual-studio-18');
  const lookups = [];
  const msbuild = await locateWorkReportPdfMsbuild(programFiles, async (executable, args) => {
    assert.equal(executable, vswhere);
    lookups.push(args);
    return { stdout: args[4] === '[18.0,19.0)' ? installation : '' };
  });

  assert.deepEqual(lookups, [visualStudio17Query, visualStudio18Query]);
  assert.equal(msbuild, join(installation, 'MSBuild', 'Current', 'Bin', 'MSBuild.exe'));
});

test('rejects a host without either supported toolchain', async () => {
  const lookups = [];
  await assert.rejects(locateWorkReportPdfMsbuild(programFiles, async (_executable, args) => {
    lookups.push(args);
    return { stdout: '' };
  }), /WR_PDF_NATIVE_TOOLCHAIN/u);

  assert.deepEqual(lookups, [visualStudio17Query, visualStudio18Query]);
});

test('rejects missing or malformed locator paths without falling back', async () => {
  const unexpected = () => assert.fail('Unexpected toolchain query');
  await assert.rejects(locateWorkReportPdfMsbuild(undefined, unexpected), /WR_PDF_NATIVE_TOOLCHAIN/u);
  await assert.rejects(locateWorkReportPdfMsbuild('relative', unexpected), /WR_PDF_NATIVE_TOOLCHAIN/u);
  for (const stdout of ['relative', join(tmpdir(), 'one') + '\n' + join(tmpdir(), 'two')]) {
    const lookups = [];
    await assert.rejects(locateWorkReportPdfMsbuild(programFiles, async (_executable, args) => {
      lookups.push(args);
      return { stdout };
    }), /WR_PDF_NATIVE_TOOLCHAIN/u);
    assert.deepEqual(lookups, [visualStudio17Query]);
  }
});

test('propagates locator failures without trying another toolchain', async () => {
  const failure = Object.assign(new Error('synthetic locator failure'), { code: 'ETIMEDOUT' });
  await assert.rejects(locateWorkReportPdfMsbuild(programFiles, async (_executable, args) => {
    assert.deepEqual(args, visualStudio17Query);
    throw failure;
  }), error => error === failure);
});

test('the packaged writer commits once within the chosen local directory', { skip: process.platform !== 'win32' }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'eky-pdf-native-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stage = join(root, 'stage');
  const digest = await prepareWorkReportPdfWriter(stage);
  const stagedExe = join(stage, workReportPdfWriterName);
  // Packaging verifies the staged asset before installation. Run the same
  // bytes from a separate file, as the installed application does.
  const runtime = join(root, 'runtime');
  await mkdir(runtime);
  const exe = join(runtime, workReportPdfWriterName);
  await copyFile(stagedExe, exe, constants.COPYFILE_EXCL);
  const stagedFile = await stat(stagedExe, { bigint: true });
  const executionFile = await stat(exe, { bigint: true });
  assert.equal(executionFile.nlink, 1n);
  assert.notDeepEqual([executionFile.dev, executionFile.ino], [stagedFile.dev, stagedFile.ino]);
  const executableHash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
  assert.equal(await executableHash(exe), digest);
  const allowed = join(root, 'Työraportit');
  const managed = join(root, 'EKY managed long folder');
  const nested = join(managed, 'nested');
  await mkdir(nested, { recursive: true });
  await mkdir(allowed);
  const candidate = join(allowed, 'Kylppäri 7,25 h.pdf');
  async function call(input, args = []) {
    const timeout = 30_000;
    const started = performance.now();
    const run = execute(exe, args, {
      cwd: runtime,
      env: process.env.SystemRoot === undefined ? {} : { SystemRoot: process.env.SystemRoot },
      encoding: 'utf8',
      windowsHide: true,
      timeout,
    });
    const closed = new Promise(resolve => run.child.once('close', () => resolve(performance.now())));
    const delivery = pipeline(Readable.from([input]), run.child.stdin);
    const [execution, inputResult] = await Promise.allSettled([run, delivery]);
    const elapsed = (await closed) - started;
    if (execution.status === 'rejected') throw execution.reason;
    assert.ok(elapsed < timeout, 'PDF writer did not close within 30 seconds');
    const { stdout, stderr } = execution.value;
    assert.equal(stderr, '');
    assert.match(stdout, /^(saved|exists|savedCleanupPending|failed|unknown|unsupportedDestination)\n$/u);
    const outcome = stdout.trimEnd();
    if (inputResult.status === 'rejected') {
      // A rejected request may close stdin before reading the entire frame.
      assert.ok(['failed', 'exists', 'unsupportedDestination'].includes(outcome) &&
        ['EPIPE', 'ERR_STREAM_PREMATURE_CLOSE'].includes(inputResult.reason?.code),
      'PDF writer stdin failed without a request rejection');
    }
    return outcome;
  }

  await t.test('new file has the exact submitted bytes and no temporary sibling', async () => {
    assert.equal(await call(frame(candidate, [managed])), 'saved');
    assert.deepEqual(await readFile(candidate), pdf);
    assert.deepEqual(await readdir(allowed), ['Kylppäri 7,25 h.pdf']);
  });
  await t.test('an existing name keeps its file and bytes when the submitted content differs', async () => {
    const before = await stat(candidate, { bigint: true });
    assert.equal(await call(frame(candidate, [managed], Buffer.from('%PDF-different'))), 'exists');
    const after = await stat(candidate, { bigint: true });
    assert.deepEqual([after.dev, after.ino, after.size, after.mtimeNs], [before.dev, before.ino, before.size, before.mtimeNs]);
    assert.deepEqual(await readFile(candidate), pdf);
    assert.deepEqual(await readdir(allowed), ['Kylppäri 7,25 h.pdf']);
  });
  await t.test('managed directory and descendant denied by identity', async () => {
    for (const target of [join(managed.toUpperCase(), 'report.pdf'), join(nested, 'report.pdf')]) {
      assert.equal(await call(frame(target, [managed])), 'unsupportedDestination');
    }
    assert.deepEqual(await readdir(nested), []);
    assert.deepEqual(await readdir(managed), ['nested']);
  });
  await t.test('an existing external hardlink to managed data is preserved', async () => {
    const original = join(managed, 'protected.pdf');
    const existing = join(allowed, 'also-protected.pdf');
    await writeFile(original, 'private synthetic sentinel');
    await link(original, existing);
    try {
      assert.equal(await call(frame(existing, [managed])), 'exists');
      assert.equal(await readFile(original, 'utf8'), 'private synthetic sentinel');
      assert.equal(await readFile(existing, 'utf8'), 'private synthetic sentinel');
    } finally {
      await rm(existing);
      await rm(original);
    }
  });
  await t.test('a real NTFS short alias cannot bypass protected-root containment', async (aliasTest) => {
    // Use an observed identity match on the fresh test root. Some volumes have
    // 8.3 creation disabled; a case-only spelling is not a valid substitute.
    const real = await stat(managed, { bigint: true });
    let alias;
    for (let index = 1; index <= 9; index += 1) {
      const candidateAlias = join(root, 'EKYMAN~' + index);
      const value = await stat(candidateAlias, { bigint: true }).catch(() => undefined);
      if (value && value.dev === real.dev && value.ino === real.ino) { alias = candidateAlias; break; }
    }
    if (!alias) { aliasTest.skip('NTFS test folder has no matching 8.3 alias'); return; }
    assert.equal(await call(frame(join(alias, 'nested', 'report.pdf'), [managed])), 'unsupportedDestination');
    assert.equal(await call(frame(join(nested, 'report.pdf'), [alias])), 'unsupportedDestination');
    assert.deepEqual(await readdir(nested), []);
  });
  await t.test('missing protected root prevents publication', async () => {
    assert.equal(await call(frame(join(allowed, 'missing.pdf'), [managed, join(root, 'missing')])), 'unsupportedDestination');
    assert.deepEqual(await readdir(allowed), ['Kylppäri 7,25 h.pdf']);
  });
  await t.test('a managed directory reached through a junction is blocked', async () => {
    const alias = join(root, 'joined');
    await symlink(managed, alias, 'junction');
    assert.equal(await call(frame(join(alias, 'nested', 'report.pdf'), [managed])), 'unsupportedDestination');
    assert.equal(await call(frame(join(allowed, 'skipped.pdf'), [alias])), 'unsupportedDestination');
    assert.deepEqual(await readdir(nested), []);
  });
  await t.test('unsupported namespaces, empty components, streams and ambiguous names stay unwritten', async () => {
    for (const filename of ['..\\outside.pdf','CON.pdf','LPT¹.pdf','test:out.pdf','end .\\file.pdf','wrong.txt','\\bad.pdf']) {
      assert.equal(await call(frame(allowed + '\\' + filename, [managed])), 'unsupportedDestination');
    }
    for (const path of ['\\\\localhost\\share\\file.pdf', '\\\\?\\C:\\file.pdf', 'C:relative.pdf']) {
      assert.equal(await call(frame(path, [managed])), 'unsupportedDestination');
    }
  });
  await t.test('invalid frames fail closed before staging', async () => {
    const never = join(allowed, 'never.pdf');
    const valid = frame(never, [managed]);
    for (const input of [valid.subarray(0, -1), Buffer.concat([valid, Buffer.from([0])]),
      frame(never, []), frame(never, Array(257).fill(managed)), valid.subarray(0, 4),
      Buffer.concat([Buffer.from('EKYPDF1\n'), u32(1), u32(32768)]),
      Buffer.concat([Buffer.from('EKYPDF1\n'), u32(1), sized(Buffer.from([0xff]))]),
      Buffer.concat([valid.subarray(0, -(pdf.length + 4)), u32(10 * 1024 * 1024 + 1)])]) {
      assert.equal(await call(input), 'failed');
    }
    assert.equal(await call(valid, ['extra']), 'failed');
    assert.deepEqual(await readdir(allowed), ['Kylppäri 7,25 h.pdf']);
  });
  await t.test('repeated execution preserves the copy and the staged executable bytes', async () => {
    assert.equal(await executableHash(exe), digest);
    assert.equal(await executableHash(stagedExe), digest);
    await verifyWorkReportPdfWriter(stage, digest);
  });

  await t.test('the inventory requires a single-link executable with the expected digest', async () => {
    const alias = join(root, 'staged-writer-hardlink.exe');
    await link(stagedExe, alias);
    try {
      await assert.rejects(verifyWorkReportPdfWriter(stage, digest), /WR_PDF_NATIVE_SIZE/u);
    } finally {
      await rm(alias);
    }
    await verifyWorkReportPdfWriter(stage, digest);
    await assert.rejects(verifyWorkReportPdfWriter(stage, '0'.repeat(64)), /WR_PDF_NATIVE_INVENTORY/u);
    await writeFile(join(stage, 'unexpected.dll'), '');
    await assert.rejects(verifyWorkReportPdfWriter(stage, digest), /WR_PDF_NATIVE_INVENTORY/u);
  });
});
