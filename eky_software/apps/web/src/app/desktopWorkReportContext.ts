import { readWorkReportViewContext, type WorkReportViewContext } from '@eky/api-client';
import type { WorkReportEditorLeaveGuard, WorkReportEditorLeaveReason } from '../features/workReports/workReportDesktopTypes.js';
import type { EkyDesktopApi } from './desktopBridge.js';

export const desktopBusinessUrl = 'eky://app/index.html';
export type ReadWorkReportContext = () => Promise<WorkReportViewContext | undefined>;

export function getDesktopWorkReportContext(
  target: Pick<Window, 'ekyDesktop' | 'location'>,
): ReadWorkReportContext | undefined {
  if (target.location.href !== desktopBusinessUrl) return undefined;
  const desktop = target.ekyDesktop;
  if (typeof desktop?.readWorkReportViewContext !== 'function') return undefined;
  const readContext = desktop.readWorkReportViewContext;
  return async () => readWorkReportViewContext(await readContext());
}

interface DesktopWorkReportLeaveRequest {
  transitionId: string;
  viewContext: WorkReportViewContext;
  reason: Exclude<WorkReportEditorLeaveReason, 'navigation'>;
}

function readLeaveRequest(value: unknown): DesktopWorkReportLeaveRequest | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3) return undefined;
  const { transitionId, viewContext, reason } = value as Record<string, unknown>;
  const context = readWorkReportViewContext(viewContext);
  if (typeof transitionId !== 'string' || readWorkReportViewContext(transitionId) === undefined ||
    context === undefined ||
    (reason !== 'close' && reason !== 'workspace-switch' && reason !== 'restore' && reason !== 'runtime-restart')) return undefined;
  return { transitionId, viewContext: context, reason };
}

export function registerDesktopWorkReportLeave(
  target: { location: Pick<Location, 'href'>; ekyDesktop?: Pick<EkyDesktopApi, 'onWorkReportPrepareLeave'> },
  readContext: ReadWorkReportContext,
  getGuard: () => WorkReportEditorLeaveGuard | undefined,
  setActive: (active: boolean) => void,
): (() => void) | undefined {
  if (target.location.href !== desktopBusinessUrl) return undefined;
  const register = target.ekyDesktop?.onWorkReportPrepareLeave;
  if (typeof register !== 'function') return undefined;
  let active: { request: DesktopWorkReportLeaveRequest; guard: WorkReportEditorLeaveGuard | undefined } | undefined;

  function cancel() {
    const attempt = active;
    active = undefined;
    setActive(false);
    attempt?.guard?.cancelPrepareLeave();
  }

  const unsubscribe = register(async value => {
    const request = readLeaveRequest(value);
    const guard = getGuard();
    if (request === undefined || active || guard !== undefined && guard.context !== request.viewContext) return 'blocked';
    const attempt = { request, guard };
    active = attempt;
    setActive(true);
    try {
      let result: 'ready' | 'blocked' = 'blocked';
      if (guard !== undefined) {
        result = await guard.prepareLeave(request.reason);
      } else if (await readContext() === request.viewContext && active === attempt) {
        const loadedGuard = getGuard();
        if (loadedGuard === undefined) result = 'ready';
        else if (loadedGuard.context === request.viewContext) {
          attempt.guard = loadedGuard;
          result = await loadedGuard.prepareLeave(request.reason);
        }
      }
      if (active !== attempt) return 'blocked';
      if (result === 'ready') return 'ready';
      // The guard did not acquire or already released its own lock.
      active = undefined;
      setActive(false);
      return 'blocked';
    } catch {
      if (active === attempt) cancel();
      return 'blocked';
    }
  }, value => {
    const request = readLeaveRequest(value);
    if (active !== undefined && request?.transitionId === active.request.transitionId &&
      request.viewContext === active.request.viewContext && request.reason === active.request.reason) cancel();
  });
  return () => { unsubscribe(); cancel(); };
}
