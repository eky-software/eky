import { constants, copyFileSync, lstatSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { expect, test } from '@playwright/test';

import { packagedSmokeWorkflowTimeoutMilliseconds } from '../../../desktop/scripts/packagedSmokeLimits.mjs';
import { runPackagedSmoke } from '../../../desktop/scripts/run-packaged-smoke.mjs';
import {
  createWorkReportProfile, readWorkReportRecoverySnapshot, syntheticOfficeNote,
  syntheticReceiptElapsedMs, syntheticReceiptGuardMs,
} from '../../src/data/createWorkReportProfile.js';
import { createE2eRunRoot } from '../../src/environment/createE2eRunRoot.js';
import { createE2eFixtureLifetime } from '../../src/environment/e2eFixtureLifetime.js';
import { readElectronE2eActiveWorkspace } from '../../src/environment/readElectronE2eActiveWorkspace.js';
import { removeE2eRunRoot } from '../../src/environment/removeE2eRunRoot.js';

test('DESK-WORK-REPORT-PACKAGED-001 preserves originals and office edits through hardened backup and restore', async ({}, testInfo) => {
  if (process.platform !== 'win32') throw new Error('WORK_REPORT_PACKAGED_REQUIRES_WINDOWS');
  const lifetime = createE2eFixtureLifetime(Math.min(testInfo.timeout, packagedSmokeWorkflowTimeoutMilliseconds));
  const runRoot = createE2eRunRoot();
  const previousMarker = process.env.EKY_E2E;
  process.env.EKY_E2E = '1';
  let passed = false;
  let preparedSmokeRoot: string | undefined;
  try {
    const sourceProfile = join(runRoot, 'work-report-source');
    mkdirSync(sourceProfile, { mode: 0o700 });
    const source = await createWorkReportProfile({ runRoot, userDataPath: sourceProfile, prepareOfficeEdits: true });
    const before = readWorkReportRecoverySnapshot(source, runRoot);
    expect(before.originals).toHaveLength(2);
    expect(before.states).toHaveLength(2);
    expect(before.audits).toHaveLength(5);
    expect(before.workingCopies).toHaveLength(1);
    expect(before.workingEntries).toHaveLength(3);
    expect(before.workingEntries[1]).toMatchObject({ work_hours_hundredths: 725 });
    expect(before.workingMaterials).toHaveLength(5);
    expect(before.officeNotes).toEqual([expect.objectContaining({ text: syntheticOfficeNote })]);
    expect(before.states).toContainEqual(expect.objectContaining({ handling_state: 'handled' }));
    expect(before.mutationReceipts).toHaveLength(3);
    expect(before.mutationReceipts).toEqual(expect.arrayContaining([
      expect.objectContaining({ section: 'workingCopy', retention_not_before_ms: null }),
      expect.objectContaining({ section: 'officeNotes', retention_not_before_ms: null }),
      expect.objectContaining({ section: 'handlingState', retention_not_before_ms: syntheticReceiptGuardMs }),
    ]));
    expect(before.receiptElapsedClock).toEqual([{ singleton_key: 1, observed_ms: syntheticReceiptElapsedMs }]);

    function verifyRestored(smokeRoot: string, phase: 'after restore' | 'after restart') {
      const workspace = readElectronE2eActiveWorkspace(join(smokeRoot, 'user-data'));
      // Packaged boot does not bind a confirmed Work Reports recipient, so the clock must not advance.
      expect(readWorkReportRecoverySnapshot(workspace.databaseFilePath, smokeRoot), phase).toEqual(before);
    }
    await runPackagedSmoke({
      workspaceRecoveryJobLifetime: lifetime,
      workspaceRecoveryPreparation: {
        async prepare({ smokeRootDirectory, smokeToken }) {
          if (!/^[a-f0-9]{32}$/u.test(smokeToken)) throw new Error('WORK_REPORT_PACKAGED_ROOT_INVALID');
          const parent = dirname(smokeRootDirectory);
          mkdirSync(parent, { recursive: true, mode: 0o700 });
          const parentInfo = lstatSync(parent);
          if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink() || smokeRootDirectory !== join(parent, smokeToken)) {
            throw new Error('WORK_REPORT_PACKAGED_ROOT_INVALID');
          }
          mkdirSync(smokeRootDirectory, { mode: 0o700 });
          const runtime = join(smokeRootDirectory, 'user-data/runtime');
          const data = join(runtime, 'data');
          mkdirSync(data, { recursive: true, mode: 0o700 });
          mkdirSync(join(runtime, 'storage/invoices'), { recursive: true, mode: 0o700 });
          copyFileSync(source, join(data, 'eky.sqlite'), constants.COPYFILE_EXCL);
          preparedSmokeRoot = smokeRootDirectory;
        },
        async afterRestoreExit({ smokeRootDirectory }) {
          verifyRestored(smokeRootDirectory, 'after restore');
        },
        async verifySourcePreserved() {
          if (preparedSmokeRoot === undefined) throw new Error('WORK_REPORT_PACKAGED_NOT_PREPARED');
          verifyRestored(preparedSmokeRoot, 'after restart');
          expect(readWorkReportRecoverySnapshot(source, runRoot)).toEqual(before);
        },
      },
    });
    passed = true;
  } finally {
    if (previousMarker === undefined) delete process.env.EKY_E2E;
    else process.env.EKY_E2E = previousMarker;
    if (passed) await removeE2eRunRoot(runRoot);
  }
});
