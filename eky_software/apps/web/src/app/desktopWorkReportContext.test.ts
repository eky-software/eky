import { describe, expect, it, vi } from 'vitest';

import type { EkyDesktopApi } from './desktopBridge.js';
import { readWorkReportViewContext } from '@eky/api-client';
import { desktopBusinessUrl, getDesktopWorkReportContext, registerDesktopWorkReportLeave } from './desktopWorkReportContext.js';

const context = '967d9af3-8266-4176-9a05-c5bb50718db8';

function target(href: string, read: () => Promise<unknown>) {
  return { location: { href } as Location, ekyDesktop: { readWorkReportViewContext: read } as EkyDesktopApi };
}

describe('desktop Work Reports context', () => {
  it('only invokes the named capability when a desktop business consumer asks for it', async () => {
    const read = vi.fn(async () => context);
    for (const url of ['http://127.0.0.1:5173/', `${desktopBusinessUrl}#workspace-selector`]) {
      expect(getDesktopWorkReportContext(target(url, read))).toBeUndefined();
    }
    const getContext = getDesktopWorkReportContext(target(desktopBusinessUrl, read));
    expect(read).not.toHaveBeenCalled();
    await expect(getContext?.()).resolves.toBe(context);
    expect(read).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([null, { context }, context.toUpperCase(), context + '\n', 'session-placeholder'])(
    'does not use malformed bootstrap value %j', async value => {
      await expect(getDesktopWorkReportContext(target(desktopBusinessUrl, async () => value))?.()).resolves.toBeUndefined();
    },
  );
});

describe('desktop Work Reports prepare-leave registration', () => {
  const brandedContext = readWorkReportViewContext(context)!;
  const request = { viewContext: context, reason: 'workspace-switch', transitionId: '11111111-1111-4111-8111-111111111111' };

  function leaveTarget(href = desktopBusinessUrl) {
    const unsubscribe = vi.fn();
    const register = vi.fn<NonNullable<EkyDesktopApi['onWorkReportPrepareLeave']>>(() => unsubscribe);
    const target = { location: { href }, ekyDesktop: { onWorkReportPrepareLeave: register } };
    return { target, register, unsubscribe };
  }

  it('keeps ready locked and only releases on the matching transition', async () => {
    const { target, register, unsubscribe } = leaveTarget();
    const guard = { context: brandedContext, prepareLeave: vi.fn(async () => 'ready' as const), cancelPrepareLeave: vi.fn() };
    const transitionActive = vi.fn();
    const stop = registerDesktopWorkReportLeave(target, async () => brandedContext, () => guard, transitionActive);
    const [prepare, cancel] = register.mock.calls[0]!;
    await expect(prepare({ ...request, viewContext: request.transitionId })).resolves.toBe('blocked');
    await expect(prepare(request)).resolves.toBe('ready');
    await expect(prepare(request)).resolves.toBe('blocked');
    expect(guard.prepareLeave).toHaveBeenCalledExactlyOnceWith('workspace-switch');
    cancel({ ...request, transitionId: context });
    expect(guard.cancelPrepareLeave).not.toHaveBeenCalled();
    expect(transitionActive.mock.calls).toEqual([[true]]);
    cancel(request);
    expect(guard.cancelPrepareLeave).toHaveBeenCalledTimes(1);
    expect(transitionActive.mock.calls).toEqual([[true], [false]]);
    stop?.();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('rejects a response that becomes ready after main cancels the wait', async () => {
    const { target, register } = leaveTarget();
    let done!: (result: 'ready' | 'blocked') => void;
    const guard = {
      context: brandedContext,
      prepareLeave: () => new Promise<'ready' | 'blocked'>(resolve => { done = resolve; }),
      cancelPrepareLeave: vi.fn(),
    };
    registerDesktopWorkReportLeave(target, async () => brandedContext, () => guard, vi.fn());
    const [prepare, cancel] = register.mock.calls[0]!;
    const result = prepare(request);
    cancel(request);
    done('ready');
    await expect(result).resolves.toBe('blocked');
    expect(guard.cancelPrepareLeave).toHaveBeenCalledTimes(1);
  });

  it('never registers outside the business document and requires context even without an editor', async () => {
    const selector = leaveTarget(`${desktopBusinessUrl}#workspace-selector`);
    expect(registerDesktopWorkReportLeave(selector.target, async () => brandedContext, () => undefined, vi.fn())).toBeUndefined();
    expect(selector.register).not.toHaveBeenCalled();
    const { target, register } = leaveTarget();
    registerDesktopWorkReportLeave(target, async () => undefined, () => undefined, vi.fn());
    await expect(register.mock.calls[0]![0](request)).resolves.toBe('blocked');
  });
});
