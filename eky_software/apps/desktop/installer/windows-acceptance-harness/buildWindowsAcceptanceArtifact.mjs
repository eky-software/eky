import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { readInstallerReleaseGitState } from '../installerReleaseContext.mjs';
import { createWindowsInstallerRelease } from '../scripts/releaseWindowsInstaller.mjs';
import {
  createLocalPilotReleaseBundle,
  verifyLocalPilotReleaseBundle,
} from '../scripts/createLocalPilotReleaseBundle.mjs';
import { packageDefaultWindowsApplication } from '../../scripts/packageWindowsApplication.mjs';
import { inspectPackageArtifactInventory } from '../../scripts/package-artifact-inventory.mjs';
import {
  CLEAN_ARTIFACT_DESCRIPTOR_FILENAME,
  readWindowsAcceptanceArtifactDescriptor,
  validateWindowsAcceptanceArtifactDescriptor,
} from './windowsAcceptanceArtifactDescriptor.mjs';
import { writeJsonAtomicExclusive } from './cleanInstallUninstallContracts.mjs';
import { detachWindowsInstallerBuildOutput } from './detachWindowsInstallerBuildOutput.mjs';
import {
  materializeImmutableInstallerFixture,
  verifyLocalImmutableSourceFixture,
} from './localImmutableInstallerFixture.mjs';
import {
  parseAbsoluteWindowsAcceptancePath,
} from './windowsAcceptancePathArgument.mjs';
import { verifyWindowsAcceptanceArtifact } from './verifyWindowsAcceptanceArtifact.mjs';

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = resolve(DIRECTORY, '..', '..', '..', '..');
const CLEAN_BUILD_PHASES = new Set([
  'argumentValidation', 'gitPreflight', 'applicationPackaging',
  'packagedPayloadVerification', 'releaseCandidateSmoke', 'installerRelease',
  'installerPayloadVerification', 'installerFixture', 'pilotBundle',
  'sourceFixtureVerification', 'resultPublication',
]);
const CLEAN_BUILD_FAILURE_CODES = new Set([
  'WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_ARGUMENTS_INVALID',
  'WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_IDENTITY_MISMATCH',
  'WINDOWS_ACCEPTANCE_ARTIFACT_PILOT_BUNDLE_MISMATCH',
  'WINDOWS_ACCEPTANCE_ARTIFACT_IDENTITY_INVALID',
  'WINDOWS_ACCEPTANCE_ARTIFACT_IDENTITY_MISMATCH',
  'WINDOWS_ACCEPTANCE_ARTIFACT_INVALID',
  'WINDOWS_ACCEPTANCE_ARTIFACT_INVENTORY_INVALID',
  'WINDOWS_ACCEPTANCE_ARTIFACT_PACKAGE_INVALID',
  'WINDOWS_ACCEPTANCE_ARTIFACT_UNEXPECTED_FAILURE',
  'WINDOWS_ACCEPTANCE_BUILD_OUTPUT_INVALID',
  'WINDOWS_ACCEPTANCE_LOCAL_FIXTURE_CHANGED',
  'WINDOWS_ACCEPTANCE_LOCAL_FIXTURE_COPY_INVALID',
  'WINDOWS_ACCEPTANCE_LOCAL_FIXTURE_INVALID',
  'WINDOWS_ACCEPTANCE_RELEASE_CANDIDATE_FAILED',
  'WINDOWS_ACCEPTANCE_RESULT_PATH_OCCUPIED',
]);

function isPathInside(parent, candidate) {
  const relation = relative(parent, candidate);
  return relation === '' || (!relation.startsWith('..') && !isAbsolute(relation));
}

export function parseWindowsAcceptanceArtifactBuildArguments(arguments_) {
  if (
    (arguments_.length !== 4 && arguments_.length !== 5) ||
    arguments_[0] !== '--artifact-root' ||
    arguments_[2] !== '--summary-path' ||
    (arguments_.length === 5 && arguments_[4] !== '--release-candidate')
  ) {
    throw new Error('WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_ARGUMENTS_INVALID');
  }
  const artifactRoot = parseAbsoluteWindowsAcceptancePath(
    arguments_[1],
    'WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_ARGUMENTS_INVALID',
  );
  const summaryPath = parseAbsoluteWindowsAcceptancePath(
    arguments_[3],
    'WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_ARGUMENTS_INVALID',
  );
  if (isPathInside(artifactRoot, summaryPath)) {
    throw new Error('WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_ARGUMENTS_INVALID');
  }
  return Object.freeze({
    artifactRoot,
    summaryPath,
    releaseCandidate: arguments_.length === 5,
  });
}

export function runReleaseCandidateSmoke({ spawnProcess = spawn } = {}) {
  return new Promise((resolveSmoke, rejectSmoke) => {
    const child = spawnProcess(process.execPath, [
      resolve(DIRECTORY, '../../scripts/run-packaged-smoke.mjs'),
      '--release-candidate',
    ], { cwd: REPOSITORY_ROOT, shell: false, stdio: 'ignore' });
    let processFailed = false;
    child.once('error', () => { processFailed = true; });
    child.once('close', (code) => {
      if (!processFailed && code === 0) resolveSmoke();
      else rejectSmoke(new Error('WINDOWS_ACCEPTANCE_RELEASE_CANDIDATE_FAILED'));
    });
  });
}

export async function buildWindowsAcceptanceArtifact({
  artifactRoot,
  releaseCandidate = false,
  createInstallerRelease = createWindowsInstallerRelease,
  packageApplication = packageDefaultWindowsApplication,
  readReleaseGitState = readInstallerReleaseGitState,
  inspectPayload = inspectPackageArtifactInventory,
  createPilotBundle = createLocalPilotReleaseBundle,
  verifyReleaseCandidate = runReleaseCandidateSmoke,
}, observeBuildPhase = () => undefined) {
  let fixture = null;
  try {
    if (typeof releaseCandidate !== 'boolean') {
      throw new Error('WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_ARGUMENTS_INVALID');
    }
    observeBuildPhase('gitPreflight');
    const buildRevision = await readReleaseGitState({
      repositoryRoot: REPOSITORY_ROOT,
    });
    observeBuildPhase('applicationPackaging');
    const packagedApplication = await packageApplication({
      pilotBuild: true,
      reportPackagedPath: false,
    });
    observeBuildPhase('packagedPayloadVerification');
    if (
      typeof packagedApplication?.appVersion !== 'string' ||
      typeof packagedApplication?.buildInfo?.buildRevision !== 'string' ||
      !/^[0-9a-f]{7,40}$/.test(
        packagedApplication.buildInfo.buildRevision,
      ) ||
      !buildRevision.startsWith(packagedApplication.buildInfo.buildRevision)
    ) {
      throw new Error('WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_IDENTITY_MISMATCH');
    }
    const payload = await inspectPayload({ root: packagedApplication.packagedPath, stage: 'packagedApp' });
    if (releaseCandidate) {
      observeBuildPhase('releaseCandidateSmoke');
      await verifyReleaseCandidate();
      observeBuildPhase('packagedPayloadVerification');
      const payloadAfterSmoke = await inspectPayload({ root: packagedApplication.packagedPath, stage: 'packagedApp' });
      if (JSON.stringify(payloadAfterSmoke) !== JSON.stringify(payload)) {
        throw new Error('WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_IDENTITY_MISMATCH');
      }
    }
    observeBuildPhase('installerRelease');
    const release = await createInstallerRelease({ buildRevision });
    observeBuildPhase('installerPayloadVerification');
    const payloadAfter = await inspectPayload({ root: packagedApplication.packagedPath, stage: 'packagedApp' });
    if (JSON.stringify(payloadAfter) !== JSON.stringify(payload)) {
      throw new Error('WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_IDENTITY_MISMATCH');
    }
    observeBuildPhase('installerFixture');
    await detachWindowsInstallerBuildOutput(release.manifestPath);
    fixture = await materializeImmutableInstallerFixture(
      release.manifestPath,
      artifactRoot,
    );
    const descriptorPath = resolve(artifactRoot, CLEAN_ARTIFACT_DESCRIPTOR_FILENAME);
    await writeJsonAtomicExclusive(descriptorPath, validateWindowsAcceptanceArtifactDescriptor({
      schemaVersion: 1, buildRevision, manifestSha256: fixture.artifactDescriptorSha256, payload,
    }));
    const { sha256: descriptorSha256 } = await readWindowsAcceptanceArtifactDescriptor(descriptorPath);
    const verified = await verifyWindowsAcceptanceArtifact({
      artifactRoot,
      expectedDescriptorSha256: descriptorSha256,
      expectedBuildRevision: buildRevision,
    });
    if (verified.appVersion !== packagedApplication.appVersion) {
      throw new Error('WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_IDENTITY_MISMATCH');
    }

    // Exercise the release-byte contract without publishing a pilot bundle.
    // The producer owns this temporary copy; consumers receive only the artifact.
    observeBuildPhase('pilotBundle');
    const bundleRoot = resolve(artifactRoot, 'pilot-bundle-verification');
    const bundle = await createPilotBundle({
      buildRevision,
      installerPath: release.installerPath,
      manifestPath: release.manifestPath,
      outputRoot: bundleRoot,
      release: release.release,
    });
    const bundled = await verifyLocalPilotReleaseBundle({
      buildRevision,
      bundleDirectory: bundle.bundleDirectory,
      release: release.release,
    });
    if (bundled.manifest.packageSha256 !== verified.packageSha256) {
      throw new Error('WINDOWS_ACCEPTANCE_ARTIFACT_PILOT_BUNDLE_MISMATCH');
    }
    await rm(bundleRoot, { recursive: true });
    observeBuildPhase('sourceFixtureVerification');
    await verifyWindowsAcceptanceArtifact({
      artifactRoot,
      expectedDescriptorSha256: descriptorSha256,
      expectedBuildRevision: buildRevision,
    });
    await verifyLocalImmutableSourceFixture(fixture);
    return Object.freeze({
      schemaVersion: 1,
      status: 'completed',
      resultCode: 'windowsAcceptanceArtifactBuilt',
      appVersion: verified.appVersion,
      buildRevision: verified.buildRevision,
      descriptorSha256: verified.descriptorSha256,
      packageSha256: verified.packageSha256,
      pilotBundleResultCode: 'pilotBundleVerified',
      releaseCandidateResultCode: releaseCandidate ? 'releaseCandidateVerified' : 'notRequested',
    });
  } catch (error) {
    if (fixture !== null) {
      await rm(artifactRoot, { force: true, recursive: true }).catch(
        () => undefined,
      );
    }
    throw error;
  }
}

export function cleanArtifactBuildFailureSummary(phase, error) {
  const message = error instanceof Error ? Object.getOwnPropertyDescriptor(error, 'message')?.value : undefined;
  return {
    schemaVersion: 1,
    status: 'failed',
    buildPhase: CLEAN_BUILD_PHASES.has(phase) ? phase : null,
    errorCode: CLEAN_BUILD_FAILURE_CODES.has(message)
      ? message : 'WINDOWS_ACCEPTANCE_ARTIFACT_BUILD_FAILED',
  };
}

async function main() {
  let arguments_;
  let artifactBuilt = false;
  let buildPhase = 'argumentValidation';
  try {
    arguments_ = parseWindowsAcceptanceArtifactBuildArguments(
      process.argv.slice(2),
    );
    const summary = await buildWindowsAcceptanceArtifact(arguments_, (phase) => {
      buildPhase = phase;
    });
    artifactBuilt = true;
    buildPhase = 'resultPublication';
    await writeJsonAtomicExclusive(arguments_.summaryPath, summary);
    console.log(JSON.stringify(summary));
  } catch (error) {
    if (artifactBuilt) {
      await rm(arguments_.artifactRoot, { force: true, recursive: true }).catch(
        () => undefined,
      );
    }
    console.error(JSON.stringify(cleanArtifactBuildFailureSummary(buildPhase, error)));
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
