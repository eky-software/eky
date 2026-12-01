import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openWorkReportJointOfficeBridge } from './workReportJointOfficeBridge.mjs';

const resolve = createRequire(import.meta.url).resolve;
const e2eRoot = fileURLToPath(new URL('../', import.meta.url));
const testConfiguration = 'playwright.work-report-joint.config.ts';
const budgetMilliseconds = 165_000;
let active = false;

export async function runWorkReportJointOffice(input) {
  if (process.platform !== 'win32' || process.env.EKY_E2E !== '1' || process.env.CI || active) {
    throw new Error('WR_JOINT_OFFICE_LOCAL_WINDOWS_REQUIRED');
  }

  active = true;
  let bridge;
  let root;
  let stage = 'prepare';
  let failure;
  let cleanupFailed = false;
  try {
    const signal = AbortSignal.timeout(budgetMilliseconds);
    const { validateWorkReportJointOfficeInput } = await import('../../backend/e2e-dist/e2e/workReportJointOfficeInput.js');
    const { readWorkReportEmulatorOfficePage } = await import('../../backend/e2e-dist/e2e/readWorkReportEmulatorOfficePage.js');
    const { maxWorkReportPageBytes } = await import('../../backend/e2e-dist/src/modules/workReports/domain/workReportSource.js');
    const { handoff, officeToken } = validateWorkReportJointOfficeInput(input);
    bridge = await openWorkReportJointOfficeBridge(
      signal => readWorkReportEmulatorOfficePage({ officeToken, companyId: handoff.cloudCompanyId, signal }),
      { maximumBytes: maxWorkReportPageBytes, signal },
    );
    root = realpathSync.native(mkdtempSync(join(tmpdir(), 'wr01-joint-')));
    writeFileSync(join(root, 'office-control.json'), JSON.stringify({ handoff, channel: bridge.channel }), {
      flag: 'wx', mode: 0o600,
    });

    stage = 'electron';
    const child = spawn(process.execPath, [resolve('@playwright/test/cli'), 'test', '--config', testConfiguration], {
      cwd: e2eRoot,
      env: createRunnerEnvironment(root),
      stdio: 'ignore',
      windowsHide: true,
    });
    const [code, exitSignal] = await once(child, 'close');
    if (code !== 0 || exitSignal !== null || bridge.completed() !== 2 || signal.aborted) throw new Error();
  } catch {
    failure = stage;
  } finally {
    try { await bridge?.close(); } catch { cleanupFailed = true; }
    try { if (root !== undefined) rmSync(root, { recursive: true }); } catch { cleanupFailed = true; }
    active = false;
  }
  if (failure || cleanupFailed) {
    throw new Error('WR_JOINT_OFFICE_FAILED: ' + (failure ?? 'cleanup') +
      (failure && cleanupFailed ? '; cleanupUnverified' : ''));
  }
  return true;
}

function createRunnerEnvironment(controlRoot) {
  const allowed = new Set([
    'appdata', 'comspec', 'localappdata', 'number_of_processors', 'path', 'pathext',
    'processor_architecture', 'systemdrive', 'systemroot', 'temp', 'tmp', 'userprofile', 'windir',
  ]);
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
  return { ...environment, EKY_E2E: '1', EKY_WR01_CONTROL_ROOT: controlRoot };
}
