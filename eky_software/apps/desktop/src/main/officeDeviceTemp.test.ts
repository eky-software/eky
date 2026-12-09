import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createOfficeDeviceTemp } from './officeDeviceTemp.js';

it('removes only the unique directory owned by the invocation', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'eky-device-temp-fixture-'));
  try {
    const neighbor = join(root, 'test-neighbor.txt');
    await writeFile(neighbor, 'unchanged');
    const first = await createOfficeDeviceTemp(root);
    const second = await createOfficeDeviceTemp(root);
    expect(first.path).not.toBe(second.path);
    await writeFile(join(first.path, 'synthetic.tmp.node'), 'fixture');
    await first.remove();
    await expect(readFile(join(first.path, 'synthetic.tmp.node'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(neighbor, 'utf8')).resolves.toBe('unchanged');
    await second.remove();
  } finally { await rm(root, { force: true, recursive: true }); }
});

it('does not remove a replacement directory at the observed path', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'eky-device-temp-fixture-'));
  try {
    const scratch = await createOfficeDeviceTemp(root);
    await rename(scratch.path, join(root, 'original'));
    await mkdir(scratch.path);
    const replacement = join(scratch.path, 'replacement.txt');
    await writeFile(replacement, 'fixture');
    await expect(scratch.remove()).rejects.toThrow('office_device_cleanup_unverified');
    await expect(readFile(replacement, 'utf8')).resolves.toBe('fixture');
  } finally { await rm(root, { force: true, recursive: true }); }
});
