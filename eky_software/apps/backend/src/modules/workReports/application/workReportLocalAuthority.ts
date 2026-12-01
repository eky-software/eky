import { createActorContext, type ActorContext } from '@eky/auth';

export type WorkReportLocalAuthorityRequest = {
  readonly actor?: ActorContext;
  readonly verifiedLocalSession: boolean;
};

export function createWorkReportLocalAuthority(isConfirmedWorkspace: (actor: ActorContext) => boolean) {
  return (request: WorkReportLocalAuthorityRequest, access: 'view' | 'manage'): ActorContext | undefined => {
    const actor = request.actor;
    if (!request.verifiedLocalSession || actor?.authenticationMode !== 'local' ||
      actor.actorId !== 'local-owner' || !isConfirmedWorkspace(actor)) return undefined;

    return createActorContext({
      ...actor,
      permissions: [...actor.permissions, access === 'view' ? 'viewWorkReports' : 'manageWorkReports'],
    });
  };
}

export type WorkReportLocalAuthority = ReturnType<typeof createWorkReportLocalAuthority>;

/** Private desktop-to-backend pressure signal; the current grant has not been read. */
export function isWorkReportGrantUnavailable(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'WORK_REPORT_GRANT_UNAVAILABLE';
}
