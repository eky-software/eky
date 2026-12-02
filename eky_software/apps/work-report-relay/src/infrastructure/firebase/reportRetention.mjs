import { Timestamp } from "firebase-admin/firestore";
import { ProbeError } from "../../probeContract.mjs";

const reportRetentionSeconds = 365 * 24 * 60 * 60;
// Firestore caps a transaction at 270 seconds. Its read time plus this
// buffer puts the provisional TTL after the commit-based expiry.
const pendingExpiryBufferSeconds = 5 * 60;
const lastTimestampSecond = Date.parse("9999-12-31T23:59:59Z") / 1000;

export const usedReportIdRecord = Object.freeze({ schemaVersion: 1 });

export function hasValidUsedReportId(marker) {
  const data = marker.data();
  return data?.schemaVersion === usedReportIdRecord.schemaVersion && Object.keys(data).length === 1;
}

function isMicrosecondTimestamp(value) {
  return value instanceof Timestamp && value.nanoseconds % 1000 === 0;
}

export function liveReportCutoff(requestedAt) {
  return new Timestamp(requestedAt.seconds - reportRetentionSeconds, requestedAt.nanoseconds);
}

export function pendingReportExpiry(readTime) {
  // serverTimestamp records Firestore request time to the millisecond.
  return new Timestamp(readTime.seconds + reportRetentionSeconds + pendingExpiryBufferSeconds,
    Math.floor(readTime.nanoseconds / 1_000_000) * 1_000_000);
}

export function storedReportExpiry(data) {
  const { cloudReceivedAt, expiresAt, expiryPending } = data;
  if (!isMicrosecondTimestamp(cloudReceivedAt) || cloudReceivedAt.seconds + reportRetentionSeconds > lastTimestampSecond) {
    throw new ProbeError("stored_report_invalid");
  }
  const deadline = new Timestamp(cloudReceivedAt.seconds + reportRetentionSeconds, cloudReceivedAt.nanoseconds);
  if (expiryPending === true && isMicrosecondTimestamp(expiresAt) && expiresAt > deadline &&
      (expiresAt.seconds < deadline.seconds + pendingExpiryBufferSeconds ||
        (expiresAt.seconds === deadline.seconds + pendingExpiryBufferSeconds && expiresAt.nanoseconds <= deadline.nanoseconds))) {
    return { deadline, needsFinalization: true };
  }
  // Legacy reports have the same authoritative timestamp, but no physical TTL.
  if (expiryPending === undefined && (expiresAt === undefined ||
      (isMicrosecondTimestamp(expiresAt) && expiresAt.isEqual(deadline)))) {
    return { deadline, needsFinalization: expiresAt === undefined };
  }
  throw new ProbeError("stored_report_invalid");
}

export function officeAuditExpiresAt(recordedAt) {
  const date = new Date(recordedAt.seconds * 1000);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  const lastDayOfMonth = new Date(date);
  lastDayOfMonth.setUTCMonth(lastDayOfMonth.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, lastDayOfMonth.getUTCDate()));
  return new Timestamp(date.getTime() / 1000, recordedAt.nanoseconds);
}
