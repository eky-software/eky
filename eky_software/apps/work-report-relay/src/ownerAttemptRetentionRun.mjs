import { ownerRetentionBatchSize } from "./infrastructure/firebase/ownerRetentionBatch.mjs";
import { ProbeError } from "./probeContract.mjs";
import { withinRequestBudget } from "./requestBudget.mjs";

const retentionRunMaxBatches = 10;
const retentionRunBudgetMs = 15_000;

export async function runOwnerAttemptRetention({
  redactBatch, now = Date.now, maxBatches = retentionRunMaxBatches, budgetMs = retentionRunBudgetMs
}) {
  if (!Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > retentionRunMaxBatches ||
      !Number.isInteger(budgetMs) || budgetMs < 1 || budgetMs > retentionRunBudgetMs) {
    return { status: "failed", code: "invalid_limits" };
  }
  const controller = new AbortController();
  try {
    return await withinRequestBudget(async () => {
      // Reuse a single cutoff so "drained" describes a fixed set of eligible attempts.
      const startedAt = now();
      for (let batch = 0; batch < maxBatches; batch += 1) {
        const redacted = await redactBatch(startedAt, controller.signal);
        if (redacted < ownerRetentionBatchSize) return { status: "complete", code: "drained" };
      }
      return { status: "incomplete", code: "batch_limit" };
    }, budgetMs);
  } catch (error) {
    if (error instanceof ProbeError && error.code === "service_unavailable") {
      return { status: "incomplete", code: "time_budget" };
    }
    return { status: "failed", code: "store_unavailable" };
  } finally {
    controller.abort();
  }
}

export async function requireCompletedOwnerAttemptRetention(options) {
  const result = await runOwnerAttemptRetention(options);
  if (result.status !== "complete") {
    throw Object.assign(new Error("owner_attempt_retention_" + result.code), result);
  }
  return result;
}
