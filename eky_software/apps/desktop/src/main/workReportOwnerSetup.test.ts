import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { MessageBoxOptions, MessageBoxReturnValue } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDesktopProfilePaths } from '../runtime/desktopProfilePaths.js';
import { deriveWorkspaceRoot } from '../workspaces/registry/deriveWorkspaceRoot.js';
import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import { createWorkReportOwnerSetup, type WorkReportOwnerSetupPort } from './workReportOwnerSetup.js';
import type { ReadyWorkReportWorkspaceRuntime } from './workReportWorkspaceBinding.js';
import { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';
import { createWorkReportWorkspaceFetchGrantStore } from './workReportWorkspaceFetchGrantStore.js';

const a: ReadyWorkReportWorkspaceRuntime = {
  workspaceId: validateWorkspaceId('11111111-1111-4111-8111-111111111111'), generationId: 'local-a-generation',
  localCompanyId: 'synthetic-local-a', lineageIdentity: { formatVersion: 1, profileId: 'a'.repeat(64) },
};
const b: ReadyWorkReportWorkspaceRuntime = {
  workspaceId: validateWorkspaceId('22222222-2222-4222-8222-222222222222'), generationId: 'local-b-generation',
  localCompanyId: 'synthetic-local-b', lineageIdentity: { formatVersion: 1, profileId: 'b'.repeat(64) },
};
const cloud = { displayName: 'Pilotti Oy', environmentId: 'synthetic', firebaseProjectId: 'synthetic-pilot',
  cloudCompanyId: 'synthetic-pilot-company' };
const actor = { actorId: 'local-owner', companyId: a.localCompanyId };

describe('main-owned owner setup', () => {
  let root: string;
  let active: ReadyWorkReportWorkspaceRuntime;
  let binding: ReturnType<typeof createWorkReportWorkspaceBindingStore>;
  let fetchGrant: ReturnType<typeof createWorkReportWorkspaceFetchGrantStore>;
  const ready = () => active;
  const approve = vi.fn<WorkReportOwnerSetupPort['verifyApproval']>();
  const showConfirmation = vi.fn<(options: MessageBoxOptions) => Promise<MessageBoxReturnValue>>();
  const readLocalCompanyName = vi.fn<(signal: AbortSignal) => Promise<string | undefined>>();
  const controller = () => createWorkReportOwnerSetup({
    port: { readCloudCompany: () => cloud, verifyApproval: approve }, binding, fetchGrant, readReadyRuntime: ready,
    showConfirmation, readLocalCompanyName,
  });
  const verificationResponse = (intentDigest: string) => ({ action: 'confirmWorkspacePair', intentVersion: 2, intentDigest });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'eky-owner-setup-'));
    active = a;
    const { workspaceRoot } = deriveWorkspaceRoot(root, a.workspaceId, 1);
    await mkdir(createDesktopProfilePaths(workspaceRoot).runtimeRoot, { recursive: true });
    binding = createWorkReportWorkspaceBindingStore({ userDataPath: root, workspaceId: a.workspaceId, readReadyRuntime: ready });
    fetchGrant = createWorkReportWorkspaceFetchGrantStore({ userDataPath: root, workspaceId: a.workspaceId,
      captureBinding: binding.capture });
    approve.mockReset().mockImplementation(async ({ intentDigest }) => verificationResponse(intentDigest));
    showConfirmation.mockReset().mockResolvedValue({ response: 1, checkboxChecked: false });
    readLocalCompanyName.mockReset().mockResolvedValue('Saman niminen Oy');
  });

  afterEach(async () => rm(root, { recursive: true, force: true }));

  it('shows both exact display names and defaults to no separate grant', async () => {
    await expect(controller().open()).resolves.toEqual({ status: 'confirmed', fetchGranted: false });
    expect(showConfirmation).toHaveBeenCalledWith(expect.objectContaining({
      detail: expect.stringContaining('Paikallinen yritys\nSaman niminen Oy\n\nPilviyritys\nPilotti Oy'),
      defaultId: 0, cancelId: 0, checkboxChecked: false,
    }));
    expect(binding.capture()?.binding.cloud).toEqual({
      environmentId: cloud.environmentId, firebaseProjectId: cloud.firebaseProjectId, cloudCompanyId: cloud.cloudCompanyId,
    });
    expect(fetchGrant.capture(actor)).toBeUndefined();
    expect(approve).toHaveBeenCalledWith({
      attemptId: expect.stringMatching(/^[a-f0-9-]{36}$/u), intentVersion: 2,
      intentContextDigest: expect.stringMatching(/^[a-f0-9]{64}$/u), intentDigest: expect.stringMatching(/^[a-f0-9]{64}$/u),
    }, expect.any(AbortSignal), expect.any(Function));
  });

  it('ends a cancelled prompt before contacting the verifier or applying settings', async () => {
    showConfirmation.mockResolvedValueOnce({ response: 0, checkboxChecked: true });
    await expect(controller().open()).resolves.toEqual({ status: 'cancelled' });
    expect(approve).not.toHaveBeenCalled();
    expect(binding.capture()).toBeUndefined();
    expect(fetchGrant.capture(actor)).toBeUndefined();
  });

  it('ends setup after viewing the device fingerprint without signing in or changing workspace access', async () => {
    const office = {
      restoreForOwner: vi.fn().mockResolvedValue(false),
      beginOwnerSetup: vi.fn(),
      endOwnerSetup: vi.fn(),
      admitAfterConfirmation: vi.fn(),
    };
    const showFingerprint = vi.fn().mockResolvedValue(true);
    showConfirmation.mockResolvedValueOnce({ response: 1, checkboxChecked: false });
    const owner = createWorkReportOwnerSetup({
      port: { readCloudCompany: () => cloud, verifyApproval: approve },
      binding, fetchGrant, office, readReadyRuntime: ready, readLocalCompanyName, showConfirmation, showFingerprint,
    });

    await expect(owner.open()).resolves.toEqual({ status: 'cancelled' });
    expect(showConfirmation).toHaveBeenCalledOnce();
    expect(showConfirmation.mock.calls[0]?.[0].buttons?.[1]).toBe('Näytä laiteavaimen sormenjälki');
    expect(showFingerprint).toHaveBeenCalledOnce();
    expect(office.restoreForOwner).not.toHaveBeenCalled();
    expect(office.beginOwnerSetup).not.toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
    expect(office.admitAfterConfirmation).not.toHaveBeenCalled();
    expect(binding.capture()).toBeUndefined();
    expect(fetchGrant.capture(actor)).toBeUndefined();
  });

  it('checks the verifier before granting the selected permission', async () => {
    showConfirmation.mockResolvedValue({ response: 1, checkboxChecked: true });
    approve.mockImplementationOnce(async () => undefined);
    await expect(controller().open()).resolves.toEqual({ status: 'unavailable' });
    expect(binding.capture()).toBeUndefined();
    expect(fetchGrant.capture(actor)).toBeUndefined();
    await expect(controller().open()).resolves.toEqual({ status: 'confirmed', fetchGranted: true });
    expect(fetchGrant.capture(actor)?.bindingRevision).toBe(binding.capture()?.binding.revision);
  });

  it('rejects a v1 verification receipt even if its digest matches the current challenge', async () => {
    approve.mockImplementationOnce(async ({ intentDigest }) => ({ ...verificationResponse(intentDigest), intentVersion: 1 }));
    await expect(controller().open()).resolves.toEqual({ status: 'unavailable' });
    expect(binding.capture()).toBeUndefined();
    expect(fetchGrant.capture(actor)).toBeUndefined();
  });

  it('rejects another active workspace even when both companies have the same display name', async () => {
    approve.mockImplementationOnce(async ({ intentDigest }) => {
      active = b;
      return verificationResponse(intentDigest);
    });
    await expect(controller().open()).resolves.toEqual({ status: 'unavailable' });
    active = { ...a, generationId: 'local-a-reopened' };
    expect(await binding.load()).toBe(false);
    expect(fetchGrant.capture(actor)).toBeUndefined();
  });

  it('invalidates the verifier and both writes when its initiating document closes', async () => {
    let documentCurrent = true;
    showConfirmation.mockResolvedValueOnce({ response: 1, checkboxChecked: true });
    approve.mockImplementationOnce(async ({ intentDigest }, _signal, isCurrent) => {
      expect(isCurrent()).toBe(true);
      documentCurrent = false;
      expect(isCurrent()).toBe(false);
      return verificationResponse(intentDigest);
    });
    expect(await controller().open(() => documentCurrent)).toEqual({ status: 'unavailable' });
    expect(binding.capture()).toBeUndefined();
    expect(fetchGrant.capture(actor)).toBeUndefined();
  });

  it('preserves the approved pair if the office account attempts replacement with a different response', async () => {
    await expect(controller().open()).resolves.toEqual({ status: 'confirmed', fetchGranted: false });
    const revision = binding.capture()?.binding.revision;
    showConfirmation.mockResolvedValue({ response: 1, checkboxChecked: true });
    approve.mockImplementationOnce(async () => verificationResponse('0'.repeat(64)));
    await expect(controller().open()).resolves.toEqual({ status: 'unavailable' });
    expect(binding.capture()?.binding.revision).toBe(revision);
    expect(fetchGrant.capture(actor)).toBeUndefined();
  });

  it('checks the binding checkpoint again when another trusted setup changes it during verification', async () => {
    const replacement = { ...cloud, cloudCompanyId: 'synthetic-other-company' };
    approve.mockImplementationOnce(async ({ intentDigest }) => {
      await binding.confirm({
        environmentId: replacement.environmentId, firebaseProjectId: replacement.firebaseProjectId,
        cloudCompanyId: replacement.cloudCompanyId,
      }, () => undefined);
      return verificationResponse(intentDigest);
    });
    await expect(controller().open()).resolves.toEqual({ status: 'unavailable' });
    expect(binding.capture()?.binding.cloud.cloudCompanyId).toBe(replacement.cloudCompanyId);
  });
});
