import type { BrowserWindow } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';
import { createWorkReportDesktopOAuthAction } from './workReportDesktopOAuthSetup.js';

const { configure } = vi.hoisted(() => ({ configure: vi.fn() }));
vi.mock('electron', () => ({ app: { isReady: () => true, getPath: () => 'synthetic' }, dialog: {}, safeStorage: {} }));
vi.mock('./workReportDesktopOAuthStore.js', () => ({
  createWorkReportDesktopOAuthStore: () => ({ configure, readDesktopClientSecret: vi.fn() }),
}));
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

it('keeps the initially ready generation throughout a selection in the same owner document', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }));
  let generationId = 'first-generation';
  const action = createWorkReportDesktopOAuthAction('synthetic.apps.googleusercontent.com', {} as BrowserWindow,
    () => ({ generationId }));
  configure.mockImplementation(async (_choose, isCurrent: () => boolean) => {
    expect(isCurrent()).toBe(true);
    generationId = 'second-generation';
    expect(isCurrent()).toBe(false);
    return 'configured';
  });
  expect(await action(() => true)).toBe('setupUnavailable');
  expect(configure).toHaveBeenCalledTimes(1);
  configure.mockResolvedValueOnce('cancelled');
  expect(await action(() => true)).toBe('cancelled');
});
