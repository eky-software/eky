import { ownerRetentionBatchSize } from "./ownerRetentionBatch.mjs";
import { ownerAttemptCollection, ownerIntentCollection } from "./ownerAttemptStore.mjs";

// Call only after both confirmation routes have been disabled and all writes have drained.
// The caller repeats bounded batches until both collections are empty.
export async function deleteClosedPilotOwnerReservations(db) {
  const attempts = db.collection(ownerAttemptCollection).limit(ownerRetentionBatchSize);
  const intents = db.collection(ownerIntentCollection).limit(ownerRetentionBatchSize);
  return db.runTransaction(async tx => {
    const attemptRows = await tx.get(attempts);
    const intentRows = await tx.get(intents);
    for (const row of attemptRows.docs) tx.delete(row.ref);
    for (const row of intentRows.docs) tx.delete(row.ref);
    return { attempts: attemptRows.size, intents: intentRows.size };
  });
}
