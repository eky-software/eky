import { WorkReportOfficeReadError, type createWorkReportOfficeReadClient } from './workReportOfficeReadClient.js';
import type { WorkReportOfficeSession } from './workReportFirebaseSession.js';

type Terminal = 'session_revoked' | 'user_disabled' | 'user_unavailable';
type Sessions = {
  getOfficeSession(): Promise<WorkReportOfficeSession>;
  renewAfterUnauthorized(lease: WorkReportOfficeSession): Promise<WorkReportOfficeSession>;
  rejectSession(lease: WorkReportOfficeSession, code: Terminal): Promise<unknown>;
};

/** Construct once for the captured office operation. All page attempts use this instance and the shared HTTPS client. */
export function createWorkReportOfficeRoundPageReader(
  initial: WorkReportOfficeSession, sessions: Sessions, reader: ReturnType<typeof createWorkReportOfficeReadClient>, current: () => boolean,
) {
  let attempts = 0;
  let renewed = false;
  return async (cursor: string | null, signal: AbortSignal, rejectTerminal?: () => void): Promise<Uint8Array> => {
    const isCurrent = () => !signal.aborted && current() && initial.isCurrent() && !initial.signal.aborted;
    function check(lease: WorkReportOfficeSession) {
      if (!isCurrent() || !lease.isCurrent() || lease.signal !== initial.signal || lease.uid !== initial.uid ||
          lease.firebaseProjectId !== initial.firebaseProjectId || lease.cloudCompanyId !== initial.cloudCompanyId) {
        throw new WorkReportOfficeReadError('context_ended');
      }
    }
    const context = { signal, isCurrent, beforePageGet() {
      check(initial);
      if (attempts >= 400) throw new WorkReportOfficeReadError('request_limit');
      attempts++;
    } };
    async function read(lease: WorkReportOfficeSession) {
      check(lease);
      try { return (await reader.readPage(lease, context, cursor)).bytes; }
      catch (error) {
        if (error instanceof WorkReportOfficeReadError &&
            (error.code === 'session_revoked' || error.code === 'user_disabled' || error.code === 'user_unavailable')) {
          rejectTerminal?.();
          await sessions.rejectSession(lease, error.code);
        }
        throw error;
      }
    }
    check(initial);
    if (attempts >= 400) throw new WorkReportOfficeReadError('request_limit');
    const lease = await sessions.getOfficeSession();
    const before = attempts;
    try { return await read(lease); }
    catch (error) {
      if (!(error instanceof WorkReportOfficeReadError) || error.code !== 'unauthorized' || attempts === before || renewed) throw error;
      check(lease);
      if (attempts >= 400) throw new WorkReportOfficeReadError('request_limit');
      renewed = true;
      return read(await sessions.renewAfterUnauthorized(lease));
    }
  };
}
