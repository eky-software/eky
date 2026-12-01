import { describe, expect, it, vi } from 'vitest';
import { ProfileMaintenanceState } from '../runtime/profileMaintenance/profileMaintenanceState.js';
import { createWorkReportFetchAuthority } from './workReportFetchAuthority.js';

const request = { actor: { actorId: 'local-owner', companyId: 'office-A', authenticationMode: 'local' as const, permissions: [] }, verifiedLocalSession: true };

function fixture() {
  const maintenance = new ProfileMaintenanceState();
  const readView = vi.fn(() => ({ workspaceId: 'A', revision: 'view-1' }));
  const readGrant = vi.fn(async () => ({ revision: 'grant-1', bindingRevision: 'binding-1' }));
  const authority = createWorkReportFetchAuthority({
    generationId: 'runtime-A', readView, readGrant, captureWriteWindow: () => maintenance.captureBusinessWriteWindow(),
  });
  return { authority, maintenance, readView, readGrant };
}

describe('work report fetch permission in a verified desktop runtime', () => {
  it('requires a verified local owner before it queries the private grant', async () => {
    const { authority, readGrant } = fixture();
    expect(await authority.authorize({ ...request, verifiedLocalSession: false })).toBeUndefined();
    expect(await authority.authorize({ ...request, actor: { ...request.actor, actorId: 'other' } })).toBeUndefined();
    expect(readGrant).not.toHaveBeenCalled();
  });
  it('ties both permission revisions and the workspace generation to the admitted operation', async () => {
    const { authority, readGrant } = fixture();
    const first = (await authority.authorize(request))!;
    expect(authority.snapshot({ ...first })).toBeUndefined();
    expect(authority.snapshot(first)).toEqual({ workspaceId: 'A', generationId: 'runtime-A', viewRevision: 'view-1',
      grantRevision: 'grant-1', bindingRevision: 'binding-1' });
    expect((await authority.authorize(request))?.key).toBe(first.key);
    readGrant.mockResolvedValue({ revision: 'grant-2', bindingRevision: 'binding-1' });
    expect((await authority.authorize(request))?.key).not.toBe(first.key);
    expect(first.isCurrent()).toBe(false);
  });
  it('does not publish a stale grant reply arriving after the new revision', async () => {
    const { authority, readGrant } = fixture();
    const initial = (await authority.authorize(request))!;
    let release!: (grant: { revision: string; bindingRevision: string }) => void;
    readGrant.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const previous = authority.authorize(request);
    readGrant.mockResolvedValue({ revision: 'grant-2', bindingRevision: 'binding-1' });
    const current = (await authority.authorize(request))!;
    release({ revision: 'grant-1', bindingRevision: 'binding-1' });
    expect(await previous).toBeUndefined();
    expect(initial.isCurrent()).toBe(false);
    expect(current.isCurrent()).toBe(true);
  });
  it('rejects a view replacement during the grant lookup', async () => {
    const { authority, readGrant, readView } = fixture();
    readGrant.mockImplementationOnce(async () => {
      readView.mockReturnValue({ workspaceId: 'A', revision: 'view-3' });
      return { revision: 'grant-1', bindingRevision: 'binding-1' };
    });
    expect(await authority.authorize(request)).toBeUndefined();
  });
  it('retiring a maintenance write window also isolates retained results after resumption', async () => {
    const { authority, maintenance } = fixture();
    const before = (await authority.authorize(request))!;
    await maintenance.begin('synthetic', 1000);
    expect(before.isCurrent()).toBe(false);
    expect(await authority.authorize(request)).toBeUndefined();
    maintenance.end('synthetic');
    expect((await authority.authorize(request))?.key).not.toBe(before.key);
  });
});
