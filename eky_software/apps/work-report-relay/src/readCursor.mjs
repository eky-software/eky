import { createHmac, createSecretKey, timingSafeEqual } from "node:crypto";
import { companyIdPattern, ProbeError, reportIdPattern } from "./probeContract.mjs";

export const officeReadRoute = "/v1/office/work-reports";
export const ownReadRoute = "/v1/me/work-reports";

const purposes = new Map([
  [officeReadRoute, "eky.work-report-office-cursor"],
  [ownReadRoute, "eky.work-report-worker-cursor"]
]);
const version = "v1";
const orderVersion = 1;
const lifetimeSeconds = 16 * 60;
const maxCursorLength = 512;
const maxPayloadBytes = 256;
const keyBytes = 32;
const macBytes = 32;
const kidPattern = /^[A-Za-z0-9_-]{1,16}$/u;
const base64urlPattern = /^[A-Za-z0-9_-]+$/u;
const environmentIdPattern = /^[A-Za-z0-9_-]{1,64}$/u;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u;

function matches(pattern, value) {
  return typeof value === "string" && pattern.test(value);
}

function loadKeys(activeKid, keys) {
  if (!matches(kidPattern, activeKid) || !(keys instanceof Map) ||
      keys.size > 2 || !keys.has(activeKid)) {
    throw new ProbeError("service_unavailable");
  }
  const loaded = new Map();
  for (const [kid, key] of keys) {
    if (!matches(kidPattern, kid) || !Buffer.isBuffer(key) || key.length !== keyBytes) {
      throw new ProbeError("service_unavailable");
    }
    loaded.set(kid, createSecretKey(key));
  }
  return loaded;
}

function currentPurpose(context, nowUnixSeconds) {
  const { environmentId, companyId, uid, route } = context ?? {};
  const purpose = purposes.get(route);
  if (!purpose || !matches(environmentIdPattern, environmentId) ||
      !matches(companyIdPattern, companyId) || typeof uid !== "string" ||
      uid.length < 1 || uid.length > 128 || !uid.isWellFormed() || Buffer.byteLength(uid) > 512 ||
      !Number.isSafeInteger(nowUnixSeconds) || nowUnixSeconds < 0) {
    throw new ProbeError("service_unavailable");
  }
  return purpose;
}

function authenticate(key, purpose, kid, encodedPayload, context) {
  return createHmac("sha256", key).update(JSON.stringify([
    purpose, version, kid, encodedPayload,
    context.environmentId, context.companyId, context.uid, context.route, orderVersion
  ]), "utf8").digest();
}

function decodeBase64url(value, maxBytes) {
  if (value.length > Math.ceil(maxBytes * 4 / 3) || !base64urlPattern.test(value)) {
    throw new ProbeError("invalid_cursor");
  }
  const bytes = Buffer.from(value, "base64url");
  if (bytes.toString("base64url") !== value) throw new ProbeError("invalid_cursor");
  return bytes;
}

function isCanonicalTimestamp(value) {
  if (!matches(timestampPattern, value) || value.startsWith("0000")) return false;
  // Validate the UTC calendar fields with a millisecond round trip. The
  // original string retains all six fractional digits for the query.
  const milliseconds = value.slice(0, 23) + "Z";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) && date.toISOString() === milliseconds;
}

function isValidPosition(cloudReceivedAt, reportId) {
  return isCanonicalTimestamp(cloudReceivedAt) && matches(reportIdPattern, reportId);
}

function isLiveExpiry(expiresAtUnixSeconds, nowUnixSeconds) {
  return Number.isSafeInteger(expiresAtUnixSeconds) && expiresAtUnixSeconds > nowUnixSeconds;
}

function decodePayload(bytes, nowUnixSeconds) {
  let values;
  try {
    values = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new ProbeError("invalid_cursor");
  }
  if (!Array.isArray(values) || values.length !== 3) throw new ProbeError("invalid_cursor");
  const [expiresAtUnixSeconds, cloudReceivedAt, reportId] = values;
  if (!isLiveExpiry(expiresAtUnixSeconds, nowUnixSeconds) || !isValidPosition(cloudReceivedAt, reportId) ||
      !Buffer.from(JSON.stringify(values)).equals(bytes)) {
    throw new ProbeError("invalid_cursor");
  }
  return { expiresAtUnixSeconds, cloudReceivedAt, reportId };
}

export function createReadCursorCodec(configuration) {
  const { activeKid, keys } = configuration ?? {};
  const loaded = loadKeys(activeKid, keys);
  const activeKey = loaded.get(activeKid);
  return {
    sign(position, context, nowUnixSeconds, previousExpiry) {
      const purpose = currentPurpose(context, nowUnixSeconds);
      const { cloudReceivedAt, reportId } = position ?? {};
      // The continuation uses the deadline returned by verify for this context.
      const expiresAtUnixSeconds = previousExpiry === undefined ? nowUnixSeconds + lifetimeSeconds : previousExpiry;
      if (!isLiveExpiry(expiresAtUnixSeconds, nowUnixSeconds) || !isValidPosition(cloudReceivedAt, reportId)) {
        throw new ProbeError("service_unavailable");
      }
      const payload = Buffer.from(JSON.stringify([expiresAtUnixSeconds, cloudReceivedAt, reportId]))
        .toString("base64url");
      const mac = authenticate(activeKey, purpose, activeKid, payload, context);
      return [version, activeKid, payload, mac.toString("base64url")].join(".");
    },
    verify(cursor, context, nowUnixSeconds) {
      const purpose = currentPurpose(context, nowUnixSeconds);
      if (typeof cursor !== "string" || cursor.length > maxCursorLength) {
        throw new ProbeError("invalid_cursor");
      }
      const parts = cursor.split(".");
      const [wireVersion, kid, encodedPayload, encodedMac] = parts;
      if (parts.length !== 4 || wireVersion !== version || !kidPattern.test(kid)) {
        throw new ProbeError("invalid_cursor");
      }
      const key = loaded.get(kid);
      if (!key) throw new ProbeError("invalid_cursor");
      const payload = decodeBase64url(encodedPayload, maxPayloadBytes);
      const mac = decodeBase64url(encodedMac, macBytes);
      if (mac.length !== macBytes ||
          !timingSafeEqual(mac, authenticate(key, purpose, kid, encodedPayload, context))) {
        throw new ProbeError("invalid_cursor");
      }
      return decodePayload(payload, nowUnixSeconds);
    }
  };
}
