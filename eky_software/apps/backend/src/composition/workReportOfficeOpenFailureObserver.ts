import type { ObserveOfficeOpenFailure } from '../modules/workReports/application/workReportFetchOperations.js';
import { createBackendOperationalEvent } from '../observability/createOperationalEvent.js';
import {
  workReportFetchOpenFailedReasons, workReportFetchOpenInterruptedReasons, type OperationalRuntimeIdentity,
} from '../observability/operationalEvent.js';
import type { OperationalLogger } from '../observability/operationalLogger.js';

export function observeWorkReportOfficeOpenFailure(
  logger: OperationalLogger, identity: OperationalRuntimeIdentity,
): ObserveOfficeOpenFailure {
  return (reason, correlationId, durationMs) => {
    const common = { correlationId, durationMs, stage: 'cloudSession', sideEffectState: 'none' } as const;
    const interruption = workReportFetchOpenInterruptedReasons.find(code => code === reason);
    if (interruption) {
      logger.write(createBackendOperationalEvent({ ...common, eventName: 'workReportFetch.interrupted',
        primaryReasonCode: interruption, errorCode: interruption }, identity));
      return;
    }
    const failure = workReportFetchOpenFailedReasons.find(code => code === reason);
    if (failure) {
      logger.write(createBackendOperationalEvent({ ...common, eventName: 'workReportFetch.failed',
        primaryReasonCode: failure, errorCode: failure, completionErrorCode: null }, identity));
    }
  };
}
