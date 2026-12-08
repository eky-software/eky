import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readApprovedWorkReportOfficeProfile, stageWorkReportOfficeModule } from './stageWorkReportOfficeBuildProfile.mjs';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { stageDesktopGoogleDependencies } from './desktopGoogleDependencyStage.mjs';
import { profileInspectionNativeContract } from '../../backend/src/database/connection/profileInspectionNativeContract.ts';

import {
  createPackageBuildPhaseObserver,
  createPackageLayout,
  packageBuildFailureSummary,
  packageWindowsApplication,
  stageDesktopUtilityRuntime,
} from './packageWindowsApplication.mjs';

const packageSource = readFileSync(new URL('./packageWindowsApplication.mjs', import.meta.url), 'utf8')
  .replaceAll('\r\n', '\n');
const buildSource = packageSource.slice(
  packageSource.indexOf('async function buildWindowsApplication('),
  packageSource.indexOf('export async function packageWindowsApplication('),
);

test('backend metadata wiring binds the source before deploy and normalizes after the hook', () => {
  const source = buildSource;
  // Guard the real entry point without adding injectable build dependencies.
  const preparation = [
    "  observePhase('workspaceBuild');",
    '  const backendMetadataSource = await captureBackendBuildMetadataSource({',
    '    repositoryRoot,',
    '  });',
    '  await buildWorkspaceArtifacts(backendStage);',
    "  observePhase('backendPreparation');",
    '  await preparePackageBackendStage({',
    '    backendStage,',
    '    prepareBackendStage,',
    '  });',
    '  await normalizeBackendBuildMetadata({',
    '    backendStage,',
    '    source: backendMetadataSource,',
    '  });',
    "  observePhase('buildIdentity');",
  ].join('\n');
  assert.ok(source.includes(preparation), 'Backend preparation order or source binding changed');
  for (const name of ['captureBackendBuildMetadataSource', 'buildWorkspaceArtifacts',
    'preparePackageBackendStage', 'normalizeBackendBuildMetadata']) {
    assert.equal(source.split(`${name}(`).length, 2, `Expected exactly one ${name} call`);
  }
  const validation = [
    "  observePhase('backendValidation');",
    '  await assertSafeBackendStage(backendStage);',
    '  await inspectPackageArtifactInventory({',
    '    root: backendStage,',
    "    stage: 'backendStage',",
    '  });',
  ].join('\n');
  assert.ok(source.indexOf(validation) >= source.indexOf(preparation) + preparation.length,
    'Backend validation must follow metadata normalization');
});

test('package phase observation is ordered, closed and never awaited', async () => {
  const phases = [];
  const observe = createPackageBuildPhaseObserver((phase) => {
    phases.push(phase);
    return new Promise(() => undefined);
  });
  assert.equal(observe('backendValidation'), undefined);
  assert.equal(observe('applicationPreparation'), undefined);
  assert.equal(observe('private value'), undefined);
  assert.deepEqual(phases, ['backendValidation', 'applicationPreparation', null]);
  assert.doesNotThrow(() => createPackageBuildPhaseObserver(() => {
    throw new Error('private observer failure');
  })('electronPackaging'));
  createPackageBuildPhaseObserver(async () => {
    throw new Error('private asynchronous observer failure');
  })('electronPackaging');
  await setImmediate();
});

test('package failure summaries accept only fixed phase and failure values', () => {
  const base = {
    schemaVersion: 1,
    operation: 'windowsApplicationPackaging',
    status: 'failed',
  };
  const summary = (error, phase = 'applicationPreparation') => packageBuildFailureSummary(phase, error);
  assert.deepEqual(summary(Object.assign(new Error('synthetic private path'), { code: 'EPERM' })), {
    ...base, packagePhase: 'applicationPreparation', failureCode: 'EPERM',
  });
  assert.deepEqual(summary(new Error('WR_PDF_NATIVE_TOOLCHAIN')), {
    ...base, packagePhase: 'applicationPreparation', failureCode: 'WR_PDF_NATIVE_TOOLCHAIN',
  });
  assert.deepEqual(summary(new Error('DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID')), {
    ...base, packagePhase: 'applicationPreparation', failureCode: 'DESKTOP_GOOGLE_DEPENDENCY_TREE_INVALID',
  });
  const privateValue = 'synthetic-private-value';
  const dynamicError = Object.assign(new Error(`WR_PDF_NATIVE_TOOLCHAIN\r\n${privateValue}`, {
    cause: Object.assign(new Error(privateValue), { code: 'ENOENT' }),
  }), {
    code: `EACCES-${privateValue}`,
    path: privateValue,
    stdout: privateValue,
    stderr: privateValue,
  });
  assert.deepEqual(summary(dynamicError, `applicationPreparation\n${privateValue}`), {
    ...base, packagePhase: null, failureCode: 'unclassifiedBuildFailure',
  });
  assert.deepEqual(summary(new Error('WR_PDF_NATIVE_UNKNOWN')), {
    ...base, packagePhase: 'applicationPreparation', failureCode: 'unclassifiedBuildFailure',
  });
  const accessor = () => assert.fail('failure properties must be read as data');
  assert.deepEqual(summary({ get code() { return accessor(); }, get message() { return accessor(); } }), {
    ...base, packagePhase: 'applicationPreparation', failureCode: 'unclassifiedBuildFailure',
  });
});

test('inspection native preparation and exact packaged verification do not replace the business driver gate', () => {
  const source = buildSource;
  const defaultRuntime = source.indexOf('await inspectStagedBetterSqliteRuntime({ backendStage })');
  const defaultDatabase = source.indexOf('await verifyStagedBetterSqliteDatabase({ backendStage })');
  const nativePreparation = source.indexOf('await prepareProfileInspectionNativeStage({');
  assert.ok(defaultRuntime > 0 && defaultDatabase > defaultRuntime && nativePreparation > defaultDatabase);
  assert.ok(source.includes("stage: 'profileInspectionNativeStage'"));
  assert.ok(source.includes('extraResource: [backendStage, desktopRuntimeStage, updateRuntimeStage, profileInspectionNativeStage]'));
  assert.ok(source.indexOf('await verifyPackagedProfileInspectionNative({') > source.indexOf("stage: 'packagedApp'"));
  assert.ok(source.includes('expectedMetadata: inspectionNativeMetadata'));
  const layout = createPackageLayout({ outputDirectory: resolve('out'), stagingRoot: resolve('stage') });
  assert.equal(layout.profileInspectionNativeStage, resolve('stage', profileInspectionNativeContract.directoryName));
});

test('real package preparation keeps its filesystem failure when observation fails', async (context) => {
  const root = await mkdtemp(resolve(tmpdir(), 'eky-package-preparation-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const obstacle = resolve(root, 'obstacle');
  await writeFile(obstacle, 'preserved');
  const layout = createPackageLayout({
    stagingRoot: resolve(obstacle, 'stage'),
    outputDirectory: resolve(root, 'out'),
  });
  const diagnostics = [];
  const log = context.mock.method(console, 'error', (line) => diagnostics.push(JSON.parse(line)));
  const phases = [];
  let originalCode;
  await assert.rejects(packageWindowsApplication({ layout }), (error) => {
    assert.equal(typeof error.code, 'string');
    originalCode = error.code;
    return true;
  });
  await assert.rejects(packageWindowsApplication({
    layout,
    onBuildPhase(phase) {
      phases.push(phase);
      throw new Error('private observer failure');
    },
  }), (error) => {
    assert.equal(error.code, originalCode);
    return true;
  });
  assert.deepEqual(phases, ['stagingPreparation']);
  const summary = packageBuildFailureSummary('stagingPreparation', { code: originalCode });
  assert.deepEqual(diagnostics, [summary, summary]);
  log.mock.mockImplementation(() => { throw new Error('synthetic log failure'); });
  await assert.rejects(packageWindowsApplication({ layout }), { code: originalCode });
  assert.equal(await readFile(obstacle, 'utf8'), 'preserved');
});

test('desktop SDK staging propagates a rejected production deploy before copying files', async () => {
  const failure = Error('DEPLOY_FAILED');
  const root = await mkdtemp(resolve(tmpdir(), 'eky-desktop-deploy-'));
  try {
    const deployDirectory = resolve(root, 'production');
    await assert.rejects(stageDesktopGoogleDependencies({
      applicationStage: resolve(root, 'application'), deployDirectory,
      runPnpm: async args => {
        assert.deepEqual(args, ['--config.node-linker=hoisted', '--filter', '@eky/desktop', 'deploy', '--prod', deployDirectory]);
        throw failure;
      },
    }), error => error === failure);
    await assert.rejects(readFile(resolve(root, 'application/node_modules/google-auth-library/package.json')), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('pilot client staging admits only the build-pinned public ID and clears it for other modes', async context => {
  const { createHash } = await import('node:crypto');
  const { mkdir } = await import('node:fs/promises');
  const { stageWorkReportGoogleBuildPin } = await import('./stageWorkReportGoogleBuildPin.mjs');
  const root = await mkdtemp(resolve(tmpdir(), 'eky-google-profile-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const stage = resolve(root, 'application');
  const profiles = resolve(root, '.eky-local/work-reports');
  const module = resolve(stage, 'dist/release/workReportPilotGoogleBuildPin.js');
  const publicProfile = resolve(profiles, 'pilot-desktop-client-id.txt');
  const write = options => stageWorkReportGoogleBuildPin({
    applicationStage: stage, repositoryRoot: root, pilotBuild: true, ...options,
  });
  await mkdir(resolve(stage, 'dist/release'), { recursive: true });
  await mkdir(profiles, { recursive: true });
  const clientId = '123-synthetic.apps.googleusercontent.com';
  const digest = createHash('sha256').update(clientId).digest('hex');

  await write({}); // ordinary pilot does not require a commissioning profile
  const disabledModule = await readFile(module, 'utf8');
  assert.match(disabledModule, /= undefined;/u);
  await assert.rejects(write({ workReportPilot: true, approvedDigest: digest }), { message: 'WORK_REPORT_PILOT_GOOGLE_PROFILE_INVALID' });
  for (const bad of [
    '456-other.apps.googleusercontent.com',
    JSON.stringify({ installed: { client_id: clientId, client_secret: 'synthetic-placeholder' } }),
    'a'.repeat(257),
  ]) {
    await writeFile(publicProfile, bad);
    await assert.rejects(write({ workReportPilot: true, approvedDigest: digest }), { message: 'WORK_REPORT_PILOT_GOOGLE_PROFILE_INVALID' });
  }
  await writeFile(publicProfile, clientId + '\r\n');
  await write({ workReportPilot: true, approvedDigest: digest });
  assert.equal(await readFile(module, 'utf8'), 'export const workReportPilotGoogleBuildPin = ' + JSON.stringify(clientId) + ';\n');
  await write({ approvedDigest: digest }); // even with a matching profile on disk
  assert.equal(await readFile(module, 'utf8'), disabledModule);
  await assert.rejects(write({ pilotBuild: false, workReportPilot: true, approvedDigest: digest }),
    { message: 'WORK_REPORT_PILOT_GOOGLE_PROFILE_INVALID' });
  await write({ pilotBuild: false, approvedDigest: digest });
  assert.equal(await readFile(module, 'utf8'), disabledModule);
  assert.ok(buildSource.includes(
    'await stageWorkReportGoogleBuildPin({ applicationStage, repositoryRoot, pilotBuild, workReportPilot });',
  ));
});

test('only the explicit Work Reports pilot package command requests the pinned profile', async () => {
  const { readWindowsPackageOptions } = await import('./package-windows.mjs');
  const { createDefaultPackageRequest } = await import('./packageWindowsApplication.mjs');
  const metadata = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const workReportArgs = metadata.scripts['package:windows:work-reports:pilot'].split(' ').slice(2);
  assert.equal(createDefaultPackageRequest(readWindowsPackageOptions(workReportArgs)).workReportPilot, true);
  for (const args of [[], ['--pilot']]) {
    assert.equal('workReportPilot' in createDefaultPackageRequest(readWindowsPackageOptions(args)), false);
  }
  assert.throws(() => readWindowsPackageOptions(['--work-reports']), /Unsupported Windows package argument/);
  assert.throws(() => readWindowsPackageOptions(['--client-id']), /Unsupported Windows package argument/);
});


test('the utility stage can load both work-report channels without shipping the whole main or registry directory', async (context) => {
  const root = await mkdtemp(resolve(tmpdir(), 'eky-office-utility-stage-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const dist = resolve(root, 'dist');
  const stage = resolve(root, 'desktop-runtime');
  for (const dir of ['profileBackup', 'secrets', 'invoicePdfArchive']) {
    await mkdir(resolve(dist, dir), { recursive: true });
  }
  for (const broker of ['electronProfileSnapshotBrokerTransport', 'profileSnapshotBrokerBackend', 'profileSnapshotBrokerProtocol', 'profileSnapshotBrokerTransport']) {
    await writeFile(resolve(dist, 'profileBackup', broker + '.js'), '');
  }
  const modules = [
    'runtime/workReportOfficePort', 'runtime/workReportOfficeScope', 'runtime/workReportFetchGrantPort',
    'main/protocolPolicy', 'workspaces/registry/workspaceIdValidation',
    'workspaces/registry/workspaceRegistryError', 'workspaces/registry/workspaceRegistryValueShape',
  ];
  for (const module of modules) {
    const source = await readFile(new URL('../src/' + module + '.ts', import.meta.url), 'utf8');
    const target = resolve(dist, module + '.js');
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, stripTypeScriptTypes(source, { mode: 'transform' }));
  }
  for (const directory of ['main', 'workspaces/registry']) await writeFile(resolve(dist, directory, 'unrelated.js'), '');
  await stageDesktopUtilityRuntime(dist, stage);
  for (const name of ['workReportFetchGrantPort', 'workReportOfficePort']) {
    await import(pathToFileURL(resolve(stage, 'runtime', name + '.js')).href);
  }
  assert.deepEqual(await readdir(resolve(stage, 'main')), ['protocolPolicy.js']);
  assert.deepEqual((await readdir(resolve(stage, 'workspaces/registry'))).sort(),
    ['workspaceIdValidation.js', 'workspaceRegistryError.js', 'workspaceRegistryValueShape.js']);
});

const sha = data => createHash('sha256').update(data).digest('hex');
const clientId = '123-synthetic.apps.googleusercontent.com';
const profile = { version: 1, clientId, uid: 'synthetic-office', environmentId: 'demo-office', firebaseProjectId: 'demo-office',
  firebaseProjectNumber: '123456', cloudCompanyId: 'test-company', displayName: 'Test Oy', firebaseApiKey: 'AIza' + 'X'.repeat(35),
  windowsFirebaseKeyApproved: true, ownerConfirmationServiceReady: true, officeReadServiceReady: false };
const fail = { message: 'WORK_REPORT_PILOT_OFFICE_PROFILE_INVALID' };

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'eky-pilot-office-build-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, '.eky-local', 'work-reports', 'pilot-office-profile.json');
  await mkdir(dirname(path), { recursive: true });
  const stage = join(root, 'stage');
  const module = join(stage, 'dist', 'release', 'workReportPilotOfficeBuildProfile.js');
  await mkdir(dirname(module), { recursive: true });
  const read = overrides => readApprovedWorkReportOfficeProfile({
    repositoryRoot: root, pilotBuild: true, workReportPilot: true, clientDigest: sha(clientId), ...overrides,
  });
  return { read, path, stage, module };
}

test('an ordinary build clears a previously populated staged module even when commissioning inputs are present', async t => {
  const f = await fixture(t);
  await assert.rejects(f.read({}), fail); // Commissioned Work Reports pilot requires its exact input.
  await writeFile(f.path, JSON.stringify(profile));
  await assert.rejects(f.read({}), fail);
  await assert.rejects(f.read({ pilotBuild: false }), fail);
  await writeFile(f.module, 'previous build');
  for (const pilotBuild of [false, true]) {
    await stageWorkReportOfficeModule(f.stage, await f.read({ pilotBuild, workReportPilot: false }));
    assert.match(await readFile(f.module, 'utf8'), /= undefined;/);
  }
});

test('matching exact bytes freeze both service decisions before staging', async t => {
  const f = await fixture(t);
  for (const [ownerConfirmationServiceReady, officeReadServiceReady] of [[true,false],[false,true],[true,true]]) {
    const expected = { ...profile, ownerConfirmationServiceReady, officeReadServiceReady };
    const text = JSON.stringify(expected) + '\n';
    await writeFile(f.path, text);
    const officeDigest = sha(text);
    const module = await f.read({ officeDigest });
    await writeFile(f.path, text + '\n');
    await assert.rejects(f.read({ officeDigest }), fail);
    await stageWorkReportOfficeModule(f.stage, module);
    assert.equal(await readFile(f.module, 'utf8'), 'export const workReportPilotOfficeBuildProfile = ' + JSON.stringify(expected) + ';\n');
  }
});

test('even matching input bytes cannot authorize another client, unsafe fields, or an unapproved key', async t => {
  const f = await fixture(t);
  await assert.rejects(f.read({ officeDigest: sha('missing') }), fail);
  for (const input of [{ ...profile, clientId: '777-other.apps.googleusercontent.com' },
    { ...profile, windowsFirebaseKeyApproved: false }, { ...profile, officeReadServiceReady: 'false' },
    { ...profile, ownerConfirmationServiceReady: false }, { ...profile, ownerConfirmationServiceReady: undefined },
    { ...profile, environmentId: 'another-project' }, { ...profile, client_secret: 'synthetic' },
    { ...profile, firebaseApiKey: 'wrong' }, { ...profile, uid: '' }, 'x'.repeat(5000), []]) {
    const text = JSON.stringify(input);
    await writeFile(f.path, text);
    await assert.rejects(f.read({ officeDigest: sha(text) }), fail);
  }
});

test('the Windows entry validates reviewed inputs before staging and emits only inside the application inventory', () => {
  const entry = buildSource;
  const check = entry.indexOf('await readApprovedWorkReportOfficeProfile({ repositoryRoot, pilotBuild, workReportPilot })');
  const clean = entry.indexOf("observePhase('stagingPreparation')");
  const client = entry.indexOf('await stageWorkReportGoogleBuildPin(');
  const office = entry.indexOf('await stageWorkReportOfficeModule(applicationStage, officeProfile)');
  const inventory = entry.indexOf("observePhase('applicationInventory')");
  assert.ok(check >= 0 && check < clean && clean < client && client < office && office < inventory);
});
