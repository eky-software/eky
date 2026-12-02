import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, type BigIntStats } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';

import { validateWorkReportJointHandoff } from '../../../backend/e2e/workReportJointOfficeInput.js';
import { maxWorkReportPageBytes } from '../../../backend/src/modules/workReports/domain/workReportSource.js';
import { parseBoundedWorkReportJson } from '../../../backend/src/modules/workReports/infrastructure/workReportJson.js';

export function readWorkReportJointOfficeControl(environment = process.env) {
  if (environment.EKY_E2E !== '1' || environment.CI ||
      !environment.EKY_WR01_CONTROL_ROOT || !isAbsolute(environment.EKY_WR01_CONTROL_ROOT)) {
    throw new Error('WR_JOINT_LOCAL_HANDOFF_REQUIRED');
  }
  try {
    const path = environment.EKY_WR01_CONTROL_ROOT;
    const root = realpathSync.native(path);
    const metadata = lstatSync(path);
    if (relative(path, root) !== '' || !metadata.isDirectory() ||
        relative(realpathSync.native(tmpdir()), dirname(root)) !== '' ||
        !/^wr01-joint-[a-zA-Z0-9_-]+$/u.test(basename(root)) ||
        (process.platform !== 'win32' && (metadata.mode & 0o077) !== 0)) {
      throw new Error();
    }

    const limit = maxWorkReportPageBytes + 256;
    const bytes = readHandoffFile(root, 'office-control.json', limit);
    const value = parseBoundedWorkReportJson(bytes, limit);
    if (!isRecord(value) || Object.keys(value).length !== 2 ||
        !isRecord(value.channel) || Object.keys(value.channel).length !== 2) throw new Error();
    const { port, key } = value.channel;
    if (typeof port !== 'number' || !Number.isSafeInteger(port) || port < 1 || port > 65_535 ||
        typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(key)) throw new Error();
    return {
      handoff: validateWorkReportJointHandoff(value.handoff),
      readPage: (signal?: AbortSignal) => readOfficePageFromOwner(port, key, signal),
    };
  } catch {
    throw new Error('WR_JOINT_LOCAL_HANDOFF_INVALID');
  }
}

function readHandoffFile(root: string, name: string, limit: number): Uint8Array {
  const path = join(root, name);
  const expected = lstatSync(path, { bigint: true });
  if (!expected.isFile() || expected.nlink !== 1n || expected.size < 1n ||
      expected.size > BigInt(limit) || (process.platform !== 'win32' && (expected.mode & 0o077n) !== 0n)) {
    throw new Error();
  }

  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || !sameHandoffFile(expected, opened)) throw new Error();
    const bytes = Buffer.alloc(Number(opened.size));
    let offset = 0;
    while (offset < bytes.length) {
      const length = readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (length === 0) throw new Error();
      offset += length;
    }
    const current = lstatSync(path, { bigint: true });
    if (!current.isFile() || !sameHandoffFile(opened, current) ||
        !sameHandoffFile(opened, fstatSync(fd, { bigint: true }))) throw new Error();
    return bytes;
  } finally {
    closeSync(fd);
  }
}

function sameHandoffFile(expected: BigIntStats, current: BigIntStats): boolean {
  return expected.dev === current.dev && expected.ino === current.ino && expected.nlink === current.nlink &&
    expected.mode === current.mode && expected.size === current.size &&
    expected.mtimeNs === current.mtimeNs && expected.ctimeNs === current.ctimeNs;
}

async function readOfficePageFromOwner(port: number, key: string, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch('http://127.0.0.1:' + port + '/page', {
    headers: { 'x-eky-wr-joint-channel': key },
    redirect: 'error',
    cache: 'no-store',
    ...(signal === undefined ? {} : { signal }),
  });
  const length = Number(response.headers.get('content-length'));
  if (response.status !== 200 || !Number.isSafeInteger(length) || length < 1 ||
      length > maxWorkReportPageBytes || response.body === null) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('WR_JOINT_OFFICE_CHANNEL_FAILED');
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(length);
  let offset = 0;
  let completed = false;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) {
        if (offset !== bytes.length) throw new Error('WR_JOINT_OFFICE_CHANNEL_FAILED');
        completed = true;
        return bytes;
      }
      if (item.value.byteLength > bytes.length - offset) throw new Error('WR_JOINT_OFFICE_CHANNEL_FAILED');
      bytes.set(item.value, offset);
      offset += item.value.byteLength;
    }
  } finally {
    if (!completed) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
