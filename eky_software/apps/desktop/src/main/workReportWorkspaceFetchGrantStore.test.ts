import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDesktopProfilePaths } from '../runtime/desktopProfilePaths.js';
import { deriveWorkspaceRoot } from '../workspaces/registry/deriveWorkspaceRoot.js';
import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import type { ReadyWorkReportWorkspaceRuntime } from './workReportWorkspaceBinding.js';
import { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';
import { createWorkReportWorkspaceFetchGrantStore } from './workReportWorkspaceFetchGrantStore.js';

const workspaceA = validateWorkspaceId('11111111-1111-4111-8111-111111111111');
const workspaceB = validateWorkspaceId('22222222-2222-4222-8222-222222222222');
const a: ReadyWorkReportWorkspaceRuntime = {
  workspaceId: workspaceA, localCompanyId: 'synthetic-a', generationId: 'synthetic-generation-a1',
  lineageIdentity: { formatVersion: 1, profileId: 'a'.repeat(64) },
};
const b: ReadyWorkReportWorkspaceRuntime = {
  workspaceId: workspaceB, localCompanyId: 'synthetic-b', generationId: 'synthetic-generation-b1',
  lineageIdentity: { formatVersion: 1, profileId: 'b'.repeat(64) },
};
const office = { actorId: 'local-owner', companyId: a.localCompanyId };
const cloud = { environmentId: 'synthetic', firebaseProjectId: 'synthetic-pilot', cloudCompanyId: 'synthetic-company' };
const unavailable = 'WORK_REPORT_WORKSPACE_FETCH_GRANT_UNAVAILABLE';
const owner = () => {};

describe('main-owned work report workspace fetch grant', () => {
  let userDataPath: string;
  let active: ReadyWorkReportWorkspaceRuntime;

  const stores = (workspaceId = workspaceA) => {
    const binding = createWorkReportWorkspaceBindingStore({ userDataPath, workspaceId, readReadyRuntime: () => active });
    return { binding, grant: createWorkReportWorkspaceFetchGrantStore({ userDataPath, workspaceId, captureBinding: binding.capture }) };
  };
  const grantPath = (workspaceId = workspaceA) => join(
    createDesktopProfilePaths(deriveWorkspaceRoot(userDataPath, workspaceId, 1).workspaceRoot).runtimeRoot,
    'settings', 'work-report-workspace-fetch-grant-v1.json',
  );

  beforeEach(async () => {
    userDataPath = await mkdtemp(join(tmpdir(), 'eky-work-report-grant-'));
    active = a;
    for (const workspace of [workspaceA, workspaceB]) {
      await mkdir(dirname(dirname(grantPath(workspace))), { recursive: true });
    }
  });

  afterEach(async () => rm(userDataPath, { force: true, recursive: true }));

  it('requires separate owner approval for the verified local actor and exact company', async () => {
    const { binding, grant } = stores();
    await expect(grant.confirm(office, owner)).rejects.toThrow(unavailable);
    await binding.confirm(cloud, owner);
    expect(await grant.load()).toBe(false);
    expect(grant.capture(office)).toBeUndefined();
    await expect(grant.confirm(office, () => { throw new Error('owner declined'); })).rejects.toThrow(unavailable);
    await expect(grant.confirm({ ...office, actorId: 'another-actor' }, owner)).rejects.toThrow(unavailable);
    await expect(grant.confirm({ ...office, companyId: b.localCompanyId }, owner)).rejects.toThrow(unavailable);
    await expect(readFile(grantPath())).rejects.toMatchObject({ code: 'ENOENT' });

    await grant.confirm(office, owner);
    expect(grant.capture(office)?.bindingRevision).toBe(binding.capture()?.binding.revision);
    expect(grant.capture({ ...office, actorId: 'another-actor' })).toBeUndefined();
    expect(grant.capture({ ...office, companyId: b.localCompanyId })).toBeUndefined();
  });

  it('persists the decision across ordinary restart and invalidates its previous runtime handle', async () => {
    const first = stores();
    await first.binding.confirm(cloud, owner);
    await first.grant.confirm(office, owner);
    const old = first.grant.capture(office)!;
    expect(old.isCurrent()).toBe(true);

    active = { ...a, generationId: 'synthetic-generation-a2' };
    const restarted = stores();
    expect(await restarted.binding.load()).toBe(true);
    expect(await restarted.grant.load()).toBe(true);
    expect(restarted.grant.capture(office)?.revision).toBe(old.revision);
    expect(old.isCurrent()).toBe(false);
  });

  it('closes a pending grant as revocation starts and uses a new revision when granted again', async () => {
    const { binding, grant } = stores();
    await binding.confirm(cloud, owner);
    await grant.confirm(office, owner);
    const old = grant.capture(office)!;
    const importPage = vi.fn();
    const delayed = Promise.resolve().then(() => { if (old.isCurrent()) importPage(); });
    await grant.revoke(owner);
    await delayed;
    expect(importPage).not.toHaveBeenCalled();
    expect(grant.capture(office)).toBeUndefined();
    expect(await grant.load()).toBe(false);

    await grant.confirm(office, owner);
    expect(grant.capture(office)?.revision).not.toBe(old.revision);
    expect(old.isCurrent()).toBe(false);
  });

  it('does not carry a grant to B or revive a pending A handle when A is reopened', async () => {
    const first = stores();
    await first.binding.confirm(cloud, owner);
    await first.grant.confirm(office, owner);
    const old = first.grant.capture(office)!;

    active = b;
    const second = stores(workspaceB);
    await second.binding.confirm(cloud, owner);
    expect(await second.grant.load()).toBe(false);
    expect(second.grant.capture({ ...office, companyId: b.localCompanyId })).toBeUndefined();
    active = { ...a, generationId: 'synthetic-generation-a2' };
    expect(old.isCurrent()).toBe(false);
    expect(first.grant.capture(office)).toBeUndefined();
  });

  it('requires fresh approval after the office pair changes and returns', async () => {
    const { binding, grant } = stores();
    await binding.confirm(cloud, owner);
    await grant.confirm(office, owner);
    const old = grant.capture(office)!;
    await binding.confirm({ ...cloud, cloudCompanyId: 'synthetic-other' }, owner);
    expect(grant.capture(office)).toBeUndefined();
    await binding.confirm(cloud, owner);
    expect(await grant.load()).toBe(false);
    await grant.confirm(office, owner);
    expect(grant.capture(office)?.bindingRevision).not.toBe(old.bindingRevision);
    expect(old.isCurrent()).toBe(false);
  });

  it('denies use of copied records or interrupted slots', async () => {
    const first = stores();
    await first.binding.confirm(cloud, owner);
    await first.grant.confirm(office, owner);
    const bytes = await readFile(grantPath());
    await writeFile(grantPath() + '.backup', bytes);
    await expect(first.grant.load()).rejects.toThrow(unavailable);
    expect(first.grant.capture(office)).toBeUndefined();
    expect(await readFile(grantPath() + '.backup')).toEqual(bytes);

    active = b;
    const second = stores(workspaceB);
    await second.binding.confirm(cloud, owner);
    await writeFile(grantPath(workspaceB), bytes);
    await expect(second.grant.load()).rejects.toThrow(unavailable);
    expect(second.grant.capture({ ...office, companyId: b.localCompanyId })).toBeUndefined();
  });
});
