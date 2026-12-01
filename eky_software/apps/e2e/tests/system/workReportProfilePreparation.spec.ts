import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import {
  createWorkReportProfile,
  readSyntheticWorkReports,
  readWorkReportRecoverySnapshot,
  syntheticOfficeNote,
  syntheticReceiptElapsedMs,
  syntheticReceiptGuardMs,
} from '../../src/data/createWorkReportProfile.js';
import { createE2eRunRoot } from '../../src/environment/createE2eRunRoot.js';
import { removeE2eRunRoot } from '../../src/environment/removeE2eRunRoot.js';

test('DESK-WORK-REPORT-DATA-001 prepares exactly two originals for the isolated Windows scenarios', async () => {
  const root = createE2eRunRoot();
  const profile = join(root, 'user-data');
  mkdirSync(profile, { mode: 0o700 });
  const previousMarker = process.env.EKY_E2E;
  let passed = false;
  try {
    delete process.env.EKY_E2E;
    await expect(createWorkReportProfile({ runRoot: root, userDataPath: profile }))
      .rejects.toThrow('WORK_REPORT_PROFILE_E2E_REQUIRED');
    process.env.EKY_E2E = '1';
    await expect(createWorkReportProfile({ runRoot: root, userDataPath: root }))
      .rejects.toThrow('WORK_REPORT_PROFILE_INVALID_ROOT');
    const database = await createWorkReportProfile({ runRoot: root, userDataPath: profile });
    const snapshot = readWorkReportRecoverySnapshot(database, root);
    const originals = snapshot.originals as { original_json: string }[];
    const reports = readSyntheticWorkReports().sort((a, b) => a.reportId < b.reportId ? -1 : 1);
    expect(originals.map(row => JSON.parse(row.original_json))).toEqual(reports);
    expect(snapshot.states).toHaveLength(2);
    expect(snapshot.audits).toHaveLength(2);
    expect(snapshot.mutationReceipts).toHaveLength(0);
    expect(snapshot.receiptElapsedClock).toEqual([{ singleton_key: 1, observed_ms: 0 }]);
    await expect(createWorkReportProfile({ runRoot: root, userDataPath: profile }))
      .rejects.toThrow('WORK_REPORT_PROFILE_ALREADY_EXISTS');
    passed = true;
  } finally {
    if (previousMarker === undefined) delete process.env.EKY_E2E;
    else process.env.EKY_E2E = previousMarker;
    if (passed) await removeE2eRunRoot(root);
  }
});

test('DESK-WORK-REPORT-DATA-002 prepares office edits and a protected receipt with a nonzero elapsed clock', async () => {
  const root = createE2eRunRoot();
  const profile = join(root, 'user-data');
  mkdirSync(profile, { mode: 0o700 });
  const previousMarker = process.env.EKY_E2E;
  process.env.EKY_E2E = '1';
  let passed = false;
  try {
    const database = await createWorkReportProfile({ runRoot: root, userDataPath: profile, prepareOfficeEdits: true });
    const snapshot = readWorkReportRecoverySnapshot(database, root);
    const reports = readSyntheticWorkReports().sort((a, b) => a.reportId < b.reportId ? -1 : 1);
    expect((snapshot.originals as { original_json: string }[]).map(row => JSON.parse(row.original_json))).toEqual(reports);
    expect(snapshot.workingCopies).toHaveLength(1);
    expect(snapshot.workingEntries).toHaveLength(3);
    expect(snapshot.workingEntries[1]).toMatchObject({ work_hours_hundredths: 725 });
    expect(snapshot.workingMaterials).toHaveLength(5);
    expect(snapshot.officeNotes).toEqual([expect.objectContaining({ text: syntheticOfficeNote })]);
    expect(snapshot.states).toHaveLength(2);
    expect(snapshot.states).toContainEqual(expect.objectContaining({ handling_state: 'handled' }));
    expect(snapshot.audits).toHaveLength(5);
    expect(snapshot.mutationReceipts).toHaveLength(3);
    expect(snapshot.mutationReceipts).toEqual(expect.arrayContaining([
      expect.objectContaining({ section: 'workingCopy', retention_not_before_ms: null }),
      expect.objectContaining({ section: 'officeNotes', retention_not_before_ms: null }),
      expect.objectContaining({ section: 'handlingState', retention_not_before_ms: syntheticReceiptGuardMs }),
    ]));
    expect(snapshot.receiptElapsedClock).toEqual([{ singleton_key: 1, observed_ms: syntheticReceiptElapsedMs }]);
    passed = true;
  } finally {
    if (previousMarker === undefined) delete process.env.EKY_E2E;
    else process.env.EKY_E2E = previousMarker;
    if (passed) await removeE2eRunRoot(root);
  }
});
