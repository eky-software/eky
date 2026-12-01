import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { assertLocalEmulatorProject, demoProject } from "../src/probeContract.mjs";
import { matchesCurrentIntent, pairIntentContextDigest, pairIntentDigest } from "../src/pairIntent.mjs";
import { signIn } from "../test-support/emulatorClient.mjs";

assertLocalEmulatorProject(process.env);
const base = "http://127.0.0.1:15001/" + demoProject + "/us-central1/ownerWorkspaceConfirmation";
const start = "/v1/owner/workspace-confirmations/start";
const confirm = "/v1/owner/workspace-confirmations/confirm";
const ownerUid = process.env.EKY_EMULATOR_OWNER_UID;
const companyId = process.env.EKY_EMULATOR_OWNER_COMPANY;
assert.equal(ownerUid, "emulator-workspace-owner");
assert.equal(companyId, "company-a");
const secrets = [];
const malformedMarker = "SYNTHPROBE";
async function send(path, body, subject, options = {}) {
  const headers = { "content-type": "application/json", ...options.headers };
  if (subject) headers.authorization = "Bearer " + subject.token;
  const response = await fetch(base + path, { method: "POST", ...options, headers, body, redirect: "error",
    signal: AbortSignal.timeout(30000) });
  const data = await response.text();
  assert(!secrets.some(value => data.includes(value)), "response contains a synthetic credential");
  return { response, data };
}
async function check(result, status, code) {
  const { response, data } = await result;
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("content-type"), /^application\/json/u);
  assert(Buffer.byteLength(data) <= 4096);
  const parsed = JSON.parse(data);
  if (code) {
    assert.deepEqual(Object.keys(parsed).sort(), ["error", "responseVersion"]);
    assert.deepEqual(Object.keys(parsed.error).sort(), ["code", "message"]);
    assert.equal(parsed.error.code, code);
  }
  assert.equal(parsed.responseVersion, 1);
  return parsed;
}
function selection() {
  return { attemptId: randomUUID(), environmentId: demoProject, projectId: demoProject, cloudCompanyId: companyId,
    cloudCompanyName: "Synthetic cloud", localCompanyName: "Synthetic local", workspaceId: "space-a", lineage: "line-a",
    localCompanyId: "local-a", runtimeGeneration: "generation-a", bindingGeneration: "binding-a",
    officeActor: "office-a", grantFetch: false };
}
const input = choice => ({ attemptId: choice.attemptId, intentVersion: 2, intentContextDigest: pairIntentContextDigest(choice),
  intentDigest: pairIntentDigest(choice) });

await test("owner workspace confirmation through the exported Functions HTTP entry", async t => {
  const app = initializeApp({ projectId: demoProject }, "owner-http-fixture");
  const db = getFirestore(app);
  const auth = getAuth(app);
  t.after(async () => { await db.terminate(); await deleteApp(app); });
  const ownerSubject = "owner-http";
  await auth.createUser({ uid: ownerUid, email: ownerSubject + "@example.test", emailVerified: true });
  await auth.updateUser(ownerUid, { providerToLink: { providerId: "google.com", uid: ownerSubject,
    email: ownerSubject + "@example.test" } });
  const old = await signIn(ownerSubject);
  const other = await signIn("other-owner-http");
  assert.equal(old.uid, ownerUid);
  secrets.push(old.token, other.token);
  const member = uid => db.collection("members").doc(Buffer.from(uid).toString("base64url"));
  const access = { companyId, active: true, actions: ["readCompany"] };
  await member(other.uid).set(access);
  const choice = selection();
  const request = input(choice);
  const body = JSON.stringify(request);
  const attemptRef = db.collection("ownerConfirmationAttempts").doc(request.attemptId);
  const intentRef = db.collection("ownerConfirmationIntents").doc(request.intentDigest);
  async function empty() {
    const rows = await db.getAll(attemptRef, intentRef);
    assert(rows.every(r => !r.exists));
  }
  await t.test("both routes reject unauthenticated and ordinary office actors", async () => {
    for (const path of [start, confirm]) {
      await check(send(path, body), 401, "unauthorized");
      await check(send(path, body, other), 403, "forbidden");
    }
    await check(send(start, body, old), 403, "forbidden");
    await empty();
  });
  await t.test("method, exact path, query, media type, wire size and closed v2 shape", async () => {
    await check(send(start, undefined, old, { method: "GET" }), 404, "not_found");
    await check(send(confirm + "/", body, old), 404, "not_found");
    await check(send(start + "?company=other", body, old), 400, "invalid_request");
    await check(send(start, body, old, { headers: { "content-type": "text/plain" } }), 415, "unsupported_media_type");
    await check(send(start, body.padEnd(4097), old), 413, "payload_too_large");
    for (const invalid of [{ ...request, uid: ownerUid }, { ...request, intentVersion: 1 },
      { ...request, intentDigest: "short" }, { ...request, attemptId: "bad" }]) {
      await check(send(start, JSON.stringify(invalid), old), 400, "invalid_request");
    }
    await check(send(start, body.replace('"intentVersion":2', '"intentVersion":2,"intentVersion":2'), old), 400, "invalid_request");
    await check(send(start, JSON.stringify({ ...request, intentDigest: "a".repeat(64) }), old), 403, "forbidden");
    await empty();
  });
  await t.test("platform JSON parser rejects malformed input before the handler", async () => {
    const malformed = '{"x":' + malformedMarker + '}';
    const { response, data } = await send(start, malformed, old);
    assert.equal(response.status, 400);
    assert(Buffer.byteLength(data) < 4096);
    console.log("Pre-handler malformed JSON response", { status: response.status, bytes: Buffer.byteLength(data),
      contentType: response.headers.get("content-type"), cacheControl: response.headers.get("cache-control"),
      includesBodyMarker: data.includes(malformedMarker), includesBearerLiteral: data.includes("Bearer "),
      includesCompleteIssuedToken: secrets.some(value => data.includes(value)) });
    await empty();
  });
  await t.test("old office-owner opens, a fresh sign-in and continued office membership spend once", async () => {
    await member(ownerUid).set(access);
    assert.deepEqual(await check(send(start, body.padEnd(4096), old), 200), { responseVersion: 1, started: true });
    const row = (await attemptRef.get()).data();
    assert.deepEqual(Object.keys(row).sort(), ["bindingDigest", "startSecond"]);
    assert.match(row.bindingDigest, /^[a-f0-9]{64}$/u);
    assert.deepEqual((await intentRef.get()).data(), {});
    await check(send(confirm, body, old), 403, "forbidden");
    await delay(Math.max(0, (row.startSecond + 1) * 1000 - Date.now()) + 60);
    const fresh = await signIn(ownerSubject);
    assert.equal(fresh.uid, ownerUid);
    secrets.push(fresh.token);
    await member(ownerUid).update({ active: false });
    await check(send(confirm, body, fresh), 403, "forbidden");
    assert.deepEqual((await attemptRef.get()).data(), row);
    await member(ownerUid).set(access);
    const receipt = await check(send(confirm, body, fresh), 200);
    assert.deepEqual(receipt, { responseVersion: 1, action: "confirmWorkspacePair", intentVersion: 2, intentDigest: request.intentDigest });
    assert(matchesCurrentIntent(receipt, choice));
    assert(!matchesCurrentIntent(receipt, { ...choice, grantFetch: true }));
    await check(send(confirm, body, fresh), 403, "forbidden");
    await check(send(start, body, fresh), 403, "forbidden");
    assert.deepEqual((await attemptRef.get()).data(), {});
    assert.deepEqual((await intentRef.get()).data(), {});
  });
  await t.test("emulator application events are closed and contain no bearer credentials", async () => {
    const log = await readFile("firebase-debug.log", "utf8");
    assert(!secrets.some(value => log.includes(value)), "emulator debug log contains a synthetic credential");
    assert(log.includes("work_report_request") && log.includes("ownerWorkspaceConfirmation"));
    console.log("Platform debug diagnostic", { includesMalformedBodyMarker: log.includes(malformedMarker),
      includesBearerLiteral: log.includes("Bearer "), includesCompleteIssuedToken: secrets.some(value => log.includes(value)) });
  });
});
