import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDesktopProfilePaths } from '../runtime/desktopProfilePaths.js';
import { deriveWorkspaceRoot } from '../workspaces/registry/deriveWorkspaceRoot.js';
import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import type { WorkspaceId } from '../workspaces/registry/workspaceRegistryTypes.js';
import { parseWorkReportWorkspaceBinding, type ReadyWorkReportWorkspaceRuntime } from './workReportWorkspaceBinding.js';
import { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';

const workspaceA = validateWorkspaceId('11111111-1111-4111-8111-111111111111');
const workspaceB = validateWorkspaceId('22222222-2222-4222-8222-222222222222');
const runtimeA: ReadyWorkReportWorkspaceRuntime = {
  workspaceId: workspaceA,
  localCompanyId: 'synthetic-work-report-company-a',
  lineageIdentity: { formatVersion: 1, profileId: 'a'.repeat(64) },
  generationId: 'synthetic-ready-generation-a',
};
const cloudA = {
  environmentId: 'synthetic-environment',
  firebaseProjectId: 'synthetic-pilot-project',
  cloudCompanyId: 'synthetic-pilot-company-a',
};
const cloudB = { ...cloudA, cloudCompanyId: 'synthetic-pilot-company-b' };
const bindingUnavailable = 'WORK_REPORT_WORKSPACE_BINDING_UNAVAILABLE';

describe('main Work Reports workspace binding store', () => {
  let userDataPath: string;
  let active: ReadyWorkReportWorkspaceRuntime | undefined;
  let ownerConfirmed: boolean;

  const readReadyRuntime = () => active;
  const assertOwnerCurrent = () => {
    if (!ownerConfirmed) throw new Error('synthetic owner authority withdrawn');
  };
  const createStore = (workspaceId = workspaceA) =>
    createWorkReportWorkspaceBindingStore({ userDataPath, workspaceId, readReadyRuntime });
  const settingsPath = (workspaceId: WorkspaceId) => join(
    createDesktopProfilePaths(deriveWorkspaceRoot(userDataPath, workspaceId, 1).workspaceRoot).runtimeRoot,
    'settings', 'work-report-workspace-binding-v1.json',
  );

  beforeEach(async () => {
    userDataPath = await mkdtemp(join(tmpdir(), 'eky-work-report-binding-'));
    active = runtimeA;
    ownerConfirmed = true;
    await mkdir(dirname(dirname(settingsPath(workspaceA))), { recursive: true });
    await mkdir(dirname(dirname(settingsPath(workspaceB))), { recursive: true });
  });

  afterEach(async () => {
    await rm(userDataPath, { recursive: true, force: true });
  });

  it('persists only the owner-confirmed pair and reloads it for a fresh ready runtime', async () => {
    const store = createStore();
    const path = settingsPath(workspaceA);
    expect(await store.load()).toBe(false);
    expect(store.capture()).toBeUndefined();

    ownerConfirmed = false;
    await expect(store.confirm(cloudA, assertOwnerCurrent)).rejects.toThrow(bindingUnavailable);
    await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' });

    ownerConfirmed = true;
    await store.confirm(cloudA, assertOwnerCurrent);
    const initial = store.capture();
    expect(initial?.isCurrent()).toBe(true);
    expect(parseWorkReportWorkspaceBinding(JSON.parse(await readFile(path, 'utf8')))).toMatchObject({
      workspaceId: workspaceA, localCompanyId: runtimeA.localCompanyId, lineageIdentity: runtimeA.lineageIdentity, cloud: cloudA,
    });

    active = { ...runtimeA, generationId: 'synthetic-restarted-runtime-a' };
    expect(initial?.isCurrent()).toBe(false);
    const restartedStore = createStore();
    expect(restartedStore.capture()).toBeUndefined();
    expect(await restartedStore.load()).toBe(true);
    expect(restartedStore.capture()?.isCurrent()).toBe(true);
  });

  it('blocks late work during replacement and never revives an old check after returning to the same cloud pair', async () => {
    const store = createStore();
    await store.confirm(cloudA, assertOwnerCurrent);
    const old = store.capture();
    expect(old?.isCurrent()).toBe(true);
    const first = parseWorkReportWorkspaceBinding(JSON.parse(await readFile(settingsPath(workspaceA), 'utf8')));

    const importPage = vi.fn();
    const delayedImport = Promise.resolve().then(() => {
      if (old?.isCurrent()) importPage();
    });
    const replacement = store.confirm(cloudB, assertOwnerCurrent);
    await delayedImport;
    expect(importPage).not.toHaveBeenCalled();
    await replacement;

    const afterChange = store.capture();
    expect(afterChange?.isCurrent()).toBe(true);
    expect(afterChange?.binding.cloud).toEqual(cloudB);
    await store.confirm(cloudA, assertOwnerCurrent);
    expect(old?.isCurrent()).toBe(false);
    expect(afterChange?.isCurrent()).toBe(false);
    expect(store.capture()?.isCurrent()).toBe(true);
    const confirmedAgain = parseWorkReportWorkspaceBinding(JSON.parse(await readFile(settingsPath(workspaceA), 'utf8')));
    expect(confirmedAgain?.cloud).toEqual(first?.cloud);
    expect(confirmedAgain?.revision).not.toBe(first?.revision);
  });

  it('revokes and reloads as absent and requires a new revision after reconfirming', async () => {
    const store = createStore();
    await store.confirm(cloudA, assertOwnerCurrent);
    const old = store.capture();
    expect(old?.isCurrent()).toBe(true);

    await store.revoke(assertOwnerCurrent);
    expect(store.capture()).toBeUndefined();
    expect(await createStore().load()).toBe(false);
    await store.confirm(cloudA, assertOwnerCurrent);
    expect(old?.isCurrent()).toBe(false);
    expect(store.capture()?.isCurrent()).toBe(true);
  });

  it('does not take authority from a missing selection, another workspace, or a copied binding', async () => {
    const store = createStore();
    await store.confirm(cloudA, assertOwnerCurrent);
    active = undefined;
    await expect(store.load()).rejects.toThrow(bindingUnavailable);
    const copied = await readFile(settingsPath(workspaceA));
    await mkdir(dirname(settingsPath(workspaceB)), { mode: 0o700 });
    await writeFile(settingsPath(workspaceB), copied, { mode: 0o600 });
    active = { ...runtimeA, workspaceId: workspaceB, generationId: 'synthetic-ready-generation-b' };
    const otherStore = createStore(workspaceB);
    await expect(otherStore.load()).rejects.toThrow(bindingUnavailable);
    expect(otherStore.capture()).toBeUndefined();
    expect(await readFile(settingsPath(workspaceA))).toEqual(copied);
  });

  it('does not publish settled bytes after the ready runtime changes during the read', async () => {
    const store = createStore();
    await store.confirm(cloudA, assertOwnerCurrent);
    const loading = store.load();
    active = { ...runtimeA, lineageIdentity: { formatVersion: 1, profileId: 'b'.repeat(64) } };
    await expect(loading).rejects.toThrow(bindingUnavailable);
    expect(store.capture()).toBeUndefined();
  });

  it('keeps interrupted publication bytes and denies their use', async () => {
    const store = createStore();
    await store.confirm(cloudA, assertOwnerCurrent);
    const path = settingsPath(workspaceA);
    const bytes = await readFile(path);
    await writeFile(`${path}.backup`, bytes, { mode: 0o600 });

    await expect(store.load()).rejects.toThrow(bindingUnavailable);
    expect(store.capture()).toBeUndefined();
    expect(await readFile(`${path}.backup`)).toEqual(bytes);
    expect(await readFile(path)).toEqual(bytes);
  });

  it('rejects duplicate keys in persisted bytes even when JSON parsing would accept the last value', async () => {
    const store = createStore();
    await store.confirm(cloudA, assertOwnerCurrent);
    const path = settingsPath(workspaceA);
    const valid = await readFile(path, 'utf8');
    await writeFile(path, valid.replace('{', '{"cloud":null,'), 'utf8');

    await expect(store.load()).rejects.toThrow(bindingUnavailable);
    expect(store.capture()).toBeUndefined();
  });

  it('allows only one publication in the owning runtime at a time', async () => {
    const store = createStore();
    const first = store.confirm(cloudA, assertOwnerCurrent);
    await expect(store.confirm(cloudB, assertOwnerCurrent)).rejects.toThrow(bindingUnavailable);

    await first;
    expect(store.capture()?.binding.cloud).toEqual(cloudA);
  });
});
