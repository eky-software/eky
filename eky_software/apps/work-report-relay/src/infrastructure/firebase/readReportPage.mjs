import { FieldPath, Timestamp } from "firebase-admin/firestore";
import { maxPageBytes, maxPageItems, ProbeError } from "../../probeContract.mjs";
import { ownReadRoute } from "../../readCursor.mjs";
import { validateWorkReportV1 } from "../../validation/workReportV1.mjs";
import { hasValidUsedReportId, liveReportCutoff, storedReportExpiry } from "./reportRetention.mjs";

const nullCursorBytes = Buffer.byteLength("null");

function storedReceipt(data) {
  const { cloudReceivedAt, submittedByUid } = data;
  if (typeof submittedByUid !== "string" || submittedByUid.length < 1 ||
      submittedByUid.length > 128 || !submittedByUid.isWellFormed()) {
    throw new ProbeError("stored_report_invalid");
  }
  const seconds = new Date(cloudReceivedAt.seconds * 1000).toISOString().slice(0, 19);
  const micros = String(cloudReceivedAt.nanoseconds / 1000).padStart(6, "0");
  return { submittedByUid, cloudReceivedAt: `${seconds}.${micros}Z` };
}

export function readStoredReport(doc) {
  const data = doc.data();
  try {
    validateWorkReportV1(data.report);
  } catch (error) {
    if (error instanceof ProbeError) throw new ProbeError("stored_report_invalid");
    throw error;
  }
  if (doc.id !== data.report.reportId) throw new ProbeError("stored_report_invalid");
  const expiry = storedReportExpiry(data);
  return { report: data.report, receipt: storedReceipt(data), expiry };
}

function timestampFromCursor(iso) {
  // The codec verified the full UTC timestamp, including its six digits.
  const seconds = Date.parse(iso.slice(0, 19) + "Z") / 1000;
  return new Timestamp(seconds, Number(iso.slice(20, 26)) * 1000);
}

export async function readReportPage(tx, company, uid, route, cursorHeaders, requestedAt, pageSettings) {
  const { environmentId, getCursorCodec } = pageSettings;
  const codec = getCursorCodec();
  const context = { environmentId, companyId: company.id, uid, route };
  let anchor;
  if (cursorHeaders !== undefined) {
    if (cursorHeaders.length !== 1) throw new ProbeError("invalid_cursor");
    anchor = codec.verify(cursorHeaders[0], context, Math.floor(Date.now() / 1000));
  }

  const reports = company.collection("reports").where("cloudReceivedAt", ">", liveReportCutoff(requestedAt));
  const scoped = route === ownReadRoute ? reports.where("submittedByUid", "==", uid) : reports;
  let query = scoped.orderBy("cloudReceivedAt").orderBy(FieldPath.documentId());
  if (anchor) query = query.startAfter(timestampFromCursor(anchor.cloudReceivedAt), anchor.reportId);
  const page = await tx.get(query.limit(maxPageItems));
  const markers = company.collection("usedReportIds");
  const pageMarkers = page.empty ? [] : await tx.getAll(...page.docs.map(doc => markers.doc(doc.id)));

  const issuedAt = Math.floor(Date.now() / 1000);
  if (anchor && issuedAt >= anchor.expiresAtUnixSeconds) throw new ProbeError("invalid_cursor");
  const result = { responseVersion: 1, source: { environmentId, cloudCompanyId: company.id }, items: [], nextCursor: null };
  let bytesWithNullCursor = Buffer.byteLength(JSON.stringify(result));
  for (const [index, doc] of page.docs.entries()) {
    if (!hasValidUsedReportId(pageMarkers[index])) throw new ProbeError("stored_report_invalid");
    const { report, receipt } = readStoredReport(doc);
    const item = { report, receipt };
    const itemBytes = Buffer.byteLength(JSON.stringify(item)) + (result.items.length ? 1 : 0);
    const count = result.items.length + 1;
    const needsCursor = count < page.size || count === maxPageItems;
    const nextCursor = needsCursor
      ? codec.sign({ cloudReceivedAt: item.receipt.cloudReceivedAt, reportId: doc.id },
          context, issuedAt, anchor?.expiresAtUnixSeconds)
      : null;
    // Account for the JSON string (or null) actually going onto the wire.
    const cursorDelta = Buffer.byteLength(JSON.stringify(nextCursor)) - nullCursorBytes;
    if (bytesWithNullCursor + itemBytes + cursorDelta > maxPageBytes) {
      if (result.items.length === 0) throw new ProbeError("stored_report_invalid");
      break;
    }
    result.items.push(item);
    result.nextCursor = nextCursor;
    bytesWithNullCursor += itemBytes;
  }
  return result;
}
