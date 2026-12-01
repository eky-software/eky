import { isDeepStrictEqual } from "node:util";
import { randomInt } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ProbeError } from "../../probeContract.mjs";
import { readWorkReportV1 } from "../../validation/workReportV1.mjs";
import { officeReadRoute, ownReadRoute } from "../../readCursor.mjs";
import { readReportPage, readStoredReport } from "./readReportPage.mjs";
import { reserveRateBudget } from "./rateLimits.mjs";
import { requestTransaction } from "../../requestBudget.mjs";
import {
  hasValidUsedReportId, officeAuditExpiresAt, pendingReportExpiry, usedReportIdRecord
} from "./reportRetention.mjs";
import { readCompany, readOwn, submitOwn, readMembership, readMemberActions } from "./reportMembership.mjs";

export { readCompany, readOwn, submitOwn };
export const readOwnAccess = "readOwnAccess";
export const readOfficeAccess = "readOfficeAccess";
const workerActions = [submitOwn, readOwn];
const accessActions = new Map([[readOwnAccess, workerActions], [readOfficeAccess, [readCompany]]]);
const firestoreAborted = 10;

async function authorizedCompany(db, tx, uid, action, expectedCompany) {
  const member = await readMembership(db, tx, uid);
  if (!member.actions.includes(action)) throw new ProbeError("forbidden");
  if (member.companyId !== expectedCompany) throw new ProbeError("context_mismatch");
  return db.collection("companies").doc(member.companyId);
}

async function runWithoutAmbiguousReplay(db, operation) {
  // An unacknowledged commit may already have charged the request or logged the read.
  // Repeat only a transaction Firestore explicitly aborted due to contention.
  for (let attempt = 1; ; attempt++) {
    try {
      return await requestTransaction(db, operation, { maxAttempts: 1 });
    } catch (error) {
      if (error.code !== firestoreAborted || attempt >= 3) throw error;
      // Different Functions instances must not retry the same company counters
      // in lockstep after a contention abort.
      await delay(randomInt(50, 250) * attempt);
    }
  }
}

function reserveRequest(db, uid, action, expectedCompany) {
  return runWithoutAmbiguousReplay(db, async (tx) => {
    const company = await authorizedCompany(db, tx, uid, action, expectedCompany);
    await reserveRateBudget(tx, company, uid, action === submitOwn ? "submit" : "read");
  });
}

export function readReportAccess(db, uid, action, requiredCompany) {
  const candidates = accessActions.get(action);
  if (!candidates) throw new ProbeError("forbidden");
  return runWithoutAmbiguousReplay(db, async (tx) => {
    const access = await readMemberActions(db, tx, uid, candidates, requiredCompany);
    const company = db.collection("companies").doc(access.companyId);
    await reserveRateBudget(tx, company, uid, "read");
    return access;
  });
}

function reuseReport(tx, original, marker, report, uid) {
  if (!hasValidUsedReportId(marker)) throw new ProbeError("service_unavailable");
  const stored = readStoredReport(original);
  if (stored.expiry.deadline <= Timestamp.now()) throw new ProbeError("report_id_unavailable");
  if (stored.receipt.submittedByUid !== uid || !isDeepStrictEqual(stored.report, report)) {
    throw new ProbeError("report_conflict");
  }
  if (stored.expiry.needsFinalization) {
    tx.update(original.ref, { expiresAt: stored.expiry.deadline, expiryPending: FieldValue.delete() });
  }
  return stored.receipt;
}

export async function submitReport(db, uid, expectedCompany, rawBody) {
  await reserveRequest(db, uid, submitOwn, expectedCompany);
  let report;
  const result = await requestTransaction(db, async (tx) => {
    const company = await authorizedCompany(db, tx, uid, submitOwn, expectedCompany);
    report ??= readWorkReportV1(rawBody);
    const reportRef = company.collection("reports").doc(report.reportId);
    const markerRef = company.collection("usedReportIds").doc(report.reportId);
    const [original, marker] = await tx.getAll(reportRef, markerRef);
    if (original.exists) {
      return { receipt: reuseReport(tx, original, marker, report, uid) };
    }
    if (marker.exists) {
      if (!hasValidUsedReportId(marker)) throw new ProbeError("service_unavailable");
      throw new ProbeError("report_id_unavailable");
    }
    await reserveRateBudget(tx, company, uid, "create");
    tx.create(markerRef, usedReportIdRecord);
    tx.create(reportRef, {
      report,
      submittedByUid: uid,
      cloudReceivedAt: FieldValue.serverTimestamp(),
      expiresAt: pendingReportExpiry(original.readTime),
      expiryPending: true
    });
    return { reportRef, markerRef };
  });
  // The commit sets the original timestamp. Set its exact physical TTL before
  // acknowledging. If interrupted, the provisional TTL still bounds cleanup.
  const receipt = result.receipt ?? await requestTransaction(db, async (tx) => {
    await authorizedCompany(db, tx, uid, submitOwn, expectedCompany);
    const [original, marker] = await tx.getAll(result.reportRef, result.markerRef);
    if (!original.exists) throw new ProbeError("service_unavailable");
    return reuseReport(tx, original, marker, report, uid);
  });
  return { reportId: report.reportId, receipt };
}

export async function readReports(db, uid, expectedCompany, action, cursorHeaders, pageSettings) {
  await reserveRequest(db, uid, action, expectedCompany);
  const requestedAt = Timestamp.now();
  return runWithoutAmbiguousReplay(db, async (tx) => {
    const company = await authorizedCompany(db, tx, uid, action, expectedCompany);
    const route = action === readCompany ? officeReadRoute : ownReadRoute;
    const result = await readReportPage(tx, company, uid, route, cursorHeaders, requestedAt, pageSettings);
    if (action === readCompany) {
      const recordedAt = Timestamp.now();
      tx.create(db.collection("officeReadAudit").doc(), {
        actorUid: uid,
        companyId: company.id,
        recordedAt,
        expiresAt: officeAuditExpiresAt(recordedAt),
        reportCount: result.items.length
      });
    }
    return result;
  });
}
