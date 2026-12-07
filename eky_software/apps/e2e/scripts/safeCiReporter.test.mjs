import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import SafeCiReporter, { createE2eReporters, REPORT_PREFIX } from './safeCiReporter.mjs';
import { encodeLinuxServiceDiagnostic, linuxServiceDiagnosticPrefix, projectLinuxServiceCause }
  from '../experiments/processOwnership/linuxServiceDiagnostic.mjs';
import { serviceProgressPrefix } from './safeCiOutputRelay.mjs';
import { encodeServiceProgress } from '../src/environment/serviceProgressDiagnostic.mjs';
import { projectElectronStartupTiming, recordElectronStartupTiming } from './electronStartupTimingProjection.mjs';

const reporterPath = fileURLToPath(new URL('./safeCiReporter.mjs', import.meta.url));
const require = createRequire(import.meta.url);
const playwrightTest = require.resolve('@playwright/test');
const cli = require.resolve('@playwright/test/cli');
const secret = 'ws://127.0.0.1:43210/synthetic-private-capability';
const events = output => output.split(/\r?\n/u)
  .filter(line => line.startsWith(REPORT_PREFIX)).map(line => JSON.parse(line.slice(REPORT_PREFIX.length)));
const linuxFailure = Object.freeze({ schemaVersion: 1, profile: 'backend', phase: 'prepare',
  causeReason: 'unverified', causeStage: 'unverified',
  startupFailure: 'preparationFailed', spawnObserved: false, processTree: 'stopped' });
const backendProgress = Object.freeze({ durationMs: 2, elapsedMs: 10,
  errorCode: 'E2E_BACKEND_CHILD_EXITED_BEFORE_HEALTH', phase: 'childExitedBeforeHealth',
  scenario: 'e2eBackendStartup', status: 'failed' });
const workerProgress = Object.freeze({ schemaVersion: 1, operation: 'chromiumWorker',
  phase: 'workerTeardown', ownerFailure: null, cleanup: 'verified', workerRoot: 'removed' });

test('service progress accepts only exact closed schemas and bounded integers', t => {
  let output = '';
  t.mock.method(process.stdout, 'write', chunk => { output += chunk; return true; });
  const reporter = new SafeCiReporter();
  for (const value of [backendProgress, workerProgress]) {
    const line = encodeServiceProgress(value) + '\n';
    for (const field of Object.keys(value)) {
      const invalid = { ...value, [field]: secret };
      assert.throws(() => encodeServiceProgress(invalid), /E2E_SERVICE_PROGRESS_INVALID/u);
      reporter.onStdOut(JSON.stringify(invalid) + '\n');
    }
    for (const invalid of [{ ...value, extra: secret }, { ...value, phase: 'unknown' }]) {
      reporter.onStdOut(JSON.stringify(invalid) + '\n');
    }
    reporter.onStdOut('x'.repeat(1024) + line);
    reporter.onStdOut('{invalid}\n');
    reporter.onStdErr(line);
    for (const character of line) reporter.onStdOut(Buffer.from(character));
    reporter.onStdOut(secret + '\n' + line);
  }
  for (const field of ['durationMs', 'elapsedMs']) {
    for (const invalid of [-1, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      reporter.onStdOut(JSON.stringify({ ...backendProgress, [field]: invalid }) + '\n');
    }
  }
  reporter.onStdOut(JSON.stringify({ ...backendProgress, status: 'completed' }) + '\n');
  assert.equal(output, [backendProgress, workerProgress].map(value =>
    (serviceProgressPrefix + encodeServiceProgress(value) + '\n').repeat(2)).join(''));
  assert.equal(output.includes(secret), false);
});

test('only closed Linux failure records survive split, combined and oversized output', t => {
  let output = '';
  t.mock.method(process.stdout, 'write', chunk => { output += chunk; return true; });
  const reporter = new SafeCiReporter();
  const line = encodeLinuxServiceDiagnostic(linuxFailure);
  for (const field of Object.keys(linuxFailure)) {
    const value = { ...linuxFailure, [field]: secret };
    assert.throws(() => encodeLinuxServiceDiagnostic(value), /E2E_LINUX_SERVICE_DIAGNOSTIC_INVALID/u);
    reporter.onStdOut(linuxServiceDiagnosticPrefix + JSON.stringify(value) + '\n');
  }
  reporter.onStdOut(linuxServiceDiagnosticPrefix + JSON.stringify({ ...linuxFailure, extra: secret }) + '\n');
  reporter.onStdOut(linuxServiceDiagnosticPrefix + '{invalid}\n');
  reporter.onStdOut(secret + '\n' + 'x'.repeat(1024) + line + secret + '\n');
  assert.equal(output, '');
  for (const character of line) reporter.onStdOut(Buffer.from(character));
  reporter.onStdOut(line + secret + '\n' + line);
  reporter.onStdErr(line);
  reporter.onStdOut(line.slice(0, -1));
  assert.equal(output, line.repeat(3));
  assert.equal(output.includes(secret), false);
});

test('cause projection preserves only known reason and metadata stage without raw errors', () => {
  assert.deepEqual(projectLinuxServiceCause(Object.assign(new Error(secret), {
    reason: 'metadataInvalid', stage: 'tools', path: secret,
  })), { causeReason: 'metadataInvalid', causeStage: 'tools' });
  for (const error of [null, undefined, secret, { reason: secret, stage: secret },
    { get reason() { throw new Error(secret); }, get stage() { throw new Error(secret); } }]) {
    assert.deepEqual(projectLinuxServiceCause(error), { causeReason: 'unverified', causeStage: 'unverified' });
  }
});

function caseFixture(overrides = {}) {
  return {
    title: secret, id: secret, annotations: [{ type: 'private', description: secret }],
    parent: { project: () => ({ name: 'electron-development' }) },
    location: { file: fileURLToPath(new URL('../tests/electron/example.spec.ts', import.meta.url)), line: 12, column: 3 },
    repeatEachIndex: 0, expectedStatus: 'passed', results: [], outcome: () => 'unexpected',
    ...overrides,
  };
}

test('private observer failures cannot override results and expected failures are not recorded', async () => {
  for (const failure of ['record', 'flush', 'asyncFlush']) {
    const recorded = [];
    const reporter = new SafeCiReporter({ silent: true, failureSink: {
      record(value) { recorded.push(value); if (failure === 'record') throw new Error('observer unavailable'); },
      flush() { if (failure === 'flush') throw new Error('observer unavailable');
        return failure === 'asyncFlush' ? Promise.reject(new Error('observer unavailable')) : Promise.resolve(); },
    } });
    const original = Object.freeze({ message: 'original', stack: 'original stack' });
    const result = Object.freeze({ status: 'failed', retry: 0, duration: 1, errors: Object.freeze([original]) });
    reporter.onTestEnd(caseFixture({ expectedStatus: 'failed' }), result);
    assert.equal(recorded.length, 0);
    reporter.onTestEnd(caseFixture(), result);
    assert.equal(recorded[0].error, original);
    assert.equal(recorded[0].attempt, 0);
    assert.equal(await reporter.onEnd({ status: 'failed' }), undefined);
    assert.equal(result.status, 'failed');
  }
});

test('public hooks emit a closed projection and leave the original failure untouched', async t => {
  let output = '';
  t.mock.method(process.stdout, 'write', chunk => { output += chunk; return true; });
  const reporter = new SafeCiReporter();
  const result = Object.freeze({ retry: 1, status: 'failed', duration: 123,
    errors: Object.freeze([Object.freeze({ message: secret, stack: secret, value: secret })]),
    stdout: Object.freeze([secret]), stderr: Object.freeze([secret]),
    attachments: Object.freeze([{ path: secret }]),
  });
  const fixture = Object.freeze(caseFixture({ results: Object.freeze([result]) }));
  assert.equal(reporter.printsToStdio(), true);
  reporter.onBegin({}, { allTests: () => [fixture] });
  reporter.onTestBegin(fixture, result);
  reporter.onStdOut(secret, fixture, result);
  reporter.onStdErr(secret, fixture, result);
  reporter.onTestEnd(fixture, result);
  reporter.onError({ message: secret });
  assert.equal(await reporter.onEnd({ status: 'failed', extra: secret }), undefined);
  assert.equal(output.includes(secret), false);
  const rows = events(output);
  assert.deepEqual(rows.map(row => row.event), ['begin', 'testBegin', 'testEnd', 'runError', 'testOutcome', 'end']);
  assert.deepEqual(rows[2], { schemaVersion: 1, event: 'testEnd', caseIndex: 1,
    project: 'electron-development', file: 'electron/example.spec.ts', line: 12, column: 3,
    repeatEachIndex: 0, retry: 1, status: 'failed', expectedStatus: 'passed', durationMs: 123,
    errorCount: 1, errorClass: 'testError', electronLifecycle: { status: 'notAttached' }, electronEvidenceFailures: [] });
  assert.equal(rows.at(-1).globalErrors, 1);
  assert.equal(rows.at(-1).unexpected, 1);
  assert.equal(result.errors[0].message, secret);
});

const timingLaunch = {
  startupGeneration: 1, firstWindow: { status: 'failed', elapsedMs: 30000 },
  startupCapture: 'captured', sampledElapsedMs: 29950,
  backendReadyElapsedMs: 19599, firstWindowCreatedElapsedMs: null,
  phaseTimings: { schedulerInitialCheck: { enteredElapsedMs: 22211, returnedElapsedMs: null } },
};

test('startup timing projection accepts exactly one bounded record for the current attempt', () => {
  const info = { retry: 0, annotations: [] };
  recordElectronStartupTiming(info, [timingLaunch]);
  recordElectronStartupTiming(info, [timingLaunch]);
  assert.equal(info.annotations.length, 1);
  assert.deepEqual(projectElectronStartupTiming(info), { schemaVersion: 1, attempt: 0, launches: [timingLaunch] });
  assert.equal(projectElectronStartupTiming({ ...info, retry: 1 }), undefined);
  const annotation = info.annotations[0];
  assert.equal(projectElectronStartupTiming({ ...info, annotations: [annotation, annotation] }), undefined);
  for (const launch of [
    { ...timingLaunch, path: secret },
    { ...timingLaunch, firstWindow: { ...timingLaunch.firstWindow, elapsedMs: 600001 } },
    { ...timingLaunch, phaseTimings: { [secret]: { enteredElapsedMs: 0, returnedElapsedMs: 1 } } },
    { ...timingLaunch, phaseTimings: { schedulerInitialCheck: { ...timingLaunch.phaseTimings.schedulerInitialCheck, path: secret } } },
    { ...timingLaunch, phaseTimings: { schedulerInitialCheck: { enteredElapsedMs: 50001, returnedElapsedMs: null } } },
    { ...timingLaunch, phaseTimings: { schedulerInitialCheck: { enteredElapsedMs: 22211, returnedElapsedMs: 22210 } } },
    { ...timingLaunch, startupCapture: 'unavailable' },
  ]) {
    const description = JSON.stringify({ schemaVersion: 1, attempt: 0, launches: [launch] });
    assert.equal(projectElectronStartupTiming({ ...info, annotations: [{ ...annotation, description }] }), undefined);
  }
  for (const description of [secret, '{broken', ' '.repeat(4097)]) {
    assert.equal(projectElectronStartupTiming({ ...info, annotations: [{ ...annotation, description }] }), undefined);
  }
  const duplicateGeneration = JSON.stringify({ schemaVersion: 1, attempt: 0, launches: [timingLaunch, timingLaunch] });
  assert.equal(projectElectronStartupTiming({ ...info, annotations: [{ ...annotation, description: duplicateGeneration }] }), undefined);
});

test('packaged legacy recovery exposes only the named project and test source location', t => {
  let output = '';
  t.mock.method(process.stdout, 'write', chunk => { output += chunk; return true; });
  const reporter = new SafeCiReporter();
  const fixture = caseFixture({ parent: { project: () => ({ name: 'packaged-legacy-recovery' }) },
    location: { file: fileURLToPath(new URL('../tests/packaged/legacyInvoiceRecovery.spec.ts', import.meta.url)), line: 17, column: 1 } });
  reporter.onBegin({}, { allTests: () => [fixture] });
  reporter.onTestEnd(fixture, { retry: 0, status: 'failed', duration: 5, errors: [{ message: secret }] });
  const row = events(output).at(-1);
  assert.equal(row.project, 'packaged-legacy-recovery');
  assert.equal(row.file, 'packaged/legacyInvoiceRecovery.spec.ts');
  assert.equal(output.includes(secret), false);
});

test('unknown metadata is withheld; timeout, not-run and flaky remain distinct', async t => {
  let output = '';
  t.mock.method(process.stdout, 'write', chunk => { output += chunk; return true; });
  const reporter = new SafeCiReporter();
  const result = { retry: 0, status: 'timedOut', errors: [{ message: secret }], duration: 200 };
  const fixture = caseFixture({ parent: { project: () => ({ name: secret }) },
    location: { file: resolve('private-profile.spec.ts'), line: secret },
    results: [result], outcome: () => 'flaky', repeatEachIndex: -1 });
  const notRun = caseFixture();
  const unknown = caseFixture({ results: [{}], outcome: () => secret });
  reporter.onBegin({}, { allTests: () => [fixture, notRun, unknown] });
  reporter.onTestEnd(fixture, result);
  await reporter.onEnd({ status: 'timedout' });
  assert.equal(output.includes(secret), false);
  const rows = events(output);
  assert.equal(rows[1].project, 'withheld');
  assert.equal(rows[1].file, 'withheld');
  assert.equal(rows[1].errorClass, 'testTimeout');
  assert.deepEqual(rows.at(-1), { schemaVersion: 1, event: 'end', status: 'timedout',
    selected: 3, globalErrors: 0, expected: 0, unexpected: 0, flaky: 1, skipped: 0, notRun: 1, unknown: 1 });
});

test('CI selects safe console plus private HTML and JSON; local list remains', () => {
  const privateReporters = [['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['json', { outputFile: join('playwright-report', 'results.private.json') }]];
  assert.deepEqual(createE2eReporters({}, []), [['list'], [reporterPath, { silent: true }], ...privateReporters]);
  assert.deepEqual(createE2eReporters({ CI: 'true' }, []), [[reporterPath], ...privateReporters]);
  const config = readFileSync(new URL('../playwright.config.ts', import.meta.url), 'utf8');
  assert.match(config, /reporter: createE2eReporters\(undefined, undefined, artifacts\),/u);
  assert.match(config, /const artifacts = getE2eRunArtifacts\(\);/u);
  assert.match(config, /outputDir: artifacts.outputDir,/u);
  assert.deepEqual(createE2eReporters({ CI: '1' }, [], { htmlOutputFolder: 'playwright-report/run-synthetic' }),
    [[reporterPath], ['html', { open: 'never', outputFolder: 'playwright-report/run-synthetic' }],
      ['json', { outputFile: join('playwright-report/run-synthetic', 'results.private.json') }]]);
  assert.match(config, /retries: isCi \? 1 : 0,/u);
  assert.match(config, /failOnFlakyTests: isCi,/u);
  assert.match(config, /trace: 'on-first-retry'/u);
});

for (const name of ['DEBUG', 'DEBUG_FILE', 'DEBUG_GIT_COMMIT_INFO', 'PWDEBUG', 'PWDEBUGIMPL', 'PWTEST_WATCH',
  'PW_RUNNER_DEBUG', 'PW_TEST_REPORTER', 'PW_TEST_DEBUG_REPORTERS', 'PW_TEST_HTML_REPORT_OPEN',
  'PLAYWRIGHT_HTML_OPEN', 'PLAYWRIGHT_HTML_OUTPUT_DIR', 'PLAYWRIGHT_HTML_REPORT', 'PLAYWRIGHT_HTML_TITLE',
  'PLAYWRIGHT_JSON_OUTPUT_FILE', 'PLAYWRIGHT_JSON_OUTPUT_DIR', 'PLAYWRIGHT_JSON_OUTPUT_NAME']) {
  test(`CI refuses the ${name} escape without echoing its value`, () => {
    assert.throws(() => createE2eReporters({ CI: '1', [name]: secret }, []), error => {
      assert.equal(error.stack, 'Error: EKY_E2E_CI_REPORTING_CONFIGURATION_REJECTED');
      return true;
    });
  });
}
for (const argument of ['--reporter', '--reporter=list', '--debug', '--ui', '--ui-host=private', '--ui-port=43210']) {
  test(`CI refuses console-changing argument ${argument.split('=')[0]}`, () => {
    assert.throws(() => createE2eReporters({ CI: '1' }, [argument]), /EKY_E2E_CI_REPORTING_CONFIGURATION_REJECTED/u);
  });
}

function runnerFixture(t, body, { grep, setup, extraArgs = [], typescript = false, rejectWorkspaceImports = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'eky-reporter-contract-'));
  let accepted = false;
  t.after(() => { if (accepted) rmSync(root, { recursive: true, force: true }); });
  const rawReport = join(root, 'playwright-report', 'results.private.json');
  mkdirSync(join(root, 'tests'));
  if (typescript) writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(join(root, 'tests', typescript ? 'projection.spec.ts' : 'projection.spec.cjs'),
    (typescript
      ? `import { test, expect } from ${JSON.stringify(new URL('./index.mjs', pathToFileURL(playwrightTest)).href)};\n`
      : `const { test, expect } = require(${JSON.stringify(playwrightTest)});\n`) + body);
  if (setup) writeFileSync(join(root, 'setup.cjs'), setup === 'hang'
    ? 'module.exports = () => new Promise(() => {});'
    : `module.exports = () => { throw new Error(${JSON.stringify(secret)}); };`);
  writeFileSync(join(root, 'playwright.config.mjs'), [
    `import { createE2eReporters } from ${JSON.stringify(pathToFileURL(reporterPath).href)};`,
    // Reporting-only regressions must not depend on prebuilt business packages.
    rejectWorkspaceImports ? [
      'import { registerHooks } from "node:module";',
      'registerHooks({ resolve(specifier, context, nextResolve) {',
      '  if (specifier.startsWith("@eky/")) throw new Error("REPORTER_WORKSPACE_IMPORT_REJECTED");',
      '  return nextResolve(specifier, context);',
      '} });',
    ].join('\n') : '',
    'const reporter = createE2eReporters();',
    'export default { testDir: "./tests", workers: 1, retries: 1, failOnFlakyTests: true,',
    `timeout: 1000, globalTimeout: ${setup === 'hang' ? 1000 : 30000}, reporter,`,
    'projects: [{ name: "electron-development" }],',
    setup ? 'globalSetup: "./setup.cjs",' : '',
    '};',
  ].join('\n'));
  const env = { ...process.env, CI: '1', FORCE_COLOR: '0', TEMP: root, TMP: root, TMPDIR: root };
  for (const name of Object.keys(env)) {
    if (/^(?:DEBUG|PWDEBUG|PWTEST_|PW_|PLAYWRIGHT_)/iu.test(name)) delete env[name];
  }
  const result = spawnSync(process.execPath, [cli, 'test', ...(grep ? ['--grep', grep] : []), ...extraArgs],
    { cwd: root, env, encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
  writeFileSync(join(root, 'runner-output.private.txt'), (result.stdout ?? '') + (result.stderr ?? ''));
  assert.equal(result.error, undefined, 'the bounded reporter runner must terminate normally');
  assert.equal(result.signal, null);
  const output = result.stdout + result.stderr;
  assert.equal(output.includes(secret), false, 'private sentinel must not appear on public stdout/stderr');
  return { code: result.status, output, rows: events(output), rawReport, root, accept: () => { accepted = true; } };
}

const cases = `
test('passing', async () => {});
test.skip('skipped', async () => {});
test('expected failure', async () => { test.fail(); throw new Error(${JSON.stringify(secret)}); });
test('unexpected pass', async () => { test.fail(); });
test('failing ${secret}', async ({}, info) => {
  console.log(${JSON.stringify(secret)}); console.error(${JSON.stringify(secret)});
  await info.attach('private', { body: ${JSON.stringify(secret)}, contentType: 'text/plain' });
  throw new Error(${JSON.stringify(secret)});
});
test('flaky', async ({}, info) => { if (info.retry === 0) throw new Error(${JSON.stringify(secret)}); });
test('timeout', async () => { test.setTimeout(50); await new Promise(() => {}); });
`;

test('real runner preserves failures, expected failures, retries, skips and raw evidence', t => {
  const run = runnerFixture(t, cases);
  assert.equal(run.code, 1);
  const end = run.rows.at(-1);
  assert.deepEqual(end, { schemaVersion: 1, event: 'end', status: 'failed', selected: 7,
    globalErrors: 0, expected: 2, unexpected: 3, flaky: 1, skipped: 1, notRun: 0, unknown: 0 });
  const attemptRows = run.rows.filter(row => row.event === 'testEnd');
  assert.equal(attemptRows.length, 11);
  assert.equal(attemptRows.filter(row => row.retry === 1).length, 4);
  assert.equal(attemptRows.filter(row => row.errorClass === 'testTimeout').length, 2);
  assert.ok(readFileSync(run.rawReport, 'utf8').includes(secret), 'original private failure remains available');
  const failures = readdirSync(run.root).filter(name => name.startsWith('eky-test-errors-'))
    .flatMap(name => readdirSync(join(run.root, name)).filter(file => !file.endsWith('.summary.private.json'))
      .map(file => JSON.parse(readFileSync(join(run.root, name, file), 'utf8'))));
  assert.ok(failures.some(record => record.runner === 'playwright' && record.test.attempt === 0));
  assert.ok(failures.some(record => record.runner === 'playwright' && record.test.attempt === 1));
  assert.ok(failures.some(record => JSON.stringify(record.exception).includes(secret)));
  assert.ok(readFileSync(join(run.root, 'playwright-report', 'index.html')).length > 0);
  run.accept();
});

test('real startup failure reaches safe CI output without replacing the test error', t => {
  const session = new URL('../experiments/processOwnership/linuxServiceSession.mjs', import.meta.url).href;
  const run = runnerFixture(t, `
test('startup failure', async () => {
  process.stdout.write(${JSON.stringify(secret.repeat(30))});
  const { startLinuxService } = await import(${JSON.stringify(session)});
  await startLinuxService('backend', {}, {
    prepare() { throw new Error(${JSON.stringify(secret)}); }
  });
});`);
  assert.equal(run.code, 1);
  assert.equal(run.rows.at(-1).unexpected, 1);
  assert.equal(run.rows.filter(row => row.event === 'testEnd').length, 2);
  const diagnostics = run.output.split(/\r?\n/u).filter(line => line.startsWith(linuxServiceDiagnosticPrefix));
  assert.deepEqual(diagnostics, Array(2).fill(encodeLinuxServiceDiagnostic(linuxFailure).trimEnd()));
  const raw = readFileSync(run.rawReport, 'utf8');
  assert.ok(raw.includes('E2E_BACKEND_OWNER_START_FAILED'));
  assert.ok(raw.includes(secret));
  run.accept();
});

test('real runner preserves the first cause with sorted native codes in the final report per attempt', t => {
  const source = path => JSON.stringify(new URL(path, import.meta.url).href);
  const run = runnerFixture(t, `
import { reportElectronLifecycleEvidence } from ${source('../src/fixtures/reportElectronLifecycleEvidence.ts')};
import { reportElectronE2eBackendFailure } from ${source('../../desktop/e2e/electronE2eBackendFailure.ts')};
import { parseElectronE2eBackendStatus, readElectronE2eBackendFailureCode } from ${source('../../desktop/e2e/electronE2eBackendStatus.ts')};
test('startup lifecycle', async ({}, info) => {
  let status;
  reportElectronE2eBackendFailure({ error: Object.assign(new Error(${JSON.stringify(secret)}), { code: 'SQLITE_CANTOPEN' }),
    stage: 'backendStart', brokers: { secretBroker: { close() { throw new Error(${JSON.stringify(secret)}); } } },
    send(value) { status = parseElectronE2eBackendStatus(JSON.parse(JSON.stringify(value))); } });
  await reportElectronLifecycleEvidence(info, {
    launch: [{ phase: 'firstWindow', status: 'failed', reason: 'processExited' }], observationsTruncated: false,
    cleanup: { api: 'completed', runtime: 'unverified', port: 'released', runRoot: 'retained' },
    firstLaunchFailure: { startupGeneration: 3, phase: 'firstWindow', reason: 'processExited' },
    nativeStartupFailure: { status: 'captured', startupFailureCodes: [
      readElectronE2eBackendFailureCode(status.stage), 'BACKEND_EXITED_BEFORE_READY',
    ].sort(),
      errorBoxReasons: ['startupFailed'], backendFailure: { backendAttempt: 1, status } },
    launchExitCode: 1,
    publicCloseFailure: { startupGeneration: 3, reason: info.retry === 0 ? 'failed' : 'timedOut' },
  });
  throw new Error(${JSON.stringify(secret)});
});`, { typescript: true, rejectWorkspaceImports: true });
  assert.equal(run.code, 1);
  assert.equal(run.rows.at(-1).globalErrors, 0, 'reporting fixture must collect without a workspace build');
  const attempts = run.rows.filter(row => row.event === 'testEnd');
  assert.equal(attempts.length, 2);
  for (const [index, attempt] of attempts.entries()) {
    assert.equal(attempt.status, 'failed');
    assert.equal(attempt.errorClass, 'testError');
    assert.deepEqual(attempt.electronLifecycle, {
      status: 'captured', attempt: index, startupGeneration: 3, launchPhase: 'firstWindow', nativeCapture: 'captured',
      backendFailure: { backendAttempt: 1, stage: 'backendStart', reason: 'SQLITE_CANTOPEN',
        brokerCleanupFailures: ['secretBroker'] },
      launchExitCode: 1, observationsTruncated: false,
      cleanup: { api: 'completed', runtime: 'unverified', port: 'released', runRoot: 'retained' },
      publicCloseFailure: { startupGeneration: 3, reason: index === 0 ? 'failed' : 'timedOut' },
    });
  }
  assert.ok(readFileSync(run.rawReport, 'utf8').includes(secret));
  run.accept();
});

test('real runner reports timing on the first failure and successful retry independently', t => {
  const source = path => JSON.stringify(new URL(path, import.meta.url).href);
  const run = runnerFixture(t, `
import { recordElectronFixtureStartupTiming } from ${source('../src/fixtures/recordElectronFixtureStartupTiming.ts')};
test('startup timing', async ({}, info) => {
  const failing = info.retry === 0;
  const observation = {
    schemaVersion: 5, checkpoints: [{ checkpoint: 'backendReady', elapsedMs: 19599 },
      ...(failing ? [] : [{ checkpoint: 'firstWindowCreated', elapsedMs: 22212 }])], truncated: false,
    backendStartup: { status: 'unobserved' }, mainStartup: { status: 'unobserved' },
    migrationProgress: { lastEntered: null, lastReturned: null },
    sampledElapsedMs: 29950,
    phaseTimings: { schedulerInitialCheck: { enteredElapsedMs: 22211, returnedElapsedMs: failing ? null : 22212 } },
  };
  const timing = { startupGeneration: 1,
    firstWindow: { status: failing ? 'failed' : 'completed', elapsedMs: failing ? 30000 : 22300 },
    finishStartup: () => ({ status: 'captured', observation }),
  };
  const failureEvidence = {
    firstLaunchFailure: failing ? { startupGeneration: 1, phase: 'firstWindow', reason: 'timeout' } : null,
    startupCapture: failing ? { status: 'captured', observation } : { status: 'notRequested' },
  };
  recordElectronFixtureStartupTiming(info, timing, failing ? timing : undefined, failureEvidence);
  recordElectronFixtureStartupTiming(info, timing, undefined, failureEvidence);
  if (failing) throw new Error(${JSON.stringify(secret)});
});`, { typescript: true, rejectWorkspaceImports: true });
  assert.equal(run.code, 1, 'a successful retry must not change the flaky-test gate');
  const attempts = run.rows.filter(row => row.event === 'testEnd');
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts.map(({ status, retry, caseIndex }) => ({ status, retry, caseIndex })),
    [{ status: 'failed', retry: 0, caseIndex: 1 }, { status: 'passed', retry: 1, caseIndex: 1 }]);
  assert.deepEqual(attempts.map(x => x.electronStartupTiming), [
    { schemaVersion: 1, attempt: 0, launches: [timingLaunch] },
    { schemaVersion: 1, attempt: 1, launches: [{
      ...timingLaunch, firstWindow: { status: 'completed', elapsedMs: 22300 }, firstWindowCreatedElapsedMs: 22212,
      phaseTimings: { schedulerInitialCheck: { enteredElapsedMs: 22211, returnedElapsedMs: 22212 } },
    }] },
  ]);
  assert.equal(run.rows.at(-1).flaky, 1);
  run.accept();
});

test('real runner relays post-launch backend failure and worker teardown without masking failure', t => {
  const source = path => JSON.stringify(new URL(path, import.meta.url).href);
  const run = runnerFixture(t, `
import { waitForE2eBackendStartup } from ${source('../src/environment/startE2eBackendProcess.ts')};
import { createE2eBackendStartupReporter } from ${source('../src/environment/e2eBackendStartupLifecycle.ts')};
import { runOwnedChromiumWorker } from ${source('../src/fixtures/runOwnedChromiumWorker.ts')};
import { writeServiceProgress } from ${source('../src/environment/serviceProgressDiagnostic.mjs')};
test('post-launch failure', async () => {
  const calls = [];
  let original;
  try {
    await runOwnedChromiumWorker({ playwright: { chromium: { executablePath: () => 'synthetic' } } },
      async () => {
        process.stdout.write(${JSON.stringify(secret.repeat(30))});
        try {
          await waitForE2eBackendStartup({ backendOrigin: 'http://127.0.0.1:43210',
            managedProcess: { readStdout: () => ${JSON.stringify(secret)}, readStderr: () => ${JSON.stringify(secret)},
              startup: { readState: () => ({ spawnObserved: true, terminal: 'exited' }), subscribe: () => () => {} } },
            observe: createE2eBackendStartupReporter(),
            async waitForHealth() { throw new Error(${JSON.stringify(secret)}); },
            async stopProcessTree() { calls.push('backendStopped'); },
            async releasePort() { calls.push('portReleased'); },
          });
        } catch (error) { original = error; throw error; }
      }, { config: { globalTimeout: 30000, workers: 1 }, parallelIndex: 0,
        project: { outputDir: 'synthetic', timeout: 1000 } }, {
        createE2eRunRoot: () => 'synthetic',
        claimChromiumWorker: () => ({ lifetime: { readRemainingWorkMilliseconds: () => 1000 },
          releaseAfterVerifiedCleanup() { calls.push('released'); } }),
        async startOwnedChromium() { return { browser: {}, async stop() { calls.push('workerStopped'); } }; },
        async removeE2eRunRoot() { calls.push('removed'); }, report: writeServiceProgress,
      });
  } catch (error) {
    expect(error).toBe(original);
    expect(error.message).toBe('E2E_BACKEND_CHILD_EXITED_BEFORE_HEALTH');
    expect(error.evidence.cleanup).toEqual({ processTree: 'stopped', port: 'released' });
    expect(calls).toEqual(['backendStopped', 'portReleased', 'workerStopped', 'removed', 'released']);
    throw error;
  }
});`, { typescript: true });
  assert.equal(run.code, 1);
  assert.equal(run.rows.at(-1).unexpected, 1);
  assert.equal(run.rows.filter(row => row.event === 'testEnd').length, 2);
  const progress = run.output.split(/\r?\n/u).filter(line => line.startsWith(serviceProgressPrefix))
    .map(line => JSON.parse(line.slice(serviceProgressPrefix.length)));
  for (const phase of ['processSpawned', 'childExitedBeforeHealth', 'processTreeStopped', 'portReleased', 'cleanupCompleted']) {
    assert.equal(progress.filter(row => row.phase === phase).length, 2, phase);
  }
  assert.deepEqual(progress.filter(row => row.operation === 'chromiumWorker'), [workerProgress, workerProgress]);
  const raw = readFileSync(run.rawReport, 'utf8');
  const report = JSON.parse(raw);
  const results = [];
  const visit = suite => {
    for (const spec of suite.specs ?? []) for (const test of spec.tests) results.push(...test.results);
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites) visit(suite);
  assert.deepEqual(report.errors, []);
  // Playwright's JSON error message can include the stack after its first line.
  // Compare that exact error header, never a substring of the whole report.
  assert.deepEqual(results.map(result => ({ retry: result.retry, status: result.status,
    errors: result.errors.map(error => error.message.split(/\r?\n/u)[0]) })), [0, 1].map(retry => ({
    retry, status: 'failed', errors: ['Error: E2E_BACKEND_CHILD_EXITED_BEFORE_HEALTH'],
  })));
  assert.ok(raw.includes(secret));
  run.accept();
});

test('real runner still rejects flaky-only runs and accepts an ordinary pass', t => {
  const flaky = runnerFixture(t, cases, { grep: 'flaky' });
  assert.equal(flaky.code, 1);
  assert.equal(flaky.rows.at(-1).flaky, 1);
  const passing = runnerFixture(t, cases, { grep: 'passing' });
  assert.equal(passing.code, 0);
  assert.equal(passing.rows.at(-1).status, 'passed');
  flaky.accept();
  passing.accept();
});

test('real runner retains setup errors privately and emits only a closed run error', t => {
  const run = runnerFixture(t, cases, { setup: true });
  assert.equal(run.code, 1);
  assert.equal(run.rows.filter(row => row.event === 'runError').length, 1);
  assert.equal(run.rows.at(-1).status, 'failed');
  assert.ok(readFileSync(run.rawReport, 'utf8').includes(secret));
  run.accept();
});

test('real CLI reporter override fails before tests and cannot echo raw test errors', t => {
  const run = runnerFixture(t, cases, { extraArgs: ['--reporter=list'] });
  assert.equal(run.code, 1);
  assert.ok(run.output.includes('EKY_E2E_CI_REPORTING_CONFIGURATION_REJECTED'));
  assert.equal(run.rows.length, 0);
  run.accept();
});

test('real runner global timeout retains its distinct full-run status', t => {
  const run = runnerFixture(t, cases, { setup: 'hang' });
  assert.equal(run.code, 1);
  assert.equal(run.rows.at(-1).status, 'timedout');
  assert.ok(run.rows.at(-1).globalErrors > 0);
  const rawErrors = JSON.parse(readFileSync(run.rawReport, 'utf8')).errors;
  assert.match(rawErrors[0].message, /^Timed out waiting 1s for the global setup to run$/u);
  // The expired global budget can also report a teardown timeout; retain both.
  assert.equal(rawErrors.length, run.rows.at(-1).globalErrors);
  assert.deepEqual(run.rows.filter(row => row.event === 'runError').map(row => row.errorIndex),
    rawErrors.map((_, index) => index + 1));
  run.accept();
});
