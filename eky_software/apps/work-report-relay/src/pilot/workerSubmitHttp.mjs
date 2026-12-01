import { maxReportBytes, ProbeError } from "../probeContract.mjs";
import { submitOwn, submitReport } from "../infrastructure/firebase/probeStore.mjs";
import { pilotResponse, singleHeader, verifiedWorker } from "./workerHttp.mjs";

const path = "/v1/work-reports";

export function workerSubmitHandler(getServices, emit) {
  return pilotResponse(submitOwn, async request => {
    if (request.method !== "POST" || request.path !== path) throw new ProbeError("not_found");
    if (request.originalUrl !== path || request.headersDistinct["x-eky-work-report-cursor"] !== undefined) {
      throw new ProbeError("invalid_request");
    }
    const services = getServices();
    const uid = await verifiedWorker(request, services);
    const { projectId, companyId } = services.settings;
    if (singleHeader(request, "x-eky-expected-company") !== companyId) throw new ProbeError("context_mismatch");
    const encoding = request.headersDistinct["content-encoding"];
    const type = singleHeader(request, "content-type");
    if (!type || !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(type) ||
        (encoding !== undefined && singleHeader(request, "content-encoding")?.toLowerCase() !== "identity")) {
      throw new ProbeError("unsupported_media_type");
    }
    if (!Buffer.isBuffer(request.rawBody)) throw new ProbeError("invalid_request");
    if (request.rawBody.length > maxReportBytes) throw new ProbeError("payload_too_large");
    const accepted = await submitReport(services.db, uid, companyId, request.rawBody);
    return JSON.stringify({ responseVersion: 1, source: { environmentId: projectId, cloudCompanyId: companyId }, ...accepted });
  }, emit);
}
