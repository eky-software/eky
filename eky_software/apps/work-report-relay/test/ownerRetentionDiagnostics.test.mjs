import assert from "node:assert/strict";
import test from "node:test";
import { ownerRetentionTransport } from "../src/infrastructure/firebase/ownerRetentionTransport.mjs";
import { createOwnerRetentionBatch } from "../src/infrastructure/firebase/ownerRetentionBatch.mjs";
import { requireCompletedOwnerAttemptRetention } from "../src/ownerAttemptRetentionRun.mjs";
import { ownerRetentionHandler } from "../src/pilot/ownerRetentionHttp.mjs";

const project = "demo-local";
const parent = "projects/demo-local/databases/(default)/documents";
const id = "synthetic-attempt";
const digest = "a".repeat(64);
const stamp = "2026-01-01T00:00:00Z";
const paths = ["credential", "beginTransaction", "runQuery", "batchGet", "commit"];

for (const fault of [null, ...paths, "invalidCommitReceipt", "commitAndRollback", "rollback"]) {
  test(fault ?? "complete", async () => {
    const calls = [];
    const credential = {async getAccessToken() {
      calls.push("credential");
      if (fault === "credential") throw Error("synthetic-credential-error");
      return { access_token: "offline-placeholder" };
    }};
    const syntheticFetch = async (url, options) => {
      const method = url.split(":").at(-1);
      calls.push(method);
      if (method === fault || (fault === "commitAndRollback" && ["commit", "rollback"].includes(method))) return new Response("synthetic-private-upstream-detail", {status: 403});
      const body = JSON.parse(options.body);
      let result;
      switch (method) {
        case "beginTransaction":
          result = {transaction: "synthetic-transaction"};
          break;
        case "runQuery":
          result = fault === "rollback" ? [{readTime: stamp}] :
            [{document: {name: parent + "/ownerConfirmationAttempts/" + id,
              fields: {intentDigest: {stringValue: digest}}}}];
          break;
        case "batchGet":
          result = [{found: {name: parent + "/ownerConfirmationIntents/" + digest,
            fields: {attemptId: {stringValue: id}}}}];
          break;
        case "commit":
          assert.equal(body.writes.length, 2);
          result = {commitTime: stamp, writeResults: fault === "invalidCommitReceipt" ? [] :
            body.writes.map(() => ({updateTime: stamp}))};
          break;
        case "rollback":
          result = {};
          break;
        default: throw Error("unexpected local method");
      }
      return Response.json(result);
    };
    const warnings = [];
    const handler = ownerRetentionHandler(markStage => {
      const transport = ownerRetentionTransport(project, credential, syntheticFetch, markStage);
      return requireCompletedOwnerAttemptRetention({redactBatch: createOwnerRetentionBatch(project, transport)});
    }, event => warnings.push(event));
    const res = {set() {return this;}, status(code) {this.code = code; return this;},
      end(...args) { assert.deepEqual(args, []); this.ended = true; }};
    await handler({method: "POST", originalUrl: "/", headers: {}}, res);
    assert.equal(res.ended, true);
    assert.equal(res.code, fault ? 503 : 204);
    assert.deepEqual(warnings, fault ? [{event: "ownerAttemptCleanup.failed",
      stage: ["commitAndRollback", "invalidCommitReceipt"].includes(fault) ? "commit" : fault}] : []);
    if (!fault) assert.deepEqual(calls, paths);
    else if (["commitAndRollback", "invalidCommitReceipt"].includes(fault)) assert.deepEqual(calls, [...paths, "rollback"]);
    else if (fault === "rollback") assert.deepEqual(calls, [...paths.slice(0, 3), "rollback", "rollback"]);
    else {
      const index = paths.indexOf(fault);
      const expected = paths.slice(0, index + 1);
      if (index >= 2) expected.push("rollback");
      assert.deepEqual(calls, expected);
    }
  });
}

test("settings failure and unexpected stage emit only a fixed diagnostic", async () => {
  for (const [input, expected] of [[undefined, "settings"], ["synthetic-sensitive-input", "unknown"]]) {
    const warnings = [];
    const handler = ownerRetentionHandler(mark => {
      if (input) mark(input);
      throw Error("synthetic-private-exception");
    }, event => warnings.push(event));
    const res = {set() {return this;}, status(code) {assert.equal(code, 503); return this;},
      end(...args) { assert.deepEqual(args, []); }};
    await handler({method: "POST", originalUrl: "/", headers: {}}, res);
    assert.deepEqual(warnings, [{event: "ownerAttemptCleanup.failed", stage: expected}]);
  }
});

test("batch limit after successful writes is identified separately", async () => {
  const events = [];
  const handler = ownerRetentionHandler(mark => requireCompletedOwnerAttemptRetention({
    maxBatches: 1, redactBatch: async () => { mark("commit"); return 100; }
  }), event => events.push(event));
  const res = {set() {return this;}, status(code) {assert.equal(code, 503); return this;},
    end(...args) { assert.deepEqual(args, []); }};
  await handler({method: "POST", originalUrl: "/", headers: {}}, res);
  assert.deepEqual(events, [{event: "ownerAttemptCleanup.failed", stage: "batchLimit"}]);
});
