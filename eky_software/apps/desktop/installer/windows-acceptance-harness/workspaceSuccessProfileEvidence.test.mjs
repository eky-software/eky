import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

import { createClosedDirectoryInventory } from './closedDirectoryInventory.mjs';
import { createWorkspaceSuccessEvidenceTestFixture } from './workspaceSuccessEvidenceTestFixture.mjs';
import { validateWorkspaceSuccessCheckpoint } from './workspaceSuccessPostcondition.mjs';
import { createWorkspaceFaultRequest } from './workspaceFaultContracts.mjs';
import { captureWorkspaceFaultProfileEvidence, writeWorkspaceFaultCheckpoint,
  workspaceFaultCheckpointPath } from './workspaceFaultProfileEvidence.mjs';
import {
  captureWorkspaceSuccessProfileEvidence, readWorkspaceSuccessSettledSlot,
  workspaceSuccessCheckpointPath, writeWorkspaceSuccessCheckpoint, loadWorkspaceSuccessProfileSupport,
} from './workspaceSuccessProfileEvidence.mjs';

async function createProfile(t) {
  const fixture = await createWorkspaceSuccessEvidenceTestFixture();
  const root = await mkdtemp(resolve(await realpath(tmpdir()), 'eky-v26-evidence-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const userDataRoot = resolve(root, 'user-data');
  const evidenceRoot = resolve(root, 'evidence');
  await mkdir(evidenceRoot);
  await mkdir(resolve(userDataRoot, 'update-state'), { recursive: true });
  const statePath = resolve(evidenceRoot, 'w6b2-profile-state-v1.json');
  const acceptedPath = resolve(userDataRoot, 'update-state', 'accepted-build-v1.json');
  await writeFile(statePath, JSON.stringify(fixture.state));
  await writeFile(resolve(userDataRoot, fixture.support.WORKSPACE_REGISTRY_FILE_NAME), JSON.stringify(fixture.checkpoints[0].registry));
  await writeFile(acceptedPath, JSON.stringify(fixture.checkpoints[0].accepted));
  const databasePaths = [];
  for (const persisted of fixture.state.fixtures) {
    const databasePath = resolve(userDataRoot, 'workspaces', persisted.workspaceId, 'runtime', 'data', 'eky.sqlite');
    await mkdir(dirname(databasePath), { recursive: true });
    await writeFile(databasePath, `synthetic database boundary ${persisted.fixtureKey}`);
    databasePaths.push(databasePath);
  }
  let sqlReads = 0;
  const support = { ...fixture.support,
    hydrateW6b2PackagedWorkspaceFixture(_root, persisted) {
      sqlReads += 1;
      return persisted;
    },
    async snapshotW6b2PackagedWorkspaceEvidence(persisted) {
      const index = fixture.state.fixtures.findIndex((item) => item.fixtureKey === persisted.fixtureKey);
      const root = resolve(userDataRoot, 'workspaces', persisted.workspaceId);
      return { ...persisted.baseline, database:
        await fixture.support.snapshotW6b2PackagedWorkspaceFileEvidence(databasePaths[index], root) };
    },
  };
  return { ...fixture, root, statePath, acceptedPath, databasePaths, support,
    input: { request: fixture.request, proofRoot: root, checkpoint: 'sourceBaseline', support },
    sqlReads: () => sqlReads };
}

test('capture uses existing read-only adapters and leaves profile bytes unchanged', async (t) => {
  const f = await createProfile(t);
  const before = await createClosedDirectoryInventory(f.root);
  const result = await captureWorkspaceSuccessProfileEvidence(f.input);
  assert.equal(result.checkpoint, 'sourceBaseline');
  assert.equal(result.profileState.fixtures.length, 3);
  assert.equal(f.sqlReads(), 3);
  assert.deepEqual(await createClosedDirectoryInventory(f.root), before);
});

test('capture reads main startup and shutdown events from the real logger stream without mutation', async (t) => {
  const f = await createProfile(t);
  const { JsonLineDesktopOperationalLogger } = await import(new URL(
    '../../e2e-dist/src/observability/infrastructure/jsonLineDesktopOperationalLogger.js', import.meta.url));
  const { createDesktopOperationalEvent } = await import(new URL(
    '../../e2e-dist/src/observability/createDesktopOperationalEvent.js', import.meta.url));
  const { reportDesktopStarted } = await import(new URL(
    '../../e2e-dist/src/main/desktopStartupCompletion.js', import.meta.url));
  const profile = f.support.createDesktopProfilePaths(resolve(f.root, 'user-data'));
  let writeFailures = 0;
  const logger = new JsonLineDesktopOperationalLogger({ logsRoot: resolve(profile.runtimeRoot, 'logs'),
    failureSink: { recordFailure() { writeFailures += 1; } } });
  const identity = { appVersion: f.state.targetVersion, buildRevision: f.state.buildRevision, runtimeInstanceId: randomUUID() };
  const writtenEvents = [];
  reportDesktopStarted({ identity, logger: { write(event) {
    writtenEvents.push(event);
    logger.write(event);
  } }, startupMonotonicMs: performance.now() });
  const shutdown = createDesktopOperationalEvent({ eventName: 'desktop.shutdownCompleted' }, identity);
  writtenEvents.push(shutdown);
  logger.write(shutdown);
  assert.equal(writeFailures, 0);
  const before = await createClosedDirectoryInventory(f.root);
  const result = await captureWorkspaceSuccessProfileEvidence({ ...f.input, checkpoint: 'targetFirstStart' });
  assert.deepEqual(result.events, writtenEvents.map(({ appVersion, buildRevision, eventId,
    eventName, runtimeInstanceId }) => ({ appVersion, buildRevision, eventId,
    eventName, runtimeInstanceId })));
  assert.equal(result.events[1].eventId, shutdown.eventId);
  assert.notEqual(result.events[0].eventId, shutdown.eventId);
  assert.equal(validateWorkspaceSuccessCheckpoint(result, { request: f.request,
    checkpoint: 'targetFirstStart', state: f.state, support: f.support }), result);
  assert.deepEqual(await createClosedDirectoryInventory(f.root), before);
  logger.write(createDesktopOperationalEvent({ eventName: 'desktop.bootstrapFailed',
    errorCode: 'DESKTOP_START_FAILED', stage: 'startup' }, identity));
  const failure = await captureWorkspaceSuccessProfileEvidence({ ...f.input, checkpoint: 'targetFirstStart' });
  assert.equal(failure.events.at(-1).eventName, 'desktop.bootstrapFailed');
  assert.throws(() => validateWorkspaceSuccessCheckpoint(failure, { request: f.request,
    checkpoint: 'targetFirstStart', state: f.state, support: f.support }), { message: 'profileEvidenceInvalid' });
  const logsRoot = resolve(profile.runtimeRoot, 'logs');
  const alias = resolve(f.root, 'aliased-logs');
  await rename(logsRoot, alias);
  await symlink(alias, logsRoot, 'junction');
  await assert.rejects(captureWorkspaceSuccessProfileEvidence({ ...f.input, checkpoint: 'targetFirstStart' }),
    { message: 'profileEvidenceInvalid' });
  assert.equal((await lstat(logsRoot)).isSymbolicLink(), true);
});

test('profile inspection loads only named readers, parsers and path derivations', async () => {
  assert.deepEqual(Object.keys(await loadWorkspaceSuccessProfileSupport()).sort(), [
    'WORKSPACE_REGISTRY_FILE_NAME', 'createDesktopProfilePaths', 'createLocalUpdateRuntimePaths',
    'deriveWorkspaceRoot', 'hydrateW6b2PackagedWorkspaceFixture', 'parseAcceptedBuildMetadata',
    'parseUpdateJournal', 'parseW6b2PackagedWorkspaceProfileState',
    'snapshotW6b2PackagedWorkspaceEvidence', 'snapshotW6b2PackagedWorkspaceFileEvidence',
    'validateWorkspaceRegistry', 'w6b2PackagedWorkspaceContentPreserved',
  ].sort());
});

for (const suffix of ['.next', '.backup']) {
  test(`unsettled ${suffix} slot is rejected without recovery writes or SQLite reads`, async (t) => {
    const f = await createProfile(t);
    await writeFile(f.acceptedPath + suffix, await readFile(f.acceptedPath));
    const before = await createClosedDirectoryInventory(f.root);
    await assert.rejects(captureWorkspaceSuccessProfileEvidence(f.input), /profileEvidenceInvalid/);
    assert.equal(f.sqlReads(), 0);
    assert.deepEqual(await createClosedDirectoryInventory(f.root), before);
  });
}

test('hard-linked database is rejected before any SQLite adapter opens it', async (t) => {
  const f = await createProfile(t);
  const original = await readFile(f.databasePaths[0]);
  const alias = resolve(f.root, 'database-alias');
  await link(f.databasePaths[0], alias);
  await assert.rejects(captureWorkspaceSuccessProfileEvidence(f.input), /profileEvidenceInvalid/);
  assert.equal(f.sqlReads(), 0);
  assert.deepEqual(await readFile(alias), original);
  assert.equal((await lstat(alias)).nlink, 2);
});

test('junction workspace is rejected before any SQLite adapter opens it', async (t) => {
  const f = await createProfile(t);
  const workspace = resolve(f.root, 'user-data', 'workspaces', f.state.fixtures[0].workspaceId);
  const outside = resolve(f.root, 'foreign-workspace');
  await mkdir(outside);
  await rm(workspace, { recursive: true });
  await symlink(outside, workspace, 'junction');
  await assert.rejects(captureWorkspaceSuccessProfileEvidence(f.input), /profileEvidenceInvalid/);
  assert.equal(f.sqlReads(), 0);
  assert.equal((await lstat(workspace)).isSymbolicLink(), true);
});

test('foreign revision and missing required metadata fail before SQLite', async (t) => {
  const f = await createProfile(t);
  await assert.rejects(captureWorkspaceSuccessProfileEvidence({ ...f.input,
    request: { ...f.request, buildRevision: 'f'.repeat(40) } }), /profileEvidenceInvalid/);
  await rm(f.acceptedPath);
  await assert.rejects(captureWorkspaceSuccessProfileEvidence(f.input), /profileEvidenceInvalid/);
  assert.equal(f.sqlReads(), 0);
});

for (const mode of ['short', 'samePrefix']) {
  test(`capture rejects non-exact current profile revision before SQLite: ${mode}`, async (t) => {
    const f = await createProfile(t);
    const state = { ...f.state, buildRevision: mode === 'short' ? f.state.buildRevision.slice(0, 12)
      : `${f.state.buildRevision.slice(0, 12)}${'f'.repeat(28)}` };
    await writeFile(f.statePath, JSON.stringify(state));
    const before = await createClosedDirectoryInventory(f.root);
    await assert.rejects(captureWorkspaceSuccessProfileEvidence(f.input), { message: 'profileEvidenceInvalid' });
    assert.equal(f.sqlReads(), 0);
    assert.deepEqual(await createClosedDirectoryInventory(f.root), before);
  });
}

test('database mutation during inspection fails instead of recording a new baseline', async (t) => {
  const f = await createProfile(t);
  const originalSnapshot = f.support.snapshotW6b2PackagedWorkspaceEvidence;
  f.support.snapshotW6b2PackagedWorkspaceEvidence = async (persisted) => {
    await writeFile(f.databasePaths[0], 'changed during readonly inspection');
    return originalSnapshot(persisted);
  };
  await assert.rejects(captureWorkspaceSuccessProfileEvidence(f.input), /profileEvidenceInvalid/);
});

test('workspace-scoped installation metadata is rejected without rewriting it', async (t) => {
  const f = await createProfile(t);
  const path = resolve(dirname(dirname(f.databasePaths[0])), 'update-state', 'accepted-build-v1.json');
  await mkdir(dirname(path));
  await writeFile(path, await readFile(f.acceptedPath));
  const before = await createClosedDirectoryInventory(f.root);
  await assert.rejects(captureWorkspaceSuccessProfileEvidence(f.input), /profileEvidenceInvalid/);
  assert.deepEqual(await createClosedDirectoryInventory(f.root), before);
});

test('checkpoint writer publishes once and never overwrites earlier private evidence', async (t) => {
  const f = await createProfile(t);
  await writeWorkspaceSuccessCheckpoint(f.input);
  const path = workspaceSuccessCheckpointPath(f.root, 'sourceBaseline');
  const original = await readFile(path);
  await assert.rejects(writeWorkspaceSuccessCheckpoint(f.input));
  assert.deepEqual(await readFile(path), original);
});

test('optional absence does not treat malformed JSON as absent', async (t) => {
  const f = await createProfile(t);
  const path = resolve(f.root, 'optional.json');
  assert.equal(await readWorkspaceSuccessSettledSlot(path, (value) => value, true), null);
  await writeFile(path, '{invalid');
  await assert.rejects(readWorkspaceSuccessSettledSlot(path, (value) => value, true), /profileEvidenceInvalid/);
});

for (const mode of ['completed', 'hardlink', 'junction', 'unsettledSlot', 'mutation']) {
  test(`fault capture uses the same readonly file boundary without lifecycle claims: ${mode}`, async (t) => {
    const f = await createProfile(t);
    const input = { ...f.input, checkpoint: 'faultTerminal', request: createWorkspaceFaultRequest({
      ...f.request, faultScenario: 'acceptanceInterruption',
    }) };
    if (mode === 'hardlink') await link(f.databasePaths[0], resolve(f.root, 'alias'));
    if (mode === 'junction') {
      const runtime = dirname(dirname(f.databasePaths[0]));
      const alias = resolve(f.root, 'runtime-alias');
      await rename(runtime, alias); await symlink(alias, runtime, 'junction');
    }
    if (mode === 'unsettledSlot') await writeFile(f.acceptedPath + '.next', await readFile(f.acceptedPath));
    if (mode === 'mutation') {
      const snapshot = f.support.snapshotW6b2PackagedWorkspaceEvidence;
      f.support.snapshotW6b2PackagedWorkspaceEvidence = async (persisted) => {
        await writeFile(f.databasePaths[0], 'changed by synthetic faulty reader'); return snapshot(persisted);
      };
    }
    const before = await createClosedDirectoryInventory(f.root).catch(() => null);
    if (mode === 'completed') {
      const value = await captureWorkspaceFaultProfileEvidence(input);
      assert.equal(value.faultScenario, input.request.faultScenario);
      assert.equal(Object.hasOwn(value, 'events'), false);
      assert.deepEqual(await createClosedDirectoryInventory(f.root), before);
      await writeWorkspaceFaultCheckpoint(input);
      const path = workspaceFaultCheckpointPath(f.root, 'faultTerminal');
      const bytes = await readFile(path);
      await assert.rejects(writeWorkspaceFaultCheckpoint(input));
      assert.deepEqual(await readFile(path), bytes);
    } else {
      await assert.rejects(captureWorkspaceFaultProfileEvidence(input), { message: 'profileEvidenceInvalid' });
      assert.equal(f.sqlReads(), mode === 'mutation' ? 1 : 0);
      if (before !== null && mode !== 'mutation') assert.deepEqual(await createClosedDirectoryInventory(f.root), before);
    }
  });
}
