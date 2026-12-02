import type { ActorContext } from '@eky/auth';

import { workReportIdPattern, type WorkReportV1 } from '../domain/workReportV1.js';

export interface OriginalWorkReportView {
  report: WorkReportV1;
  received: { cloudReceivedAt: string; localImportedAt: string };
}

interface WorkReportViewGrant {
  readonly companyId: string;
  readonly writeScope: symbol;
  isCurrent(): boolean;
}

export interface WorkReportOriginalReader {
  readonly writeScope: symbol;
  readOriginal(actor: Pick<ActorContext, 'companyId' | 'actorId'>, reportId: string): OriginalWorkReportView | undefined;
}

export type WorkReportOriginalReadResult =
  | { status: 'read'; originalWorkReport: OriginalWorkReportView }
  | { status: 'denied' | 'invalidRequest' | 'notFound' | 'readFailed' };

export function readWorkReportOriginal(
  actor: ActorContext,
  reportId: string,
  reader: WorkReportOriginalReader,
  authorizeView: (actor: ActorContext) => WorkReportViewGrant | null,
): WorkReportOriginalReadResult {
  try {
    if (actor.authenticationMode !== 'local') return { status: 'denied' };
    const grant = authorizeView(actor);
    if (grant === null || grant.companyId !== actor.companyId ||
      grant.writeScope !== reader.writeScope || !grant.isCurrent()) return { status: 'denied' };
    if (!workReportIdPattern.test(reportId)) return { status: 'invalidRequest' };
    const original = reader.readOriginal(actor, reportId);
    if (!grant.isCurrent()) return { status: 'denied' };
    return original === undefined ? { status: 'notFound' } : { status: 'read', originalWorkReport: original };
  } catch {
    return { status: 'readFailed' };
  }
}
