import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { createDesktopProfilePaths } from '../src/runtime/desktopProfilePaths.js';
import { deriveWorkspaceRoot } from '../src/workspaces/registry/deriveWorkspaceRoot.js';
import { validateWorkspaceId } from '../src/workspaces/registry/workspaceIdValidation.js';
import { WORKSPACE_REGISTRY_FILE_NAME } from '../src/workspaces/registry/workspaceRegistryPaths.js';
import { serializeWorkspaceRegistry } from '../src/workspaces/registry/workspaceRegistrySerializer.js';

export async function prepareElectronWorkReportWorkspaceA(input: {
  runRoot: string;
  runtimeRoot: string;
  userDataPath: string;
  prepareProfile(databaseFilePath: string): Promise<{ companyId: string; profileId: string }>;
}): Promise<{ databaseFilePath: string; companyId: string }> {
  if (process.env.EKY_E2E !== '1') throw new Error('WORK_REPORT_PROFILE_E2E_REQUIRED');
  const base = realpathSync.native(join(tmpdir(), 'eky-e2e'));
  const runRoot = realpathSync.native(input.runRoot);
  const runChild = relative(base, runRoot);
  const runtimeRoot = realpathSync.native(input.runtimeRoot);
  const runtimeChild = relative(runRoot, runtimeRoot);
  const userDataRoot = realpathSync.native(input.userDataPath);
  if (dirname(runChild) !== '.' || !basename(runChild).startsWith('run-') ||
      relative(runRoot, input.runRoot) !== '' || resolve(input.runRoot) !== input.runRoot ||
      lstatSync(input.runRoot).isSymbolicLink() ||
      dirname(runtimeChild) !== '.' || runtimeChild === '' || runtimeChild === '..' ||
      relative(runtimeRoot, input.runtimeRoot) !== '' || lstatSync(input.runtimeRoot).isSymbolicLink() ||
      relative(runtimeRoot, userDataRoot) !== 'desktop-user-data' ||
      relative(userDataRoot, input.userDataPath) !== '' || resolve(input.userDataPath) !== input.userDataPath ||
      !lstatSync(input.userDataPath).isDirectory()) throw new Error('WORK_REPORT_PROFILE_INVALID_ROOT');
  if (readdirSync(userDataRoot).length !== 0) throw new Error('WORK_REPORT_PROFILE_ALREADY_EXISTS');

  const workspaceId = validateWorkspaceId(randomUUID());
  const { workspacesRoot, workspaceRoot } = deriveWorkspaceRoot(userDataRoot, workspaceId, 1);
  const paths = createDesktopProfilePaths(workspaceRoot);
  mkdirSync(workspacesRoot, { mode: 0o700 });
  mkdirSync(workspaceRoot, { mode: 0o700 });
  mkdirSync(dirname(paths.databaseFilePath), { mode: 0o700, recursive: true });
  mkdirSync(paths.invoiceDocumentStorageRoot, { mode: 0o700, recursive: true });
  const { companyId, profileId } = await input.prepareProfile(paths.databaseFilePath);
  const registry = serializeWorkspaceRegistry({
    formatVersion: 2,
    activeWorkspaceId: workspaceId,
    workspaces: [{
      workspaceId,
      workspaceLabel: 'Synthetic Work Reports A',
      lineageIdentity: { formatVersion: 1, profileId },
      layoutVersion: 1,
      lifecycleState: 'ready',
      createdAt: '2026-11-25T08:00:00.000Z',
    }],
  });
  writeFileSync(join(userDataRoot, WORKSPACE_REGISTRY_FILE_NAME), registry, { flag: 'wx', mode: 0o600 });
  return { databaseFilePath: paths.databaseFilePath, companyId };
}
