import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WorkReportPilotOfficeProfile } from './workReportPilotOfficeAccess.js';
import { createWorkReportPilotMainOptions } from './workReportPilotOwnerSetup.js';

const f = vi.hoisted(() => ({
  profile: vi.fn(), fresh: vi.fn(), createSignIn: vi.fn(), createSetup: vi.fn(), secret: vi.fn(), openExternal: vi.fn(), post: vi.fn(),
}));
vi.mock('electron', () => ({ shell: { openExternal: f.openExternal } }));
vi.mock('./workReportPilotOfficeAccess.js', () => ({ readWorkReportPilotOfficeProfile: f.profile }));
vi.mock('./workReportDesktopOAuthSetup.js', () => ({ createWorkReportDesktopOAuthSetup: f.createSetup }));
vi.mock('./workReportGoogleSignIn.js', () => ({ createWorkReportGoogleSignIn: f.createSignIn }));
vi.mock('./workReportHttpsJson.js', () => ({ postWorkReportHttpsJson: f.post }));

const application = { applicationPath: 'synthetic-app.asar', resourcesPath: 'synthetic-resources', isPackaged: true };
const profile: WorkReportPilotOfficeProfile = {
  clientId: 'synthetic.apps.googleusercontent.com', uid: 'synthetic-office', firebaseProjectId: 'demo-office',
  firebaseProjectNumber: '123456', cloudCompanyId: 'office', environmentId: 'demo-office', displayName: 'Synteettinen Oy',
  firebaseApiKey: 'AIza' + '0'.repeat(35), ownerConfirmationServiceReady: true, officeReadServiceReady: true,
};
const intent = { attemptId: '10000000-0000-4000-a000-000000000001', intentVersion: 2 as const,
  intentDigest: 'a'.repeat(64), intentContextDigest: 'b'.repeat(64) };
function session() {
  return { purpose: 'ownerSetup' as const, uid: profile.uid, idToken: 'office.id.token', cloudCompanyId: profile.cloudCompanyId,
    firebaseProjectId: profile.firebaseProjectId, signal: new AbortController().signal, isCurrent: () => true };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }));
  f.profile.mockReturnValue(profile);
  f.createSignIn.mockReturnValue(f.fresh);
  f.createSetup.mockReturnValue({ readDesktopClientSecret: f.secret });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('closes the pilot options for missing pins and rejects an unconfirmed owner service independently', async () => {
  const read = vi.fn();
  expect(await createWorkReportPilotMainOptions(application, undefined, read)).toEqual({});
  expect(await createWorkReportPilotMainOptions({ ...application, isPackaged: false }, profile.clientId, read)).toEqual({});
  expect(f.profile).not.toHaveBeenCalled();
  f.profile.mockReturnValueOnce(undefined).mockReturnValueOnce({ ...profile, clientId: 'another.apps.googleusercontent.com' })
    .mockReturnValueOnce({ ...profile, officeReadServiceReady: false, ownerConfirmationServiceReady: false })
    .mockImplementationOnce(() => { throw Error('synthetic'); });
  for (let i = 0; i < 4; i++) expect(await createWorkReportPilotMainOptions(application, profile.clientId, read)).toEqual({});
  expect(f.createSetup).not.toHaveBeenCalled();
  f.profile.mockReturnValueOnce({ ...profile, ownerConfirmationServiceReady: false });
  expect((await createWorkReportPilotMainOptions(application, profile.clientId, read)).workReportOwnerSetup).toBeUndefined();
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }));
  expect(await createWorkReportPilotMainOptions(application, profile.clientId, read)).toEqual({});
  expect(read).not.toHaveBeenCalled();
  expect(f.post).not.toHaveBeenCalled();
});

it('uses the admitted office lease at verification time, then fresh Google sign-in for the same account', async () => {
  const read = vi.fn<() => ReturnType<typeof session> | undefined>();
  const result = await createWorkReportPilotMainOptions(application, profile.clientId, read);
  expect(f.createSetup).toHaveBeenCalledExactlyOnceWith(profile.clientId);
  expect(f.createSignIn).toHaveBeenCalledWith(expect.objectContaining({ clientId: profile.clientId, firebaseApiKey: profile.firebaseApiKey,
    firebaseProjectId: profile.firebaseProjectId, readDesktopClientSecret: f.secret, openSystemBrowser: expect.any(Function) }));
  expect(result.workReportOfficeSignIn).toBe(f.fresh);
  const port = result.workReportOwnerSetup!;
  expect(port.readCloudCompany()).toEqual({ environmentId: profile.environmentId, firebaseProjectId: profile.firebaseProjectId,
    cloudCompanyId: profile.cloudCompanyId, displayName: profile.displayName });
  const verify = () => port.verifyApproval(intent, new AbortController().signal, () => true);
  for (const stale of [undefined, { ...session(), uid: 'another' }, { ...session(), firebaseProjectId: 'demo-other' },
    { ...session(), cloudCompanyId: 'other' }, { ...session(), signal: AbortSignal.abort() }, { ...session(), isCurrent: () => false }]) {
    read.mockReturnValueOnce(stale);
    await expect(verify()).rejects.toThrow(/^WORK_REPORT_OWNER_CONFIRMATION_UNAVAILABLE$/u);
  }
  expect(f.post).not.toHaveBeenCalled();
  read.mockReturnValue(session());
  f.post.mockResolvedValueOnce({ responseVersion: 1, started: true }).mockResolvedValueOnce({ responseVersion: 1,
    action: 'confirmWorkspacePair', intentVersion: 2, intentDigest: intent.intentDigest });
  f.fresh.mockResolvedValueOnce({ status: 'firebaseCredentialsReceived', idToken: 'fresh.id.token', refreshToken: 'synthetic' });
  expect(await verify()).toEqual({ action: 'confirmWorkspacePair', intentVersion: 2, intentDigest: intent.intentDigest });
  expect(f.fresh).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ isCurrent: expect.any(Function) }), profile.uid);
  const endpoint = 'https://europe-north1-demo-office.cloudfunctions.net/ownerWorkspaceConfirmation/v1/owner/workspace-confirmations/';
  expect(f.post.mock.calls.map(args => [args[0], args[5]])).toEqual([
    [endpoint + 'start', 'Bearer office.id.token'], [endpoint + 'confirm', 'Bearer fresh.id.token'],
  ]);
});
