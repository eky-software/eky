import { randomUUID } from 'node:crypto';

import { readProfileInspectionFailureCause } from '../../runtime/profileInspectionFailure.js';
import {
  noOpProfileRecoveryOperationalObserver,
  observeProfileRecoverySafely,
  type ProfileRecoveryOperationalObserver,
} from '../profileRecoveryOperationalObserver.js';
import type { RecoveryPointCleanShutdownMarker } from './recoveryPointCleanShutdownMarker.js';
import {
  isRecoveryPointCleanupUnverified,
  type RecoveryPointService,
} from './recoveryPointService.js';
import type { WorkspaceMaintenanceLease } from '../../workspaces/maintenance/workspaceMaintenanceLease.js';
import {
  emitRecoveryPointStartupObservation,
  type RecoveryPointStartupObserver,
} from './recoveryPointStartupObservation.js';

const defaultCheckIntervalMilliseconds = 60 * 60 * 1_000;

export class RecoveryPointScheduler {
  private currentCheck: Promise<void> | undefined;
  private startup: Promise<'clean' | 'unclean'> | undefined;
  private stopping = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly dependencies: {
      checkIntervalMilliseconds?: number;
      cleanShutdownMarker: Pick<
        RecoveryPointCleanShutdownMarker,
        'consume' | 'markClean'
      >;
      maintenanceLease: WorkspaceMaintenanceLease;
      correlationIdFactory?(): string;
      now?(): Date;
      observer?: ProfileRecoveryOperationalObserver;
      recoveryPointService: Pick<
        RecoveryPointService,
        'checkAutomatic'
      >;
    },
  ) {}

  async start(observer?: RecoveryPointStartupObserver): Promise<'clean' | 'unclean'> {
    if (this.startup !== undefined) {
      throw new Error('RECOVERY_POINT_SCHEDULER_ALREADY_STARTED');
    }
    if (this.stopping) throw new Error('RECOVERY_POINT_SCHEDULER_STOPPED');

    // Publish the startup task before any marker or observation callback can reenter stop.
    this.startup = Promise.resolve().then(() => this.startChecks(observer));
    return this.startup;
  }

  private async startChecks(observer: RecoveryPointStartupObserver | undefined): Promise<'clean' | 'unclean'> {
    if (this.stopping) throw new Error('RECOVERY_POINT_SCHEDULER_STOPPED');
    emitRecoveryPointStartupObservation(observer, 'schedulerMarkerConsume', 'entered');
    const previousShutdownState =
      await this.dependencies.cleanShutdownMarker.consume();
    emitRecoveryPointStartupObservation(observer, 'schedulerMarkerConsume', 'returned');
    await this.runCheck(observer);
    if (!this.stopping) {
      this.timer = setInterval(() => {
        void this.runCheck();
      }, this.readCheckInterval());
      this.timer.unref?.();
    }
    return previousShutdownState;
  }

  async stopChecks(): Promise<void> {
    this.stopping = true;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    // The start caller owns any startup error. Stop joins its remaining work.
    await this.startup?.catch(() => undefined);
    await this.currentCheck;
  }

  async markCleanShutdown(): Promise<void> {
    await this.stopChecks();
    await this.dependencies.cleanShutdownMarker.markClean(
      (this.dependencies.now?.() ?? new Date()).toISOString(),
    );
  }

  private runCheck(observer?: RecoveryPointStartupObserver): Promise<void> {
    if (this.currentCheck !== undefined) {
      return this.currentCheck;
    }
    if (this.stopping) return Promise.resolve();
    const correlationId =
      this.dependencies.correlationIdFactory?.() ?? randomUUID();
    const startedAt = Date.now();
    emitRecoveryPointStartupObservation(observer, 'schedulerMainLeaseAcquire', 'entered');
    const check = this.dependencies.maintenanceLease
      .acquire('backup')
      .then(async (lease) => {
        try {
          emitRecoveryPointStartupObservation(observer, 'schedulerMainLeaseAcquire', 'returned');
          if (this.stopping) return;
          return await this.dependencies.recoveryPointService.checkAutomatic(
            correlationId,
            observer,
          );
        } finally {
          await lease.release();
        }
      })
      .then(() => undefined)
      .catch((error: unknown) => {
        observeProfileRecoverySafely(
          this.dependencies.observer ??
            noOpProfileRecoveryOperationalObserver,
          {
            correlationId,
            durationMs: Date.now() - startedAt,
            errorCode: readProfileInspectionFailureCause(error) ??
              readSafeErrorCode(error),
            eventName: 'recoveryPoint.failed',
            retryable: !isRecoveryPointCleanupUnverified(error),
            sideEffectState: 'unknown',
            stage: 'automaticCheck',
          },
        );
      })
      .finally(() => {
        if (this.currentCheck === check) {
          this.currentCheck = undefined;
        }
      });
    this.currentCheck = check;
    return check;
  }

  private readCheckInterval(): number {
    const value =
      this.dependencies.checkIntervalMilliseconds ??
      defaultCheckIntervalMilliseconds;
    if (!Number.isSafeInteger(value) || value < 1_000) {
      throw new Error('RECOVERY_POINT_SCHEDULER_INVALID');
    }
    return value;
  }
}

function readSafeErrorCode(error: unknown): string {
  if (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z][A-Z0-9_]{2,100}$/.test(error.code)
  ) {
    return error.code;
  }
  if (
    error instanceof Error &&
    /^[A-Z][A-Z0-9_]{2,100}$/.test(error.message)
  ) {
    return error.message;
  }
  return 'RECOVERY_POINT_AUTOMATIC_CHECK_FAILED';
}

export const recoveryPointCheckIntervalMilliseconds =
  defaultCheckIntervalMilliseconds;
