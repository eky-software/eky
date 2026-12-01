import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { ProbeError } from "../src/probeContract.mjs";
import { verifiedUid } from "../src/infrastructure/firebase/probeIdentity.mjs";
import { recordOutcome } from "../src/probeEvents.mjs";
import { requestTransaction, withinRequestBudget } from "../src/requestBudget.mjs";
import { denialAlert } from "../test-support/denialAlert.mjs";

test("only verified denial outcomes contribute to one alert per continuous ten-minute incident", async () => {
  let notifications = 0;
  const consume = denialAlert(() => notifications++);
  const sink = time => event => consume(time, event);
  const credential = "Bearer synthetic.value.only";
  const verifyFailure = async code => {
    try {
      await verifiedUid({ async verifyIdToken() { throw Object.assign(Error("private provider detail"), { code }); } }, credential);
      assert.fail("expected rejection");
    } catch (error) {
      assert.ok(error instanceof ProbeError);
      return error;
    }
  };
  const invalid = await verifyFailure("auth/invalid-id-token");
  const expired = await verifyFailure("auth/id-token-expired");
  const outage = await verifyFailure("auth/internal-error");
  assert.equal(expired.code, "unauthorized");
  assert.equal(outage.code, "service_unavailable");
  for (let i = 0; i < 4; i++) recordOutcome("readCompany", invalid, sink(i));
  recordOutcome("readOwn", expired, sink(4));
  recordOutcome("readCompany", outage, sink(5));
  recordOutcome("readOwnAccess", undefined, sink(6));
  assert.equal(notifications, 0);
  recordOutcome("submitOwn", new ProbeError("app_check_invalid"), sink(7));
  assert.equal(notifications, 1);
  for (let i = 1; i <= 10; i++) recordOutcome("readOfficeAccess", new ProbeError("forbidden"), sink(i * 60_000));
  assert.equal(notifications, 1);
  for (let i = 0; i < 4; i++) recordOutcome("readCompany", invalid, sink(1_200_000 + i));
  assert.equal(notifications, 1, "The old event exactly ten minutes ago has expired");
  recordOutcome("readCompany", invalid, sink(1_200_004));
  assert.equal(notifications, 2);
  const events = [];
  recordOutcome("submitOwn", invalid, event => events.push(event));
  recordOutcome("untrusted route", invalid, event => events.push(event));
  assert.deepEqual(events, [{ message: "work_report_request", operation: "submitOwn", code: "unauthorized", severity: "WARNING", securityDenial: true }]);
});

test("expiration prevents a late Firestore callback from committing or starting another transaction", async () => {
  let finishRead, entered;
  const pendingRead = new Promise(resolve => { finishRead = resolve; });
  const enteredRead = new Promise(resolve => { entered = resolve; });
  let commits = 0, started = 0, reads = 0, done;
  const completed = new Promise(resolve => { done = resolve; });
  const db = { async runTransaction(callback) {
    started++;
    const result = await callback({ get() { reads++; entered(); return pendingRead; }, getAll() { reads++; } });
    commits++;
    return result;
  } };
  const response = withinRequestBudget(async () => {
    try {
      await requestTransaction(db, async tx => { await tx.get("first"); await tx.getAll("later"); });
    } finally {
      try { await requestTransaction(db, async () => {}); } finally { done(); }
    }
  }, 30);
  await enteredRead;
  await assert.rejects(response, { code: "service_unavailable" });
  finishRead();
  await completed;
  assert.equal(started, 1);
  assert.equal(reads, 1);
  assert.equal(commits, 0);
  assert.equal(await withinRequestBudget(() => requestTransaction(db, () => delay(0, "ok"))), "ok");
  assert.equal(commits, 1);
});
