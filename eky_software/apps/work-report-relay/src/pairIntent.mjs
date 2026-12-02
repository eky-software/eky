import { createHash } from "node:crypto";
import { ProbeError, companyIdPattern } from "./probeContract.mjs";

export const pairIntentVersion = 2;
export const attemptIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const environmentIdPattern = /^[A-Za-z0-9_-]{1,64}$/u;
const projectIdPattern = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u;
export const digestPattern = /^[a-f0-9]{64}$/u;

// Local main snapshots the same values it presents before requesting confirmation.
// The nonce is unique per attempt and both generation values change on replacement.
export function pairIntentContextDigest(intent) {
  const identifiers = [
    intent.attemptId, intent.cloudCompanyName,
    intent.workspaceId, intent.lineage, intent.localCompanyId, intent.localCompanyName,
    intent.runtimeGeneration, intent.bindingGeneration, intent.officeActor
  ];
  if (!identifiers.every(value => typeof value === "string" && value.trim().length > 0) ||
      typeof intent.grantFetch !== "boolean") throw new ProbeError("forbidden");
  return createHash("sha256").update(JSON.stringify([
    "confirmWorkspacePair/context/v2", ...identifiers, intent.grantFetch
  ])).digest("hex");
}

// The verifier supplies the cloud source from its trusted configuration.
export function bindCloudPairIntent({ environmentId, projectId, cloudCompanyId, intentContextDigest }) {
  if (typeof environmentId !== "string" || !environmentIdPattern.test(environmentId) ||
      typeof projectId !== "string" || !projectIdPattern.test(projectId) ||
      typeof cloudCompanyId !== "string" || !companyIdPattern.test(cloudCompanyId) ||
      typeof intentContextDigest !== "string" || !digestPattern.test(intentContextDigest)) {
    throw new ProbeError("forbidden");
  }
  return createHash("sha256").update(JSON.stringify([
    "confirmWorkspacePair/v2", environmentId, projectId, cloudCompanyId, intentContextDigest
  ])).digest("hex");
}

export function pairIntentDigest(intent) {
  return bindCloudPairIntent({ ...intent, intentContextDigest: pairIntentContextDigest(intent) });
}

// Called by main on its private response, immediately before applying local settings.
// The storage operation must compare the same generation atomically.
export function matchesCurrentIntent(result, current) {
  return result?.action === "confirmWorkspacePair" && result.intentVersion === pairIntentVersion &&
    result.intentDigest === pairIntentDigest(current);
}
