import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readWorkReportPilotGoogleClientId } from './workReportPilotGoogleClientId.js';

const state = vi.hoisted(() => ({ pin: undefined as string | undefined, mode: vi.fn() }));
vi.mock('./workReportPilotGoogleBuildPin.js', () => ({
  get workReportPilotGoogleBuildPin() { return state.pin; },
}));
vi.mock('./desktopPackageModeReader.js', () => ({ readDesktopPackageMode: state.mode }));
const synthetic = '123-synthetic.apps.googleusercontent.com';
const resourcesPath = resolve('resources');
const input = { isPackaged: true, resourcesPath, applicationPath: join(resourcesPath, 'app.asar') };

beforeEach(() => { state.pin = synthetic; state.mode.mockReset().mockReturnValue('pilot'); });
afterEach(() => vi.unstubAllEnvs());

it('exposes only the embedded public client ID of the packaged pilot', () => {
  vi.stubEnv('GOOGLE_CLIENT_ID', '456-foreign.apps.googleusercontent.com');
  expect(readWorkReportPilotGoogleClientId(input)).toBe(synthetic);
  expect(state.mode).toHaveBeenCalledWith(input);
});

it('disables sign-in for an absent pin, unpackaged app or loose application', () => {
  expect(readWorkReportPilotGoogleClientId({ ...input, isPackaged: false })).toBeUndefined();
  expect(readWorkReportPilotGoogleClientId({ ...input, applicationPath: join(resourcesPath, 'app') })).toBeUndefined();
  expect(readWorkReportPilotGoogleClientId({ ...input, resourcesPath: 'resources' })).toBeUndefined();
  state.pin = undefined;
  expect(readWorkReportPilotGoogleClientId(input)).toBeUndefined();
  expect(state.mode).not.toHaveBeenCalled();
});

it('closes on development mode, corrupted mode metadata or an invalid embedded value', () => {
  state.mode.mockReturnValueOnce('localDevelopment').mockImplementationOnce(() => { throw Error('fixture'); });
  expect(readWorkReportPilotGoogleClientId(input)).toBeUndefined();
  expect(readWorkReportPilotGoogleClientId(input)).toBeUndefined();
  state.pin = 'malformed';
  expect(readWorkReportPilotGoogleClientId(input)).toBeUndefined();
});
