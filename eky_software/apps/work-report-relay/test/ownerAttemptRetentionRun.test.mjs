import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createOwnerRetentionBatch, ownerRetentionBatchSize } from "../src/infrastructure/firebase/ownerRetentionBatch.mjs";
import { requireCompletedOwnerAttemptRetention, runOwnerAttemptRetention } from "../src/ownerAttemptRetentionRun.mjs";

test("owner retention rejects out-of-range budgets before accessing the database", async () => {
  const redactBatch = () => assert.fail("unexpected database access");
  for (const options of [{ maxBatches: 0 }, { maxBatches: 11 },
    { budgetMs: 0 }, { budgetMs: 15_001 }, { budgetMs: 3.5 }]) {
    assert.deepEqual(await runOwnerAttemptRetention({ redactBatch, ...options }),
      { status: "failed", code: "invalid_limits" });
  }
});

test("owner retention returns a safe failure signal when the database throws", async () => {
  const redactBatch = () => { throw new Error("synthetic private details"); };
  assert.deepEqual(await runOwnerAttemptRetention({ redactBatch }), { status: "failed", code: "store_unavailable" });
});

function delayedBatch(part) {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const calls = [];
  const project = "demo-eky-work-reports";
  const prefix = "projects/" + project + "/databases/(default)/documents/ownerConfirmationAttempts/";
  const batch = createOwnerRetentionBatch(project, () => async (method, body) => {
    calls.push(method);
    if (method === part) {
      entered.resolve();
      await release.promise;
    }
    if (method === "beginTransaction") return { transaction: "fixture" };
    if (method === "runQuery") return Array.from({ length: ownerRetentionBatchSize }, (_, i) =>
      ({ document: { name: prefix + i, fields: part === "runQuery" ? { intentDigest: { stringValue: "a".repeat(64) } } : {} } }));
    if (method === "commit") return { commitTime: "2020-01-01T00:00:00Z", writeResults: body.writes.map(() => ({updateTime:"2020-01-01T00:00:00Z"})) };
    return {};
  });
  return { entered: entered.promise, release: release.resolve, finished: finished.promise, calls,
    redactBatch: async now => { try { return await batch(now); } finally { finished.resolve(); } } };
}

for (const part of ["runQuery", "commit"]) {
  test("timeout during " + part + " prevents another read, write or batch", async t => {
    t.mock.method(performance, "now", () => 0);
    const stalled = delayedBatch(part);
    t.after(stalled.release);
    const run = requireCompletedOwnerAttemptRetention({ redactBatch: stalled.redactBatch, budgetMs: 25 });
    const failed = assert.rejects(run, { status: "incomplete", code: "time_budget",
      message: "owner_attempt_retention_time_budget" });
    await stalled.entered;
    await failed;
    stalled.release();
    await stalled.finished;
    await setImmediate();
    assert.deepEqual(stalled.calls, ["beginTransaction", "runQuery", part === "commit" ? "commit" : "rollback"]);
  });
}

test("the job entry rejects non-drained results using a closed error and resolves a drain", async () => {
  await assert.rejects(requireCompletedOwnerAttemptRetention({ redactBatch: () => ownerRetentionBatchSize, maxBatches: 1 }),
    { status: "incomplete", code: "batch_limit", message: "owner_attempt_retention_batch_limit" });
  await assert.rejects(requireCompletedOwnerAttemptRetention({ redactBatch: () => { throw new Error("synthetic private details"); } }),
    { status: "failed", code: "store_unavailable", message: "owner_attempt_retention_store_unavailable" });
  assert.deepEqual(await requireCompletedOwnerAttemptRetention({ redactBatch: () => 0 }), { status: "complete", code: "drained" });
});

test("an incomplete query or commit never confirms a drain", async () => {
  for (const [page, receipt] of [
    [[], {}], [[{error:{code:13}}], {}],
    [[{readTime:"fixture"}], {}],
    [[{document:{name:"projects/demo-eky-work-reports/databases/(default)/documents/ownerConfirmationAttempts/a"}}], {}],
    [[{document:{name:"projects/demo-eky-work-reports/databases/(default)/documents/ownerConfirmationAttempts/a"}}],
      {commitTime:"2020-01-01T00:00:00Z",writeResults:[]}]
  ]) {
    const calls = [];
    const redactBatch = createOwnerRetentionBatch("demo-eky-work-reports", () => async method => {
      calls.push(method);
      if (method === "beginTransaction") return {transaction:"fixture"};
      if (method === "runQuery") return page;
      return receipt;
    });
    assert.deepEqual(await runOwnerAttemptRetention({redactBatch}), {status:"failed",code:"store_unavailable"});
    assert.equal(calls.at(-1), "rollback");
  }
});

test("the Firestore read observes deadline cancellation and rollback reuses its credential", async () => {
  const { ownerRetentionTransport } = await import("../src/infrastructure/firebase/ownerRetentionTransport.mjs");
  const calls = [];
  let credentials = 0;
  let expire;
  const controller = new AbortController();
  const open = ownerRetentionTransport("demo-eky-work-reports",
    { async getAccessToken() { credentials++; return {access_token:"fixture"}; } },
    async (url, options) => {
      const method = url.split(":").at(-1);
      calls.push(method);
      if (method === "runQuery") {
        assert.equal(options.signal, controller.signal);
        return new Promise((_, reject) => {
          options.signal.addEventListener("abort", () => reject(new Error("cancelled")), {once:true});
          expire();
        });
      }
      if (method === "rollback") {
        assert.notEqual(options.signal, controller.signal);
        assert.equal(options.signal.aborted, false);
      }
      return Response.json(method === "beginTransaction" ? {transaction:"fixture"} : {});
    });
  const readStarted = new Promise(resolve => { expire = resolve; });
  const result = createOwnerRetentionBatch("demo-eky-work-reports", open)(0, controller.signal);
  await readStarted;
  controller.abort();
  await assert.rejects(result, /cancelled/);
  assert.deepEqual(calls, ["beginTransaction","runQuery","rollback"]);
  assert.equal(credentials, 1);
});
