import { join, resolve } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import { readWorkReportPilotOfficeProfile } from './workReportPilotOfficeAccess.js';

const fixture = vi.hoisted(() => ({ platform: 'win32', pin: '', office: undefined as unknown, mode: 'pilot' }));
vi.mock('node:os', async original => ({ ...await original<typeof import('node:os')>(), platform: () => fixture.platform }));
vi.mock('../release/workReportPilotGoogleBuildPin.js', () => ({ get workReportPilotGoogleBuildPin() { return fixture.pin; } }));
vi.mock('../release/workReportPilotOfficeBuildProfile.js', () => ({ get workReportPilotOfficeBuildProfile() { return fixture.office; } }));
vi.mock('../release/desktopPackageModeReader.js', () => ({ readDesktopPackageMode: () => fixture.mode }));
const resourcesPath = resolve('synthetic-resources');
const input = { resourcesPath, applicationPath: join(resourcesPath, 'app.asar'), isPackaged: true };
const profile = { version: 1, clientId: '123-synthetic.apps.googleusercontent.com', uid: 'synthetic-office',
  firebaseProjectId: 'demo-office', environmentId: 'demo-office', firebaseProjectNumber: '123456',
  cloudCompanyId: 'demo-company', displayName: 'Pilotti Oy', firebaseApiKey: 'AIza' + 'x'.repeat(35),
  ownerConfirmationServiceReady: true, officeReadServiceReady: true, windowsFirebaseKeyApproved: true };

beforeEach(() => { fixture.platform = 'win32'; fixture.mode = 'pilot'; fixture.pin = profile.clientId; fixture.office = profile; });
it('returns the immutable office profile only inside the client-pinned Windows pilot ASAR', () => {
  const value = readWorkReportPilotOfficeProfile(input);
  expect(value).toMatchObject({ uid: profile.uid, clientId: profile.clientId });
  expect(Object.isFrozen(value)).toBe(true);
  expect(readWorkReportPilotOfficeProfile({ ...input, isPackaged: false })).toBeUndefined();
  expect(readWorkReportPilotOfficeProfile({ ...input, applicationPath: resourcesPath })).toBeUndefined();
  fixture.platform = 'linux'; expect(readWorkReportPilotOfficeProfile(input)).toBeUndefined();
  fixture.platform = 'win32'; fixture.mode = 'localDevelopment'; expect(readWorkReportPilotOfficeProfile(input)).toBeUndefined();
});
it.each([undefined, {}, { ...profile, clientId: '321-other.apps.googleusercontent.com' },
  { ...profile, uid: '' }, { ...profile, firebaseApiKey: '' }, { ...profile, windowsFirebaseKeyApproved: false },
  { ...profile, environmentId: 'other' }, { ...profile, displayName: 'broken\nname' },
  { ...profile, ownerConfirmationServiceReady: false, officeReadServiceReady: false },
  { ...profile, privateKey: 'unexpected' }])('closes on absent or unapproved build inputs', raw => {
  fixture.office = raw; expect(readWorkReportPilotOfficeProfile(input)).toBeUndefined();
});
