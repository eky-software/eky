import { companyIdPattern, maxAccessResponseBytes, ProbeError } from "../probeContract.mjs";
import { verifiedUid } from "../infrastructure/firebase/probeIdentity.mjs";
import { readCompany, readOfficeAccess, readReportAccess, readReports } from "../infrastructure/firebase/probeStore.mjs";
import { officeReadRoute } from "../readCursor.mjs";
import { pilotResponse, singleHeader } from "./workerHttp.mjs";

const accessPath = "/v1/office/report-access";

function checkGet(request, path) {
  if (request.method !== "GET" || request.path !== path) throw new ProbeError("not_found");
  if (request.originalUrl !== path || request.rawBody?.length ||
      (request.headersDistinct["content-length"] !== undefined && singleHeader(request, "content-length") !== "0") ||
      request.headersDistinct["transfer-encoding"] !== undefined) throw new ProbeError("invalid_request");
}

export function officeReportHandler(getServices, emit) {
  const access = pilotResponse(readOfficeAccess, async request => {
    checkGet(request, accessPath);
    if (request.headersDistinct["x-eky-expected-company"] !== undefined ||
        request.headersDistinct["x-eky-work-report-cursor"] !== undefined) throw new ProbeError("invalid_request");
    const { settings, auth, db } = getServices();
    const uid = await verifiedUid(auth, singleHeader(request, "authorization"));
    const membership = await readReportAccess(db, uid, readOfficeAccess, settings.companyId);
    const source = { environmentId: settings.projectId, firebaseProjectId: settings.projectId, cloudCompanyId: membership.companyId };
    const body = JSON.stringify({ responseVersion: 1, source, uid, actions: membership.actions });
    if (Buffer.byteLength(body) > maxAccessResponseBytes) throw new ProbeError("service_unavailable");
    return body;
  }, emit);

  const page = pilotResponse(readCompany, async request => {
    checkGet(request, officeReadRoute);
    const company = singleHeader(request, "x-eky-expected-company");
    if (typeof company !== "string" || !companyIdPattern.test(company)) throw new ProbeError("invalid_request");
    const { settings, auth, db, getCursorCodec } = getServices();
    const uid = await verifiedUid(auth, singleHeader(request, "authorization"));
    if (company !== settings.companyId) throw new ProbeError("context_mismatch");
    const result = await readReports(db, uid, company, readCompany, request.headersDistinct["x-eky-work-report-cursor"],
      { environmentId: settings.projectId, getCursorCodec });
    return JSON.stringify(result);
  }, emit);
  return (request, response) => (request.path === accessPath ? access : page)(request, response);
}
