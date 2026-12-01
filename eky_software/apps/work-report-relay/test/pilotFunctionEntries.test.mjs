import assert from "node:assert/strict";
import { test } from "node:test";
import * as access from "../src/pilot/index.mjs";
import * as submit from "../src/pilot/submit.mjs";
import * as owner from "../src/pilot/owner.mjs";
import { ownerWorkspaceHandler } from "../src/pilot/ownerHttp.mjs";
import { readPilotOwnerSettings } from "../src/pilot/ownerSettings.mjs";
import * as office from "../src/pilot/office.mjs";
import { officeCursorCodec } from "../src/pilot/officeCursorSecret.mjs";
import { officeReadRoute } from "../src/readCursor.mjs";
import * as demo from "../src/index.mjs";

test("each pilot source exposes only its own function and runtime account", () => {
  assert.deepEqual(Object.keys(demo), ["authorizationProbe", "ownerWorkspaceConfirmation"]);
  assert.deepEqual(demo.ownerWorkspaceConfirmation.__endpoint.httpsTrigger.invoker, ["private"]);
  assert.deepEqual(Object.keys(access), ["workerReportAccess"]);
  assert.deepEqual(Object.keys(submit), ["workerReportSubmit"]);
  assert.deepEqual(Object.keys(owner), ["ownerWorkspaceConfirmation"]);
  assert.deepEqual(Object.keys(office), ["officeReportRead"]);
  assert.deepEqual(office.officeReportRead.__endpoint.secretEnvironmentVariables.map(entry => entry.key), ["EKY_OFFICE_CURSOR_KEYRING"]);
  for (const fn of [demo.authorizationProbe, access.workerReportAccess, submit.workerReportSubmit, owner.ownerWorkspaceConfirmation]) {
    assert.deepEqual(fn.__endpoint.secretEnvironmentVariables ?? [], []);
  }
  for (const [fn, invoker, account] of [
    [access.workerReportAccess, "public", "EKY_PILOT_RUNTIME_ACCOUNT"],
    [submit.workerReportSubmit, "private", "EKY_PILOT_SUBMIT_ACCOUNT"],
    [office.officeReportRead, "private", "EKY_PILOT_OFFICE_ACCOUNT"],
    [owner.ownerWorkspaceConfirmation, "private", "EKY_PILOT_OWNER_ACCOUNT"]
  ]) {
    const endpoint = fn.__endpoint;
    assert.deepEqual(endpoint.httpsTrigger.invoker, [invoker]);
    assert.equal(endpoint.serviceAccountEmail.toString(), "params." + account);
    assert.deepEqual(endpoint.region, ["europe-north1"]);
    assert.equal(endpoint.minInstances, 0);
    assert.equal(endpoint.maxInstances, 2);
    assert.equal(endpoint.concurrency, 4);
    assert.equal(endpoint.timeoutSeconds, 30);
    assert.equal(endpoint.availableMemoryMb, 256);
  }
});

const project = "office-test";
const oldKey = ["old", Buffer.alloc(32, 1).toString("base64url")];
const nextKey = ["next", Buffer.alloc(32, 2).toString("base64url")];
const config = (active, entries) => JSON.stringify([project, active, entries]);

test("office revisions can verify each other's pages during rotation and retire the old key", () => {
  const first = officeCursorCodec(config("old", [oldKey, nextKey]), project);
  const second = officeCursorCodec(config("next", [oldKey, nextKey]), project);
  const retired = officeCursorCodec(config("next", [nextKey]), project);
  const position = { cloudReceivedAt: "2026-11-25T07:01:02.012345Z", reportId: "01234567-89ab-4def-8123-456789abcdef" };
  const context = { environmentId: project, companyId: "company-a", uid: "user-a", route: officeReadRoute };
  const oldCursor = first.sign(position, context, 1000);
  const newCursor = second.sign(position, context, 1001);
  assert.equal(second.verify(oldCursor, context, 1002).reportId, position.reportId);
  assert.equal(first.verify(newCursor, context, 1002).reportId, position.reportId);
  assert.equal(retired.verify(newCursor, context, 1002).reportId, position.reportId);
  assert.throws(() => retired.verify(oldCursor, context, 1002), { code: "invalid_cursor" });
  assert.throws(() => second.verify(oldCursor, { ...context, companyId: "company-b" }, 1002), { code: "invalid_cursor" });
});

test("missing, ambiguous and cross-project office keyrings fail closed", () => {
  for (const secret of [undefined, "{", JSON.stringify(["other-project", "old", [oldKey]]),
    config("old", []), config("missing", [oldKey]), config("old", [oldKey, oldKey]),
    config("old", [oldKey, ["next", oldKey[1]]]), config("old", [oldKey, nextKey, ["third", nextKey[1]]]),
    config("old", [["old", "broken"]]), config("old", [["old", "A".repeat(42) + "B"]])]) {
    assert.throws(() => officeCursorCodec(secret, project), { code: "service_unavailable" });
  }
});


test("owner routes preserve the v2 two-step contract and stay unavailable without a store", async () => {
  const body = { attemptId: "01234567-89ab-4def-8123-456789abcdef", intentVersion: 2,
    intentDigest: "a".repeat(64), intentContextDigest: "b".repeat(64) };
  let phase = "new";
  const store = {
    async start(intent, authorization) {
      assert.deepEqual(intent, body);
      assert.equal(authorization, "Bearer synthetic.office.value");
      assert.equal(phase, "new");
      phase = "started";
    },
    async confirm(intent, authorization) {
      assert.deepEqual(intent, body);
      assert.equal(authorization, "Bearer synthetic.fresh.value");
      assert.equal(phase, "started");
      phase = "confirmed";
      return { intentVersion: 2, intentDigest: body.intentDigest, action: "confirmWorkspacePair" };
    }
  };
  async function post(phase, token, getStore) {
    const path = "/v1/owner/workspace-confirmations/" + phase;
    const response = { headers: {},
      set(name, value) { this.headers[name] = value; return this; },
      status(code) { this.statusCode = code; return this; },
      end(text) { this.body = JSON.parse(text); },
      json(value) { this.body = value; }
    };
    await ownerWorkspaceHandler(getStore, () => {})({ method: "POST", path, originalUrl: path, rawBody: Buffer.from(JSON.stringify(body)),
      headersDistinct: { "content-type": ["application/json"], authorization: ["Bearer " + token] } }, response);
    assert.equal(response.headers["Cache-Control"], "no-store");
    return response;
  }
  for (const path of ["start", "confirm"]) {
    const closed = await post(path, "synthetic.placeholder.value");
    assert.equal(closed.statusCode, 503);
    assert.equal(closed.body.error.code, "service_unavailable");
  }
  const start = await post("start", "synthetic.office.value", () => store);
  assert.equal(start.statusCode, 200);
  assert.deepEqual(start.body, { responseVersion: 1, started: true });
  const confirmation = await post("confirm", "synthetic.fresh.value", () => store);
  assert.equal(confirmation.statusCode, 200);
  assert.deepEqual(confirmation.body, { responseVersion: 1, intentVersion: 2, intentDigest: body.intentDigest, action: "confirmWorkspacePair" });
  assert.equal(phase, "confirmed");
});

test("pilot owner uses the configured UID and observed project, independent of office membership", () => {
  const env = { EKY_PILOT_PROJECT: "owner-pilot", GCLOUD_PROJECT: "owner-pilot",
    EKY_PILOT_COMPANY: "company-a", EKY_PILOT_OWNER_UID: "synthetic-owner" };
  assert.deepEqual(readPilotOwnerSettings(env), { ownerUid: "synthetic-owner", projectId: "owner-pilot",
    environmentId: "owner-pilot", cloudCompanyId: "company-a" });
  for (const change of [{ EKY_PILOT_OWNER_UID: undefined }, { EKY_PILOT_OWNER_UID: " " },
    { EKY_PILOT_OWNER_UID: "owner@example.test" }, { EKY_PILOT_OWNER_UID: "a".repeat(129) },
    { EKY_PILOT_OWNER_UID: undefined, EKY_EMULATOR_OWNER_UID: "synthetic-owner" },
    { EKY_EMULATOR_OWNER_UID: "other" }, { EKY_EMULATOR_OWNER_COMPANY: "other" },
    { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" }, { GCLOUD_PROJECT: "another-project" },
    { GOOGLE_CLOUD_PROJECT: "another-project" }, { EKY_PILOT_COMPANY: undefined },
    { EKY_PILOT_PROJECT: "demo-owner", GCLOUD_PROJECT: "demo-owner" }]) {
    assert.throws(() => readPilotOwnerSettings({ ...env, ...change }), { code: "service_unavailable" });
  }
});
