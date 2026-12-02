import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { e2eWorkReportJointDemoScenario } from '../../../backend/e2e/e2eWorkReportRecipient.js';
import { readWorkReportEmulatorOfficePage } from '../../../backend/e2e/readWorkReportEmulatorOfficePage.js';
import { validateWorkReportJointOfficeInput, workReportJointDemoEnvironment, type WorkReportJointHandoff } from '../../../backend/e2e/workReportJointOfficeInput.js';
import { maxWorkReportPageBytes } from '../../../backend/src/modules/workReports/domain/workReportSource.js';
import { openWorkReportJointOfficeBridge } from '../../scripts/workReportJointOfficeBridge.mjs';
import { compareWorkReportJointOriginal } from '../../src/data/compareWorkReportJointOriginal.js';
import { createWorkReportWorkspaceA, readSyntheticWorkReports, readWorkReportRecoverySnapshot } from '../../src/data/createWorkReportProfile.js';
import { receiveWorkReportJointDemo } from '../../src/data/receiveWorkReportJointDemo.js';
import { readWorkReportJointOfficeControl } from '../../src/data/workReportJointHandoff.js';
import { createE2eRunRoot } from '../../src/environment/createE2eRunRoot.js';
import { createE2eWorkerPaths } from '../../src/environment/createE2eWorkerPaths.js';
import { removeE2eRunRoot } from '../../src/environment/removeE2eRunRoot.js';
import { waitForLoopbackPortRelease } from '../../src/environment/waitForLoopbackPortRelease.js';
import { writeE2eBackendConfig } from '../../src/environment/writeE2eBackendConfig.js';

const officeToken = 'synthetic.emulator.';
const cloudCompanyId = 'office-test';
const firstTime = '2026-11-25T09:00:00.123456Z';
const secondTime = '2026-11-25T09:00:01.012345Z';

function makeHandoff(): WorkReportJointHandoff {
  const [first, second] = readSyntheticWorkReports();
  if (first === undefined || second === undefined) throw new Error('WR_JOINT_FIXTURES_MISSING');
  return { cloudCompanyId, reports: [
    { report: first, cloudReceivedAt: firstTime },
    { report: second, cloudReceivedAt: secondTime },
  ] };
}

test('DESK-WORK-REPORT-JOINT-DATA-001 reads only the bounded local handoff', () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'wr01-joint-')));
  try {
    const handoff = makeHandoff();
    const environment = { EKY_E2E: '1', EKY_WR01_CONTROL_ROOT: root };
    const control = join(root, 'office-control.json');
    const channel = { port: 49_152, key: 'x'.repeat(43) };
    writeFileSync(control, JSON.stringify({ handoff, channel }), { mode: 0o600 });
    expect(readWorkReportJointOfficeControl(environment)).toEqual({ handoff, readPage: expect.any(Function) });
    expect(() => readWorkReportJointOfficeControl({ ...environment, CI: '1' })).toThrow('WR_JOINT_LOCAL_HANDOFF_REQUIRED');
    expect(() => readWorkReportJointOfficeControl({ ...environment, EKY_E2E: '0' })).toThrow('WR_JOINT_LOCAL_HANDOFF_REQUIRED');
    expect(validateWorkReportJointOfficeInput({ handoff, officeToken })).toEqual({ handoff, officeToken });
    expect(() => validateWorkReportJointOfficeInput({ handoff, officeToken: 'synthetic.signed.signature' }))
      .toThrow('WR_JOINT_LOCAL_HANDOFF_INVALID');
    writeFileSync(control, JSON.stringify({ handoff: { ...handoff, reports: [handoff.reports[0], handoff.reports[0]] }, channel }));
    expect(() => readWorkReportJointOfficeControl(environment)).toThrow('WR_JOINT_LOCAL_HANDOFF_INVALID');
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('DESK-WORK-REPORT-JOINT-DATA-002 receives twice into empty A using the current reader and SQLite adapter', async () => {
  await withEmptyWorkspace(async input => {
    const { readPage, requests } = officeRead(input.handoff);
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'wr01-joint-')));
    const bridge = await openWorkReportJointOfficeBridge(readPage, {
      maximumBytes: maxWorkReportPageBytes, signal: AbortSignal.timeout(10_000),
    });
    try {
      const target = join(root, 'office-control.json');
      const controlBytes = JSON.stringify({ handoff: input.handoff, channel: bridge.channel });
      expect(controlBytes).not.toContain(officeToken);
      writeFileSync(target, controlBytes, { mode: 0o600 });
      const control = readWorkReportJointOfficeControl({ EKY_E2E: '1', EKY_WR01_CONTROL_ROOT: root });
      expect((await fetch('http://127.0.0.1:' + bridge.channel.port + '/page')).status).toBe(403);
      const cancelled = new AbortController();
      cancelled.abort();
      await expect(receiveWorkReportJointDemo({ ...input, ...control, signal: cancelled.signal }))
        .rejects.toThrow('WR_JOINT_RECEPTION_FAILED: firstRead');
      expect(requests()).toBe(0);
      const result = await receiveWorkReportJointDemo({ ...input, ...control });
      expect(requests()).toBe(2);
      expect(bridge.completed()).toBe(2);
      expect(result).toEqual(input.handoff.reports.map(({ report, cloudReceivedAt }) => ({
        report, received: { cloudReceivedAt, localImportedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u) },
      })));
      await expect(control.readPage()).rejects.toThrow('WR_JOINT_OFFICE_CHANNEL_FAILED');
      await expect(receiveWorkReportJointDemo({ ...input, ...control })).rejects.toThrow('WR_JOINT_RECEPTION_FAILED: empty');
      expect(requests()).toBe(2);
    } finally {
      await bridge.close();
      await waitForLoopbackPortRelease(bridge.channel.port);
      rmSync(root, { recursive: true });
    }
  });
});

test('DESK-WORK-REPORT-JOINT-DATA-003 stops before writing either original if the Android receipt does not match', async () => {
  await withEmptyWorkspace(async input => {
    const { readPage, requests } = officeRead(input.handoff, { mismatchAtRead: 1 });
    await expect(receiveWorkReportJointDemo({ ...input, readPage })).rejects.toThrow('WR_JOINT_RECEPTION_FAILED: firstRead');
    expect(requests()).toBe(1);
    const snapshot = readWorkReportRecoverySnapshot(input.recipient.databaseFilePath, input.runRoot);
    expect([snapshot.originals.length, snapshot.states.length, snapshot.audits.length]).toEqual([0, 0, 0]);
  });
});

test('DESK-WORK-REPORT-JOINT-DATA-004 preserves first imports when the second read has changed content', async () => {
  await withEmptyWorkspace(async input => {
    const { readPage, requests } = officeRead(input.handoff, { mismatchAtRead: 2 });
    await expect(receiveWorkReportJointDemo({ ...input, readPage })).rejects.toThrow('WR_JOINT_RECEPTION_FAILED: replay');
    expect(requests()).toBe(2);
    const snapshot = readWorkReportRecoverySnapshot(input.recipient.databaseFilePath, input.runRoot);
    expect([snapshot.originals.length, snapshot.states.length, snapshot.audits.length]).toEqual([2, 2, 2]);
    expect((snapshot.originals as { original_json: string }[]).map(row => JSON.parse(row.original_json))
      .sort(byReportId)).toEqual(input.handoff.reports.map(entry => entry.report).sort(byReportId));
  });
});

test('DESK-WORK-REPORT-JOINT-DATA-005 separates the response and comparison results without report values', () => {
  const { report, cloudReceivedAt } = makeHandoff().reports[0];
  const expected = { report, received: { cloudReceivedAt, localImportedAt: '2026-11-25T09:00:10.000Z' } };
  expect(compareWorkReportJointOriginal({ kind: 'viewContextMissing' }, expected)).toMatchObject({
    phase: 'viewContextMissing', httpStatus: null, urlMatches: null, json: 'notAttempted', exactDtoMatches: null,
  });
  expect(compareWorkReportJointOriginal({
    kind: 'response', status: 503, urlMatches: false, json: 'unreadable',
  }, expected)).toMatchObject({
    httpStatus: 503, urlMatches: false, json: 'unreadable', idMatches: null, exactDtoMatches: null,
  });
  const observe = (originalWorkReport: typeof expected, extra = {}) => compareWorkReportJointOriginal({
    kind: 'response', status: 200, urlMatches: true, json: 'read', body: { originalWorkReport, ...extra },
  }, expected);
  expect(observe(expected)).toEqual({
    phase: 'response', httpStatus: 200, urlMatches: true, json: 'read',
    idMatches: true, reportMatches: true, cloudReceivedAtMatches: true,
    localImportedAtMatches: true, exactDtoMatches: true,
  });
  const modified = observe({
    report: { ...report, reportId: '00000000-0000-4000-8000-000000000000' },
    received: { cloudReceivedAt, localImportedAt: '2026-11-25T09:00:11.000Z' },
  });
  expect(modified).toMatchObject({
    idMatches: false, reportMatches: false, cloudReceivedAtMatches: true,
    localImportedAtMatches: false, exactDtoMatches: false,
  });
  expect(observe({ ...expected, received: { ...expected.received, cloudReceivedAt: secondTime } })).toMatchObject({
    idMatches: true, reportMatches: true, cloudReceivedAtMatches: false,
    localImportedAtMatches: true, exactDtoMatches: false,
  });
  expect(observe(expected, { unexpected: 'synthetic-private-value' })).toMatchObject({
    idMatches: true, reportMatches: true, cloudReceivedAtMatches: true,
    localImportedAtMatches: true, exactDtoMatches: false,
  });
  expect(JSON.stringify(modified)).not.toContain(report.reportId);
  expect(JSON.stringify(modified)).not.toContain(cloudReceivedAt);
});

function byReportId(a: { reportId: string }, b: { reportId: string }) {
  return a.reportId.localeCompare(b.reportId);
}

function officeRead(handoff: WorkReportJointHandoff, options: { mismatchAtRead?: 1 | 2 } = {}) {
  let requests = 0;
  return {
    requests: () => requests,
    readPage: (signal?: AbortSignal) =>
      readWorkReportEmulatorOfficePage({ companyId: cloudCompanyId, officeToken, ...(signal === undefined ? {} : { signal }) }, async (_url, init) => {
        requests++;
        const headers = new Headers(init?.headers);
        if (headers.get('x-eky-expected-company') !== cloudCompanyId ||
            headers.get('authorization') !== 'Bearer ' + officeToken || headers.has('x-eky-work-report-cursor')) {
          throw new Error('WR_JOINT_TEST_REQUEST_INVALID');
        }
        return Response.json({
          responseVersion: 1,
          source: { environmentId: workReportJointDemoEnvironment, cloudCompanyId },
          nextCursor: null,
          items: handoff.reports.map(({ report, cloudReceivedAt }, index) => ({
            report: index === 1 && options.mismatchAtRead === 2 && requests === 2
              ? { ...report, title: 'Changed synthetic original' } : report,
            receipt: { submittedByUid: 'synthetic-worker', cloudReceivedAt:
              index === 1 && options.mismatchAtRead === 1 && requests === 1 ? firstTime : cloudReceivedAt },
          })),
        }, { headers: { 'cache-control': 'no-store' } });
      }),
  };
}

async function withEmptyWorkspace(run: (input: Omit<Parameters<typeof receiveWorkReportJointDemo>[0], 'readPage'>) => Promise<void>) {
  const marker = process.env.EKY_E2E;
  const runRoot = createE2eRunRoot();
  let passed = false;
  try {
    process.env.EKY_E2E = '1';
    const scenarioId = e2eWorkReportJointDemoScenario;
    const paths = createE2eWorkerPaths(runRoot, scenarioId);
    const userDataPath = join(paths.workerRoot, 'desktop-user-data');
    mkdirSync(userDataPath, { mode: 0o700 });
    writeE2eBackendConfig({ backendPort: 49_152, paths, scenarioId });
    const recipient = await createWorkReportWorkspaceA({
      backendConfigPath: paths.runtimeConfigPath, userDataPath, runRoot, startEmpty: true,
    });
    await run({ runRoot, recipient, handoff: makeHandoff() });
    passed = true;
  } finally {
    if (marker === undefined) delete process.env.EKY_E2E;
    else process.env.EKY_E2E = marker;
    if (passed) await removeE2eRunRoot(runRoot);
  }
}
