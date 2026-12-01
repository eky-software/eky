import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { officeReportHandler } from "../src/pilot/officeHttp.mjs";
import { createReadCursorCodec, officeReadRoute } from "../src/readCursor.mjs";
import { readFile } from "node:fs/promises";
import { workerSubmitHandler } from "../src/pilot/workerSubmitHttp.mjs";
import { before, after, test } from "node:test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getAppCheck } from "firebase-admin/app-check";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { assertLocalEmulatorProject, demoProject } from "../src/probeContract.mjs";
import { workerAccessPath, workerAccessHandler } from "../src/pilot/workerAccessHttp.mjs";
import { readPilotSettings } from "../src/pilot/workerFunction.mjs";
import * as pilot from "../src/pilot/index.mjs";
import { endpoint, signIn } from "../test-support/emulatorClient.mjs";

const companyId = "worker-access-fixture";
const appId = "1:123:android:abc123";
const proof = "example.signed.fixture";
let app, auth, db, identity, member;
before(async () => {
  assertLocalEmulatorProject(process.env);
  app = initializeApp({ projectId: demoProject }, "worker-access-test");
  auth = getAuth(app);
  db = getFirestore(app);
  identity = await signIn("worker-access-pilot-fixture");
  member = db.collection("members").doc(Buffer.from(identity.uid).toString("base64url"));
});
after(async () => { if (app) await deleteApp(app); });

function check({ method = "GET", url = workerAccessPath, headers = {}, rawBody, verifier, buildHandler = workerAccessHandler, projectId = demoProject, pilotCompany = companyId, getCursorCodec } = {}) {
  const settings = { projectId, companyId: pilotCompany, appId };
  // Only this fixture supplies a successful verification result. The pilot export uses the Admin SDK.
  const appCheck = verifier ?? { verifyToken: async value => {
    assert.equal(value, proof);
    return { appId };
  } };
  const events = [];
  const handler = buildHandler(() => ({ settings, db, auth, appCheck, getCursorCodec }), event => events.push(event));
  const request = { method, path: url.split("?")[0], originalUrl: url, rawBody,
    headersDistinct: { authorization: ["Bearer " + identity.token], "x-firebase-appcheck": [proof], ...headers } };
  const response = {
    headers: {},
    set(key, value) { this.headers[key] = value; return this; },
    status(value) { this.statusCode = value; return this; },
    end(value) { this.data = JSON.parse(value); },
    json(value) { this.data = value; }
  };
  return handler(request, response).then(() => {
    assert.equal(response.headers["Cache-Control"], "no-store");
    assert.equal(events.length, 1);
    assert.deepEqual(Object.keys(events[0]).sort(), ["code","message","operation","securityDenial","severity"]);
    if (response.statusCode !== 200) assert.deepEqual(Object.keys(response.data).sort(), ["error","responseVersion"]);
    return response;
  });
}

test("pilot export and config exclude demo services and require explicit app, company and project", () => {
  assert.deepEqual(Object.keys(pilot), ["workerReportAccess"]);
  const env = { GCLOUD_PROJECT: "sample-pilot", EKY_PILOT_PROJECT: "sample-pilot",
    EKY_PILOT_ANDROID_APP_ID: appId, EKY_PILOT_COMPANY: companyId };
  assert.equal(readPilotSettings(env).projectId, env.GCLOUD_PROJECT);
  for (const diff of [{ GCLOUD_PROJECT: undefined }, { GOOGLE_CLOUD_PROJECT: "another-project" },
    { EKY_PILOT_ANDROID_APP_ID: "android" }, { EKY_PILOT_COMPANY: "" },
    { EKY_PILOT_PROJECT: demoProject, GCLOUD_PROJECT: demoProject },
    ...["FUNCTIONS_EMULATOR","FIREBASE_AUTH_EMULATOR_HOST","FIRESTORE_EMULATOR_HOST",
      "FIREBASE_EMULATOR_HUB","EKY_EMULATOR_APP_PROOF","EKY_EMULATOR_OTHER_APP_PROOF"].map(k => ({ [k]: "set" }))]) {
    assert.throws(() => readPilotSettings({ ...env, ...diff }), { code: "service_unavailable" });
  }
});

test("pilot rejects other methods, routes and client context before token verification", async () => {
  const verifier = { verifyToken() { assert.fail("Unexpected token verification"); } };
  for (const [input,status] of [
    [{ method: "POST" },404], [{ method: "HEAD" },404], [{ url: "/v1/work-reports" },404],
    [{ url: workerAccessPath + "?companyId=another" },400], [{ headers: { "x-eky-expected-company": [companyId] } },400],
    [{ headers: { "x-eky-work-report-cursor": ["any"] } },400], [{ rawBody: Buffer.from("{}") },400],
    [{ headers: { "transfer-encoding": ["chunked"] } },400]
  ]) assert.equal((await check({ ...input, verifier })).statusCode, status);
});

test("pilot rejects missing, duplicated, invalid, expired and other-app proof including actual SDK rejection", async () => {
  for (const values of [[], [proof,proof], ["not-a-jwt"]]) {
    assert.equal((await check({ headers: { "x-firebase-appcheck": values } })).data.error.code,"app_check_invalid");
  }
  const invalid = await check({ verifier: getAppCheck(app) });
  assert.equal(invalid.statusCode,403);
  assert.equal(invalid.data.error.code,"app_check_invalid");
  for (const verifier of [{ verifyToken: async () => ({ appId: appId + "1" }) },
    { verifyToken: async () => { throw Object.assign(new Error(), { code: "app-check/app-check-token-expired" }); } }]) {
    assert.equal((await check({ verifier })).data.error.code, "app_check_invalid");
  }
  assert.equal((await check({ verifier: { verifyToken: async () => { throw new Error("internal"); } } })).statusCode,503);
});

test("pilot reads only active worker membership in the designated company and reserves its read quota", async () => {
  const counters = id => db.collection("companies").doc(id).collection("workReportRateLimits");
  const other = companyId + "-other";
  const actions = ["submitOwn","readOwn"];
  await member.delete();
  assert.equal((await check()).data.error.code,"forbidden");
  for (const value of [{ active: false, companyId, actions },{ active: true, companyId: other, actions },
    { active: true, companyId, actions: ["readCompany"] }]) {
    await member.set(value);
    assert.equal((await check()).data.error.code,"forbidden");
  }
  await member.set({ companyId, active: true, actions });
  assert.equal((await check({ headers: { authorization: [] } })).data.error.code,"unauthorized");
  assert.equal((await check({ headers: { authorization: ["Bearer invalid","Bearer invalid"] } })).statusCode,401);
  assert.equal((await counters(other).get()).size,0);
  assert.equal((await counters(companyId).get()).size,0);
  const allowed = await check();
  assert.equal(allowed.statusCode,200);
  assert.deepEqual(allowed.data, { responseVersion: 1, source: { environmentId: demoProject,
    firebaseProjectId: demoProject, cloudCompanyId: companyId }, uid: identity.uid, actions });
  assert.equal((await counters(companyId).get()).size,4);
  assert.equal((await db.collection("companies").doc(companyId).collection("reports").get()).size,0);
  await auth.updateUser(identity.uid,{disabled:true});
  assert.equal((await check()).data.error.code,"user_disabled");
});

test("pilot submission preserves the server environment, original content and receipt across retries", async () => {
  await auth.updateUser(identity.uid, { disabled: false });
  const projectId = "synthetic-pilot-source";
  const bytes = await readFile(new URL("./fixtures/bathroom.json", import.meta.url));
  const report = JSON.parse(bytes);
  const company = db.collection("companies").doc(companyId);
  const reports = company.collection("reports");
  const headers = { "content-type": ["application/json; charset=utf-8"], "x-eky-expected-company": [companyId] };
  const submit = (changes = {}) => check({ method: "POST", url: "/v1/work-reports", buildHandler: workerSubmitHandler,
    projectId, rawBody: bytes, headers, ...changes });
  await member.set({ active: true, companyId, actions: ["submitOwn", "readOwn"] });
  assert.equal((await submit({ headers: { ...headers, "x-firebase-appcheck": [] } })).data.error.code, "app_check_invalid");
  assert.equal((await submit({ headers: { ...headers, authorization: [] } })).statusCode, 401);
  assert.equal((await submit({ headers: { ...headers, "x-eky-expected-company": ["wrong-company"] } })).statusCode, 403);
  assert.equal((await submit({ headers: { ...headers, "content-encoding": ["gzip"] } })).statusCode, 415);
  assert.equal((await submit({ rawBody: Buffer.alloc(256 * 1024 + 1) })).statusCode, 413);
  await member.set({ active: true, companyId: "another-fixture", actions: ["submitOwn"] });
  assert.equal((await submit()).statusCode, 403);
  await member.set({ active: true, companyId, actions: ["readCompany"] });
  assert.equal((await submit()).statusCode, 403);
  assert.equal((await reports.get()).size, 0);
  await member.set({ active: true, companyId, actions: ["submitOwn", "readOwn"] });
  const first = await submit();
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.data.source, { environmentId: projectId, cloudCompanyId: companyId });
  assert.equal(first.data.reportId, report.reportId);
  assert.equal(first.data.receipt.submittedByUid, identity.uid);
  assert.match(first.data.receipt.cloudReceivedAt, /\.\d{6}Z$/u);
  const second = await submit();
  assert.equal(second.statusCode, 200);
  assert.deepEqual(second.data, first.data);
  assert.equal((await submit({ rawBody: Buffer.from(JSON.stringify({ ...report, title: "Different title" })) })).statusCode, 409);
  assert.equal((await reports.get()).size, 1);
  assert.deepEqual((await reports.doc(report.reportId).get()).data().report, report);
  assert.equal((await company.collection("usedReportIds").get()).size, 1);

  const office = await signIn("submission-office-reader");
  const officeMembership = db.collection("members").doc(Buffer.from(office.uid).toString("base64url"));
  await officeMembership.set({ active: true, companyId, actions: ["readCompany"] });
  const readOffice = (token, expectedCompany) => fetch(endpoint + "/v1/office/work-reports", {
    headers: { Authorization: "Bearer " + token, "X-Eky-Expected-Company": expectedCompany }, redirect: "error"
  });
  for (let fetchNumber = 0; fetchNumber < 2; fetchNumber++) {
    const response = await readOffice(office.token, companyId);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).items, [{ report, receipt: first.data.receipt }]);
  }
  assert.equal((await readOffice(office.token, "another-fixture")).status, 403);
  assert.equal((await readOffice(identity.token, companyId)).status, 403);
});

test("office pilot checks its company and identity for each page and signs cursors in the configured environment", async () => {
  const pilotCompany = "office-page-fixture";
  const projectId = "office-pilot-fixture";
  const office = await signIn("office-pilot-reader");
  const officeMember = db.collection("members").doc(Buffer.from(office.uid).toString("base64url"));
  await officeMember.set({ active: true, companyId: pilotCompany, actions: ["readCompany"] });
  const company = db.collection("companies").doc(pilotCompany);
  const fixture = JSON.parse(await readFile(new URL("./fixtures/bathroom.json", import.meta.url)));
  const reportIds = Array.from({ length: 21 }, () => randomUUID()).sort();
  const batch = db.batch();
  const cloudReceivedAt = Timestamp.now();
  for (const reportId of reportIds) {
    batch.create(company.collection("reports").doc(reportId), {
      report: { ...fixture, reportId }, submittedByUid: identity.uid, cloudReceivedAt
    });
    batch.create(company.collection("usedReportIds").doc(reportId), { schemaVersion: 1 });
  }
  await batch.commit();
  const codec = createReadCursorCodec({ activeKid: "fixture", keys: new Map([["fixture",randomBytes(32)]]) });
  const headers = { authorization: ["Bearer " + office.token], "x-firebase-appcheck": undefined };
  const call = (url, extraHeaders = {}, options = {}) => check({
    buildHandler: officeReportHandler, projectId, pilotCompany, getCursorCodec: () => codec, url,
    headers: { ...headers, ...extraHeaders }, ...options
  });
  const accessPath = "/v1/office/report-access";
  const companyHeader = { "x-eky-expected-company": [pilotCompany] };
  const audit = db.collection("officeReadAudit").where("companyId", "==", pilotCompany);
  const access = await call(accessPath);
  assert.deepEqual(access.data, { responseVersion: 1, source: { environmentId: projectId, firebaseProjectId: projectId,
    cloudCompanyId: pilotCompany }, uid: office.uid, actions: ["readCompany"] });
  assert.equal((await call(accessPath, companyHeader)).statusCode, 400);
  assert.equal((await call(officeReadRoute, companyHeader, { method: "HEAD" })).statusCode, 404);
  assert.equal((await call(officeReadRoute)).statusCode, 400);
  assert.equal((await call(officeReadRoute, { "x-eky-expected-company": ["wrong"] })).statusCode, 403);
  assert.equal((await call(officeReadRoute, { ...companyHeader, authorization: [] })).statusCode, 401);
  const first = await call(officeReadRoute, companyHeader);
  assert.deepEqual(first.data.source, { environmentId: projectId, cloudCompanyId: pilotCompany });
  assert.deepEqual(first.data.items.map(item => item.report.reportId), reportIds.slice(0,20));
  assert.ok(first.data.nextCursor);
  const continuation = { ...companyHeader, "x-eky-work-report-cursor": [first.data.nextCursor] };
  assert.equal((await call(officeReadRoute, continuation, { projectId: demoProject })).data.error.code,"invalid_cursor");
  const next = await call(officeReadRoute, continuation);
  assert.deepEqual(next.data.items, [{ report: { ...fixture, reportId: reportIds[20] }, receipt: first.data.items[0].receipt }]);
  assert.equal(next.data.nextCursor, null);
  await officeMember.update({ actions: ["readOwn", "submitOwn"] });
  assert.equal((await call(officeReadRoute, continuation)).statusCode, 403);
  assert.equal((await call(accessPath)).statusCode, 403);
  assert.equal((await audit.get()).size, 2);
});
