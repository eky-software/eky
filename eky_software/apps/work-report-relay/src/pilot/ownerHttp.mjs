import { attemptIdPattern, digestPattern, pairIntentVersion } from "../pairIntent.mjs";
import { maxAccessResponseBytes, ProbeError } from "../probeContract.mjs";
import { parseReportJson } from "../validation/reportJson.mjs";
import { pilotResponse, singleHeader } from "./workerHttp.mjs";

const startPath = "/v1/owner/workspace-confirmations/start";
const confirmPath = "/v1/owner/workspace-confirmations/confirm";
const maxOwnerRequestBytes = 4096;

function parseAttempt(request) {
  if (request.originalUrl !== request.path) throw new ProbeError("invalid_request");
  const type = singleHeader(request, "content-type");
  const encoding = request.headersDistinct["content-encoding"];
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(type ?? "") ||
      (encoding !== undefined && singleHeader(request, "content-encoding")?.toLowerCase() !== "identity")) {
    throw new ProbeError("unsupported_media_type");
  }
  const bytes = request.rawBody;
  if (!Buffer.isBuffer(bytes)) throw new ProbeError("invalid_request");
  if (bytes.length > maxOwnerRequestBytes) throw new ProbeError("payload_too_large");
  let body;
  try { body = parseReportJson(bytes); }
  catch { throw new ProbeError("invalid_request"); }
  if (Object.keys(body).length !== 4 || typeof body.attemptId !== "string" || !attemptIdPattern.test(body.attemptId) ||
      body.intentVersion !== pairIntentVersion || typeof body.intentDigest !== "string" ||
      !digestPattern.test(body.intentDigest) || typeof body.intentContextDigest !== "string" ||
      !digestPattern.test(body.intentContextDigest)) throw new ProbeError("invalid_request");
  return body;
}

export function ownerWorkspaceHandler(getStore, emit) {
  return pilotResponse("ownerWorkspaceConfirmation", async request => {
    if (request.method !== "POST" || (request.path !== startPath && request.path !== confirmPath)) {
      throw new ProbeError("not_found");
    }
    const body = parseAttempt(request);
    const authorization = singleHeader(request, "authorization");
    const service = getStore?.();
    if (!service) throw new ProbeError("service_unavailable");
    let result;
    if (request.path === startPath) {
      await service.start(body, authorization);
      result = { responseVersion: 1, started: true };
    } else {
      result = { responseVersion: 1, ...await service.confirm(body, authorization) };
    }
    const json = JSON.stringify(result);
    if (Buffer.byteLength(json) > maxAccessResponseBytes) throw new ProbeError("service_unavailable");
    return json;
  }, emit);
}
