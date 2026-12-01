import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import {
  assertLocalEmulators, companyIdPattern, demoProject, maxAccessResponseBytes, maxReportBytes,
  ProbeError, RateLimitError, source
} from "./probeContract.mjs";
import { emulatorPageSettings } from "./emulatorPageSettings.mjs";
import { verifyEmulatorWorkerApp } from "./infrastructure/firebase/probeAppCheck.mjs";
import { withinRequestBudget } from "./requestBudget.mjs";
import { recordOutcome } from "./probeEvents.mjs";
import { verifiedUid } from "./infrastructure/firebase/probeIdentity.mjs";
import {
  readCompany, readOfficeAccess, readOwn, readOwnAccess, readReportAccess, readReports, submitOwn, submitReport
} from "./infrastructure/firebase/probeStore.mjs";
import { officeReadRoute, ownReadRoute } from "./readCursor.mjs";

const operations = new Map([
  ["POST /v1/work-reports", submitOwn],
  [`GET ${ownReadRoute}`, readOwn],
  [`GET ${officeReadRoute}`, readCompany],
  ["GET /v1/me/report-access", readOwnAccess],
  ["GET /v1/office/report-access", readOfficeAccess]
]);
let emulatorApp;

async function reportResponse(request, action) {
  if (!action) throw new ProbeError("not_found");
  if (request.originalUrl.includes("?")) throw new ProbeError("invalid_request");
  const expectedCompany = request.get("X-Eky-Expected-Company");
  // Node preserves repeated fields in headersDistinct. A proxy may also
  // forward a single comma-joined value; neither is a valid cursor.
  const cursorHeaders = request.headersDistinct["x-eky-work-report-cursor"];
  const isAccessCheck = action === readOwnAccess || action === readOfficeAccess;
  if (request.method === "GET") {
    const contentLength = request.get("Content-Length");
    if (request.rawBody?.length || (contentLength !== undefined && contentLength !== "0") ||
        request.get("Transfer-Encoding") !== undefined) throw new ProbeError("invalid_request");
  }
  if (isAccessCheck) {
    if (expectedCompany !== undefined || cursorHeaders !== undefined) throw new ProbeError("invalid_request");
  } else if (typeof expectedCompany !== "string" || !companyIdPattern.test(expectedCompany)) {
    throw new ProbeError("invalid_request");
  }
  emulatorApp ??= initializeApp({ projectId: demoProject }, "eky-local-authorization-probe");
  if (action === submitOwn || action === readOwn || action === readOwnAccess) {
    verifyEmulatorWorkerApp(request.headersDistinct["x-firebase-appcheck"]);
  }
  const credentials = request.headersDistinct.authorization;
  const uid = await verifiedUid(getAuth(emulatorApp), credentials?.length === 1 ? credentials[0] : undefined);
  const db = getFirestore(emulatorApp);
  let result;
  if (isAccessCheck) {
    const { companyId, actions } = await readReportAccess(db, uid, action);
    result = {
      responseVersion: 1,
      source: { ...source(companyId), firebaseProjectId: demoProject },
      uid,
      actions
    };
  } else if (action === submitOwn) {
    if (cursorHeaders !== undefined) throw new ProbeError("invalid_request");
    const encoding = request.get("Content-Encoding")?.toLowerCase();
    if (!request.is("application/json") || (encoding !== undefined && encoding !== "identity")) {
      throw new ProbeError("unsupported_media_type");
    }
    if (request.rawBody?.length > maxReportBytes) throw new ProbeError("payload_too_large");
    const accepted = await submitReport(db, uid, expectedCompany, request.rawBody);
    result = { responseVersion: 1, source: source(expectedCompany), ...accepted };
  } else {
    result = await readReports(db, uid, expectedCompany, action, cursorHeaders, emulatorPageSettings);
  }
  // Send the measured bytes. Express send/json may change an audited
  // conditional GET into a bodyless 304.
  const responseBody = JSON.stringify(result);
  if (isAccessCheck && Buffer.byteLength(responseBody, "utf8") > maxAccessResponseBytes) {
    throw new ProbeError("service_unavailable");
  }
  return responseBody;
}

export async function handleReportRequest(request, response, { emit } = {}) {
  response.set("Cache-Control", "no-store");
  const action = operations.get(`${request.method} ${request.path}`);
  try {
    assertLocalEmulators(process.env);
    const responseBody = await withinRequestBudget(() => reportResponse(request, action));
    recordOutcome(action, undefined, emit);
    response.set("Content-Type", "application/json; charset=utf-8");
    response.status(200).end(responseBody);
  } catch (failure) {
    const error = failure instanceof ProbeError ? failure : new ProbeError("service_unavailable");
    recordOutcome(action, error, emit);
    if (error instanceof RateLimitError) response.set("Retry-After", String(error.retryAfterSeconds));
    response.status(error.status).json({ responseVersion: 1, error: { code: error.code, message: error.message } });
  }
}
