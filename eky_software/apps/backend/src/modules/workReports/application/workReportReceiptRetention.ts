const maximumRetiredReceipts = 10_000;
export const workReportReceiptRetentionMilliseconds = 7 * 24 * 60 * 60 * 1000;
// An admitted counter always leaves room for another complete receipt guard.
export const maximumWorkReportReceiptElapsedMs = Number.MAX_SAFE_INTEGER - workReportReceiptRetentionMilliseconds;

export interface WorkReportReceiptKey {
  readonly reportId: string;
  readonly mutationId: string;
  readonly actorId: string;
}

export interface WorkReportReceiptRetentionCursor {
  readonly guarded: boolean;
  readonly committedAt: string;
  readonly reportId: string;
  readonly mutationId: string;
}

export type WorkReportReceiptRetentionResult =
  | { status: 'pruned'; deleted: number; next?: WorkReportReceiptRetentionCursor }
  | { status: 'clockUncertain' | 'guardExhausted' | 'guardUnavailable' | 'unavailable'; deleted: 0 };

export type RunWorkReportReceiptRetentionBatch = (
  input: { isCurrent(): boolean; after?: WorkReportReceiptRetentionCursor },
) => WorkReportReceiptRetentionResult;

// Independent of user-requested close admission. Entries cannot be safely
// evicted while a request with an unread body can still reach this runtime.
export function createWorkReportRetiredReceipts(limit = maximumRetiredReceipts) {
  const retired = new Set<string>();
  let exhausted = false;
  return {
    isRetired: (key: string) => retired.has(key),
    reserve(keys: readonly string[]): boolean {
      if (exhausted) return false;
      const newKeys = new Set(keys.filter(key => !retired.has(key)));
      if (retired.size + newKeys.size > limit) {
        exhausted = true;
        return false;
      }
      for (const key of newKeys) retired.add(key);
      return true;
    },
  };
}
