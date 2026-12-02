import { createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { ProbeError, RateLimitError } from "../../probeContract.mjs";

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;
const retentionMs = 2 * dayMs;

const rateWindows = {
  read: [
    { name: "minute", durationMs: minuteMs, uidLimit: 60, companyLimit: 120 },
    { name: "hour", durationMs: hourMs, uidLimit: 600, companyLimit: 1200 }
  ],
  submit: [
    { name: "minute", durationMs: minuteMs, uidLimit: 10, companyLimit: 20 },
    { name: "hour", durationMs: hourMs, uidLimit: 60, companyLimit: 120 }
  ],
  create: [
    { name: "day", durationMs: dayMs, uidLimit: 20, companyLimit: 40 }
  ]
};

function storedCount(snapshot, counter) {
  if (!snapshot.exists) return 0;
  const data = snapshot.data() ?? {};
  const { count, windowEndMs, expiresAt } = data;
  if (Object.keys(data).length !== 3 || !Number.isInteger(count) || count < 1 || count > counter.limit ||
      windowEndMs !== counter.windowEndMs || !(expiresAt instanceof Timestamp) ||
      !expiresAt.isEqual(counter.expiresAt)) {
    throw new ProbeError("service_unavailable");
  }
  return count;
}

export async function reserveRateBudget(tx, companyRef, uid, group, nowMs = Date.now()) {
  if (!Object.hasOwn(rateWindows, group) || typeof uid !== "string" || !uid.isWellFormed()) {
    throw new ProbeError("service_unavailable");
  }
  const collection = companyRef.collection("workReportRateLimits");
  const uidHash = createHash("sha256").update(uid, "utf8").digest("hex");
  const counters = rateWindows[group].flatMap(({ name, durationMs, uidLimit, companyLimit }) => {
    const windowStartMs = Math.floor(nowMs / durationMs) * durationMs;
    const windowEndMs = windowStartMs + durationMs;
    const expiresAt = Timestamp.fromMillis(windowEndMs + retentionMs);
    const prefix = `${group}_${name}_${windowStartMs}`;
    return [
      { ref: collection.doc(`${prefix}_uid_${uidHash}`), limit: uidLimit, windowEndMs, expiresAt },
      { ref: collection.doc(`${prefix}_company`), limit: companyLimit, windowEndMs, expiresAt }
    ];
  });

  const snapshots = await tx.getAll(...counters.map(({ ref }) => ref));
  const counts = counters.map((counter, index) => storedCount(snapshots[index], counter));
  let retryAfterSeconds = 0;
  for (const [index, { limit, windowEndMs }] of counters.entries()) {
    if (counts[index] === limit) {
      retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((windowEndMs - nowMs) / 1000));
    }
  }
  if (retryAfterSeconds > 0) throw new RateLimitError(retryAfterSeconds);

  // Validate every counter and check every limit before staging any writes.
  for (const [index, { ref, windowEndMs, expiresAt }] of counters.entries()) {
    tx.set(ref, { count: counts[index] + 1, windowEndMs, expiresAt });
  }
}
