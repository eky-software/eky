import { maxAccessResponseBytes, ProbeError } from "../probeContract.mjs";
import { pilotResponse, singleHeader, verifiedWorker } from "./workerHttp.mjs";
import { readOwnAccess, readReportAccess } from "../infrastructure/firebase/probeStore.mjs";

// This pilot has its own entry point. Loading the demo must never export a cloud endpoint.
export const workerAccessPath = "/v1/me/report-access";

export function workerAccessHandler(getServices, emit) {
  return pilotResponse(readOwnAccess, async request => {
    if (request.method !== "GET" || request.path !== workerAccessPath) throw new ProbeError("not_found");
    const headers = request.headersDistinct;
    if (request.originalUrl !== workerAccessPath || request.rawBody?.length ||
        (headers["content-length"] !== undefined && singleHeader(request, "content-length") !== "0") ||
        headers["transfer-encoding"] !== undefined || headers["x-eky-expected-company"] !== undefined ||
        headers["x-eky-work-report-cursor"] !== undefined) throw new ProbeError("invalid_request");
    const services = getServices();
    const uid = await verifiedWorker(request, services);
    const { settings, db } = services;
    const { companyId, actions } = await readReportAccess(db, uid, readOwnAccess, settings.companyId);
    const source = { environmentId: settings.projectId, firebaseProjectId: settings.projectId, cloudCompanyId: companyId };
    const json = JSON.stringify({ responseVersion: 1, source, uid, actions });
    if (Buffer.byteLength(json, "utf8") > maxAccessResponseBytes) throw new ProbeError("service_unavailable");
    return json;
  }, emit);
}
