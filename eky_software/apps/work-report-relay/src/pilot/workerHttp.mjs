import { ProbeError, RateLimitError } from "../probeContract.mjs";
import { checkRequestBudget, withinRequestBudget } from "../requestBudget.mjs";
import { recordOutcome } from "../probeEvents.mjs";
import { verifiedUid } from "../infrastructure/firebase/probeIdentity.mjs";

const rejectedProofCodes = new Set(["app-check/invalid-argument", "app-check/app-check-token-expired"]);

export function singleHeader(request, name) {
  const values = request.headersDistinct[name];
  return values?.length === 1 ? values[0] : undefined;
}

async function verifyApp(request, sdk, allowedApp) {
  const proof = singleHeader(request, "x-firebase-appcheck");
  if (!proof || proof.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(proof)) {
    throw new ProbeError("app_check_invalid");
  }
  let verified;
  try {
    verified = await sdk.verifyToken(proof);
  } catch (error) {
    if (rejectedProofCodes.has(error?.code)) throw new ProbeError("app_check_invalid");
    throw error;
  }
  if (verified.appId !== allowedApp) throw new ProbeError("app_check_invalid");
}

export async function verifiedWorker(request, services) {
  await verifyApp(request, services.appCheck, services.settings.appId);
  checkRequestBudget();
  return verifiedUid(services.auth, singleHeader(request, "authorization"));
}

export function pilotResponse(operation, run, emit) {
  return async (request, response) => {
    response.set("Cache-Control", "no-store");
    try {
      const body = await withinRequestBudget(() => run(request));
      recordOutcome(operation, undefined, emit);
      response.set("Content-Type", "application/json; charset=utf-8").status(200).end(body);
    } catch (failure) {
      const error = failure instanceof ProbeError ? failure : new ProbeError("service_unavailable");
      recordOutcome(operation, error, emit);
      if (error instanceof RateLimitError) response.set("Retry-After", String(error.retryAfterSeconds));
      response.status(error.status).json({ responseVersion: 1, error: { code: error.code, message: error.message } });
    }
  };
}
