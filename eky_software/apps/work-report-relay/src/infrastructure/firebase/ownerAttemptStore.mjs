import { createHash } from "node:crypto";
import { ownerAttemptLifetimeSeconds, readOwnerSettings, verifyOwnerConfirmation, verifyOwnerSession } from "../../ownerConfirmation.mjs";
import { attemptIdPattern, bindCloudPairIntent, pairIntentVersion } from "../../pairIntent.mjs";
import { ProbeError } from "../../probeContract.mjs";
import { readCompany, readMemberActions } from "./reportMembership.mjs";
import { checkRequestBudget, requestTransaction } from "../../requestBudget.mjs";

export const ownerAttemptCollection = "ownerConfirmationAttempts";
export const ownerIntentCollection = "ownerConfirmationIntents";

// A private server port. Its deployment owns the settings, auth, clock and database.
export function createOwnerAttemptStore({ db, auth, settings, now = Date.now }) {
  const owner = Object.freeze(readOwnerSettings(settings));
  const attempts = db.collection(ownerAttemptCollection);
  const intents = db.collection(ownerIntentCollection);

  function forRequest(request) {
    if (typeof request?.attemptId !== "string" || request.attemptId.length !== 36 ||
        !attemptIdPattern.test(request.attemptId) || request.intentVersion !== pairIntentVersion) {
      throw new ProbeError("forbidden");
    }
    const { intentContextDigest, intentDigest } = request;
    if (bindCloudPairIntent({ ...owner, intentContextDigest }) !== intentDigest) {
      throw new ProbeError("forbidden");
    }
    return {
      ref: attempts.doc(request.attemptId),
      intentRef: intents.doc(intentDigest),
      binding: { ...owner, intentVersion: pairIntentVersion, intentContextDigest, intentDigest }
    };
  }

  function requireOfficeMember(tx) {
    return readMemberActions(db, tx, owner.ownerUid, [readCompany], owner.cloudCompanyId);
  }

  async function start(request, authorization) {
    const { ref, intentRef, binding } = forRequest(request);
    const claims = await verifyOwnerSession(auth, authorization, owner);
    try {
      await requestTransaction(db, async tx => {
        await requireOfficeMember(tx);
        const startSecond = Math.floor(now() / 1000);
        if (!Number.isSafeInteger(startSecond) || startSecond < 0) throw new ProbeError("service_unavailable");
        if (!Number.isSafeInteger(claims.auth_time) || claims.auth_time < 0 ||
            claims.auth_time > startSecond) throw new ProbeError("forbidden");
        tx.create(ref, { startSecond, bindingDigest: attemptBindingDigest(ref.id, { ...binding, startSecond }) });
        tx.create(intentRef, {});
      });
    } catch (error) {
      if (error instanceof ProbeError) throw error;
      throw new ProbeError(error.code === 6 ? "forbidden" : "service_unavailable");
    }
  }

  async function readAttempt({ ref, intentRef, binding }) {
    checkRequestBudget();
    const [snapshot] = await db.getAll(ref);
    const record = snapshot.data();
    const expected = { ...binding, startSecond: record?.startSecond };
    if (!pendingMatches(record, ref.id, expected)) throw new ProbeError("forbidden");
    return {
      ...binding, startSecond: record.startSecond,
      isCurrent: () => pendingMatches(record, ref.id, expected),
      consume: expected => requestTransaction(db, async tx => {
        await requireOfficeMember(tx);
        const [current, intent] = await tx.getAll(ref, intentRef);
        const pending = current.data();
        const reservation = intent.data();
        const second = Math.floor(now() / 1000);
        if (!pendingMatches(pending, ref.id, expected) ||
            !matchesIntentReservation(reservation, ref.id, pending) ||
            !Number.isSafeInteger(second) ||
            second < expected.startSecond || second >= expected.startSecond + ownerAttemptLifetimeSeconds) {
          return false;
        }
        // Full replacement leaves the UUID reserved and discards all attempt fields.
        tx.set(ref, {});
        if (pending.state === "pending") tx.set(intentRef, {});
        return true;
      })
    };
  }

  async function confirm(request, authorization) {
    const target = forRequest(request);
    try {
      return await verifyOwnerConfirmation({ auth, authorization, settings: owner, readAttempt: () => readAttempt(target), now });
    } catch (error) {
      if (error instanceof ProbeError) throw error;
      throw new ProbeError("service_unavailable");
    }
  }

  return Object.freeze({ start, confirm });
}

function attemptBindingDigest(attemptId, expected) {
  const { ownerUid, environmentId, projectId, cloudCompanyId, intentVersion,
    intentContextDigest, intentDigest, startSecond } = expected;
  return createHash("sha256").update(JSON.stringify([
    "ownerConfirmationAttempt/binding/v1", attemptId, ownerUid, environmentId, projectId,
    cloudCompanyId, intentVersion, intentContextDigest, intentDigest, startSecond
  ])).digest("hex");
}

function pendingMatches(record, attemptId, expected) {
  const { startSecond } = expected;
  if (!Number.isSafeInteger(startSecond) || startSecond < 0 ||
      !Number.isSafeInteger(startSecond + ownerAttemptLifetimeSeconds) ||
      record?.startSecond !== startSecond) return false;
  if (Object.keys(record).length === 2) {
    return record.bindingDigest === attemptBindingDigest(attemptId, expected);
  }
  // In-flight legacy records retain the same owner check and are scrubbed when spent.
  return record.state === "pending" && Object.keys(record).length === Object.keys(expected).length + 1 &&
    Object.entries(expected).every(([key, value]) => record[key] === value);
}

function matchesIntentReservation(reservation, attemptId, pending) {
  if (reservation === undefined) return false;
  if (pending.state === "pending") {
    return Object.keys(reservation).length === 1 && reservation.attemptId === attemptId;
  }
  return Object.keys(reservation).length === 0;
}
