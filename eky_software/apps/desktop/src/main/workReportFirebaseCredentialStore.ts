import { createHash } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, openSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { SafeStorageStringProtector, type SafeStorageApi } from '../secrets/safeStorageStringProtector.js';
import { assertCanonicalPath, readBoundedRegularFile } from './workReportPrivateFile.js';
import type { WorkReportWorkspaceBindingV1 } from './workReportWorkspaceBinding.js';

const format = 'eky-work-report-firebase-session-v1';
const failed = () => Error('WORK_REPORT_SESSION_STORAGE_UNAVAILABLE');

export function validWorkReportRefreshToken(value: unknown): value is string {
  return typeof value === 'string' && /^[\x21-\x7e]{1,8192}$/u.test(value);
}

// Main owns a single installation lease. Neither a workspace backup nor a restored
// database supplies this installation-level slot or its safeStorage encryption.
export function createWorkReportFirebaseCredentialStore(userDataRoot: string, safeStorage: SafeStorageApi,
  binding: WorkReportWorkspaceBindingV1, uid: string) {
  const scope = JSON.stringify([binding.workspaceId, binding.lineageIdentity.profileId, binding.localCompanyId,
    binding.revision, binding.cloud.environmentId, binding.cloud.firebaseProjectId, binding.cloud.cloudCompanyId, uid]);
  const destination = join(userDataRoot, format + '-' + createHash('sha256').update(scope).digest('hex') + '.dat');
  const next = destination + '.next';
  const protector = new SafeStorageStringProtector(safeStorage);

  function isFile(path: string) {
    const file = lstatSync(path, { throwIfNoEntry: false });
    if (file && (!file.isFile() || file.nlink !== 1)) throw failed();
    return file !== undefined;
  }
  type Blocked = 'user_disabled' | 'user_unavailable' | 'session_revoked';
  async function publish(payload: { refreshToken: string } | { blocked: Blocked }, assertCurrent: () => void) {
    const envelope = JSON.stringify({ format, scope, ...payload });
    const bytes = await protector.encrypt(envelope);
    assertCurrent();
    if (bytes.byteLength > 64 * 1024 || (await protector.decrypt(bytes)).value !== envelope) throw failed();
    await assertCanonicalPath(userDataRoot);
    assertCurrent();
    isFile(destination);
    // Bounded synchronous publication keeps disposal/logout and the final rename ordered.
    const fd = openSync(next, 'wx', 0o600);
    try {
      try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(next, destination);
    } catch (error) {
      unlinkSync(next);
      throw error;
    }
  }
  return {
    async read(assertCurrent: () => void) {
      await assertCanonicalPath(userDataRoot);
      assertCurrent();
      if (isFile(next)) throw failed();
      if (!isFile(destination)) return undefined;
      const bytes = await readBoundedRegularFile(destination);
      assertCurrent();
      const { value } = await protector.decrypt(bytes);
      assertCurrent();
      const record: unknown = JSON.parse(value);
      if (typeof record !== 'object' || record === null || !('format' in record) || record.format !== format ||
          !('scope' in record) || record.scope !== scope) throw failed();
      if ('blocked' in record && !('refreshToken' in record) && (record.blocked === 'user_disabled' ||
          record.blocked === 'user_unavailable' || record.blocked === 'session_revoked')) {
        return { blocked: record.blocked as Blocked };
      }
      if ('blocked' in record || !('refreshToken' in record) || !validWorkReportRefreshToken(record.refreshToken)) throw failed();
      return record.refreshToken;
    },
    async write(refreshToken: string, assertCurrent: () => void) {
      if (!validWorkReportRefreshToken(refreshToken)) throw failed();
      await publish({ refreshToken }, assertCurrent);
    },
    block: (blocked: Blocked, assertCurrent: () => void) => publish({ blocked }, assertCurrent),
    async clear(assertCurrent: () => void) {
      await assertCanonicalPath(userDataRoot);
      assertCurrent();
      // A crash can leave the uncommitted encrypted slot. Never promote it.
      for (const path of [next, destination]) {
        if (isFile(path)) unlinkSync(path);
      }
    },
  };
}
