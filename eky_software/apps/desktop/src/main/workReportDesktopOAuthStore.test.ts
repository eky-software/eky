import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StringProtector } from '../secrets/safeStorageStringProtector.js';
import { createWorkReportDesktopOAuthStore } from './workReportDesktopOAuthStore.js';

const id = 'synthetic.apps.googleusercontent.com';
const otherId = 'other.apps.googleusercontent.com';
const secret = 'synthetic-&' + 'X'.repeat(24);
let root: string;
let profile: string;
let selected: string;
let protector: StringProtector;
const desktop = (clientId = id, clientSecret = secret) => ({ installed: {client_id: clientId, client_secret: clientSecret} });
const store = (clientId = id) => createWorkReportDesktopOAuthStore(profile, clientId, protector);
const pick = () => Promise.resolve(selected);
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'eky-oauth-store-'));
  profile = join(root, 'profile');
  await mkdir(profile);
  selected = join(root, 'input.json');
  await writeFile(selected, JSON.stringify(desktop()));
  const key = randomBytes(32);
  protector = {
    async encrypt(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
    },
    async decrypt(input) {
      const bytes = Buffer.from(input);
      const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0,12));
      cipher.setAuthTag(bytes.subarray(12,28));
      return {value: Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString(), shouldReEncrypt: false};
    },
  };
});
afterEach(async () => { await rm(root, {recursive: true, force: true}); });
it('imports a single installed client and reopens with the exchange reader', async () => {
  expect(await store().readDesktopClientSecret(id)).toBeUndefined();
  expect(await store().configure(pick)).toBe('configured');
  const [name] = await readdir(profile);
  const disk = await readFile(join(profile, name!));
  expect(disk.includes(Buffer.from(id))).toBe(false);
  expect(disk.includes(Buffer.from(secret))).toBe(false);
  expect(await store().readDesktopClientSecret(id)).toBe(secret);
  expect(await store().readDesktopClientSecret(otherId)).toBeUndefined();
  await expect(store(otherId).readDesktopClientSecret(otherId)).rejects.toThrow(/^WORK_REPORT_OAUTH_SETUP_UNAVAILABLE$/);
  const noPicker = vi.fn(pick);
  expect(await store().configure(noPicker)).toBe('alreadyConfigured');
  expect(noPicker).not.toHaveBeenCalled();
  expect(await readFile(selected,'utf8')).toBe(JSON.stringify(desktop()));
});
it.each([
  {web: desktop().installed}, {type: 'service_account'}, {...desktop(), web: {}},
  desktop(otherId), desktop(id, ''), desktop(id, 'x'.repeat(2049)), desktop(id, 'line\nfeed'),
  {installed: []}, null,
])('rejects malformed or foreign input %# and leaves the store empty', async input => {
  await writeFile(selected, JSON.stringify(input));
  expect(await store().configure(pick)).toBe('setupUnavailable');
  expect(await readdir(profile)).toEqual([]);
});
it('bounds selected files before reading and rejects links, directories and malformed bytes', async () => {
  await writeFile(selected, Buffer.alloc(65537, 32));
  expect(await store().configure(pick)).toBe('setupUnavailable');
  await writeFile(selected,Buffer.from([0xff]));
  expect(await store().configure(pick)).toBe('setupUnavailable');
  const alias = join(root,'link.json');
  if (process.platform !== 'win32') {
    await symlink(selected,alias);
    expect(await store().configure(async () => alias)).toBe('setupUnavailable');
  }
  await mkdir(join(root,'directory.json'));
  expect(await store().configure(async () => join(root,'directory.json'))).toBe('setupUnavailable');
  expect(await store().configure(async () => root)).toBe('setupUnavailable');
  expect(await readdir(profile)).toEqual([]);
});
it('protects cancellation, picker errors, unavailable encryption and verification failures', async () => {
  expect(await store().configure(async () => undefined)).toBe('cancelled');
  expect(await store().configure(async () => { throw Error(secret); })).toBe('setupUnavailable');
  vi.spyOn(protector,'encrypt').mockRejectedValueOnce(Error(secret));
  expect(await store().configure(pick)).toBe('setupUnavailable');
  vi.spyOn(protector,'decrypt').mockRejectedValueOnce(Error(secret));
  expect(await store().configure(pick)).toBe('setupUnavailable');
  expect(await readdir(profile)).toEqual([]);
});
it('rejects corrupt or substituted persisted ciphertext without exposing provider exceptions', async () => {
  expect(await store().configure(pick)).toBe('configured');
  const [name] = await readdir(profile);
  await writeFile(join(profile,name!), 'broken');
  await expect(store().readDesktopClientSecret(id)).rejects.toThrow(/^WORK_REPORT_OAUTH_SETUP_UNAVAILABLE$/);
  expect(await store().configure(pick)).toBe('setupUnavailable');
});
it('publishes only one of two concurrent imports', async () => {
  let release!: () => void;
  const both = new Promise<void>(done => { release = done; });
  let count = 0;
  async function picker() {
    if (++count === 2) release();
    await both;
    return selected;
  }
  expect((await Promise.all([store().configure(picker),store().configure(picker)])).sort()).toEqual(['configured','setupUnavailable']);
  expect(await store().readDesktopClientSecret(id)).toBe(secret);
  expect(await readdir(profile)).toHaveLength(1);
});

it('does not publish a selection after authority expires during file selection or encryption', async () => {
  let current = true;
  expect(await store().configure(async () => { current = false; return selected; }, () => current)).toBe('setupUnavailable');
  expect(await readdir(profile)).toEqual([]);
  current = true;
  const encrypt = protector.encrypt.bind(protector);
  vi.spyOn(protector, 'encrypt').mockImplementation(async value => { current = false; return encrypt(value); });
  expect(await store().configure(pick, () => current)).toBe('setupUnavailable');
  expect(await readdir(profile)).toEqual([]);
});
