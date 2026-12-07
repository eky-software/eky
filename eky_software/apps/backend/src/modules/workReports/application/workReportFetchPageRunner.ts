import type { WorkReportFetchAuthority } from './workReportFetchAdmission.js';
import type { WorkReportFetchReason, WorkReportFetchRun } from './workReportFetchOperations.js';
import { createWorkReportPageProgress, type ReceiveWorkReportPageDependencies, type WorkReportReceptionFailure } from './receiveWorkReportPage.js';

type Round = Pick<ReceiveWorkReportPageDependencies, 'progress' | 'onConfirmed' | 'observeFailure'>;
interface OfficeOperation {
  close(): void;
  receivePage(cursor: string | null, signal: AbortSignal, round: Round, pageReceived: () => void): Promise<{
    status: 'acceptedPage'; nextCursor: string | null;
  } | { status: 'rejectedPage'; failure: { stage: string; reasonCode: WorkReportFetchReason } }>;
}
type Open = (run: WorkReportFetchRun, authority: WorkReportFetchAuthority, firstPageSignal: AbortSignal) =>
  Promise<OfficeOperation | Readonly<{ openFailure: WorkReportFetchReason }> | undefined>;

export function createWorkReportFetchPageRunner(open: Open) {
  return async (run: WorkReportFetchRun, authority: WorkReportFetchAuthority) => {
    let op: OfficeOperation | undefined;
    let cursor: string | null = null;
    let pages = 0;
    let observedSaveFailure = false;
    const round: Round = {
      progress: createWorkReportPageProgress(),
      onConfirmed(outcome) { run.addConfirmed(outcome === 'imported' ? 1 : 0, outcome === 'alreadyReceived' ? 1 : 0); },
      observeFailure(failure: WorkReportReceptionFailure) {
        if (failure.stage !== 'resolveWrite' && failure.stage !== 'persistReport') return;
        if (failure.reasonCode === 'WR_FETCH_LOCAL_SAVE_FAILED' && !run.isCurrent()) {
          if (!observedSaveFailure) run.completionFailed(failure.reasonCode);
        } else run.stop(failure.reasonCode);
        if (failure.reasonCode === 'WR_FETCH_LOCAL_SAVE_FAILED') observedSaveFailure = true;
        if (failure.stage === 'resolveWrite') run.writeUncertain();
      },
    };
    try {
      do {
        if (!run.isCurrent()) return;
        if (pages >= 400) { run.stop('WR_FETCH_REQUEST_LIMIT'); return; }
        const deadline = new AbortController();
        const end = performance.now() + 30_000;
        const expire = () => {
          run.stop('WR_FETCH_PAGE_TIMEOUT', op ? undefined : 'cloudSession');
          deadline.abort();
        };
        const timer = setTimeout(expire, 30_000);
        const signal = AbortSignal.any([run.signal, deadline.signal]);
        const received = () => { clearTimeout(timer); if (performance.now() >= end) expire(); };
        try {
          if (!op) {
            const opened = await open(run, authority, signal);
            if (opened && 'openFailure' in opened) {
              if (run.isCurrent()) run.stop(opened.openFailure, 'cloudSession');
              return;
            }
            op = opened;
          }
          if (!run.isCurrent()) return;
          if (!op) { run.stop('WR_FETCH_ACCESS_DENIED'); return; }
          pages++;
          const result = await op.receivePage(cursor, signal, round, received);
          if (result.status === 'rejectedPage') { run.stop(result.failure.reasonCode); return; }
          cursor = result.nextCursor;
        } finally { clearTimeout(timer); }
      } while (cursor !== null);
    } catch { run.stop('WR_FETCH_INTERNAL_ERROR'); }
    finally { op?.close(); }
  };
}
