import assert from 'node:assert/strict';
import { chmod, lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import desktopVitestConfig, { desktopTestWorkers } from '../vitest.config.mjs';
import { createRunnerFailureSink } from '../../../test-reporters/runnerFailureEvidence.mjs';

const DESKTOP_ROOT = new URL('../', import.meta.url);
const CI_ROOT = new URL('../../../../.github/', import.meta.url);
const { classifyCiRisk } = await import(new URL('scripts/ciRiskPolicy.mjs', CI_ROOT));
const { requiredCiJobs } = await import(new URL('scripts/ciJobCoverage.mjs', CI_ROOT));
const { CI_WORKFLOWS, evaluateCiRun } = await import(new URL('scripts/ciRunAcceptance.mjs', CI_ROOT));

for (const [parallelism, expected] of [[1, 1], [2, 1], [3, 2], [4, 3], [5, 4], [6, 4], [64, 4]]) {
  test(`desktop run workers preserve the smaller default or cap at four for ${parallelism} available CPUs`, () => {
    assert.equal(desktopTestWorkers(parallelism), expected);
    assert.ok(desktopTestWorkers(parallelism) <= Math.max(parallelism - 1, 1));
  });
}

test('ordinary desktop Vitest resolution applies only the approved worker limit', async () => {
  const { resolveConfig } = await import('vitest/node');
  const root = fileURLToPath(DESKTOP_ROOT);
  const current = await resolveConfig({ root, run: true });
  const baseline = await resolveConfig({ root, run: true, config: false });
  const expected = desktopTestWorkers(availableParallelism());
  assert.deepEqual(desktopVitestConfig, { test: { maxWorkers: expected } });
  assert.equal(current.viteConfig.configFile, fileURLToPath(new URL('vitest.config.mjs', DESKTOP_ROOT)).replaceAll('\\', '/'));
  assert.equal(current.vitestConfig.maxWorkers, expected);
  for (const key of ['include', 'exclude', 'testTimeout', 'hookTimeout', 'retry', 'isolate', 'pool', 'fileParallelism']) {
    assert.deepEqual(current.vitestConfig[key], baseline.vitestConfig[key], `Unrelated test setting changed: ${key}`);
  }
});

const COMMANDS = {
  vitest: ['test', 0],
  roles: ['test:deletion:roles', 0],
  node: ['test', 2],
  unit: ['installer:test:unit', 0],
  process: ['installer:test:windows-process', 1],
  encrypted: ['installer:test:encrypted-evidence', 0],
  encryptedCore: ['installer:test:encrypted-evidence:core', 0],
  smokeDriver: ['installer:test:packaged-smoke-driver', 0],
};
const ENCRYPTED_PREFIX = ['node', '--test', '--test-concurrency=1',
  '--test-reporter=../../test-reporters/nodeFailureReporter.mjs'];
const SMOKE_DRIVER_FILE = 'scripts/packagedSmokeFailureEvidence.test.mjs';
// Pin the pre-split manual selection independently of all three package scripts.
const ENCRYPTED_BASELINE = [
  'installer/windows-acceptance-harness/workspaceEncryptedEvidence.test.mjs',
  'installer/windows-acceptance-harness/ciFailureEvidence.test.mjs',
  'installer/windows-acceptance-harness/startupExceptionEvidence.test.mjs',
  SMOKE_DRIVER_FILE,
  'installer/windows-acceptance-harness/encryptedEvidenceOpenPgp.test.mjs',
  'installer/windows-acceptance-harness/originalFailureEvidenceOpenPgp.test.mjs',
  '../../test-reporters/runnerFailureReporters.test.mjs',
  '../../test-reporters/tests/d2SecretBrokerFailureEvidenceOpenPgp.test.mjs',
  '../../test-reporters/tests/fHttpFailureEvidenceOpenPgp.test.mjs',
  '../../test-reporters/tests/workspaceDeletionFailureEvidenceOpenPgp.test.mjs',
  '../../test-reporters/tests/electronStartupObservationOpenPgp.test.mjs',
];
const WORKSPACE_EDGES = [
  { job: 'workspace_artifact_contracts', name: 'Verify V2.6 artifact and runtime contracts', minutes: 10,
    step: 'Verify encrypted evidence contracts without MSI', script: 'installer:test:encrypted-evidence:core' },
  { job: 'workspace_artifact_producer', name: 'Build workspace acceptance artifact once', minutes: 30,
    step: 'Verify packaged smoke driver contracts without MSI', script: 'installer:test:packaged-smoke-driver' },
];
const DELETION_ROLES_FILE = 'src/workspaces/deletion/workspaceDeletionRolesCommand.test.ts';
const DELETION_ROLES_EXCLUSION = `--exclude=${DELETION_ROLES_FILE}`;
const VITEST_PREFIX = ['vitest', 'run', '--reporter=default',
  '--reporter=../../test-reporters/vitestFailureReporter.mjs'];
const REQUIRED_FILES = [
  [DELETION_ROLES_FILE, 'roles'],
  ['e2e/electronE2eBackendProcess.test.ts', 'vitest'],
  ['e2e/workspaceProofBackendDecorators.test.ts', 'vitest'],
  ['e2e/workspaceDeletionProof.test.ts', 'vitest'],
  ['e2e/workspaceDeletionExecutionProof.test.ts', 'vitest'],
  ['e2e/workspaceDeletionPhaseObservation.test.ts', 'vitest'],
  ['../../test-reporters/tests/workspaceDeletionFailureEvidenceOpenPgp.test.mjs', 'encrypted'],
  ['../../test-reporters/tests/electronStartupObservationOpenPgp.test.mjs', 'encrypted'],
  ['e2e/electronE2eBackendRunner.test.ts', 'vitest'],
  ['e2e/electronE2eStartupHold.test.ts', 'vitest'],
  ['e2e/electronE2eStartupObservation.test.ts', 'vitest'],
  ['e2e/electronE2eRuntimeSession.test.ts', 'vitest'],
  ['e2e/electronSecretReplyHold.test.ts', 'vitest'],
  ['e2e/workspaceProofInitialShutdown.test.ts', 'vitest'],
  ['e2e/electronE2eWorkspaceStartupFailure.test.ts', 'vitest'],
  ['scripts/electronE2eInspectionResource.test.ts', 'vitest'],
  ['scripts/profileBackupSourceReceiptCompatibility.test.ts', 'vitest'],
  ['e2e/w6b2PackagedFaultWorkspaceProfile.test.ts', 'vitest'],
  ['e2e/w6b2PackagedWorkspaceEvidence.test.ts', 'vitest'],
  ['e2e/w6b2PackagedWorkspaceFixtures.test.ts', 'vitest'],
  ['e2e/w6b2PackagedWorkspaceMigrationHistory.test.ts', 'vitest'],
  ['e2e/w6b2PackagedWorkspaceProfileCommand.test.ts', 'vitest'],
  ['e2e/w6b2PackagedWorkspaceProfileState.test.ts', 'vitest'],
  ['e2e/workspaceProofReservation.test.ts', 'vitest'],
  ['scripts/test-command-wiring.test.mjs', 'node'],
  ['scripts/profileInspection/nativeBuildFailureEvidence.test.mjs', 'node'],
  ['scripts/asarToolchain.test.mjs', 'node'],
  ['scripts/profileInspection/linuxProfileInspection.test.mjs', 'node'],
  ['scripts/profileInspection/linuxSandboxProbe.test.mjs', 'node'],
  ['scripts/backendBuildMetadata.test.mjs', 'node'],
  ['scripts/electron-development-runtime.test.mjs', 'node'],
  ['scripts/inspect-support-bundle.test.mjs', 'node'],
  ['scripts/package-artifact-inventory.test.mjs', 'node'],
  ['scripts/packaged-release-candidate.test.mjs', 'node'],
  ['scripts/pilot-build-gate.test.mjs', 'node'],
  ['scripts/preparePackageBackendStage.test.mjs', 'node'],
  ['scripts/prepare-electron-e2e-backend.test.mjs', 'node'],
  ['scripts/packageWindowsApplication.test.mjs', 'node'],
  ['scripts/stageOfficeDevice.test.mjs', 'node'],
  ['scripts/production-profile-audit.test.mjs', 'node'],
  ['scripts/read-desktop-electron-version.test.mjs', 'node'],
  ['scripts/staged-better-sqlite-runtime.test.mjs', 'node'],
  ...[
    'cleanInstallUninstallContracts', 'cleanInstallUninstallLifecycle',
    'cleanInstallUninstallPayload', 'localImmutableInstallerFixture',
    'upgradeRollbackProgress',
  ].map((name) => [`installer/windows-acceptance-harness/${name}.test.mjs`, 'unit']),
  ['installer/windows-acceptance-harness/upgradeRollbackBinaryHandoff.test.mjs', 'process'],
];
const CI_EDGES = [
  { job: 'test-packages', name: 'Package regression tests', gate: 'verify',
    step: 'Run desktop tests', run: 'pnpm --filter @eky/desktop test' },
  { job: 'verify', name: 'Test, typecheck and build', gate: 'verify',
    step: 'Run remaining package tests', run: "pnpm --recursive --workspace-concurrency=1 --filter '!eky-software' --filter '!@eky/desktop' --stream run test" },
  { job: 'verify', name: 'Test, typecheck and build', gate: 'verify',
    step: 'Prepare Linux inspection Electron runtime', run: 'pnpm --filter @eky/desktop e2e:prepare-electron-runtime' },
  { job: 'verify', name: 'Test, typecheck and build', gate: 'verify',
    step: 'Verify Linux isolated profile inspection', environment: "        env:\n          EKY_E2E: '1'\n",
    run: 'pnpm --filter @eky/desktop inspection:proof:linux' },
  { job: 'windows-contracts', name: 'Windows installer contract tests', gate: 'windowsContracts',
    step: 'Run deterministic installer tests', run: 'pnpm --filter @eky/desktop installer:test:unit' },
  { job: 'windows-contracts', name: 'Windows installer contract tests', gate: 'windowsContracts',
    step: 'Run Windows process-contract tests serially', run: 'pnpm --filter @eky/desktop installer:test:windows-process' },
];

test('named packaged Job admission proof prepares its actual source and existing supervisor explicitly', async () => {
  const desktop = JSON.parse(await readFile(new URL('package.json', DESKTOP_ROOT), 'utf8'));
  assert.equal(desktop.scripts['smoke:proof:job-admission'],
    'pnpm build && pnpm installer:supervisor:build && node --test --test-concurrency=1 --test-reporter=../../test-reporters/nodeFailureReporter.mjs scripts/packagedSmokeJobWorker.process.test.mjs');
  assert.equal(desktop.scripts.test.includes('packagedSmokeJobWorker.process.test.mjs'), false);
  assert.equal(desktop.scripts['installer:test:encrypted-evidence'].includes('packagedSmokeJobWorker.process.test.mjs'), false);
  assert.equal((await lstat(new URL('scripts/packagedSmokeJobWorker.process.test.mjs', DESKTOP_ROOT))).isFile(), true);
});

test('approved inspection source controls remain in the ordinary recursive test command', async () => {
  const backend = JSON.parse(await readFile(new URL('../../backend/package.json', import.meta.url), 'utf8'));
  const root = JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
  assert.equal(root.scripts.test, 'pnpm --recursive test');
  assert.equal(backend.scripts.test, 'node --test --test-reporter=../../test-reporters/nodeFailureReporter.mjs scripts/build-profile-inspection-native.test.mjs && vitest run --reporter=default --reporter=../../test-reporters/vitestFailureReporter.mjs src e2e');
  assert.equal((await lstat(new URL('../../backend/scripts/build-profile-inspection-native.test.mjs', import.meta.url))).isFile(), true);
});

test('ordinary Linux inspection uses one scoped sandbox proof around the existing inspection caller', async () => {
  const desktop = JSON.parse(await readFile(new URL('package.json', DESKTOP_ROOT), 'utf8'));
  assert.equal(desktop.scripts['inspection:proof:linux'], 'node scripts/profileInspection/linuxSandboxProbe.mjs');
  const source = await readFile(new URL('scripts/profileInspection/linuxSandboxProbe.mjs', DESKTOP_ROOT), 'utf8');
  assert.equal(source.split("[join(repository, 'apps/desktop/scripts/profileInspection/runLinuxProfileInspectionProof.mjs')]").length, 2);
  assert.match(source, /sandboxNativeEvidenceForJob\(process\.env\.GITHUB_JOB\)/u);
});

test('startup exception exit proof uses the existing compiled owner and explicit opt-in failure wait', async () => {
  const desktop = JSON.parse(await readFile(new URL('package.json', DESKTOP_ROOT), 'utf8'));
  assert.equal(desktop.scripts['installer:proof:startup-exception-exit'],
    'pnpm build && pnpm e2e:prepare-electron-runtime && pnpm installer:supervisor:build && node --test --test-concurrency=1 --test-reporter=../../test-reporters/nodeFailureReporter.mjs installer/windows-acceptance-harness/startupExceptionElectronExit.test.mjs installer/windows-acceptance-harness/startupSupportElectron.test.mjs');
  const index = await readFile(new URL('src/main/index.ts', DESKTOP_ROOT), 'utf8');
  assert.match(index, /if \(app.commandLine.hasSwitch\(STARTUP_EXCEPTION_SWITCH\)\)/u);
  const failure = index.slice(index.indexOf('async onFailure(errorCode)'));
  assert.match(failure, /if \(observeStartupException !== undefined\) await observeStartupException.waitForDelivery\(\);/u);
  assert.ok(failure.indexOf('waitForDelivery()') < failure.indexOf('dialog.showErrorBox('));
});

test('startup support proof is selected once by the explicit native command, not ordinary or encrypted tests', async () => {
  const desktop = JSON.parse(await readFile(new URL('package.json', DESKTOP_ROOT), 'utf8'));
  const proof = 'installer/windows-acceptance-harness/startupSupportElectron.test.mjs';
  const command = desktop.scripts['installer:proof:startup-exception-exit'].split(' && ').at(-1).split(' ');
  assert.equal(command.filter(value => value === proof).length, 1);
  assert.equal(command.at(-2), 'installer/windows-acceptance-harness/startupExceptionElectronExit.test.mjs');
  assert.equal(command.at(-1), proof);
  assert.equal(desktop.scripts.test.includes(proof), false);
  assert.equal(desktop.scripts['installer:test:encrypted-evidence'].includes(proof), false);
  assert.equal((await lstat(new URL(proof, DESKTOP_ROOT))).isFile(), true);
});

async function readFixture() {
  const root = JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
  const desktop = JSON.parse(await readFile(new URL('package.json', DESKTOP_ROOT), 'utf8'));
  const files = new Set();
  for (const path of new Set([...REQUIRED_FILES.map(([path]) => path), ...ENCRYPTED_BASELINE])) {
    try {
      if ((await lstat(new URL(path, DESKTOP_ROOT))).isFile()) files.add(path);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const plan = classifyCiRisk({ eventName: 'pull_request', ref: 'refs/pull/1/merge',
    changedPaths: ['eky_software/apps/desktop/package.json'], comparisonComplete: true });
  return { root, desktop, files, plan, coverage: requiredCiJobs(plan),
    workspace: (await readFile(new URL('workflows/windows-acceptance-v2-workspace.yml', CI_ROOT), 'utf8')).replaceAll('\r\n', '\n'),
    core: (await readFile(new URL('workflows/ci.yml', CI_ROOT), 'utf8')).replaceAll('\r\n', '\n'),
    caller: (await readFile(new URL('workflows/ci-cadence-contracts.yml', CI_ROOT), 'utf8')).replaceAll('\r\n', '\n') };
}

function commandChain(script, length) {
  assert.equal(typeof script, 'string', 'Required package script is missing');
  const commands = script.split(' && ');
  assert.equal(commands.length, length, 'Required command chain changed');
  return commands;
}

// Only the existing literal test commands are accepted, not general shell syntax.
function testFiles(command, prefix, extension) {
  const tokens = command.trim().split(/\s+/u);
  assert.deepEqual(tokens.splice(0, prefix.length), prefix, 'Wrong test runner or flags');
  assert.ok(tokens.length > 0);
  for (const token of tokens) {
    assert.ok((extension === 'ts' && token === 'src') ||
      new RegExp(`^[A-Za-z0-9_./-]+\\.test\\.${extension}$`, 'u').test(token),
    `Unexpected test argument: ${token}`);
  }
  assert.equal(new Set(tokens).size, tokens.length, 'Duplicate test selection');
  return tokens;
}

function assertPackageWiring({ root, desktop, files }) {
  assert.equal(root.scripts.test, 'pnpm --recursive test');
  assert.equal(desktop.name, '@eky/desktop');
  assert.equal(desktop.scripts['inspection:proof:linux'], 'node scripts/profileInspection/linuxSandboxProbe.mjs');
  const partition = {};
  for (const [group, expected] of [
    ['encrypted', ENCRYPTED_BASELINE],
    ['encryptedCore', ENCRYPTED_BASELINE.filter(path => path !== SMOKE_DRIVER_FILE)],
    ['smokeDriver', [SMOKE_DRIVER_FILE]],
  ]) {
    const script = desktop.scripts[COMMANDS[group][0]];
    partition[group] = testFiles(commandChain(script, 1)[0], ENCRYPTED_PREFIX, 'mjs');
    assert.deepEqual(partition[group], expected, `Wrong encrypted selection: ${group}`);
    assert.equal(script, [...ENCRYPTED_PREFIX, ...expected].join(' '), 'Literal command changed');
    assert.equal(Object.hasOwn(desktop.scripts, `pre${COMMANDS[group][0]}`), false);
  }
  assert.equal(partition.encrypted.length, 11);
  assert.equal(partition.encryptedCore.length, 10);
  assert.equal(partition.smokeDriver.length, 1);
  assert.ok(partition.smokeDriver.every(path => !partition.encryptedCore.includes(path)));
  assert.deepEqual([...partition.encryptedCore, ...partition.smokeDriver].sort(), [...ENCRYPTED_BASELINE].sort());
  for (const path of ENCRYPTED_BASELINE) assert.ok(files.has(path), `Missing encrypted test file: ${path}`);
  const ordinary = commandChain(desktop.scripts.test, 3);
  const roles = commandChain(desktop.scripts['test:deletion:roles'], 1);
  const unit = commandChain(desktop.scripts['installer:test:unit'], 1);
  const process = commandChain(desktop.scripts['installer:test:windows-process'], 2);
  const encrypted = commandChain(desktop.scripts['installer:test:encrypted-evidence'], 1);
  assert.equal(process[0], 'pnpm installer:supervisor:build');
  assert.equal(ordinary[1], 'pnpm test:deletion:roles');
  assert.equal(desktop.scripts['installer:supervisor:build'],
    'node installer/windows-process-supervisor/buildWindowsAcceptanceSupervisor.mjs');
  const selected = {
    vitest: testFiles(ordinary[0], [...VITEST_PREFIX, DELETION_ROLES_EXCLUSION], 'ts'),
    roles: testFiles(roles[0], [...VITEST_PREFIX, '--maxWorkers=1', '--no-file-parallelism'], 'ts'),
    node: testFiles(ordinary[2], ['node', '--test', '--test-reporter=../../test-reporters/nodeFailureReporter.mjs'], 'mjs'),
    unit: testFiles(unit[0], ['node', '--test', '--test-reporter=../../test-reporters/nodeFailureReporter.mjs'], 'mjs'),
    process: testFiles(process[1], ['node', '--test', '--test-concurrency=1',
      '--test-reporter=../../test-reporters/nodeFailureReporter.mjs'], 'mjs'),
    encrypted: testFiles(encrypted[0], ['node', '--test', '--test-concurrency=1',
      '--test-reporter=../../test-reporters/nodeFailureReporter.mjs'], 'mjs'),
  };
  assert.deepEqual(selected.roles, [DELETION_ROLES_FILE]);
  assert.ok(selected.vitest.includes('src'), 'Existing desktop source tests must remain selected');
  assert.ok(selected.process.includes('installer/scripts/launchRollbackWindowsInstaller.test.mjs'));
  for (const [path, owner] of REQUIRED_FILES) {
    assert.ok(files.has(path), `Required physical test file is missing: ${path}`);
    for (const [group, paths] of Object.entries(selected)) {
      assert.equal(paths.includes(path), group === owner, `Wrong selection for ${path} in ${group}`);
    }
  }
}

// These bounded blocks intentionally require the repository's current YAML layout.
function jobBlock(source, name) {
  const sections = source.replaceAll('\r\n', '\n').split('\njobs:\n');
  assert.equal(sections.length, 2, 'Expected one jobs mapping');
  const headers = [...sections[1].matchAll(/^  ([\w-]+):\n/gmu)];
  const matching = headers.filter((header) => header[1] === name);
  assert.equal(matching.length, 1, `Required job missing or duplicated: ${name}`);
  const index = headers.indexOf(matching[0]);
  return sections[1].slice(matching[0].index, headers[index + 1]?.index).trimEnd();
}

function stepBlock(job, name) {
  assert.equal(job.split('\n    steps:\n').length, 2, 'Expected one steps list');
  const headers = [...job.matchAll(/^      - [^\n]+/gmu)];
  const matching = headers.filter((header) => header[0] === `      - name: ${name}`);
  assert.equal(matching.length, 1, `Required step missing or duplicated: ${name}`);
  const index = headers.indexOf(matching[0]);
  return job.slice(matching[0].index, headers[index + 1]?.index).trimEnd();
}

function property(source, indentation, key, value) {
  const prefix = `${' '.repeat(indentation)}${key}:`;
  assert.deepEqual(source.split('\n').filter((line) => line.startsWith(prefix)),
    [`${prefix} ${value}`], `Required ${key} binding changed`);
}

function assertCiWiring({ core, caller, plan, coverage }) {
  assert.equal(plan.risk, 'full');
  assert.equal(plan.repetitions, 2);
  assert.equal(plan.gates.verify, true);
  assert.equal(plan.gates.windowsContracts, true);
  for (const edge of CI_EDGES) {
    const job = jobBlock(core, edge.job);
    const header = job.split('\n    steps:\n')[0];
    const linuxCore = ['test-packages', 'verify'].includes(edge.job);
    property(header, 4, 'name', edge.name);
    property(header, 4, 'if', linuxCore ? "inputs.risk_plan != ''"
      : "inputs.risk_plan != '' && fromJSON(inputs.risk_plan).gates.windowsContracts");
    property(header, 4, 'runs-on', edge.job === 'verify' ? 'ubuntu-24.04'
      : linuxCore ? 'ubuntu-latest' : 'windows-latest');
    property(header, 8, 'working-directory', 'eky_software');
    assert.doesNotMatch(header, /^    continue-on-error:/mu);
    assert.equal(stepBlock(job, edge.step), `      - name: ${edge.step}\n${edge.environment ?? ''}        run: ${edge.run}`);
    const required = coverage[edge.gate].filter((entry) => entry.name === edge.name);
    assert.equal(required.length, 1, 'Required CI job coverage missing or duplicated');
    assert.equal(required[0].steps.filter((step) => step === edge.step).length, 1,
      `Required CI step coverage missing or duplicated: ${edge.step}`);
  }
  assert.match(core.replaceAll('\r\n', '\n'),
    /^  workflow_call:\n    inputs:\n      risk_plan:\n        required: true\n        type: string$/mu);
  assert.match(caller, /^  pull_request:\r?$/mu);
  assert.match(caller, /^  push:\r?\n    branches: \[main\]\r?$/mu);
  assert.equal(jobBlock(caller, 'core'), [
    '  core:', '    needs: classification', '    uses: ./.github/workflows/ci.yml',
    '    with:', '      risk_plan: ${{ needs.classification.outputs.plan }}',
    "      linux_ownership_prerequisites: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_ownership_prerequisites == true }}",
    "      linux_pid_namespace_experiment: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_pid_namespace_experiment == true }}",
    "      linux_managed_namespace_experiment: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_managed_namespace_experiment == true }}",
  ].join('\n'));
  const acceptance = jobBlock(caller, 'acceptance');
  const header = acceptance.split('\n    steps:\n')[0];
  property(header, 4, 'name', 'V2 acceptance');
  property(header, 4, 'if', 'always()');
  assert.ok(CI_WORKFLOWS.includes('core'));
  property(header, 4, 'needs', `[${CI_WORKFLOWS.join(', ')}]`);
  assert.doesNotMatch(header, /^    continue-on-error:/mu);
  assert.equal(stepBlock(acceptance, 'Require exact selected jobs and matrix members'), [
    '      - name: Require exact selected jobs and matrix members', '        env:',
    '          CI_NEEDS: ${{ toJSON(needs) }}', '          GH_TOKEN: ${{ github.token }}',
    '        run: node .github/scripts/verifyCiRun.mjs',
  ].join('\n'));
}

function assertWiring(fixture) {
  assertPackageWiring(fixture);
  assertCiWiring(fixture);
  for (const edge of WORKSPACE_EDGES) {
    const job = jobBlock(fixture.workspace, edge.job);
    const header = job.split('\n    steps:\n')[0];
    property(header, 4, 'name', edge.name);
    property(header, 4, 'runs-on', 'windows-latest');
    property(header, 4, 'timeout-minutes', edge.minutes);
    property(header, 8, 'working-directory', 'eky_software');
    assert.doesNotMatch(header, /^    (?:if|continue-on-error):/mu);
    assert.equal(stepBlock(job, edge.step),
      `      - name: ${edge.step}\n        run: pnpm --filter @eky/desktop ${edge.script}`);
    assert.equal(fixture.workspace.split(`run: pnpm --filter @eky/desktop ${edge.script}\n`).length, 2);
    for (const gate of ['workspaceSuccess', 'workspaceFault']) {
      const required = fixture.coverage[gate].filter(entry => entry.name === edge.name);
      assert.equal(required.length, 1);
      assert.deepEqual(required[0].steps, [edge.step]);
    }
  }
  assert.doesNotMatch(fixture.workspace, /installer:test:encrypted-evidence(?:\s|$)/u);
}

function editCommand(fixture, group, change) {
  const [script, index] = COMMANDS[group];
  const commands = fixture.desktop.scripts[script].split(' && ');
  commands[index] = change(commands[index]);
  fixture.desktop.scripts[script] = commands.join(' && ');
}

const original = await readFixture();

function rejectsMutation(change) {
  assertWiring(original);
  const fixture = structuredClone(original);
  change(fixture);
  assert.notDeepEqual(fixture, original, 'Mutation must change the fixture');
  assert.throws(() => assertWiring(fixture), { code: 'ERR_ASSERTION' });
}

test('T1 files and the wiring test reach their required commands and normal CI acceptance', () => {
  assertWiring(original);
});

for (const path of ENCRYPTED_BASELINE) {
  test(`encrypted partition rejects a missing physical file or shared omission: ${path}`, () => {
    rejectsMutation(f => f.files.delete(path));
    rejectsMutation(f => {
      for (const group of ['encrypted', 'encryptedCore', 'smokeDriver']) {
        editCommand(f, group, command => command.replace(` ${path}`, ''));
      }
    });
  });
}

for (const group of ['encrypted', 'encryptedCore', 'smokeDriver']) {
  test(`encrypted partition preserves the literal runner and whole-file selection: ${group}`, () => {
    for (const change of [
      command => command.replace(' --test-concurrency=1', ''),
      command => command.replace('--test-concurrency=1', '--test-concurrency=2'),
      command => command.replace('nodeFailureReporter.mjs', 'otherReporter.mjs'),
      command => command.replace(/ \S+\.test\.mjs$/u, ' scripts/wrong.test.mjs'),
      command => command.replace(/ \S+\.test\.mjs$/u, ''),
      command => `${command} ${command.split(' ').at(-1)}`,
      command => `${command} scripts/extra.test.mjs`,
      command => `${command} --test-name-pattern=success`,
      command => `${command} --test-skip-pattern=failure`,
      command => `${command} --retry=1`,
      command => `${command} --test-timeout=600000`,
      command => `${command} || true`,
    ]) rejectsMutation(f => editCommand(f, group, change));
    rejectsMutation(f => { delete f.desktop.scripts[COMMANDS[group][0]]; });
    rejectsMutation(f => { f.desktop.scripts[`pre${COMMANDS[group][0]}`] = 'node --version'; });
  });
}

test('encrypted partition rejects overlap, reordering and a chained manual replacement', () => {
  rejectsMutation(f => editCommand(f, 'encryptedCore', command => `${command} ${SMOKE_DRIVER_FILE}`));
  rejectsMutation(f => editCommand(f, 'smokeDriver', command => `${command} ${ENCRYPTED_BASELINE[0]}`));
  rejectsMutation(f => editCommand(f, 'encryptedCore', command => {
    const paths = command.split(' ');
    return [...paths.slice(0, ENCRYPTED_PREFIX.length), ...paths.slice(ENCRYPTED_PREFIX.length).reverse()].join(' ');
  }));
  rejectsMutation(f => { f.desktop.scripts['installer:test:encrypted-evidence'] =
    'pnpm installer:test:encrypted-evidence:core && pnpm installer:test:packaged-smoke-driver'; });
});

for (const edge of WORKSPACE_EDGES) {
  test(`workspace route requires the exact mandatory invocation and coverage in its owner: ${edge.step}`, () => {
    const job = jobBlock(original.workspace, edge.job);
    const step = stepBlock(job, edge.step);
    for (const changed of [
      '', `${step}\n${step}`, step.replace(edge.step, 'Unrelated contract'),
      step.replace(edge.script, 'installer:test:encrypted-evidence'),
      step.replace('@eky/desktop', '@eky/backend'),
      ...['if: false', "if: inputs.risk_plan != ''", 'if: inputs.artifact_only != true',
        "if: vars.EKY_DIAGNOSTIC_VERIFIED_FINGERPRINT != ''", 'continue-on-error: true',
        'working-directory: .'].map(line => step.replace('        run:', `        ${line}\n        run:`)),
      `${step} || true`, `${step}\n          exit 0`,
    ]) rejectsMutation(f => { f.workspace = f.workspace.replace(job, job.replace(step, changed)); });
    rejectsMutation(f => {
      const other = WORKSPACE_EDGES.find(value => value !== edge);
      const otherJob = jobBlock(f.workspace, other.job);
      f.workspace = f.workspace.replace(job, job.replace(step, ''))
        .replace(otherJob, `${otherJob}\n${step}`);
    });
    for (const gate of ['workspaceSuccess', 'workspaceFault']) {
      for (const change of [steps => [], steps => [...steps, ...steps], steps => ['Unrelated contract']]) {
        rejectsMutation(f => {
          f.coverage[gate].find(entry => entry.name === edge.name).steps = change([edge.step]);
        });
      }
    }
  });
}

for (const [job, expected, rejected] of [
  ['verify', 'ubuntu-24.04', 'ubuntu-latest'],
  ['verify', 'ubuntu-24.04', 'ubuntu-26.04'],
  ['verify', 'ubuntu-24.04', 'self-hosted'],
  ['test-packages', 'ubuntu-latest', 'ubuntu-24.04'],
]) {
  test(`rejects ${job} runner drift to ${rejected}`, () => rejectsMutation(fixture => {
    const block = jobBlock(fixture.core, job);
    fixture.core = fixture.core.replace(block, block.replace(`runs-on: ${expected}`, `runs-on: ${rejected}`));
  }));
}

async function rejectDiscovery(result, sink = createRunnerFailureSink()) {
  sink.record({ runner: 'node', phase: 'testSelection', attempt: 0,
    testName: 'ordinary Vitest stage discovery',
    error: result.error ?? new Error(result.stderr || result.stdout ||
      `Discovery exited with status ${result.status} and signal ${result.signal}`),
  });
  await sink.flush();
  throw new Error('DESKTOP_TEST_SELECTION_DISCOVERY_FAILED');
}

for (const kind of ['spawn', 'stderr', 'stdout', 'exit']) {
  test(`discovery keeps the ${kind} cause private and awaits evidence delivery`, async () => {
    const marker = 'SYNTHETIC_DISCOVERY_PRIVATE_ORIGINAL';
    const originalError = new Error(marker);
    const result = { error: kind === 'spawn' ? originalError : undefined,
      stderr: kind === 'stderr' ? marker : '', stdout: kind === 'stdout' ? marker : '',
      status: 1, signal: null };
    const recorded = [];
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let settled = false;
    const outcome = rejectDiscovery(result, { record: value => recorded.push(value),
      flush: () => gate }).catch(error => { settled = true; return error; });
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].phase, 'testSelection');
    assert.equal(recorded[0].runner, 'node');
    if (kind === 'spawn') assert.equal(recorded[0].error, originalError);
    else assert.equal(recorded[0].error.message,
      kind === 'exit' ? 'Discovery exited with status 1 and signal null' : marker);
    await Promise.resolve();
    assert.equal(settled, false);
    release();
    const error = await outcome;
    assert.equal(error.message, 'DESKTOP_TEST_SELECTION_DISCOVERY_FAILED');
    assert.equal(error.cause, undefined);
    assert.equal(error.stack.includes(marker), false);
  });
}

test('ordinary Vitest stages select the baseline exactly once with the role file isolated', async () => {
  assertWiring(original);
  const ordinary = commandChain(original.desktop.scripts.test, 3);
  const parallel = testFiles(ordinary[0], [...VITEST_PREFIX, DELETION_ROLES_EXCLUSION], 'ts');
  const roles = testFiles(original.desktop.scripts['test:deletion:roles'],
    [...VITEST_PREFIX, '--maxWorkers=1', '--no-file-parallelism'], 'ts');
  const directory = await mkdtemp(join(tmpdir(), 'eky-desktop-selection-'));
  await chmod(directory, 0o700);
  const identity = await lstat(directory);
  assert.ok(identity.isDirectory() && !identity.isSymbolicLink());
  const normalize = path => path.replaceAll('\\', '/');
  const selected = {};
  let complete = false;
  try {
    for (const [name, filters] of Object.entries({
      baseline: parallel, parallel: [DELETION_ROLES_EXCLUSION, ...parallel], roles,
    })) {
      const output = join(directory, `${name}.json`);
      await assert.rejects(lstat(output), { code: 'ENOENT' });
      // JSON must name a fresh owned output; Vitest treats a string as a file path.
      const result = spawnSync(process.execPath, [fileURLToPath(new URL(
        '../../node_modules/vitest/vitest.mjs', DESKTOP_ROOT)), 'list', '--filesOnly',
      `--json=${output}`, ...filters], {
        cwd: fileURLToPath(DESKTOP_ROOT), shell: false, windowsHide: true,
        encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
      });
      await writeFile(join(directory, `${name}.result.json`), JSON.stringify({
        status: result.status, signal: result.signal,
        error: result.error === undefined ? null : {
          code: result.error.code, message: result.error.message, stack: result.error.stack,
        }, stdout: result.stdout, stderr: result.stderr,
      }), { flag: 'wx', mode: 0o600 });
      if (result.error !== undefined || result.signal !== null || result.status !== 0) {
        await rejectDiscovery(result);
      }
      const metadata = await lstat(output);
      assert.ok(metadata.isFile() && !metadata.isSymbolicLink());
      assert.ok(metadata.size > 0 && metadata.size <= 4 * 1024 * 1024);
      const list = JSON.parse(await readFile(output, 'utf8'));
      assert.ok(Array.isArray(list) && list.length > 0);
      assert.ok(list.every(item => typeof item.file === 'string'));
      selected[name] = list.map(item => normalize(item.file)).sort();
      assert.equal(new Set(selected[name]).size, selected[name].length);
    }
    assert.deepEqual(selected.roles, [normalize(fileURLToPath(new URL(DELETION_ROLES_FILE, DESKTOP_ROOT)))]);
    assert.ok(selected.roles.every(path => !selected.parallel.includes(path)));
    assert.deepEqual([...selected.parallel, ...selected.roles].sort(), selected.baseline);
    complete = true;
  } finally {
    // Keep failed discovery evidence. Only the still-owned successful fixture is removed.
    if (complete) {
      const current = await lstat(directory);
      assert.ok(current.isDirectory() && !current.isSymbolicLink());
      assert.equal(current.dev, identity.dev);
      assert.equal(current.ino, identity.ino);
      await rm(directory, { recursive: true });
    }
  }
});

for (const [path, group] of REQUIRED_FILES) {
  test(`rejects a missing physical file: ${path}`, () => {
    rejectsMutation((fixture) => fixture.files.delete(path));
  });
  test(`rejects a missing invocation: ${path}`, () => {
    rejectsMutation((fixture) => editCommand(fixture, group, (command) => command.replace(` ${path}`, '')));
  });
  test(`rejects the wrong command group: ${path}`, () => {
    rejectsMutation((fixture) => {
      editCommand(fixture, group, (command) => command.replace(` ${path}`, ''));
      const wrongGroup = group === 'vitest' || group === 'roles' ? 'node' : group === 'unit' ? 'process' : 'unit';
      editCommand(fixture, wrongGroup, (command) => `${command} ${path}`);
    });
  });
}

for (const group of Object.keys(COMMANDS)) {
  test(`rejects the wrong runner: ${group}`, () => {
    rejectsMutation((fixture) => editCommand(fixture, group, (command) =>
      command.replace(group === 'vitest' || group === 'roles' ? 'vitest run' : 'node --test',
        group === 'vitest' || group === 'roles' ? 'node --test' : 'vitest run')));
  });
}

for (const [name, change] of [
  ['root recursive call missing', (f) => { delete f.root.scripts.test; }],
  ['root recursion removed', (f) => { f.root.scripts.test = 'pnpm test'; }],
  ['inspection sandbox coordinator bypassed', (f) => {
    f.desktop.scripts['inspection:proof:linux'] = 'node scripts/profileInspection/runLinuxProfileInspectionProof.mjs';
  }],
  ['inspection proof duplicated', (f) => {
    f.desktop.scripts['inspection:proof:linux'] += ' && node scripts/profileInspection/runLinuxProfileInspectionProof.mjs';
  }],
  ...['test', 'test:deletion:roles', 'installer:test:unit', 'installer:test:windows-process', 'installer:supervisor:build']
    .map((name) => [`script missing: ${name}`, (f) => { delete f.desktop.scripts[name]; }]),
  ['serial flag missing', (f) => editCommand(f, 'process', (s) => s.replace(' --test-concurrency=1', ''))],
  ['parallel process tests', (f) => editCommand(f, 'process', (s) => s.replace('--test-concurrency=1', '--test-concurrency=2'))],
  ['supervisor prerequisite missing', (f) => { f.desktop.scripts['installer:test:windows-process'] = f.desktop.scripts['installer:test:windows-process'].split(' && ')[1]; }],
  ['supervisor prerequisite reordered', (f) => { f.desktop.scripts['installer:test:windows-process'] = f.desktop.scripts['installer:test:windows-process'].split(' && ').reverse().join(' && '); }],
  ['supervisor build replaced', (f) => { f.desktop.scripts['installer:supervisor:build'] = 'node --version'; }],
  ['role exclusion missing', (f) => editCommand(f, 'vitest', (s) => s.replace(` ${DELETION_ROLES_EXCLUSION}`, ''))],
  ['role exclusion duplicated', (f) => editCommand(f, 'vitest', (s) => `${s} ${DELETION_ROLES_EXCLUSION}`)],
  ['role exclusion broadened', (f) => editCommand(f, 'vitest', (s) => s.replace(DELETION_ROLES_EXCLUSION, '--exclude=src/workspaces/deletion/**'))],
  ['role exclusion targets another file', (f) => editCommand(f, 'vitest', (s) => s.replace(DELETION_ROLES_EXCLUSION, '--exclude=src/workspaces/deletion/workspaceDeletionProcess.test.ts'))],
  ['role workers missing', (f) => editCommand(f, 'roles', (s) => s.replace(' --maxWorkers=1', ''))],
  ['role workers parallel', (f) => editCommand(f, 'roles', (s) => s.replace('--maxWorkers=1', '--maxWorkers=2'))],
  ['role file parallelism restored', (f) => editCommand(f, 'roles', (s) => s.replace(' --no-file-parallelism', ''))],
  ['role selector duplicated', (f) => editCommand(f, 'roles', (s) => `${s} ${DELETION_ROLES_FILE}`)],
  ['role selector broadened', (f) => editCommand(f, 'roles', (s) => `${s} src`)],
  ['role selector narrowed by name', (f) => editCommand(f, 'roles', (s) => `${s} --testNamePattern=success`)],
  ['role retries added', (f) => editCommand(f, 'roles', (s) => `${s} --retry=1`)],
  ['role timeout changed', (f) => editCommand(f, 'roles', (s) => `${s} --testTimeout=360000`)],
  ['role stage missing', (f) => { f.desktop.scripts.test = f.desktop.scripts.test.replace(' && pnpm test:deletion:roles', ''); }],
  ['role stage duplicated', (f) => { f.desktop.scripts.test = f.desktop.scripts.test.replace(' && pnpm test:deletion:roles', ' && pnpm test:deletion:roles && pnpm test:deletion:roles'); }],
  ['role stage reordered', (f) => {
    const commands = f.desktop.scripts.test.split(' && ');
    f.desktop.scripts.test = [commands[1], commands[0], commands[2]].join(' && ');
  }],
  ['role stage failure ignored', (f) => { f.desktop.scripts.test = f.desktop.scripts.test.replace('pnpm test:deletion:roles', 'pnpm test:deletion:roles || true'); }],
]) {
  test(`rejects ${name}`, () => rejectsMutation(change));
}

for (const [name, change] of [
  ['root scheduler substituted for serial CI', () => 'pnpm test'],
  ['parallel package suites in core CI', command => command.replace('--workspace-concurrency=1', '--workspace-concurrency=4')],
  ['root package exclusion missing in core CI', command => command.replace(" --filter '!eky-software'", '')],
  ['desktop package exclusion missing in remaining core tests', command => command.replace(" --filter '!@eky/desktop'", '')],
  ['first package failure ignored in core CI', command => command.replace(' run test', ' --no-bail run test')],
]) {
  test(`rejects ${name}`, () => rejectsMutation(fixture => {
    const command = CI_EDGES.find(edge => edge.job === 'verify' && edge.step === 'Run remaining package tests').run;
    fixture.core = fixture.core.replace(`        run: ${command}\n`, `        run: ${change(command)}\n`);
  }));
}

for (const edge of CI_EDGES) {
  test(`rejects missing workflow invocation: ${edge.step}`, () => {
    rejectsMutation((f) => { f.core = f.core.replace(`        run: ${edge.run}\n`, ''); });
  });
  test(`rejects a renamed workflow step even with its command retained: ${edge.step}`, () => {
    rejectsMutation((f) => { f.core = f.core.replace(`- name: ${edge.step}\n`, '- name: Unrelated step\n'); });
  });
  test(`rejects a conditional workflow invocation: ${edge.step}`, () => {
    rejectsMutation((f) => { f.core = f.core.replace(`        run: ${edge.run}`, `        if: false\n        run: ${edge.run}`); });
  });
  test(`rejects missing required step coverage: ${edge.step}`, () => {
    rejectsMutation((f) => {
      const required = f.coverage[edge.gate].find((job) => job.name === edge.name);
      required.steps = required.steps.filter((step) => step !== edge.step);
    });
  });
}

for (const [name, before, after] of [
  ['normal caller', '    uses: ./.github/workflows/ci.yml', '    uses: ./.github/workflows/unrelated.yml'],
  ['risk plan binding', '      risk_plan: ${{ needs.classification.outputs.plan }}', '      risk_plan: unrelated'],
  ['missing prerequisite opt-in', "      linux_ownership_prerequisites: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_ownership_prerequisites == true }}", ''],
  ['unconditional prerequisite opt-in', "      linux_ownership_prerequisites: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_ownership_prerequisites == true }}", '      linux_ownership_prerequisites: true'],
  ['non-manual prerequisite opt-in', "github.event_name == 'workflow_dispatch' && inputs.linux_ownership_prerequisites == true", 'inputs.linux_ownership_prerequisites == true'],
  ['missing namespace experiment opt-in', "      linux_pid_namespace_experiment: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_pid_namespace_experiment == true }}", ''],
  ['unconditional namespace experiment opt-in', "      linux_pid_namespace_experiment: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_pid_namespace_experiment == true }}", '      linux_pid_namespace_experiment: true'],
  ['non-manual namespace experiment opt-in', "github.event_name == 'workflow_dispatch' && inputs.linux_pid_namespace_experiment == true", 'inputs.linux_pid_namespace_experiment == true'],
  ['missing managed namespace experiment opt-in', "      linux_managed_namespace_experiment: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_managed_namespace_experiment == true }}", ''],
  ['unconditional managed namespace experiment opt-in', "      linux_managed_namespace_experiment: ${{ github.event_name == 'workflow_dispatch' && inputs.linux_managed_namespace_experiment == true }}", '      linux_managed_namespace_experiment: true'],
  ['non-manual managed namespace experiment opt-in', "github.event_name == 'workflow_dispatch' && inputs.linux_managed_namespace_experiment == true", 'inputs.linux_managed_namespace_experiment == true'],
  ['acceptance dependency', 'cadence_contracts, core, supervisor', 'cadence_contracts, supervisor'],
  ['acceptance invocation', '        run: node .github/scripts/verifyCiRun.mjs', '        run: node --version'],
  ['pull request trigger', '  pull_request:', '  unrelated_event:'],
]) {
  test(`rejects a broken ${name}`, () => {
    rejectsMutation((f) => { f.caller = f.caller.replace(before, after); });
  });
}

function successfulEvidence() {
  const needs = Object.fromEntries(CI_WORKFLOWS.map((name) => [name, { result: 'success', outputs: {} }]));
  const jobs = [];
  for (const member of Object.values(original.coverage).flat()) {
    let job = jobs.find((entry) => entry.name === `core / ${member.name}`);
    if (!job) {
      job = { id: jobs.length + 1, name: `core / ${member.name}`, status: 'completed', conclusion: 'success', steps: [] };
      jobs.push(job);
    }
    for (const name of member.steps) if (!job.steps.some((step) => step.name === name)) {
      job.steps.push({ name, status: 'completed', conclusion: 'success' });
    }
  }
  return { needs, jobs };
}

test('current acceptance rejects missing or unsuccessful T1 steps despite successful workflow results', () => {
  assertWiring(original);
  const successful = successfulEvidence();
  assert.equal(evaluateCiRun(original.plan, successful.needs, successful.jobs).status, 'completed');
  for (const edge of CI_EDGES) {
    for (const outcome of ['missing', 'failure', 'cancelled', 'skipped']) {
      const { needs, jobs } = structuredClone(successful);
      const job = jobs.find((entry) => entry.name === `core / ${edge.name}`);
      const index = job.steps.findIndex((step) => step.name === edge.step);
      assert.ok(index >= 0);
      if (outcome === 'missing') job.steps.splice(index, 1);
      else job.steps[index].conclusion = outcome;
      assert.equal(evaluateCiRun(original.plan, needs, jobs).resultCode,
        'CI_REQUIRED_STEP_INCOMPLETE', `${edge.step}: ${outcome}`);
    }
  }
  delete successful.needs.core;
  assert.equal(evaluateCiRun(original.plan, successful.needs, successful.jobs).resultCode, 'workflowResultsInvalid');
});
