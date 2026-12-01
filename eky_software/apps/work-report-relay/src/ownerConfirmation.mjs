import { ProbeError, companyIdPattern } from "./probeContract.mjs";
import { verifiedGoogleClaims } from "./infrastructure/firebase/probeIdentity.mjs";
import { bindCloudPairIntent, environmentIdPattern, pairIntentVersion } from "./pairIntent.mjs";

export const ownerAttemptLifetimeSeconds = 300;

export function readOwnerSettings(settings) {
  const { ownerUid, environmentId, projectId, cloudCompanyId } = settings ?? {};
  if (typeof ownerUid !== "string" || !ownerUid.trim() || ownerUid.length > 128 ||
      typeof environmentId !== "string" || !environmentIdPattern.test(environmentId) ||
      typeof projectId !== "string" || !projectId.trim() ||
      typeof cloudCompanyId !== "string" || !companyIdPattern.test(cloudCompanyId)) {
    throw new ProbeError("service_unavailable");
  }
  return { ownerUid, environmentId, projectId, cloudCompanyId };
}

export async function verifyOwnerSession(auth, authorization, { ownerUid, projectId }) {
  const claims = await verifiedGoogleClaims(auth, authorization);
  if (claims.uid !== ownerUid || claims.sub !== ownerUid || claims.aud !== projectId ||
      claims.iss !== "https://securetoken.google.com/" + projectId) {
    throw new ProbeError("forbidden");
  }
  return claims;
}

function captureAttempt({ ownerUid, environmentId, projectId, cloudCompanyId }, attempt) {
  const { startSecond, intentDigest, intentContextDigest } = attempt;
  const expected = Object.freeze({
    environmentId, projectId, cloudCompanyId, ownerUid, startSecond,
    intentVersion: pairIntentVersion, intentContextDigest, intentDigest
  });
  const matchesAttempt = () => attempt.environmentId === environmentId && attempt.projectId === projectId &&
    attempt.cloudCompanyId === cloudCompanyId && attempt.intentVersion === pairIntentVersion &&
    attempt.startSecond === startSecond && attempt.intentContextDigest === intentContextDigest &&
    attempt.intentDigest === intentDigest;
  if (!Number.isSafeInteger(startSecond) || !matchesAttempt() ||
      bindCloudPairIntent(expected) !== intentDigest) throw new ProbeError("forbidden");
  return { attempt, expected, matchesAttempt };
}

// A stored attempt is loaded only after the SDK has authenticated the configured owner.
// A previously supplied server-side attempt retains its pre-auth intent check.
export async function verifyOwnerConfirmation({auth, authorization, settings, attempt, readAttempt, now}) {
  const owner = readOwnerSettings(settings);
  const supplied = attempt === undefined ? undefined : captureAttempt(owner, attempt);
  const verified = await verifyOwnerSession(auth, authorization, owner);
  const snapshot = supplied ?? captureAttempt(owner, await readAttempt());
  const { expected, matchesAttempt } = snapshot;
  const { startSecond, intentDigest } = expected;
  const time = Math.floor(now() / 1000);
  const signedIn = verified.auth_time;
  // Use whole seconds conservatively: a session from the start second is ambiguous.
  if (!snapshot.attempt.isCurrent() || !matchesAttempt() ||
      !Number.isSafeInteger(time) ||
      !Number.isSafeInteger(signedIn) || signedIn <= startSecond || signedIn > time ||
      time >= startSecond + ownerAttemptLifetimeSeconds) {
    throw new ProbeError("forbidden");
  }
  // The store must compare these values, check expiry and consume the attempt in one transaction.
  const consumed = await snapshot.attempt.consume(expected);
  const finishedAt = Math.floor(now() / 1000);
  if (consumed !== true || !Number.isSafeInteger(finishedAt) || finishedAt < time ||
      finishedAt >= startSecond + ownerAttemptLifetimeSeconds || !matchesAttempt()) {
    throw new ProbeError("forbidden");
  }
  return Object.freeze({ intentDigest, intentVersion: pairIntentVersion, action: "confirmWorkspacePair" });
}
