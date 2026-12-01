import type { ActorContext } from '@eky/auth';
import { workReportFetchReportLimit } from './workReportFetchOperations.js';

import {
  isWorkReportSource,
  maxWorkReportPageBytes,
  validateReceivedWorkReport,
  validateWorkReportPage,
  type ReceivedWorkReport,
  type WorkReportSource,
} from '../domain/workReportSource.js';
import { WorkReportInputError } from '../domain/workReportV1.js';

const allowedFailureDetails = [
  { stage: 'admission', reasonCode: 'WR_FETCH_ACCESS_DENIED' },
  { stage: 'admission', reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
  { stage: 'fetchPage', reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
  { stage: 'fetchPage', reasonCode: 'WR_FETCH_INTERNAL_ERROR' },
  { stage: 'validatePage', reasonCode: 'WR_FETCH_REPORT_LIMIT' },
  { stage: 'validatePage', reasonCode: 'WR_FETCH_SOURCE_MISMATCH' },
  { stage: 'validatePage', reasonCode: 'WR_FETCH_RESPONSE_INVALID' },
  { stage: 'validatePage', reasonCode: 'WR_FETCH_VERSION_UNSUPPORTED' },
  { stage: 'validatePage', reasonCode: 'WR_FETCH_REPORT_INVALID' },
  { stage: 'compareOriginal', reasonCode: 'WR_FETCH_ORIGINAL_CONFLICT' },
  { stage: 'compareOriginal', reasonCode: 'WR_FETCH_INTERNAL_ERROR', errorCode: 'WR_FETCH_LOCAL_ORIGINAL_INVALID' },
  { stage: 'persistReport', reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
  { stage: 'persistReport', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_LOCAL_WRITE_FAILED' },
  { stage: 'persistReport', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_AUDIT_WRITE_FAILED' },
  { stage: 'resolveWrite', reasonCode: 'WR_FETCH_LOCAL_SAVE_FAILED', errorCode: 'WR_FETCH_WRITE_OUTCOME_UNKNOWN' },
] as const;

export type WorkReportReceptionFailure = (typeof allowedFailureDetails)[number];

function projectFailure(detail: WorkReportReceptionFailure | undefined): WorkReportReceptionFailure {
  const { stage, reasonCode, errorCode } = (detail ?? {}) as { stage?: string; reasonCode?: string; errorCode?: string };
  const allowed = allowedFailureDetails.find(candidate =>
    candidate.stage === stage && candidate.reasonCode === reasonCode &&
    ('errorCode' in candidate ? candidate.errorCode : undefined) === errorCode,
  );
  return allowed === undefined ? { stage: 'fetchPage', reasonCode: 'WR_FETCH_INTERNAL_ERROR' } : { ...allowed };
}

export class WorkReportReceptionError extends Error {
  constructor(readonly detail: WorkReportReceptionFailure, readonly firstFailure?: WorkReportReceptionFailure) {
    super(detail.reasonCode);
  }
}

export interface WorkReportReceptionGrant {
  readonly companyId: string;
  readonly source: WorkReportSource;
  readonly writeScope: symbol;
  isCurrent(): boolean;
  acquireWritePermit?(): Promise<(() => void) | undefined>;
}

export interface WorkReportOriginals {
  readonly writeScope: symbol;
  receive(input: {
    actor: Pick<ActorContext, 'actorId' | 'companyId'>;
    source: WorkReportSource;
    item: ReceivedWorkReport;
    writeScope: symbol;
    assertCurrent(): void;
  }): 'imported' | 'alreadyReceived';
}

export function createWorkReportPageProgress() {
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let previous: string | undefined;
  return {
    checkPage(next: string | null) {
      if (next === null) return;
      if (cursors.has(next)) throw new WorkReportReceptionError({ stage: 'validatePage', reasonCode: 'WR_FETCH_RESPONSE_INVALID' });
      cursors.add(next);
    },
    beforeItem() {
      if (ids.size >= workReportFetchReportLimit) throw new WorkReportReceptionError({ stage: 'validatePage', reasonCode: 'WR_FETCH_REPORT_LIMIT' });
    },
    checkOrder(item: ReceivedWorkReport) {
      const order = item.cloudReceivedAt + item.report.reportId;
      if (ids.has(item.report.reportId) || (previous !== undefined && order <= previous)) {
        throw new WorkReportReceptionError({ stage: 'validatePage', reasonCode: 'WR_FETCH_RESPONSE_INVALID' });
      }
      ids.add(item.report.reportId);
      previous = order;
    },
  };
}

export interface ReceiveWorkReportPageDependencies {
  progress?: ReturnType<typeof createWorkReportPageProgress>;
  onConfirmed?(outcome: 'imported' | 'alreadyReceived'): void;
  // Only the runtime owner can supply the bound, revocable grant.
  authorizeReception(actor: ActorContext): WorkReportReceptionGrant | null;
  readPage(): Promise<Uint8Array>;
  parseJson(bytes: Uint8Array, maximumBytes: number): unknown;
  originals: WorkReportOriginals;
  observeFailure?(failure: WorkReportReceptionFailure): void;
}

interface Counts {
  imported: number;
  alreadyReceived: number;
}

export async function receiveWorkReportPage(
  actor: ActorContext,
  dependencies: ReceiveWorkReportPageDependencies,
): Promise<(
  { status: 'acceptedPage'; nextCursor: string | null } |
  { status: 'rejectedPage'; failure: WorkReportReceptionFailure }
) & Counts> {
  const counts: Counts = { imported: 0, alreadyReceived: 0 };
  try {
    const grant = actor.authenticationMode === 'local' ? dependencies.authorizeReception(actor) : null;
    if (grant === null) throw new WorkReportReceptionError({ stage: 'admission', reasonCode: 'WR_FETCH_ACCESS_DENIED' });
    const { originals } = dependencies;
    const { writeScope } = grant;
    if (grant.companyId !== actor.companyId || writeScope !== originals.writeScope ||
      !grant.isCurrent() || !isWorkReportSource(grant.source)) {
      throw new WorkReportReceptionError({ stage: 'admission', reasonCode: 'WR_FETCH_CONTEXT_ENDED' });
    }
    const inputActor = { companyId: actor.companyId, actorId: actor.actorId };
    const source = { ...grant.source };
    let bytes: Uint8Array;
    try {
      bytes = await dependencies.readPage();
    } catch {
      throw new WorkReportReceptionError({ stage: 'fetchPage', reasonCode: 'WR_FETCH_INTERNAL_ERROR' });
    }
    if (!grant.isCurrent()) throw new WorkReportReceptionError({ stage: 'fetchPage', reasonCode: 'WR_FETCH_CONTEXT_ENDED' });

    let page: ReturnType<typeof validateWorkReportPage>;
    try {
      page = validateWorkReportPage(dependencies.parseJson(bytes, maxWorkReportPageBytes));
    } catch (error) {
      throw new WorkReportReceptionError({
        stage: 'validatePage',
        reasonCode: error instanceof Error && error.message === 'unsupportedPageVersion'
          ? 'WR_FETCH_VERSION_UNSUPPORTED' : 'WR_FETCH_RESPONSE_INVALID',
      });
    }
    if (page.source.environmentId !== source.environmentId || page.source.cloudCompanyId !== source.cloudCompanyId) {
      throw new WorkReportReceptionError({ stage: 'validatePage', reasonCode: 'WR_FETCH_SOURCE_MISMATCH' });
    }

    const progress = dependencies.progress ?? createWorkReportPageProgress();
    progress.checkPage(page.nextCursor);
    for (const value of page.items) {
      progress.beforeItem();
      let item: ReceivedWorkReport;
      try {
        item = validateReceivedWorkReport(value);
      } catch (error) {
        throw new WorkReportReceptionError({
          stage: 'validatePage',
          reasonCode: error instanceof WorkReportInputError && error.code === 'unsupportedReportVersion'
            ? 'WR_FETCH_VERSION_UNSUPPORTED' : 'WR_FETCH_REPORT_INVALID',
        });
      }
      progress.checkOrder(item);
      const assertCurrent = () => {
        if (!grant.isCurrent()) throw new WorkReportReceptionError({ stage: 'persistReport', reasonCode: 'WR_FETCH_CONTEXT_ENDED' });
      };
      const releaseWrite = grant.acquireWritePermit === undefined ? undefined : await grant.acquireWritePermit();
      if (grant.acquireWritePermit !== undefined && releaseWrite === undefined) {
        throw new WorkReportReceptionError({ stage: 'persistReport', reasonCode: 'WR_FETCH_CONTEXT_ENDED' });
      }
      let writeOutcomeKnown = true;
      try {
        assertCurrent();
        const result = originals.receive({ actor: inputActor, source, item, writeScope, assertCurrent });
        counts[result] += 1;
        dependencies.onConfirmed?.(result);
      } catch (error) {
        writeOutcomeKnown = !(error instanceof WorkReportReceptionError && error.detail.stage === 'resolveWrite');
        throw error;
      } finally {
        if (writeOutcomeKnown) releaseWrite?.();
      }
    }
    return { status: 'acceptedPage', ...counts, nextCursor: page.nextCursor };
  } catch (error) {
    const receptionError = error instanceof WorkReportReceptionError ? error : undefined;
    const failure = projectFailure(receptionError?.detail);
    const report = (observed: WorkReportReceptionFailure) => {
      try { dependencies.observeFailure?.(observed); } catch { /* Do not replace the first failure. */ }
    };
    if (receptionError?.firstFailure !== undefined) report(projectFailure(receptionError.firstFailure));
    report({ ...failure });
    return { status: 'rejectedPage', ...counts, failure };
  }
}
