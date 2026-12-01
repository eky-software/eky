import { randomUUID } from 'node:crypto';
import { open, link, unlink } from 'node:fs/promises';
import { extname, join } from 'node:path';

import type { StringProtector } from '../secrets/safeStorageStringProtector.js';
import { assertCanonicalPath, readBoundedRegularFile } from './workReportPrivateFile.js';
import { assertWorkReportGoogleClientId } from './workReportGoogleBrowserLogin.js';

const format = 'eky-work-report-desktop-oauth-v1';
const maxFileBytes = 64 * 1024;
const failed = () => Error('WORK_REPORT_OAUTH_SETUP_UNAVAILABLE');
export type WorkReportDesktopOAuthSetupStatus = 'configured' | 'alreadyConfigured' | 'cancelled' | 'setupUnavailable';

export function createWorkReportDesktopOAuthStore(userDataRoot: string, clientId: string, protector: StringProtector) {
  assertWorkReportGoogleClientId(clientId);
  // Installation-scoped, outside workspace runtimes and business-backup inputs.
  const destination = join(userDataRoot, format + '.dat');

  async function readStored(): Promise<string | undefined> {
    await assertCanonicalPath(userDataRoot);
    let bytes: Buffer;
    try {
      bytes = await readBoundedRegularFile(destination);
    } catch (error) {
      if (hasCode(error, 'ENOENT')) return undefined;
      throw error;
    }
    const { value } = await protector.decrypt(bytes);
    const envelope: unknown = JSON.parse(value);
    if (!isRecord(envelope) || envelope.format !== format || envelope.clientId !== clientId ||
        !validSecret(envelope.secret)) throw failed();
    return envelope.secret;
  }

  async function readDesktopClientSecret(expectedClientId: string): Promise<string | undefined> {
    if (expectedClientId !== clientId) return undefined;
    try {
      return await readStored();
    } catch { throw failed(); }
  }

  let configuring = false;
  async function configure(chooseFile: () => Promise<string | undefined>, isCurrent: () => boolean = () => true): Promise<WorkReportDesktopOAuthSetupStatus> {
    if (configuring || !isCurrent()) return 'setupUnavailable';
    configuring = true;
    try {
      const existing = await readStored();
      if (!isCurrent()) return 'setupUnavailable';
      if (existing !== undefined) return 'alreadyConfigured';
      const selected = await chooseFile();
      if (!isCurrent()) return 'setupUnavailable';
      if (selected === undefined) return 'cancelled';
      if (extname(selected).toLowerCase() !== '.json') throw failed();
      const bytes = await readBoundedRegularFile(selected);
      const source: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (!isRecord(source) || Object.keys(source).length !== 1 || !isRecord(source.installed) ||
          source.installed.client_id !== clientId || !validSecret(source.installed.client_secret)) throw failed();
      const envelope = JSON.stringify({ format, clientId, secret: source.installed.client_secret });
      const ciphertext = await protector.encrypt(envelope);
      if (ciphertext.byteLength < 1 || ciphertext.byteLength > maxFileBytes ||
          (await protector.decrypt(ciphertext)).value !== envelope) throw failed();
      await assertCanonicalPath(userDataRoot);
      await publishOnce(destination, ciphertext, isCurrent);
      return 'configured';
    } catch { return 'setupUnavailable'; }
    finally { configuring = false; }
  }
  return { readDesktopClientSecret, configure };
}

function validSecret(value: unknown): value is string {
  return typeof value === 'string' && /^[\x21-\x7e]{1,2048}$/u.test(value);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function hasCode(error: unknown, code: string) {
  return isRecord(error) && error.code === code;
}

async function publishOnce(destination: string, ciphertext: Uint8Array, isCurrent: () => boolean) {
  const temporary = destination + '.' + randomUUID() + '.tmp';
  const file = await open(temporary, 'wx', 0o600);
  try {
    try {
      await file.writeFile(ciphertext);
      await file.sync();
    } finally { await file.close(); }
    // Atomic no-replace publication. A second process cannot replace the first import.
    if (!isCurrent()) throw failed();
    await link(temporary, destination);
  } finally { await unlink(temporary); }
}
