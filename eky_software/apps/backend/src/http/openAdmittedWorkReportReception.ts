import type { Context } from 'hono';
import type { OpenDesktopWorkReportOffice, WorkReportFetchSnapshot, WorkReportReceptionOptions } from '../composition/workReportReceptionComposition.js';
import type { CreateWorkReportReception } from './app.js';
import type { BackendEnvironment } from './runtimeTrust.js';

const officeOpeningFailures = [
  'WR_FETCH_AUTH_REQUIRED', 'WR_FETCH_ACCESS_DENIED', 'WR_FETCH_SOURCE_MISMATCH', 'WR_FETCH_NETWORK_FAILED',
  'WR_FETCH_PAGE_TIMEOUT', 'WR_FETCH_RATE_LIMITED', 'WR_FETCH_SERVICE_UNAVAILABLE', 'WR_FETCH_VERSION_UNSUPPORTED',
  'WR_FETCH_RESPONSE_INVALID', 'WR_FETCH_INTERNAL_ERROR',
] as const;
const officePageFailures = [
  ...officeOpeningFailures, 'WR_FETCH_REQUEST_LIMIT', 'WR_FETCH_CURSOR_INVALID', 'WR_FETCH_REPORT_INVALID', 'WR_FETCH_CONTEXT_ENDED',
] as const;

/** Called by the start handler after it has consumed the backend's one-use start permit. */
export async function openAdmittedWorkReportReception(
  context: Context<BackendEnvironment>, operationId: string, signal: AbortSignal,
  createReception: CreateWorkReportReception | undefined, openOffice: OpenDesktopWorkReportOffice | undefined,
  snapshot: WorkReportFetchSnapshot, controls: { isCurrent(): boolean } = { isCurrent: () => true },
) {
  const actor = context.get('actorContext');
  if (!snapshot || ![snapshot.workspaceId, snapshot.generationId, snapshot.viewRevision, snapshot.grantRevision,
    snapshot.bindingRevision].every(value => typeof value === 'string' && value.length > 0)) return undefined;
  const expectedSnapshot = Object.freeze({ ...snapshot });
  if (!createReception || !openOffice || context.get('verifiedLocalSession') !== true ||
      actor?.authenticationMode !== 'local' || actor.actorId !== 'local-owner' || signal.aborted) return undefined;
  const openingDocument = context.req.header('x-eky-internal-fetch-document');
  const op = openingDocument === undefined ? await openOffice(operationId, signal) : await openOffice(operationId, signal, openingDocument);
  if (!op) return undefined;
  if ('openFailure' in op) {
    if (signal.aborted || !controls.isCurrent()) return undefined;
    const reason = officeOpeningFailures.find(code => code === op.openFailure);
    if (!reason) throw new Error('WORK_REPORT_OFFICE_UNAVAILABLE');
    return { openFailure: reason };
  }
  if (signal.aborted || !controls.isCurrent() || op.runtime.workspaceId !== expectedSnapshot.workspaceId ||
      op.runtime.generationId !== expectedSnapshot.generationId) { op.close(); return undefined; }
  return {
    close: op.close,
    async receivePage(cursor: string | null, pageSignal: AbortSignal, round: WorkReportReceptionOptions['round'], pageReceived: () => void) {
      const receive = createReception({ runtime: op.runtime, expectedSnapshot, ...(round ? { round } : {}),
        readCurrentOfficeScope() {
          if (signal.aborted || pageSignal.aborted || !controls.isCurrent()) return undefined;
          const scope = op.readCurrentOfficeScope(cursor, pageSignal);
          if (!scope || scope.binding.revision !== expectedSnapshot.bindingRevision) return undefined;
          return { ...scope, async readPage() {
            const bytes = await scope.readPage();
            pageReceived();
            return bytes;
          } };
        } });
      const result = await receive({ actor, verifiedLocalSession: true });
      if (result.status === 'rejectedPage' && result.failure.stage === 'fetchPage' &&
          result.failure.reasonCode === 'WR_FETCH_INTERNAL_ERROR') {
        const observed = op.readFailure();
        const reasonCode = officePageFailures.find(code => code === observed);
        if (reasonCode) return { ...result, failure: { stage: 'fetchPage' as const, reasonCode } };
      }
      return result;
    },
  };
}
