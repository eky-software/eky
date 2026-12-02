import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { assertLocalEmulatorProject, demoProject } from "../src/probeContract.mjs";
import { handleReportRequest } from "../src/probeHttp.mjs";
import { endpoint, firestoreHost, signIn } from "../test-support/emulatorClient.mjs";
import { startLoopbackProbe } from "../test-support/loopbackProbe.mjs";

const company = "security-boundary-company";
let worker, office, outsider, app, db, probeApp;
before(async () => {
  assertLocalEmulatorProject(process.env);
  app = initializeApp({ projectId: demoProject }, "boundary-fixture");
  db = getFirestore(app);
  [worker, office, outsider] = await Promise.all(["worker", "office", "outsider"].map(role => signIn("boundary-" + role)));
  for (const [actor, actions] of [[worker, ["submitOwn", "readOwn"]], [office, ["readCompany"]]]) {
    await db.collection("members").doc(Buffer.from(actor.uid).toString("base64url")).set({ companyId: company, active: true, actions });
  }
});
after(async () => { await Promise.all([app, probeApp].filter(Boolean).map(deleteApp)); });

const workerRoutes = ["/v1/me/report-access", "/v1/me/work-reports", "/v1/work-reports"];
function requestOptions(actor, path, proof) {
  const headers = { Authorization: `Bearer ${actor.token}` };
  if (!path.endsWith("report-access")) headers["X-Eky-Expected-Company"] = company;
  if (proof !== undefined) headers["X-Firebase-AppCheck"] = proof;
  if (path === "/v1/work-reports") {
    return { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}", redirect: "error" };
  }
  return { headers, redirect: "error" };
}

test("every worker route checks app identity before it reads data or spends quota", async () => {
  const beforeCounters = await db.collection(`companies/${company}/workReportRateLimits`).get();
  for (const path of workerRoutes) {
    for (const proof of [undefined, "invalid-demo-assertion", process.env.EKY_EMULATOR_OTHER_APP_PROOF]) {
      const options = requestOptions(worker, path, proof);
      options.headers["X-Platform"] = "desktop";
      const response = await fetch(endpoint + path, options);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, "app_check_invalid");
    }
  }
  const afterCounters = await db.collection(`companies/${company}/workReportRateLimits`).get();
  assert.equal(afterCounters.size, beforeCounters.size);
  const response = await fetch(endpoint + workerRoutes[0], requestOptions(outsider, workerRoutes[0], process.env.EKY_EMULATOR_APP_PROOF));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "forbidden");
});

test("client rules deny reads, queries and writes on relay and administrative collections", async () => {
  const paths = [
    "members", `companies/${company}/reports`, `companies/${company}/usedReportIds`,
    `companies/${company}/workReportRateLimits`, "officeReadAudit", "membershipAudit"
  ];
  for (const path of paths) {
    const doc = db.collection(path).doc("boundary-rules-fixture");
    await doc.set({ fixture: true });
    const base = `http://${firestoreHost}/v1/projects/${demoProject}/databases/(default)/documents/${path}`;
    for (const actor of [office, worker]) {
      const headers = { Authorization: `Bearer ${actor.token}`, "Content-Type": "application/json" };
      for (const [url, options] of [
        [base + "/" + doc.id, {}], [base, {}],
        [base + "/" + doc.id, { method: "PATCH", body: JSON.stringify({ fields: { fixture: { booleanValue: false } } }) }]
      ]) {
        const response = await fetch(url, { ...options, headers, redirect: "error" });
        assert.equal(response.status, 403);
        await response.body.cancel();
      }
    }
    assert.deepEqual((await doc.get()).data(), { fixture: true });
  }
});

test("unavailable app verification and Auth return a temporary error before admission", async t => {
  const probe = await startLoopbackProbe(t);
  probeApp = probe.app;
  const path = "/v1/me/report-access";
  const options = requestOptions(worker, path, process.env.EKY_EMULATOR_APP_PROOF);
  const counters = db.collection(`companies/${company}/workReportRateLimits`);
  const readCounters = async () => (await counters.get()).docs.map(doc => [doc.id, doc.data()]);
  const beforeCounters = await readCounters();
  const check = async () => {
    const response = await fetch(probe.baseUrl + path, options);
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), ["error", "responseVersion"]);
    assert.equal(body.error.code, "service_unavailable");
  };
  const saved = process.env.EKY_EMULATOR_APP_PROOF;
  delete process.env.EKY_EMULATOR_APP_PROOF;
  try { await check(); } finally { process.env.EKY_EMULATOR_APP_PROOF = saved; }
  t.mock.method(getAuth(probeApp), "verifyIdToken", async () => { throw Error("unavailable auth fixture"); });
  await check();
  assert.deepEqual(await readCounters(), beforeCounters);
});

test("a failing technical log sink preserves the actual office page and its mandatory audit", async t => {
  const original = process.env.FUNCTIONS_EMULATOR;
  process.env.FUNCTIONS_EMULATOR = "true";
  t.after(() => {
    if (original === undefined) delete process.env.FUNCTIONS_EMULATOR;
    else process.env.FUNCTIONS_EMULATOR = original;
  });
  const path = "/v1/office/work-reports";
  const headers = { "x-eky-expected-company": company, authorization: "Bearer " + office.token };
  const request = { path, originalUrl: path, method: "GET", get: name => headers[name.toLowerCase()],
    headersDistinct: { authorization: [headers.authorization] } };
  let status, payload;
  const response = {
    set() {}, status(value) { status = value; return this; }, end(body) { payload = JSON.parse(body); }
  };
  const events = [];
  await handleReportRequest(request, response, { emit(event) { events.push(event); throw Error("unavailable sink"); } });
  assert.equal(status, 200);
  assert.deepEqual(payload.items, []);
  assert.deepEqual(events, [{ severity: "INFO", message: "work_report_request", operation: "readCompany", code: "ok", securityDenial: false }]);
  const audit = await db.collection("officeReadAudit").where("companyId", "==", company).get();
  assert.equal(audit.size, 1);
  assert.equal(audit.docs[0].get("reportCount"), 0);
});
