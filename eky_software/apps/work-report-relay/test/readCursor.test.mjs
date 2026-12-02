import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { ProbeError } from "../src/probeContract.mjs";
import { createReadCursorCodec, officeReadRoute, ownReadRoute } from "../src/readCursor.mjs";

const activeKid = "test_1";
const activeKey = Buffer.alloc(32, 1);
const previousKid = "test_0";
const previousKey = Buffer.alloc(32, 2);
const now = 1_796_000_000;
const expiry = now + 960;
const office = {
  environmentId: "demo-eky-work-reports",
  companyId: "test-company",
  uid: "test-user",
  route: officeReadRoute
};
const own = { ...office, route: ownReadRoute };
const position = {
  cloudReceivedAt: "2026-11-25T07:01:02.012345Z",
  reportId: "01234567-89ab-4def-8123-456789abcdef"
};

const codec = createReadCursorCodec({ activeKid, keys: new Map([[activeKid, activeKey]]) });

function signedFixture(payloadJson, context = office, orderVersion = 1) {
  const payload = Buffer.from(payloadJson).toString("base64url");
  const purpose = context.route === "/v1/office/work-reports"
    ? "eky.work-report-office-cursor"
    : "eky.work-report-worker-cursor";
  const mac = createHmac("sha256", activeKey).update(JSON.stringify([
    purpose, "v1", "test_1", payload, context.environmentId, context.companyId, context.uid, context.route, orderVersion
  ]), "utf8").digest("base64url");
  return ["v1", "test_1", payload, mac].join(".");
}

function invalidCursor(error) {
  return error instanceof ProbeError && error.code === "invalid_cursor" && error.status === 400;
}

function unavailable(error) {
  return error instanceof ProbeError && error.code === "service_unavailable" && error.status === 503;
}

test("uses the fixed v1 wire order and serializes only the expiry and position", () => {
  const payload = JSON.stringify([expiry, position.cloudReceivedAt, position.reportId]);
  for (const context of [office, own]) {
    const cursor = codec.sign(position, context, now);
    assert.equal(cursor, signedFixture(payload, context));
    assert.deepEqual(codec.verify(cursor, context, now), { ...position, expiresAtUnixSeconds: expiry });
  }
});

test("uses one absolute expiration and accepts repeats until the expiry second", () => {
  const first = codec.sign(position, office, now);
  const { expiresAtUnixSeconds } = codec.verify(first, office, now + 1);
  const nextPosition = { ...position, cloudReceivedAt: "2026-11-25T07:01:02.012346Z" };
  const lastSecond = expiry - 1;
  const next = codec.sign(nextPosition, office, lastSecond, expiresAtUnixSeconds);
  assert.deepEqual(codec.verify(next, office, lastSecond), { ...nextPosition, expiresAtUnixSeconds: expiry });
  assert.deepEqual(codec.verify(first, office, lastSecond), { ...position, expiresAtUnixSeconds: expiry });
  assert.throws(() => codec.verify(first, office, expiry), invalidCursor);
  assert.throws(() => codec.verify(next, office, expiry), invalidCursor);
});

test("binds verification to the environment, company, original UID and read route", () => {
  const uidWithSpaces = { ...office, uid: " käyttäjä " };
  const cursor = codec.sign(position, uidWithSpaces, now);
  for (const context of [
    { ...uidWithSpaces, environmentId: "other-project" },
    { ...uidWithSpaces, companyId: "other-company" },
    { ...uidWithSpaces, uid: "käyttäjä" },
    { ...uidWithSpaces, route: ownReadRoute }
  ]) {
    assert.throws(() => codec.verify(cursor, context, now), invalidCursor);
  }
  assert.deepEqual(codec.verify(cursor, uidWithSpaces, now), { ...position, expiresAtUnixSeconds: expiry });
});

test("rejects a cursor issued for a different sort order version", () => {
  const payload = JSON.stringify([expiry, position.cloudReceivedAt, position.reportId]);
  assert.throws(() => codec.verify(signedFixture(payload, office, 2), office, now), invalidCursor);
});

test("signs with the active key and verifies only available key IDs", () => {
  const beforeRotation = createReadCursorCodec({
    activeKid: previousKid,
    keys: new Map([[previousKid, previousKey], [activeKid, activeKey]])
  });
  const afterRotation = createReadCursorCodec({
    activeKid,
    keys: new Map([[previousKid, previousKey], [activeKid, activeKey]])
  });
  const previousCursor = beforeRotation.sign(position, office, now);
  const activeCursor = afterRotation.sign(position, office, now);
  assert.equal(previousCursor.split(".")[1], previousKid);
  assert.equal(activeCursor.split(".")[1], activeKid);
  assert.deepEqual(afterRotation.verify(previousCursor, office, now), { ...position, expiresAtUnixSeconds: expiry });
  assert.deepEqual(beforeRotation.verify(activeCursor, office, now), { ...position, expiresAtUnixSeconds: expiry });
  assert.throws(() => codec.verify(previousCursor, office, now), invalidCursor);
});

test("reports a service failure for missing or invalid key configuration", () => {
  for (const configuration of [
    undefined,
    null,
    { activeKid, keys: { [activeKid]: activeKey } },
    { activeKid, keys: new Map([[previousKid, previousKey]]) },
    { activeKid: "bad.kid", keys: new Map([["bad.kid", activeKey]]) },
    { activeKid, keys: new Map([[activeKid, Buffer.alloc(31)]]) },
    { activeKid, keys: new Map([[activeKid, activeKey], ["invalid key id", previousKey]]) },
    { activeKid, keys: new Map([[activeKid, activeKey], [previousKid, previousKey], ["test_2", activeKey]]) }
  ]) {
    assert.throws(() => createReadCursorCodec(configuration), unavailable);
  }
});

test("rejects malformed or modified wire segments and enforces byte limits", () => {
  const cursor = codec.sign(position, office, now);
  const [version, kid, payload, mac] = cursor.split(".");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const nonCanonicalMac = mac.slice(0, -1) + alphabet[alphabet.indexOf(mac.at(-1)) + 1];
  const modifiedPayload = Buffer.from(JSON.stringify([expiry + 1, position.cloudReceivedAt, position.reportId]))
    .toString("base64url");
  for (const invalid of [
    undefined, "", cursor + "\n", cursor + ", " + cursor, cursor + ".extra", "x".repeat(513),
    ["v2", kid, payload, mac].join("."),
    [version, "k".repeat(17), payload, mac].join("."),
    [version, kid, "", mac].join("."),
    [version, kid, "é", mac].join("."),
    [version, kid, payload + "=", mac].join("."),
    [version, kid, "A".repeat(343), mac].join("."),
    [version, kid, modifiedPayload, mac].join("."),
    [version, kid, payload, mac.slice(0, -1)].join("."),
    [version, kid, payload, nonCanonicalMac].join("."),
    [version, kid, payload, Buffer.alloc(32).toString("base64url")].join(".")
  ]) {
    assert.throws(() => codec.verify(invalid, office, now), invalidCursor);
  }
  assert.deepEqual(Buffer.from(nonCanonicalMac, "base64url"), Buffer.from(mac, "base64url"));
});

test("rejects authenticated payloads outside the canonical schema", () => {
  const { cloudReceivedAt, reportId } = position;
  const payload = JSON.stringify([expiry, cloudReceivedAt, reportId]);
  for (const invalid of [
    Buffer.concat([Buffer.from(payload), Buffer.from([0xff])]),
    "{",
    payload + " ",
    payload.replace("Z", "\\u005a"),
    payload.replace(String(expiry), expiry + ".0"),
    payload.replace(String(expiry), "1.79600096e9"),
    JSON.stringify([-1, cloudReceivedAt, reportId]),
    JSON.stringify([Number.MAX_SAFE_INTEGER + 1, cloudReceivedAt, reportId]),
    JSON.stringify([String(expiry), cloudReceivedAt, reportId]),
    JSON.stringify([expiry, cloudReceivedAt, reportId, null]),
    JSON.stringify({ expiry, cloudReceivedAt, reportId }),
    JSON.stringify([expiry, cloudReceivedAt, reportId.toUpperCase()]),
    JSON.stringify([expiry, cloudReceivedAt, reportId.replace("-4def-", "-7def-")]),
    JSON.stringify([expiry, cloudReceivedAt, reportId.replace("-8123-", "-0123-")]),
    JSON.stringify([expiry, "0000-11-25T07:01:02.012345Z", reportId]),
    JSON.stringify([expiry, "2025-02-29T07:01:02.012345Z", reportId]),
    JSON.stringify([expiry, "2026-11-25T24:00:00.000000Z", reportId]),
    JSON.stringify([expiry, "2026-11-25T07:01:60.012345Z", reportId]),
    JSON.stringify([expiry, "2026-11-25T07:01:02.012Z", reportId]),
    JSON.stringify([expiry, "2026-11-25T07:01:02.012345+00:00", reportId])
  ]) {
    assert.throws(() => codec.verify(signedFixture(invalid), office, now), invalidCursor);
  }
});

test("preserves microseconds at supported UTC calendar boundaries", () => {
  for (const cloudReceivedAt of [
    "0001-01-01T00:00:00.000001Z",
    "2024-02-29T07:01:02.012345Z",
    "9999-12-31T23:59:59.999999Z"
  ]) {
    const anchor = { ...position, cloudReceivedAt };
    assert.deepEqual(codec.verify(codec.sign(anchor, office, now), office, now),
      { ...anchor, expiresAtUnixSeconds: expiry });
  }
});
