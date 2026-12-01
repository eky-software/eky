import type { ActorContext } from '@eky/auth';

import { createWorkReportMutationAdmission, workReportMutationKey } from './workReportMutationAdmission.js';
import type { WorkReportLocalAuthority, WorkReportLocalAuthorityRequest } from './workReportLocalAuthority.js';
import {
  WorkReportSaveFailure,
  type WorkReportMutationStore,
  type WorkReportSaveRequest,
} from './workReportSave.js';

type ReportRequest = WorkReportLocalAuthorityRequest & { reportId: string };

export function createWorkReportMutationService(
  authorize: WorkReportLocalAuthority,
  store: WorkReportMutationStore,
  isRetired: (key: string) => boolean = () => false,
) {
  const admission = createWorkReportMutationAdmission();

  function requireActor(request: ReportRequest, access: 'view' | 'manage'): ActorContext {
    const actor = authorize(request, access);
    if (actor === undefined) throw new WorkReportSaveFailure('WR_FORBIDDEN');
    return actor;
  }

  function verify(request: ReportRequest, access: 'view' | 'manage'): ActorContext {
    const actor = requireActor(request, access);
    store.assertReport(actor, request.reportId, access);
    return actor;
  }

  function requireCurrent(request: WorkReportLocalAuthorityRequest, actor: ActorContext, access: 'view' | 'manage') {
    const current = authorize(request, access);
    if (current?.companyId !== actor.companyId || current.actorId !== actor.actorId) {
      throw new WorkReportSaveFailure('WR_FORBIDDEN');
    }
  }

  function operationKey(actor: ActorContext, reportId: string, mutationId: string): string {
    return workReportMutationKey(actor.companyId, actor.actorId, reportId, mutationId);
  }

  return {
    isReceiptResolutionProtected(key: string): boolean {
      return admission.isRunning(key) || admission.isClosed(key);
    },
    maySave(request: ReportRequest): void {
      verify(request, 'manage');
    },
    save(request: ReportRequest, input: WorkReportSaveRequest) {
      const actor = verify(request, 'manage');
      const key = operationKey(actor, request.reportId, input.mutationId);
      const finish = isRetired(key) ? undefined : admission.begin(key);
      const assertCurrent = () => requireCurrent(request, actor, 'manage');
      let outcome: 'settled' | 'unknown' = 'settled';
      try {
        // An already closed operation can only return an exact durable receipt.
        return store.save({
          actor,
          reportId: request.reportId,
          request: input,
          allowNewWrite: finish !== undefined,
          assertCurrent,
        });
      } catch (error) {
        if (!(error instanceof WorkReportSaveFailure) || error.code === 'WR_SAVE_OUTCOME_UNKNOWN') {
          outcome = 'unknown';
        }
        throw error;
      } finally {
        finish?.(outcome);
      }
    },
    readResult(request: ReportRequest, mutationId: string) {
      const actor = verify(request, 'view');
      const receipt = store.readReceipt(actor, request.reportId, mutationId);
      requireCurrent(request, actor, 'view');
      const ids = { reportId: request.reportId, mutationId };
      if (receipt !== undefined) return { ...ids, status: 'committed' as const, receipt };
      return {
        ...ids,
        status: admission.isRunning(operationKey(actor, request.reportId, mutationId)) ? 'running' as const : 'unknown' as const,
      };
    },
    async close(request: ReportRequest, mutationId: string) {
      const actor = requireActor(request, 'manage');
      const key = operationKey(actor, request.reportId, mutationId);
      // An uncertain write may have blocked reads from its connection. Only
      // the verified owner of that exact operation can see this outcome.
      if (admission.isUncertain(key)) throw new WorkReportSaveFailure('WR_SAVE_OUTCOME_UNKNOWN');
      store.assertReport(actor, request.reportId, 'manage');
      const completion = admission.close(key);
      if (completion === undefined) throw new WorkReportSaveFailure('WR_WRITE_UNAVAILABLE');
      if (await completion !== 'settled') throw new WorkReportSaveFailure('WR_SAVE_OUTCOME_UNKNOWN');
      requireCurrent(request, actor, 'manage');
      return { reportId: request.reportId, mutationId, closed: true as const };
    },
  };
}

export type WorkReportMutationService = ReturnType<typeof createWorkReportMutationService>;
