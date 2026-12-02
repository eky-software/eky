import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import {
  addGoogleTreeMember, assertGoogleTreeIdentity, assertGoogleTreeInArchive, desktopGoogleTree,
  maximumAsarHeaderBytes, readApplicationArchiveHeaderSize,
} from './desktopGoogleDependencyStage.mjs';

import {
  assertBackendManifestHasNoBuildPaths,
  BACKEND_BUILD_METADATA_PATHS,
} from './backendBuildMetadata.mjs';
import { profileInspectionNativeContract as inspectionNative } from '../../backend/src/database/connection/profileInspectionNativeContract.ts';
import {
  workReportPdfFontAssets,
  workReportPdfFontDirectory,
} from '../../backend/src/modules/workReports/infrastructure/pdf/workReportPdfFontAssets.ts';

const workReportPdfFontPrefix = 'dist/' + workReportPdfFontDirectory + '/';
const workReportPdfRendererPath = 'dist/modules/workReports/infrastructure/pdf/renderWorkReportPdf.js';

const smokeAllowlist = new Set([
  'dist/main/applicationProtocolSmoke.js',
  'dist/main/packagedSmoke.js',
  'dist/main/packagedSupportBundleSmoke.js',
  'dist/pdf/invoicePdfPreviewSmoke.js',
  'dist/profileBackup/packagedProfileBackupSmoke.js',
  'dist/profileBackup/packagedLegacyProfileSmoke.js',
]);
const updateRuntimeAllowlist = new Set([
  'inspectWindowsInstallerIdentity.ps1',
  'inspectWindowsRegularFile.ps1',
  'launchRollbackWindowsInstaller.ps1',
  'rollbackWindowsInstaller.ps1',
]);
const validStages = new Set([
  'applicationStage',
  'backendStage',
  'desktopRuntimeStage',
  'updateRuntimeStage',
  'profileInspectionNativeStage',
  'packagedApp',
]);
const reviewedVendorSensitiveArtifactAllowlist = new Set([]);
const maximumCredentialJsonInspectionBytes = 1_048_576;
const maximumApplicationBytes = 4_456_448;
const stageLimits = Object.freeze({
  applicationStage: Object.freeze({
    maximumDirectoryDepth: 5,
    maximumFileCount: 544,
    maximumLogicalPathBytes: 96,
    maximumProjectOwnedFileBytes: 1_048_576,
    maximumTotalBytes: maximumApplicationBytes,
  }),
  backendStage: Object.freeze({
    maximumDirectoryDepth: 9,
    maximumFileCount: 2_700,
    maximumLogicalPathBytes: 128,
    maximumProjectOwnedFileBytes: 262_144,
    maximumTotalBytes: 67_108_864,
  }),
  desktopRuntimeStage: Object.freeze({
    maximumDirectoryDepth: 3,
    maximumFileCount: 64,
    maximumLogicalPathBytes: 96,
    maximumProjectOwnedFileBytes: 262_144,
    maximumTotalBytes: 1_048_576,
  }),
  updateRuntimeStage: Object.freeze({
    maximumDirectoryDepth: 1,
    maximumFileCount: 4,
    maximumLogicalPathBytes: 64,
    maximumProjectOwnedFileBytes: 32_768,
    maximumTotalBytes: 64_000,
  }),
  profileInspectionNativeStage: Object.freeze({
    maximumDirectoryDepth: 0,
    maximumFileCount: 2,
    maximumLogicalPathBytes: 64,
    maximumProjectOwnedFileBytes: inspectionNative.maximumNativeBytes,
    maximumTotalBytes: inspectionNative.maximumNativeBytes + inspectionNative.maximumMetadataBytes,
  }),
  packagedApp: Object.freeze({
    maximumDirectoryDepth: 11,
    maximumFileCount: 2_800,
    maximumLogicalPathBytes: 160,
    maximumProjectOwnedFileBytes: 2_359_296,
    maximumTotalBytes: 536_870_912,
  }),
});

export class PackageArtifactInventoryError extends Error {
  constructor(reason) {
    super(`PACKAGE_ARTIFACT_INVENTORY_INVALID:${reason}`);
    this.name = 'PackageArtifactInventoryError';
  }
}

export async function inspectPackageArtifactInventory({ root, stage, onValidatedFiles }) {
  if (!validStages.has(stage)) {
    throw new PackageArtifactInventoryError('STAGE');
  }
  const files = await listRegularFiles(root);
  const limits = stageLimits[stage];
  const hasGoogleTree = stage === 'applicationStage' &&
    files.includes(join(root, 'node_modules', 'google-auth-library', 'package.json'));
  const googleHash = hasGoogleTree ? createHash('sha256') : undefined;
  let googleFiles = 0;
  let googleBytes = 0;
  if (files.length > limits.maximumFileCount + (hasGoogleTree ? desktopGoogleTree.files : 0)) {
    throw new PackageArtifactInventoryError('FILE_COUNT');
  }
  if (stage === 'profileInspectionNativeStage' && files.length !== 2) {
    throw new PackageArtifactInventoryError('INSPECTION_NATIVE_FILES');
  }
  const hash = createHash('sha256').update('Eky package inventory v1\0');
  let totalByteSize = 0;
  let hasWorkReportPdfRenderer = false;
  const validatedPdfFonts = new Set();

  for (const file of files) {
    const logicalPath = relative(root, file).split(sep).join('/');
    const pathBytes = Buffer.from(logicalPath, 'utf8');
    if (pathBytes.byteLength > limits.maximumLogicalPathBytes) {
      throw new PackageArtifactInventoryError('LOGICAL_PATH');
    }
    const googleMember = hasGoogleTree && logicalPath.startsWith('node_modules/');
    if (logicalPath.split('/').length - 1 > (googleMember ? desktopGoogleTree.depth : limits.maximumDirectoryDepth)) {
      throw new PackageArtifactInventoryError('DIRECTORY_DEPTH');
    }
    const metadata = await lstat(file);
    const nativePath = inspectionNativeLogicalPath(logicalPath, stage);
    const backendPath = backendLogicalPath(logicalPath, stage);
    hasWorkReportPdfRenderer ||= backendPath?.toLowerCase() === workReportPdfRendererPath.toLowerCase();
    const fontName = backendPath?.toLowerCase().startsWith(workReportPdfFontPrefix)
      ? backendPath.slice(workReportPdfFontPrefix.length) : undefined;
    const fontAsset = workReportPdfFontAssets.find(asset => asset.name === fontName);
    if (fontName !== undefined && (
      fontAsset === undefined || backendPath !== workReportPdfFontPrefix + fontAsset.name ||
      metadata.nlink !== 1 || metadata.size !== fontAsset.bytes
    )) {
      throw new PackageArtifactInventoryError('WORK_REPORT_PDF_FONT_ARTIFACT');
    }

    if (nativePath !== undefined &&
        (metadata.nlink !== 1 || metadata.size < (nativePath === inspectionNative.fileName ? inspectionNative.minimumNativeBytes : 1) ||
        metadata.size > (nativePath === inspectionNative.fileName ? inspectionNative.maximumNativeBytes : inspectionNative.maximumMetadataBytes))) {
      throw new PackageArtifactInventoryError('INSPECTION_NATIVE_SIZE_OR_LINK');
    }
    const contentReason = await classifyForbiddenArtifactContents({
      file,
      logicalPath,
      size: metadata.size,
      stage,
    });
    if (contentReason !== undefined) {
      throw new PackageArtifactInventoryError(contentReason);
    }
    const reason = classifyForbiddenArtifact(logicalPath, stage);
    if (reason !== undefined) {
      throw new PackageArtifactInventoryError(reason);
    }
    let maximumProjectOwnedFileBytes = limits.maximumProjectOwnedFileBytes;
    if (fontAsset !== undefined) {
      maximumProjectOwnedFileBytes = fontAsset.bytes;
    } else if (nativePath === inspectionNative.fileName) {
      maximumProjectOwnedFileBytes = inspectionNative.maximumNativeBytes;
    } else if (stage === 'packagedApp' && logicalPath === 'resources/app.asar') {
      maximumProjectOwnedFileBytes = maximumApplicationBytes;
      const maximumPayloadBytes = maximumApplicationBytes + desktopGoogleTree.bytes;
      if (metadata.size > maximumApplicationBytes && metadata.size <= maximumPayloadBytes + maximumAsarHeaderBytes) {
        try {
          const headerBytes = await readApplicationArchiveHeaderSize(file);
          await assertGoogleTreeInArchive(file);
          maximumProjectOwnedFileBytes = maximumPayloadBytes + headerBytes;
        } catch {
          throw new PackageArtifactInventoryError('PROJECT_FILE_SIZE');
        }
      }
    }
    if (
      isProjectOwnedArtifact(logicalPath, stage) &&
      metadata.size > maximumProjectOwnedFileBytes
    ) {
      throw new PackageArtifactInventoryError('PROJECT_FILE_SIZE');
    }
    totalByteSize += metadata.size;
    if (
      !Number.isSafeInteger(totalByteSize) ||
      totalByteSize > limits.maximumTotalBytes + (hasGoogleTree ? desktopGoogleTree.bytes : 0)
    ) {
      throw new PackageArtifactInventoryError('SIZE');
    }
    const fileHash = await hashFile(
      file,
      nativePath === undefined && fontAsset === undefined ? undefined : metadata,
      fontAsset === undefined ? undefined : 'WORK_REPORT_PDF_FONT_CHANGED',
    );
    if (googleMember) {
      googleFiles++;
      googleBytes += metadata.size;
      addGoogleTreeMember(googleHash, logicalPath, metadata.size, fileHash);
    }
    if (fontAsset !== undefined) {
      if (fileHash !== fontAsset.sha256) throw new PackageArtifactInventoryError('WORK_REPORT_PDF_FONT_HASH');
      validatedPdfFonts.add(fontAsset.name);
    }
    const lengths = Buffer.alloc(12);
    lengths.writeUInt32BE(pathBytes.byteLength, 0);
    lengths.writeBigUInt64BE(BigInt(metadata.size), 4);
    hash.update(lengths).update(pathBytes).update(fileHash, 'hex');
  }

  if (hasGoogleTree) assertGoogleTreeIdentity(googleHash, googleFiles, googleBytes);
  if ((hasWorkReportPdfRenderer || validatedPdfFonts.size !== 0) &&
      validatedPdfFonts.size !== workReportPdfFontAssets.length) {
    throw new PackageArtifactInventoryError('WORK_REPORT_PDF_FONT_SET');
  }

  // Optional test evidence must not change artifact admission or repeat traversal.
  try { onValidatedFiles?.(Object.freeze(files.map(file => relative(root, file).split(sep).join('/')))); }
  catch { /* Missing optional evidence is reported by its reader. */ }
  return Object.freeze({
    fileCount: files.length,
    identity: hash.digest('hex'),
    stage,
    totalByteSize,
  });
}

export function classifyForbiddenArtifact(logicalPath, stage) {
  const normalized = logicalPath.replaceAll('\\', '/');
  const lowerPath = normalized.toLowerCase();
  const segments = lowerPath.split('/');
  const fileName = segments.at(-1) ?? '';
  const isProjectOwned = isProjectOwnedArtifact(normalized, stage);
  const nativePath = inspectionNativeLogicalPath(normalized, stage);
  if (nativePath !== undefined && ![inspectionNative.fileName, inspectionNative.metadataFileName].includes(nativePath)) {
    return 'UNAPPROVED_INSPECTION_NATIVE_ARTIFACT';
  }

  if (BACKEND_BUILD_METADATA_PATHS.includes(backendLogicalPath(lowerPath, stage))) {
    return 'BACKEND_BUILD_METADATA';
  }

  if (stage === 'updateRuntimeStage' && !updateRuntimeAllowlist.has(normalized)) {
    return 'UNAPPROVED_UPDATE_RUNTIME_ARTIFACT';
  }

  if (/\.(?:key|p12|pfx)$/.test(fileName)) {
    return 'PRIVATE_KEY_ARTIFACT';
  }
  if (isServiceAccountJsonFileName(fileName)) {
    return 'SERVICE_ACCOUNT_ARTIFACT';
  }
  if (/\.(?:sqlite|sqlite3|db)(?:-(?:wal|shm))?$/.test(fileName)) {
    return 'DATABASE';
  }
  if (/\.(?:pdf|ekybackup|ekysupport|jsonl)$/.test(fileName)) {
    return 'BUSINESS_OR_DIAGNOSTIC_ARTIFACT';
  }
  if (fileName === '.env' || fileName.startsWith('.env.')) {
    return 'ENVIRONMENT_FILE';
  }
  if (
    fileName === 'company-email-smtp-v1.dat' ||
    /\.(?:secret|blob)$/.test(fileName)
  ) {
    return 'SECRET_BLOB';
  }
  if (
    segments.includes('support-bundles') ||
    segments.includes('playwright-report') ||
    segments.includes('test-results') ||
    segments.includes('.runtime') ||
    segments.includes('e2e-dist')
  ) {
    return 'GENERATED_TEST_OR_SUPPORT_ARTIFACT';
  }
  if (
    isProjectOwned &&
    (segments.includes('fixtures') ||
      segments.includes('testfixtures') ||
      fileName.endsWith('testsupport.js') ||
      segments.includes('src') ||
      segments.includes('tests') ||
      /\.(?:test|spec)\.[^.]+$/.test(fileName))
  ) {
    return 'SOURCE_OR_TEST_ARTIFACT';
  }
  if (isProjectOwned && fileName.endsWith('.map')) {
    return 'PROJECT_SOURCE_MAP';
  }
  if (
    isProjectOwned &&
    /(?:\.json\.gz|\.(?:log|bak|backup|dmp|pem))$/.test(fileName)
  ) {
    return 'PROJECT_RUNTIME_OR_SENSITIVE_ARTIFACT';
  }
  if (
    !isProjectOwned &&
    /(?:\.json\.gz|\.(?:log|bak|backup|dmp|pem))$/.test(fileName) &&
    !reviewedVendorSensitiveArtifactAllowlist.has(lowerPath)
  ) {
    return 'VENDOR_SENSITIVE_ARTIFACT_REVIEW_REQUIRED';
  }
  if (isProjectOwned && /smoke/i.test(normalized)) {
    if (stage !== 'applicationStage' || !smokeAllowlist.has(normalized)) {
      return 'UNAPPROVED_SMOKE_HELPER';
    }
  }
  return undefined;
}

async function classifyForbiddenArtifactContents({
  file,
  logicalPath,
  size,
  stage,
}) {
  const lowerPath = logicalPath.replaceAll('\\', '/').toLowerCase();

  if (backendLogicalPath(lowerPath, stage) === 'package.json') {
    if (size > stageLimits.backendStage.maximumProjectOwnedFileBytes) {
      return 'PROJECT_FILE_SIZE';
    }
    try {
      assertBackendManifestHasNoBuildPaths(await readFile(file));
    } catch {
      return 'BACKEND_BUILD_MANIFEST';
    }
  }

  if (lowerPath.endsWith('.pem')) {
    const content = await readFile(file, 'utf8');
    if (/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(content)) {
      return 'PRIVATE_KEY_ARTIFACT';
    }
  }

  if (!lowerPath.endsWith('.json')) {
    return undefined;
  }
  if (size > maximumCredentialJsonInspectionBytes) {
    return isProjectOwnedArtifact(logicalPath, stage)
      ? undefined
      : 'VENDOR_CREDENTIAL_JSON_REVIEW_REQUIRED';
  }

  try {
    const value = JSON.parse(await readFile(file, 'utf8'));
    if (isServiceAccountJson(value)) {
      return 'SERVICE_ACCOUNT_ARTIFACT';
    }
  } catch {
    // Non-JSON content with a .json suffix is handled by its owning runtime.
  }
  return undefined;
}

function isServiceAccountJsonFileName(fileName) {
  return (
    fileName.endsWith('.json') &&
    /(?:^|[-_.])service[-_.]?account(?:[-_.]|$)/.test(fileName)
  );
}

function backendLogicalPath(lowerPath, stage) {
  if (stage === 'backendStage') return lowerPath;
  if (stage === 'packagedApp' && lowerPath.startsWith('resources/backend/')) {
    return lowerPath.slice('resources/backend/'.length);
  }
  return undefined;
}

function inspectionNativeLogicalPath(logicalPath, stage) {
  if (stage === 'profileInspectionNativeStage') return logicalPath;
  const prefix = `resources/${inspectionNative.directoryName}/`;
  if (stage === 'packagedApp' && logicalPath.toLowerCase().startsWith(prefix)) return logicalPath.slice(prefix.length);
  return undefined;
}

function isServiceAccountJson(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    value.type === 'service_account' &&
    typeof value.client_email === 'string' &&
    typeof value.private_key === 'string'
  );
}

function isProjectOwnedArtifact(logicalPath, stage) {
  const normalized = logicalPath.replaceAll('\\', '/').toLowerCase();
  const segments = normalized.split('/');
  const nearestNodeModulesIndex = segments.lastIndexOf('node_modules');
  if (nearestNodeModulesIndex !== -1) {
    return segments[nearestNodeModulesIndex + 1] === '@eky';
  }
  if (stage !== 'packagedApp') {
    return true;
  }
  return (
    normalized === 'resources/app.asar' ||
    normalized.startsWith('resources/backend/') ||
    normalized.startsWith('resources/desktop-runtime/') ||
    normalized.startsWith(`resources/${inspectionNative.directoryName}/`) ||
    normalized.startsWith('resources/update-runtime/')
  );
}

async function listRegularFiles(root) {
  const result = [];
  const visit = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new PackageArtifactInventoryError('SYMLINK');
      }
      if (entry.isDirectory()) {
        await visit(path);
      } else if (entry.isFile()) {
        result.push(path);
      } else {
        throw new PackageArtifactInventoryError('FILE_TYPE');
      }
    }
  };
  await visit(root);
  return result.sort((left, right) => {
    const leftPath = relative(root, left).split(sep).join('/');
    const rightPath = relative(root, right).split(sep).join('/');
    return leftPath < rightPath ? -1 : leftPath > rightPath ? 1 : 0;
  });
}

async function hashFile(path, expectedMetadata, changedReason = 'INSPECTION_NATIVE_CHANGED') {
  const hash = createHash('sha256');
  const options = expectedMetadata === undefined ? undefined : { start: 0, end: expectedMetadata.size - 1 };
  let length = 0;
  for await (const chunk of createReadStream(path, options)) {
    length += chunk.length;
    if (expectedMetadata !== undefined && length > expectedMetadata.size) {
      throw new PackageArtifactInventoryError(changedReason);
    }
    hash.update(chunk);
  }
  if (expectedMetadata !== undefined) {
    const after = await lstat(path);
    if (!after.isFile() || after.isSymbolicLink() || after.nlink !== 1 ||
        length !== expectedMetadata.size ||
        ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].some(key => after[key] !== expectedMetadata[key])) {
      throw new PackageArtifactInventoryError(changedReason);
    }
  }
  return hash.digest('hex');
}
