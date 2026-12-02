import type { ActorContext } from '@eky/auth';

import { listWorkReports, type WorkReportListReader } from './listWorkReports.js';
import { readWorkReportOriginal, type WorkReportOriginalReader } from './readWorkReportOriginal.js';
import { parseWorkReportListQuery } from '../domain/workReportListQuery.js';
import { workReportIdPattern } from '../domain/workReportV1.js';
import type { WorkReportLocalAuthority } from './workReportLocalAuthority.js';

export type WorkReportReadOperation =
  | { readonly kind: 'list'; readonly relativeUrl: string }
  | { readonly kind: 'detail' | 'original'; readonly reportId: string; readonly hasQuery: boolean };

export type WorkReportReadRequest = WorkReportReadOperation & {
  readonly actor?: ActorContext;
  readonly verifiedLocalSession: boolean;
  readonly bodyless: boolean;
};

export type WorkReportReadResult =
  | { status: 'read'; body: object }
  | { status: 'invalidRequest' | 'notFound' | 'denied' | 'readFailed' };

export interface WorkReportReadService {
  read(request: WorkReportReadRequest): WorkReportReadResult;
}

export function createWorkReportReadService(dependencies: {
  authorize: WorkReportLocalAuthority;
  list: WorkReportListReader;
  readDetail(actor: ActorContext, reportId: string): object | undefined;
  originals: WorkReportOriginalReader;
}): WorkReportReadService {
  const { authorize } = dependencies;

  return {
    read(request) {
      try {
        const actor = authorize(request, 'view');
        if (!actor?.permissions.includes('viewWorkReports')) return { status: 'denied' };
        if (!request.bodyless) return { status: 'invalidRequest' };
        if (request.kind === 'list') {
          const query = parseWorkReportListQuery(request.relativeUrl);
          return query === undefined ? { status: 'invalidRequest' } :
            { status: 'read', body: { workReportPage: listWorkReports(actor, query, dependencies.list) } };
        }
        if (request.hasQuery || !workReportIdPattern.test(request.reportId)) return { status: 'invalidRequest' };
        if (request.kind === 'detail') {
          const workReport = dependencies.readDetail(actor, request.reportId);
          if (workReport === undefined) return { status: 'notFound' };
          const manager = authorize(request, 'manage');
          const canManageWorkReports = manager?.actorId === actor.actorId && manager.companyId === actor.companyId &&
            manager.permissions.includes('manageWorkReports');
          return { status: 'read', body: { workReport: { ...workReport, canManageWorkReports } } };
        }

        const original = readWorkReportOriginal(actor, request.reportId, dependencies.originals, () => ({
          companyId: actor.companyId,
          writeScope: dependencies.originals.writeScope,
          // Authorization and the SQLite read share a single synchronous request.
          isCurrent: () => true,
        }));
        return original.status === 'read' ?
          { status: 'read', body: { originalWorkReport: original.originalWorkReport } } : original;
      } catch {
        return { status: 'readFailed' };
      }
    },
  };
}
