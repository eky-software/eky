import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { ownerRetentionHandler } from "../src/pilot/ownerRetentionHttp.mjs";
import { ownerAttemptCleanup } from "../src/pilot/ownerRetention.mjs";
import { onRequest } from "firebase-functions/v2/https";

test("pilot cleanup exports a private single-concurrency entry with its own identity", () => {
  const definition = ownerAttemptCleanup.__endpoint;
  assert.deepEqual(definition.httpsTrigger.invoker, ["private"]);
  assert.deepEqual(definition.region, ["europe-north1"]);
  assert.equal(definition.serviceAccountEmail.toString(), "params.EKY_PILOT_OWNER_CLEANUP_ACCOUNT");
  assert.equal(definition.maxInstances, 1);
  assert.equal(definition.concurrency, 1);
});

test("empty scheduler POST returns success only after completion, other inputs never sweep", async t => {
  let runs = 0;
  let finish;
  const started = Promise.withResolvers();
  const wrapped = onRequest({invoker:"private"}, ownerRetentionHandler(async () => {
    runs++;
    if (runs === 1) {
      started.resolve();
      await new Promise(resolve => {finish = resolve;});
    }
    if (runs === 2) throw Error("synthetic-private-diagnostic");
  }));
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    req.rawBody = Buffer.concat(chunks);
    req.originalUrl = req.url;
    res.set = (key, value) => { res.setHeader(key, value); return res; };
    res.status = code => { res.statusCode = code; return res; };
    // Also exercise the actual pilot export with the local environment, which lacks
    // a trusted pilot project. No Admin SDK database may be opened in that case.
    const handler = req.headers["x-test-use-pilot-entry"] ? ownerAttemptCleanup : wrapped;
    await handler(req, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server,"listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  async function check(path, options, status) {
    const response = await fetch(base + path, options);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "");
  }
  await check("/", {method:"GET"}, 405);
  await check("/?company=other", {method:"POST"}, 404);
  await check("/extra", {method:"POST"}, 404);
  await check("/", {method:"POST",body:"ignored"}, 400);
  await check("/", {method:"POST", headers:{"x-test-use-pilot-entry":"yes"}}, 503);
  assert.equal(runs, 0);
  let acknowledged = false;
  const active = check("/", {method:"POST"}, 204).then(() => {acknowledged = true;});
  await started.promise;
  assert.equal(acknowledged, false);
  finish();
  await active;
  await check("/", {method:"POST"}, 503);
  await check("/", {method:"POST"}, 204);
  assert.equal(runs, 3);
});
