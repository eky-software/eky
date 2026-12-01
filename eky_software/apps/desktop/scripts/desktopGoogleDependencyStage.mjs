import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, readdir } from 'node:fs/promises';
import { join, sep } from 'node:path';

// Published files of the locked google-auth-library 11.3.4 production closure.
// The identity covers each path, length and SHA-256, including vendor licenses.
export const desktopGoogleTree = Object.freeze({
  files: 433, bytes: 10_998_155, depth: 6,
  identity: '30421d469a84b255b3f2b60e2329b69bafa682eba35ee708f8ee94cf2619816a',
});

export function addGoogleTreeMember(hash, path, bytes, digest) {
  hash.update(path).update('\0').update(String(bytes)).update('\0').update(digest).update('\n');
}

export function assertGoogleTreeIdentity(hash, files, bytes) {
  if (files !== desktopGoogleTree.files || bytes !== desktopGoogleTree.bytes ||
      hash.digest('hex') !== desktopGoogleTree.identity) throw Error('DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID');
}

export async function stageDesktopGoogleDependencies({ applicationStage, deployDirectory, runPnpm }) {
  await runPnpm(['--config.node-linker=hoisted', '--filter', '@eky/desktop', 'deploy', '--prod', deployDirectory]);
  const source = join(deployDirectory, 'node_modules');
  const destination = join(applicationStage, 'node_modules');
  await mkdir(destination, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    // pnpm's root metadata and command shims contain build-time paths. Package contents stay intact.
    if (entry.name.startsWith('.')) continue;
    if (!entry.isDirectory()) throw Error('DESKTOP_GOOGLE_DEPENDENCY_ENTRY_INVALID');
    await cp(join(source, entry.name), join(destination, entry.name), {
      recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true,
    });
  }
  // A missing production dependency must fail the producer even for an otherwise valid older app.
  if (!(await lstat(join(destination, 'google-auth-library/package.json'))).isFile()) {
    throw Error('DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID');
  }
}

export const maximumAsarHeaderBytes = 320 * 1024;

export async function readApplicationArchiveHeaderSize(archive) {
  const { getRawHeader } = await import('@electron/asar');
  const { header, headerString, headerSize } = getRawHeader(archive);
  // ASAR stores two framed Pickles. The header JSON is padded to a four-byte boundary.
  const bytes = 16 + 4 * Math.ceil(Buffer.byteLength(headerString, 'utf8') / 4);
  if (bytes !== headerSize + 8 || bytes > maximumAsarHeaderBytes ||
      headerString !== JSON.stringify(header)) {
    throw Error('DESKTOP_APPLICATION_ARCHIVE_HEADER_INVALID');
  }
  return bytes;
}

// Grant extra app.asar bytes only after checking the actual embedded package files.
export async function assertGoogleTreeInArchive(archive) {
  const { extractFile, listPackage, statFile, uncache } = await import('@electron/asar');
  const hash = createHash('sha256');
  let files = 0;
  let bytes = 0;
  try {
    const members = listPackage(archive, {}).map(path => path.replaceAll('\\', '/').replace(/^\//u, ''))
      .filter(path => path === 'node_modules' || path.startsWith('node_modules/')).sort();
    for (const path of members) {
      const nativeMember = path.split('/').join(sep);
      const entry = statFile(archive, nativeMember, false);
      if (entry.unpacked || 'link' in entry) throw Error('DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID');
      if ('files' in entry) continue;
      files++;
      bytes += entry.size;
      if (!Number.isSafeInteger(entry.size) || entry.size < 0 ||
          files > desktopGoogleTree.files || bytes > desktopGoogleTree.bytes) throw Error('DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID');
      const contents = extractFile(archive, nativeMember, false);
      if (contents.length !== entry.size) throw Error('DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID');
      addGoogleTreeMember(hash, path, entry.size, createHash('sha256').update(contents).digest('hex'));
    }
    assertGoogleTreeIdentity(hash, files, bytes);
  } finally {
    uncache(archive);
  }
}
