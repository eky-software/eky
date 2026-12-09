import {
  access,
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import {
  flipFuses,
  FuseVersion,
  FuseV1Options,
  getCurrentFuseWire,
  FuseState,
} from '@electron/fuses';
import { packager } from '@electron/packager';

import { readDesktopElectronVersion } from './read-desktop-electron-version.mjs';
import { INSTALLER_UPGRADE_CODE } from '../installer/installerIdentity.mjs';
import { readInstallerReleaseConfig } from '../installer/installerVersion.mjs';
import { inspectPackageArtifactInventory } from './package-artifact-inventory.mjs';
import {
  assertPilotBuildPreconditions,
  createPilotArtifactManifest,
  readPilotArtifactManifest,
} from './pilot-build-gate.mjs';
import {
  inspectStagedBetterSqliteRuntime,
  verifyStagedBetterSqliteDatabase,
} from './staged-better-sqlite-runtime.mjs';
import {
  prepareWorkReportPdfWriter,
  verifyWorkReportPdfWriter,
  workReportPdfWriterDirectory,
} from './prepareWorkReportPdfExportNative.mjs';
import { desktopGoogleTree, stageDesktopGoogleDependencies } from './desktopGoogleDependencyStage.mjs';
import { readApprovedWorkReportOfficeProfile, stageWorkReportOfficeModule } from './stageWorkReportOfficeBuildProfile.mjs';
import { readOfficeDeviceProfile, stageOfficeDevice, verifyPackagedOfficeDevice } from './stageOfficeDevice.mjs';
import { stageWorkReportGoogleBuildPin } from './stageWorkReportGoogleBuildPin.mjs';
import { preparePackageBackendStage } from './preparePackageBackendStage.mjs';
import {
  prepareProfileInspectionNativeStage,
  verifyPackagedProfileInspectionNative,
} from './prepareProfileInspectionNativeStage.mjs';
import { profileInspectionNativeContract } from '../../backend/src/database/connection/profileInspectionNativeContract.ts';
import {
  captureBackendBuildMetadataSource,
  normalizeBackendBuildMetadata,
} from './backendBuildMetadata.mjs';
const electronVersion = await readDesktopElectronVersion();
const execFileAsync = promisify(execFile);
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const desktopDirectory = resolve(scriptDirectory, '..');
const repositoryRoot = resolve(desktopDirectory, '../..');
const defaultStagingRoot = resolve(desktopDirectory, '.stage');
const defaultOutputDirectory = resolve(desktopDirectory, 'out');
const pnpmCliPath = process.env.npm_execpath;
const profileSnapshotRuntimeFiles = [
  'electronProfileSnapshotBrokerTransport.js',
  'profileSnapshotBrokerBackend.js',
  'profileSnapshotBrokerProtocol.js',
  'profileSnapshotBrokerTransport.js',
];

const workReportUtilityModules = [
  'main/protocolPolicy.js',
  'workspaces/registry/workspaceIdValidation.js',
  'workspaces/registry/workspaceRegistryError.js',
  'workspaces/registry/workspaceRegistryValueShape.js',
];

const PACKAGE_BUILD_PHASES = new Set([
  'stagingPreparation', 'workspaceBuild', 'backendPreparation', 'buildIdentity',
  'backendValidation', 'applicationPreparation', 'applicationValidation',
  'applicationInventory', 'runtimeInventory', 'updateInventory',
  'electronPackaging', 'electronVersion', 'electronFuses', 'packagedInventory',
  'pilotManifest',
]);

const SAFE_PACKAGE_PLATFORM_FAILURES = new Set([
  'ENOENT', 'EEXIST', 'EACCES', 'EPERM', 'EBUSY', 'ENOSPC', 'EIO',
  'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN',
]);

const SAFE_PACKAGE_PREPARATION_FAILURES = new Set([
  'DESKTOP_GOOGLE_DEPENDENCY_ENTRY_INVALID', 'DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID',
  'WR_PDF_NATIVE_TOOLCHAIN', 'WR_PDF_NATIVE_PLATFORM', 'WR_PDF_NATIVE_SIZE',
  'OFFICE_DEVICE_BUILD_INVALID', 'WR_PDF_NATIVE_IMAGE', 'WR_PDF_NATIVE_CHANGED', 'WR_PDF_NATIVE_INVENTORY',
]);

export function normalizePackageBuildPhase(phase) {
  return PACKAGE_BUILD_PHASES.has(phase) ? phase : null;
}

export function packageBuildFailureSummary(phase, error) {
  const code = Object.getOwnPropertyDescriptor(error ?? {}, 'code')?.value;
  const message = Object.getOwnPropertyDescriptor(error ?? {}, 'message')?.value;
  let failureCode = 'unclassifiedBuildFailure';
  if (SAFE_PACKAGE_PREPARATION_FAILURES.has(message)) {
    failureCode = message;
  } else if (SAFE_PACKAGE_PLATFORM_FAILURES.has(code)) {
    failureCode = code;
  }
  return {
    schemaVersion: 1,
    operation: 'windowsApplicationPackaging',
    status: 'failed',
    packagePhase: normalizePackageBuildPhase(phase),
    failureCode,
  };
}

export function createPackageBuildPhaseObserver(observer) {
  return (phase) => {
    if (typeof observer !== 'function') return;
    try {
      const pending = observer(normalizePackageBuildPhase(phase));
      if (pending !== undefined) Promise.resolve(pending).catch(() => undefined);
    } catch {
      // Optional in-memory diagnostics cannot change packaging results.
    }
  };
}

function run(command, args, options = {}) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, {
      cwd: repositoryRoot,
      env: { ...process.env, CI: 'true' },
      shell: false,
      stdio: 'inherit',
      ...options,
    });

    child.once('error', rejectRun);
    child.once('exit', (code) => {
      if (code === 0) {
        resolveRun();
        return;
      }

      rejectRun(new Error(`${command} exited with code ${String(code)}.`));
    });
  });
}

function runPnpm(args) {
  if (pnpmCliPath === undefined || pnpmCliPath.trim() === '') {
    throw new Error('Run the desktop packaging script through pnpm.');
  }

  return run(process.execPath, [pnpmCliPath, ...args]);
}

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const entryPath = join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await listFiles(entryPath)));
    } else if (entry.isFile()) {
      files.push(entryPath);
    }
  }

  return files;
}

export function createPackageLayout({ outputDirectory, stagingRoot }) {
  return Object.freeze({
    applicationStage: resolve(stagingRoot, 'application'),
    backendStage: resolve(stagingRoot, 'backend'),
    desktopRuntimeStage: resolve(stagingRoot, 'desktop-runtime'),
    outputDirectory: resolve(outputDirectory),
    profileInspectionNativeStage: resolve(stagingRoot, profileInspectionNativeContract.directoryName),
    stagingRoot: resolve(stagingRoot),
    updateRuntimeStage: resolve(stagingRoot, 'update-runtime'),
  });
}

async function assertSafeBackendStage(backendStage) {
  const files = await listFiles(backendStage);
  const unapprovedKeyringPackagePath = ['@napi-rs', 'keyring'].join('/');
  const forbiddenDependencyFile = files.find((filePath) =>
    relative(backendStage, filePath)
      .replaceAll('\\', '/')
      .toLowerCase()
      .includes(unapprovedKeyringPackagePath),
  );

  if (forbiddenDependencyFile !== undefined) {
    throw new Error(
      `Unapproved keyring dependency in backend stage: ${relative(
        backendStage,
        forbiddenDependencyFile,
      )}`,
    );
  }
}

async function buildWorkspaceArtifacts(backendStage) {
  await runPnpm(['--filter', '@eky/permissions', 'build']);
  await runPnpm(['--filter', '@eky/auth', 'build']);
  await runPnpm(['--filter', '@eky/backend', 'build']);
  await runPnpm(['--filter', '@eky/web', 'build']);
  await runPnpm(['--filter', '@eky/desktop', 'build']);
  await runPnpm([
    '--config.node-linker=hoisted',
    '--filter',
    '@eky/backend',
    'deploy',
    '--prod',
    backendStage,
  ]);
}

export async function stageDesktopUtilityRuntime(distribution, desktopRuntimeStage) {
  await cp(
    resolve(distribution, 'runtime'),
    join(desktopRuntimeStage, 'runtime'),
    {
      recursive: true,
    },
  );
  await cp(
    resolve(distribution, 'secrets'),
    join(desktopRuntimeStage, 'secrets'),
    {
      recursive: true,
    },
  );
  await cp(
    resolve(distribution, 'invoicePdfArchive'),
    join(desktopRuntimeStage, 'invoicePdfArchive'),
    {
      recursive: true,
    },
  );
  for (const modulePath of workReportUtilityModules) {
    const destination = join(desktopRuntimeStage, modulePath);
    await mkdir(dirname(destination), { recursive: true });
    await cp(join(distribution, modulePath), destination);
  }
  await mkdir(join(desktopRuntimeStage, 'profileBackup'), {
    recursive: true,
  });
  for (const fileName of profileSnapshotRuntimeFiles) {
    await cp(
      resolve(distribution, 'profileBackup', fileName),
      join(desktopRuntimeStage, 'profileBackup', fileName),
    );
  }
  await writeFile(
    join(desktopRuntimeStage, 'package.json'),
    `${JSON.stringify({ private: true, type: 'module' }, null, 2)}\n`,
    'utf8',
  );
}

async function prepareApplicationStage(
  layout,
  buildInfo,
  packageMode,
  releaseInfo,
) {
  const {
    applicationStage,
    desktopRuntimeStage,
    updateRuntimeStage,
  } = layout;
  await cp(resolve(desktopDirectory, 'dist'), join(applicationStage, 'dist'), {
    recursive: true,
  });
  await cp(resolve(repositoryRoot, 'apps/web/dist'), join(applicationStage, 'web'), {
    recursive: true,
  });
  await stageDesktopUtilityRuntime(resolve(desktopDirectory, 'dist'), desktopRuntimeStage);
  await writeFile(
    join(applicationStage, 'package.json'),
    `${JSON.stringify(
      {
        main: 'dist/main/index.js',
        name: 'eky-desktop',
        productName: 'Eky',
        type: 'module',
        version: buildInfo.appVersion,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  await writeFile(
    join(applicationStage, 'dist', 'build-info.json'),
    `${JSON.stringify(buildInfo, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    join(applicationStage, 'dist', 'package-mode.json'),
    `${JSON.stringify(packageMode, null, 2)}\n`,
    'utf8',
  );
  if (releaseInfo !== undefined) {
    await writeFile(
      join(applicationStage, 'dist', 'release-info.json'),
      `${JSON.stringify(releaseInfo, null, 2)}\n`,
      'utf8',
    );
  }
  await mkdir(updateRuntimeStage, { recursive: true });
  await cp(
    resolve(
      desktopDirectory,
      'resources/update/inspectWindowsInstallerIdentity.ps1',
    ),
    join(updateRuntimeStage, 'inspectWindowsInstallerIdentity.ps1'),
  );
  await cp(
    resolve(
      desktopDirectory,
      'resources/update/inspectWindowsRegularFile.ps1',
    ),
    join(updateRuntimeStage, 'inspectWindowsRegularFile.ps1'),
  );
  await cp(
    resolve(
      desktopDirectory,
      'resources/update/launchRollbackWindowsInstaller.ps1',
    ),
    join(updateRuntimeStage, 'launchRollbackWindowsInstaller.ps1'),
  );
  await cp(
    resolve(
      desktopDirectory,
      'resources/update/rollbackWindowsInstaller.ps1',
    ),
    join(updateRuntimeStage, 'rollbackWindowsInstaller.ps1'),
  );
}

async function assertPackagedDiagnosticsArtifacts(layout, { hasReleaseInfo }) {
  const {
    applicationStage,
    desktopRuntimeStage,
    updateRuntimeStage,
  } = layout;
  const requiredArtifacts = [
    'dist/diagnostics/desktopDiagnosticsTypes.js',
    'dist/diagnostics/operationalLogFolderCapability.js',
    'dist/build-info.json',
    'dist/package-mode.json',
    'dist/main/desktopComposition.js',
    'dist/preload/index.cjs',
    'dist/profileBackup/passwordWindow/backupPasswordPreload.cjs',
    'dist/supportBundle/supportBundleCapability.js',
    'web/index.html',
  ];
  if (hasReleaseInfo) {
    requiredArtifacts.push('dist/release-info.json');
  }
  for (const relativePath of requiredArtifacts) {
    await access(resolve(applicationStage, relativePath));
  }

  for (const relativePath of [
    'invoicePdfArchive/invoicePdfArchiveBrokerClient.js',
    'invoicePdfArchive/invoicePdfArchiveBrokerProtocol.js',
    'invoicePdfArchive/electronInvoicePdfArchiveBrokerTransport.js',
    ...workReportUtilityModules,
    ...profileSnapshotRuntimeFiles.map(
      (fileName) => `profileBackup/${fileName}`,
    ),
  ]) {
    await access(resolve(desktopRuntimeStage, relativePath));
  }
  await access(
    resolve(updateRuntimeStage, 'inspectWindowsInstallerIdentity.ps1'),
  );
  await access(resolve(updateRuntimeStage, 'inspectWindowsRegularFile.ps1'));
  await access(
    resolve(updateRuntimeStage, 'launchRollbackWindowsInstaller.ps1'),
  );
  await access(resolve(updateRuntimeStage, 'rollbackWindowsInstaller.ps1'));
}

async function applyAndVerifyFuses(executablePath) {
  await flipFuses(executablePath, {
    version: FuseVersion.V1,
    strictlyRequireAllFuses: true,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    [FuseV1Options.WasmTrapHandlers]: true,
  });

  const fuseWire = await getCurrentFuseWire(executablePath);
  const expectedFuses = new Map([
    [FuseV1Options.RunAsNode, FuseState.DISABLE],
    [FuseV1Options.EnableCookieEncryption, FuseState.ENABLE],
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable, FuseState.DISABLE],
    [FuseV1Options.EnableNodeCliInspectArguments, FuseState.DISABLE],
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation, FuseState.ENABLE],
    [FuseV1Options.OnlyLoadAppFromAsar, FuseState.ENABLE],
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot, FuseState.DISABLE],
    [FuseV1Options.GrantFileProtocolExtraPrivileges, FuseState.DISABLE],
  ]);

  for (const [fuse, expectedState] of expectedFuses) {
    if (fuseWire[fuse] !== expectedState) {
      throw new Error(`Electron fuse ${String(fuse)} was not set as expected.`);
    }
  }
}

async function assertPackagedElectronVersion(packagedPath) {
  const packagedElectronVersion = (
    await readFile(join(packagedPath, 'version'), 'utf8')
  ).trim();

  if (packagedElectronVersion !== electronVersion) {
    throw new Error('Packaged Electron version did not match package metadata.');
  }
}

async function buildWindowsApplication({
  layout,
  pilotBuild,
  workReportPilot = false,
  prepareBackendStage,
  reportPackagedPath,
  releaseOverride,
}, observePhase) {
  const {
    applicationStage,
    backendStage,
    desktopRuntimeStage,
    outputDirectory,
    profileInspectionNativeStage,
    stagingRoot,
    updateRuntimeStage,
  } = layout;
  const officeProfile = await readApprovedWorkReportOfficeProfile({ repositoryRoot, pilotBuild, workReportPilot });
  const deviceProfile = workReportPilot && officeProfile?.officeReadServiceReady
    ? await readOfficeDeviceProfile(repositoryRoot) : undefined;
  observePhase('stagingPreparation');
  await rm(stagingRoot, { force: true, recursive: true });
  await rm(outputDirectory, { force: true, recursive: true });
  await mkdir(stagingRoot, { recursive: true });
  observePhase('workspaceBuild');
  const backendMetadataSource = await captureBackendBuildMetadataSource({
    repositoryRoot,
  });
  await buildWorkspaceArtifacts(backendStage);
  observePhase('backendPreparation');
  await preparePackageBackendStage({
    backendStage,
    prepareBackendStage,
  });
  await normalizeBackendBuildMetadata({
    backendStage,
    source: backendMetadataSource,
  });
  observePhase('buildIdentity');
  const packageBuildInfoModule = await import(
    pathToFileURL(
      resolve(desktopDirectory, 'dist/release/packageBuildInfo.js'),
    ).href
  );
  const desktopPackageMetadata = JSON.parse(
    await readFile(resolve(desktopDirectory, 'package.json'), 'utf8'),
  );
  const canonicalAppVersion =
    packageBuildInfoModule.readDesktopPackageVersion(desktopPackageMetadata);
  const canonicalInstallerRelease = await readInstallerReleaseConfig(
    resolve(desktopDirectory, 'installer/installer-release.json'),
    resolve(desktopDirectory, 'package.json'),
  );
  const installerRelease = releaseOverride ?? canonicalInstallerRelease;
  const appVersion = releaseOverride?.appVersion ?? canonicalAppVersion;
  const buildInfo = await packageBuildInfoModule.createPackageBuildInfo({
    appVersion,
    repositoryRoot,
  });
  const packageModeModule = await import(
    pathToFileURL(
      resolve(desktopDirectory, 'dist/release/desktopPackageMode.js'),
    ).href
  );
  const packageMode = packageModeModule.createDesktopPackageModeInfo(
    pilotBuild ? 'pilot' : 'localDevelopment',
  );
  const releaseInfo = pilotBuild
    ? Object.freeze({
        appIdentity: installerRelease.appIdentity,
        appVersion: installerRelease.appVersion,
        architecture: installerRelease.architecture,
        buildRevision: buildInfo.buildRevision,
        msiProductVersion: installerRelease.msiProductVersion,
        platform: installerRelease.platform,
        releaseChannel: installerRelease.releaseChannel,
        schemaVersion: 1,
        upgradeCode: INSTALLER_UPGRADE_CODE,
      })
    : undefined;
  let currentHead;
  if (pilotBuild) {
    currentHead = (
      await execFileAsync('git', ['rev-parse', 'HEAD'], {
        cwd: repositoryRoot,
        encoding: 'utf8',
        windowsHide: true,
      })
    ).stdout.trim();
    assertPilotBuildPreconditions({ buildInfo, currentHead });
  }
  observePhase('backendValidation');
  await assertSafeBackendStage(backendStage);
  await inspectPackageArtifactInventory({
    root: backendStage,
    stage: 'backendStage',
  });
  const runtime = await inspectStagedBetterSqliteRuntime({ backendStage });
  const sqliteVersion = await verifyStagedBetterSqliteDatabase({ backendStage });
  console.log(
    `Validated staged better-sqlite3 ${runtime.version} (SQLite ${sqliteVersion}).`,
  );
  const inspectionNativeMetadata = await prepareProfileInspectionNativeStage({
    backendStage,
    buildRoot: resolve(repositoryRoot, '.eky-local/profile-inspection-native-builds'),
    nativeStage: profileInspectionNativeStage,
  });
  await inspectPackageArtifactInventory({
    root: profileInspectionNativeStage,
    stage: 'profileInspectionNativeStage',
  });

  observePhase('applicationPreparation');
  await prepareApplicationStage(layout, buildInfo, packageMode, releaseInfo);
  await stageWorkReportGoogleBuildPin({ applicationStage, repositoryRoot, pilotBuild, workReportPilot });
  await stageWorkReportOfficeModule(applicationStage, officeProfile);
  const officeDevice = await stageOfficeDevice({ applicationStage, repositoryRoot, officeProfile, deviceProfile });
  await stageDesktopGoogleDependencies({
    applicationStage, deployDirectory: join(stagingRoot, 'desktop-production'), runPnpm,
  });
  const pdfWriterDigest = await prepareWorkReportPdfWriter(join(desktopRuntimeStage, workReportPdfWriterDirectory));
  observePhase('applicationValidation');
  await assertPackagedDiagnosticsArtifacts(layout, {
    hasReleaseInfo: pilotBuild,
  });
  observePhase('applicationInventory');
  await inspectPackageArtifactInventory({
    root: applicationStage,
    stage: 'applicationStage',
  });
  observePhase('runtimeInventory');
  await inspectPackageArtifactInventory({
    root: desktopRuntimeStage,
    stage: 'desktopRuntimeStage',
  });
  observePhase('updateInventory');
  await inspectPackageArtifactInventory({
    root: updateRuntimeStage,
    stage: 'updateRuntimeStage',
  });

  observePhase('electronPackaging');
  const packagedPaths = await packager({
    appVersion,
    arch: 'x64',
    // The commissioned native signer must remain inside the integrity-checked archive.
    asar: officeDevice ? {} : true,
    dir: applicationStage,
    electronVersion,
    executableName: 'Eky',
    extraResource: [backendStage, desktopRuntimeStage, updateRuntimeStage, profileInspectionNativeStage],
    name: 'Eky',
    out: outputDirectory,
    overwrite: true,
    platform: 'win32',
    prune: false,
    win32metadata: {
      CompanyName: 'Eky',
      FileDescription: 'Eky Local',
      ProductName: 'Eky',
    },
  });

  if (packagedPaths.length !== 1 || packagedPaths[0] === undefined) {
    throw new Error('Expected exactly one packaged Windows application.');
  }

  const packagedPath = packagedPaths[0];
  const executablePath = join(packagedPath, 'Eky.exe');

  observePhase('electronVersion');
  await assertPackagedElectronVersion(packagedPath);
  // The generic inventory also supports historical packages. This producer requires the SDK.
  if ((await stat(join(packagedPath, 'resources', 'app.asar'))).size < desktopGoogleTree.bytes) {
    throw Error('DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID');
  }
  observePhase('electronFuses');
  await applyAndVerifyFuses(executablePath);
  observePhase('packagedInventory');
  const packagedInventory = await inspectPackageArtifactInventory({
    root: packagedPath,
    stage: 'packagedApp',
  });
  await verifyWorkReportPdfWriter(join(packagedPath, 'resources', 'desktop-runtime', workReportPdfWriterDirectory), pdfWriterDigest);
  await verifyPackagedOfficeDevice(packagedPath, officeDevice);
  await verifyPackagedProfileInspectionNative({
    packagedPath,
    expectedMetadata: inspectionNativeMetadata,
  });
  let manifestPath;
  if (pilotBuild) {
    observePhase('pilotManifest');
    assertPilotBuildPreconditions({ buildInfo, currentHead });
    const manifest = createPilotArtifactManifest({
      buildInfo,
      inventory: packagedInventory,
    });
    manifestPath = join(
      outputDirectory,
      'Eky-win32-x64.pilot-manifest.json',
    );
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    await readPilotArtifactManifest(manifestPath, {
      buildInfo,
      inventory: packagedInventory,
    });
  }
  if (reportPackagedPath) {
    console.log(`Packaged Windows spike: ${packagedPath}`);
  }
  return Object.freeze({
    appVersion,
    buildInfo,
    installerRelease,
    manifestPath,
    packagedInventory,
    packagedPath,
  });
}

export async function packageWindowsApplication(options) {
  const notifyPhase = createPackageBuildPhaseObserver(options.onBuildPhase);
  let packagePhase = null;
  function observePhase(phase) {
    packagePhase = normalizePackageBuildPhase(phase);
    notifyPhase(packagePhase);
  }
  try {
    return await buildWindowsApplication(options, observePhase);
  } catch (error) {
    try {
      console.error(JSON.stringify(packageBuildFailureSummary(packagePhase, error)));
    } catch {
      // Logging cannot change the packaging failure.
    }
    throw error;
  }
}

export async function packageDefaultWindowsApplication(options) {
  return packageWindowsApplication(createDefaultPackageRequest(options));
}

export function createDefaultPackageRequest({
  pilotBuild,
  workReportPilot = false,
  reportPackagedPath,
}) {
  return Object.freeze({
    layout: createPackageLayout({
      outputDirectory: defaultOutputDirectory,
      stagingRoot: defaultStagingRoot,
    }),
    pilotBuild,
    ...(workReportPilot ? { workReportPilot: true } : {}),
    reportPackagedPath,
  });
}
