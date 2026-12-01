import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, normalize } from 'node:path';

const maxFileBytes = 64 * 1024;
const failed = () => Error('WORK_REPORT_PRIVATE_FILE_UNAVAILABLE');

export async function assertCanonicalPath(path: string) {
  if (!isAbsolute(path) || path.length > 4096 || path !== normalize(path) ||
      /[\u0000-\u001f\u007f]/u.test(path)) throw failed();
  if (process.platform === 'win32' && (!/^[a-z]:\\/iu.test(path) || /[:*?"<>|]/u.test(path.slice(2)) ||
      path.split('\\').slice(1).some(part => /[ .]$/u.test(part) ||
        /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)))) throw failed();
  const actual = await realpath(path);
  if ((process.platform === 'win32' ? actual.toLowerCase() !== path.toLowerCase() : actual !== path)) throw failed();
}

export async function readBoundedRegularFile(path: string) {
  await assertCanonicalPath(path);
  const selected = await lstat(path, { bigint: true });
  if (!selected.isFile() || selected.size < 1n || selected.size > BigInt(maxFileBytes)) throw failed();
  const file = await open(path, 'r');
  try {
    const unchanged = async () => {
      const opened = await file.stat({ bigint: true });
      if (!opened.isFile() || opened.dev !== selected.dev || opened.ino !== selected.ino ||
          opened.size !== selected.size || opened.mtimeNs !== selected.mtimeNs) throw failed();
    };
    await unchanged();
    // The extra byte also detects growth. Bound allocation independently of the stream.
    const bytes = Buffer.alloc(Number(selected.size) + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const read = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!read.bytesRead) break;
      offset += read.bytesRead;
    }
    await unchanged();
    if (offset !== Number(selected.size)) throw failed();
    return bytes.subarray(0, offset);
  } finally { await file.close(); }
}
