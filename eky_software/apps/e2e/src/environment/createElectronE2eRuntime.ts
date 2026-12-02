import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

import { profileInspectionNativeContract } from '../../../backend/src/database/connection/profileInspectionNativeContract.js';
import { workspaceDeletionProofPreload } from '../../../desktop/e2e/workspaceDeletionProofProtocol.js';
import type { E2eWorkerPaths } from './e2eEnvironmentTypes.js';
import {
  createElectronE2eProfile,
  type ElectronE2eProfilePaths,
} from './createElectronE2eProfile.js';
import { writeE2eBackendConfig } from './writeE2eBackendConfig.js';
import { electronNativeObservationsPath } from './electronNativeObservationsPath.js';
import { copyStagedWorkReportPdfExportWriter } from './workReportPdfExportStage.js';

export interface ElectronE2eRuntime {
  backendPort: number;
  configPath: string;
  invoicePdfArchiveDirectoryPath: string;
  observationsPath: string;
  profile: ElectronE2eProfilePaths;
  runtimeInstanceId: string;
  runtimeRoot: string;
  sessionSecret: string;
  supportBundlePath: string;
  userDataPath: string;
}

const repositoryRoot = resolve(import.meta.dirname, '../../../..');
const profileSnapshotRuntimeFiles = [
  'electronProfileSnapshotBrokerTransport.js',
  'profileSnapshotBrokerBackend.js',
  'profileSnapshotBrokerProtocol.js',
  'profileSnapshotBrokerTransport.js',
] as const;

export function createElectronE2eRuntime(input: {
  backendPort: number;
  backendStartupFault?: 'none' | 'missingIncidentsDirectory';
  dialogMode?: 'accept' | 'cancel';
  nativeOpenDialogMode?: 'accept' | 'cancel';
  nativeOpenDialogPurpose?:
    | 'invoicePdfArchive'
    | 'workspaceBackupImport'
    | 'workspaceBackupReplacement';
  paths: E2eWorkerPaths;
  afterRuntimeShutdown?: true;
  scenarioId: string;
  startupMode?: 'backendStartFailure' | 'normal' | 'pendingFirstWindow';
  workspaceBackupPath?: string;
}): ElectronE2eRuntime {
  const applicationPath = createPrivateDirectory(
    join(input.paths.workerRoot, 'desktop-application'),
  );
  const profile = createElectronE2eProfile(input.paths.workerRoot);
  const runtimeInstanceId = randomUUID();
  // Never copy a deployment over the previous generation's pnpm links.
  const resourcesPath = createPrivateDirectory(
    join(input.paths.workerRoot, input.afterRuntimeShutdown ? 'desktop-resources-' + runtimeInstanceId : 'desktop-resources'),
  );
  const userDataPath = createPrivateDirectory(
    join(input.paths.workerRoot, 'desktop-user-data'),
  );
  const applicationDistPath = createPrivateDirectory(
    join(applicationPath, 'dist'),
  );
  const backupPasswordPreloadDirectoryPath = createPrivateDirectory(
    join(applicationDistPath, 'profileBackup', 'passwordWindow'),
  );
  const applicationWebPath = join(applicationPath, 'web');
  cpSync(
    resolve(repositoryRoot, 'apps/desktop/dist/preload'),
    join(applicationDistPath, 'preload'),
    { recursive: true },
  );
  const deletionPreload = workspaceDeletionProofPreload(input.scenarioId);
  if (deletionPreload !== '') {
    appendFileSync(join(applicationDistPath, 'preload', 'index.cjs'), deletionPreload, 'utf8');
  }
  cpSync(
    resolve(repositoryRoot, 'apps/desktop/dist/runtime'),
    join(applicationDistPath, 'runtime'),
    { recursive: true },
  );
  cpSync(
    resolve(
      repositoryRoot,
      'apps/desktop/dist/profileBackup/passwordWindow/backupPasswordPreload.cjs',
    ),
    join(backupPasswordPreloadDirectoryPath, 'backupPasswordPreload.cjs'),
  );
  cpSync(resolve(repositoryRoot, 'apps/web/dist'), applicationWebPath, {
    recursive: true,
  });
  cpSync(
    resolve(repositoryRoot, 'apps/desktop/e2e-backend-stage'),
    join(resourcesPath, 'backend'),
    { recursive: true },
  );
  cpSync(
    resolve(repositoryRoot, 'apps/desktop/e2e-inspection-native-stage'),
    join(resourcesPath, profileInspectionNativeContract.directoryName),
    { recursive: true },
  );
  const desktopRuntimePath = createPrivateDirectory(
    join(resourcesPath, 'desktop-runtime'),
  );
  copyStagedWorkReportPdfExportWriter(input.scenarioId, desktopRuntimePath);
  for (const directoryName of ['runtime', 'secrets', 'invoicePdfArchive']) {
    cpSync(
      resolve(repositoryRoot, 'apps/desktop/dist', directoryName),
      join(desktopRuntimePath, directoryName),
      { recursive: true },
    );
  }
  for (const module of ['main/protocolPolicy.js', 'workspaces/registry/workspaceIdValidation.js',
    'workspaces/registry/workspaceRegistryError.js', 'workspaces/registry/workspaceRegistryValueShape.js']) {
    cpSync(resolve(repositoryRoot, 'apps/desktop/dist', module), join(desktopRuntimePath, module));
  }
  const profileSnapshotRuntimePath = createPrivateDirectory(
    join(desktopRuntimePath, 'profileBackup'),
  );
  for (const fileName of profileSnapshotRuntimeFiles) {
    cpSync(
      resolve(repositoryRoot, 'apps/desktop/dist/profileBackup', fileName),
      join(profileSnapshotRuntimePath, fileName),
    );
  }
  writeFileSync(
    join(desktopRuntimePath, 'package.json'),
    `${JSON.stringify({ private: true, type: 'module' }, null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );

  const backendConfig = writeE2eBackendConfig({
    backendPort: input.backendPort,
    // A real ENOENT in the backend reader, confined to this synthetic runtime.
    paths: input.backendStartupFault === 'missingIncidentsDirectory'
      ? { ...input.paths, incidentsRoot: join(input.paths.incidentsRoot, 'missing-startup-probe') }
      : input.paths,
    scenarioId: input.scenarioId,
  });
  const observationsPath = electronNativeObservationsPath(input.paths.artifactsRoot, runtimeInstanceId);
  const invoicePdfArchiveDirectoryPath = createPrivateDirectory(
    join(input.paths.artifactsRoot, 'invoice-pdf-archive'),
  );
  const supportBundlePath = join(
    input.paths.supportBundlesRoot,
    'electron-support-bundle.json.gz',
  );
  const configPath = join(input.paths.workerRoot, 'electron-config.json');
  const config = {
    backend: {
      configPath: input.paths.runtimeConfigPath,
      port: input.backendPort,
      sessionSecret: backendConfig.backend.sessionSecret,
    },
    dialogMode: input.dialogMode ?? 'accept',
    formatVersion: 2,
    marker: 'EKY_E2E',
    nativeOpenDialog: {
      mode: input.nativeOpenDialogMode ?? 'accept',
      purpose: input.nativeOpenDialogPurpose ?? 'invoicePdfArchive',
    },
    paths: {
      applicationPath,
      invoicePdfArchiveDirectoryPath,
      observationsPath,
      resourcesPath,
      supportBundlePath,
      userDataPath,
      workspaceBackupPath: input.workspaceBackupPath ?? null,
    },
    relaunchMode: 'playwrightManaged',
    runtimeInstanceId,
    runtimeRoot: input.paths.workerRoot,
    scenarioId: input.scenarioId,
    startupMode: input.startupMode ?? 'normal',
  };
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });

  return {
    backendPort: input.backendPort,
    configPath,
    invoicePdfArchiveDirectoryPath,
    observationsPath,
    profile,
    runtimeInstanceId,
    runtimeRoot: input.paths.workerRoot,
    sessionSecret: backendConfig.backend.sessionSecret,
    supportBundlePath,
    userDataPath,
  };
}

export function resolveElectronE2eApplicationPath(): string {
  return resolve(repositoryRoot, 'apps/desktop/e2e-dist');
}

function createPrivateDirectory(path: string): string {
  mkdirSync(path, { mode: 0o700, recursive: true });
  return realpathSync.native(path);
}
