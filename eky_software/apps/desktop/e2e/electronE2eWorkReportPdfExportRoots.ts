import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';

type InstalledRoots = Readonly<{ userDataPath: string; resourcesPath: string; applicationPath: string }>;

export function createElectronE2eWorkReportPdfExportRoots(paths: InstalledRoots) {
  let workspaceRoot: string | undefined;
  let verifiedAttempts = 0;
  const rejected = () => new Error('ELECTRON_E2E_WORK_REPORT_PDF_EXPORT_ROOTS_UNVERIFIED');

  return {
    bindWorkspace(root: string) { workspaceRoot = root; },
    observe(roots: readonly string[]) {
      if (workspaceRoot === undefined) throw rejected();
      const expected = [paths.userDataPath, workspaceRoot, paths.resourcesPath, paths.applicationPath];
      if (roots.length !== expected.length ||
          roots.some(root => !isAbsolute(root) || !expected.some(path => relative(path, root) === '')) ||
          !expected.every(path => roots.filter(root => relative(path, root) === '').length === 1)) {
        throw rejected();
      }
      try {
        for (const root of roots) {
          const info = lstatSync(root);
          if (!info.isDirectory() || info.isSymbolicLink() || relative(root, realpathSync.native(root)) !== '') {
            throw rejected();
          }
        }
      } catch {
        throw rejected();
      }
      verifiedAttempts++;
    },
    verifiedAttempts: () => verifiedAttempts,
  };
}
