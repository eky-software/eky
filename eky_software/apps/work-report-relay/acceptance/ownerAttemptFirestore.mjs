import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createOwnerAttemptStore, ownerAttemptCollection, ownerIntentCollection } from "../src/infrastructure/firebase/ownerAttemptStore.mjs";
import { deleteClosedPilotOwnerReservations } from "../src/infrastructure/firebase/ownerAttemptRetention.mjs";
import { createOwnerRetentionBatch, ownerRetentionBatchSize } from "../src/infrastructure/firebase/ownerRetentionBatch.mjs";
import { ownerRetentionTransport } from "../src/infrastructure/firebase/ownerRetentionTransport.mjs";
import { runOwnerAttemptRetention } from "../src/ownerAttemptRetentionRun.mjs";
import { ownerAttemptLifetimeSeconds } from "../src/ownerConfirmation.mjs";
import { bindCloudPairIntent, pairIntentContextDigest, pairIntentVersion } from "../src/pairIntent.mjs";
import { demoProject } from "../src/probeContract.mjs";

// Guard the target before the SDK loads or a client is constructed.
assert.equal(process.env.GCLOUD_PROJECT, demoProject);
assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:[1-9][0-9]{3,4}$/u);
const openTransaction = ownerRetentionTransport(demoProject, { getAccessToken: async () => ({ access_token: "owner" }) },
  (googleUrl, options) => {
    const url = new URL(googleUrl);
    assert.equal(url.origin, "https://firestore.googleapis.com");
    return fetch("http://" + process.env.FIRESTORE_EMULATOR_HOST + url.pathname, options);
  });
const redactBatch = createOwnerRetentionBatch(demoProject, openTransaction);
const require = createRequire(import.meta.url);
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");
const settings = { projectId: demoProject, ownerUid: "synthetic-owner",
  environmentId: "synthetic-pilot", cloudCompanyId: "company-a" };
const startSecond = 200;
const authorization = "Bearer synthetic.owner.fixture";
const receipt = request => ({ action: "confirmWorkspacePair", intentVersion: 2, intentDigest: request.intentDigest });

async function messageFrom(source) {
  const [message] = await once(source, "message", { signal: AbortSignal.timeout(20000) });
  return message;
}

function sdkClaims(overrides = {}, onVerify = async () => {}) {
  return {
    async verifyIdToken(token, checkRevoked) {
      assert.equal(token, authorization.slice(7));
      assert.equal(checkRevoked, true);
      await onVerify();
      return { uid: settings.ownerUid, sub: settings.ownerUid, aud: demoProject,
        iss: "https://securetoken.google.com/" + demoProject, auth_time: startSecond + 1,
        firebase: { sign_in_provider: "google.com" }, ...overrides };
    }
  };
}

function requestFor() {
  const attemptId = randomUUID();
  const intentContextDigest = pairIntentContextDigest({ attemptId, cloudCompanyName: "Cloud A",
    workspaceId: "workspace-a", lineage: "lineage-a", localCompanyId: "local-a",
    localCompanyName: "Local A", runtimeGeneration: "run-a", bindingGeneration: "rev-a",
    officeActor: "actor-a", grantFetch: false });
  return { attemptId, intentVersion: pairIntentVersion, intentContextDigest,
    intentDigest: bindCloudPairIntent({ ...settings, intentContextDigest }) };
}

async function signInAtEmulator(subject) {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.match(host ?? "", /^127\.0\.0\.1:[1-9][0-9]{3,4}$/u);
  const postBody = new URLSearchParams({ providerId: "google.com",
    id_token: JSON.stringify({ sub: subject, email: subject + "@example.test", email_verified: true }) });
  const response = await fetch("http://" + host + "/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-local", {
    method: "POST", redirect: "error", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestUri: "http://localhost", returnSecureToken: true, postBody: postBody.toString() })
  });
  assert.equal(response.status, 200, "synthetic Google sign-in");
  const { localId, idToken } = await response.json();
  assert.ok(localId && idToken);
  return { uid: localId, bearer: "Bearer " + idToken };
}

function client() {
  const app = initializeApp({ projectId: demoProject }, randomUUID());
  const db = getFirestore(app);
  const store = (overrides = {}) => createOwnerAttemptStore({ db, settings,
    auth: sdkClaims(), now: () => (startSecond + 2) * 1000, ...overrides });
  return { db, auth: getAuth(app), store, close: async () => { await db.terminate(); await deleteApp(app); } };
}

function afterSnapshot(db, onRead) {
  return {
    collection: name => db.collection(name),
    getAll: async ref => {
      const result = await db.getAll(ref);
      await onRead();
      return result;
    },
    runTransaction: operation => db.runTransaction(operation)
  };
}

// Each child owns a separate Admin app, Firestore client, TCP channel and verifier.
// Both complete the first Firestore read before the parent releases them to spend.
if (process.argv.includes("--racer")) {
  const request = await messageFrom(process);
  const peer = client();
  try {
    const db = afterSnapshot(peer.db, async () => {
      const release = messageFrom(process);
      process.send("ready");
      assert.equal(await release, "consume");
    });
    const result = await peer.store({ db }).confirm(request, authorization);
    assert.deepEqual(result, receipt(request));
    process.send("confirmed");
  } catch (error) {
    if (error.code !== "forbidden") throw error;
    process.send("forbidden");
  } finally {
    await peer.close();
    process.disconnect();
  }
} else {
  await test("owner attempt Firestore emulator integration", async t => {
    const admin = client();
    t.after(() => admin.close());
    const service = admin.store();
    const ref = r => admin.db.collection(ownerAttemptCollection).doc(r.attemptId);
    const intentRef = r => admin.db.collection(ownerIntentCollection).doc(r.intentDigest);
    const member = uid => admin.db.collection("members").doc(Buffer.from(uid).toString("base64url"));
    const office = { active: true, companyId: settings.cloudCompanyId, actions: ["readCompany"] };
    await member(settings.ownerUid).set(office);
    const start = async (second = startSecond) => {
      const r = requestFor();
      await admin.store({ now: () => second * 1000, auth: sdkClaims({ auth_time: 100 }) }).start(r, authorization);
      return r;
    };
    const forbidden = action => assert.rejects(action, { code: "forbidden" });
    const pinned = async r => {
      assert.deepEqual((await ref(r).get()).data(), {});
      assert.deepEqual((await intentRef(r).get()).data(), {});
    };
    const pending = async r => {
      const record = (await ref(r).get()).data();
      assert.deepEqual(Object.keys(record).sort(), ["bindingDigest", "startSecond"]);
      assert.match(record.bindingDigest, /^[a-f0-9]{64}$/u);
      assert.deepEqual((await intentRef(r).get()).data(), {});
      return record;
    };

    await t.test("two-stage office-owner authorization with real Auth and Firestore emulators", async t => {
      const old = await signInAtEmulator("owner-two-phase");
      const other = await signInAtEmulator("office-two-phase");
      const owner = { ...settings, ownerUid: old.uid };
      const port = admin.store({ auth: admin.auth, settings: owner, now: Date.now });
      await member(other.uid).set(office);
      const count = async name => (await admin.db.collection(name).get()).size;
      const counts = () => Promise.all([ownerAttemptCollection, ownerIntentCollection].map(count));
      async function refused(bearer, code, verifier = port, cloud = owner) {
        const r = requestFor();
        r.intentDigest = bindCloudPairIntent({ ...cloud, intentContextDigest: r.intentContextDigest });
        const before = await counts();
        await assert.rejects(verifier.start(r, bearer), { code });
        assert.deepEqual(await counts(), before);
        assert.equal((await ref(r).get()).exists, false);
        assert.equal((await intentRef(r).get()).exists, false);
      }

      await t.test("non-owner office user, missing session and owner without membership leave zero reservations", async () => {
        await refused(other.bearer, "forbidden");
        await refused(undefined, "unauthorized");
        await refused(old.bearer, "forbidden");
      });
      await t.test("inactive, worker-only, mixed and wrong-company membership leave zero reservations", async () => {
        for (const fields of [{ active: false }, { actions: ["readOwn", "submitOwn"] },
          { actions: ["readCompany", "submitOwn"] }, { companyId: "company-b" }]) {
          await member(old.uid).set({ ...office, ...fields });
          await refused(old.bearer, "forbidden");
        }
        await member(old.uid).set(office);
      });
      await t.test("project mismatch and a future sign-in time leave zero reservations", async () => {
        const otherProject = { ...owner, projectId: "demo-other" };
        await refused(old.bearer, "forbidden", admin.store({ auth: admin.auth, settings: otherProject, now: Date.now }), otherProject);
        await refused(old.bearer, "forbidden", admin.store({ auth: admin.auth, settings: owner, now: () => 0 }));
      });
      await t.test("the same office owner's password session cannot start a Google confirmation", async () => {
        const password = randomUUID();
        await admin.auth.updateUser(old.uid, { password });
        const url = "http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST +
          "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local";
        const result = await fetch(url, { method: "POST", redirect: "error",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "owner-two-phase@example.test", password, returnSecureToken: true }) });
        assert.equal(result.status, 200);
        const { localId, idToken } = await result.json();
        assert.equal(localId, old.uid);
        await refused("Bearer " + idToken, "forbidden");
      });
      await t.test("existing session starts, a new Google login confirms only with a current office membership", async t => {
        // A password update can revoke prior sessions. Establish a valid Google office session first.
        const officeSession = await signInAtEmulator("owner-two-phase");
        const claims = await admin.auth.verifyIdToken(officeSession.bearer.slice(7), true);
        await delay(Math.max(0, (claims.auth_time + 1) * 1000 - Date.now()) + 50);
        const r = requestFor();
        await port.start(r, officeSession.bearer);
        const record = await pending(r);
        assert(claims.auth_time < record.startSecond);
        await t.test("unknown credentials cannot probe either existing or absent attempts via Firestore", async t => {
          const reads = t.mock.method(admin.db, "getAll");
          const transactions = t.mock.method(admin.db, "runTransaction");
          const checks = t.mock.method(admin.auth, "verifyIdToken");
          for (const target of [r, requestFor()]) {
            await assert.rejects(port.confirm(target, undefined), { status: 401, code: "unauthorized" });
            await assert.rejects(port.confirm(target, other.bearer), { status: 403, code: "forbidden" });
          }
          assert.equal(checks.mock.callCount(), 2);
          assert.equal(reads.mock.callCount(), 0);
          assert.equal(transactions.mock.callCount(), 0);
        });
        await forbidden(port.confirm(r, officeSession.bearer));
        await delay(Math.max(0, (record.startSecond + 1) * 1000 - Date.now()) + 50);
        const fresh = await signInAtEmulator("owner-two-phase");
        assert.equal(fresh.uid, old.uid);
        await member(old.uid).update({ active: false });
        await refused(fresh.bearer, "forbidden");
        await forbidden(port.confirm(r, fresh.bearer));
        assert.deepEqual(await pending(r), record);
        await member(old.uid).set(office);
        const verified = t.mock.method(admin.auth, "verifyIdToken");
        assert.deepEqual(await port.confirm(r, fresh.bearer), receipt(r));
        assert.equal(verified.mock.callCount(), 1);
        await forbidden(port.confirm(r, fresh.bearer));
        await pinned(r);
      });
      await t.test("revoked, disabled and deleted owner sessions leave zero reservations", async () => {
        await admin.auth.revokeRefreshTokens(old.uid);
        await refused(old.bearer, "session_revoked");
        await admin.auth.updateUser(old.uid, { disabled: true });
        await refused(old.bearer, "user_disabled");
        await admin.auth.deleteUser(old.uid);
        await refused(old.bearer, "user_unavailable");
      });
    });

    await t.test("two independently running server processes produce one receipt and reject replay", async t => {
      const r = await start();
      const racers = Array.from({ length: 2 }, () =>
        fork(fileURLToPath(import.meta.url), ["--racer"], { stdio: ["ignore", "inherit", "inherit", "ipc"] }));
      t.after(() => { for (const racer of racers) if (racer.exitCode === null) racer.kill(); });
      assert.notEqual(racers[0].pid, racers[1].pid);
      const exits = racers.map(racer => once(racer, "exit"));
      const ready = racers.map(messageFrom);
      racers.forEach(racer => racer.send(r));
      assert.deepEqual(await Promise.all(ready), ["ready", "ready"]);
      const results = racers.map(messageFrom);
      racers.forEach(racer => racer.send("consume"));
      assert.deepEqual((await Promise.all(results)).sort(), ["confirmed", "forbidden"]);
      assert.deepEqual(await Promise.all(exits), [[0, null], [0, null]]);
      await forbidden(service.confirm(r, authorization));
      await forbidden(service.start(r, authorization));
      await pinned(r);
    });

    await t.test("expired and freshened old logins cannot spend the attempt", async () => {
      const r = await start();
      await forbidden(admin.store({ now: () => (startSecond + 300) * 1000 }).confirm(r, authorization));
      for (const auth of [sdkClaims({ auth_time: startSecond, iat: startSecond + 2 }),
        sdkClaims({ uid: "office", sub: "office" }), sdkClaims({ firebase: { sign_in_provider: "password" } })]) {
        await forbidden(admin.store({ auth }).confirm(r, authorization));
      }
      await pending(r);
      assert.deepEqual(await service.confirm(r, authorization), receipt(r));
    });

    await t.test("an approval digest and its attempt ID can each be registered only once", async () => {
      const r = await start();
      const alias = { ...r, attemptId: randomUUID() };
      const otherIntent = { ...requestFor(), attemptId: r.attemptId };
      await forbidden(service.start(alias, authorization));
      await forbidden(service.start(otherIntent, authorization));
      assert.equal((await ref(alias).get()).exists, false);
      assert.equal((await intentRef(otherIntent).get()).exists, false);
      assert.deepEqual((await intentRef(r).get()).data(), {});
      assert.deepEqual(await service.confirm(r, authorization), receipt(r));
      await forbidden(service.start(alias, authorization));
    });

    await t.test("wrong company, project, environment, intent or attempt cannot spend the original", async () => {
      const r = await start();
      for (const changed of [{ cloudCompanyId: "company-b" }, { environmentId: "other" }, { projectId: "demo-other" }]) {
        const other = { ...settings, ...changed };
        const otherDigest = bindCloudPairIntent({ ...other, intentContextDigest: r.intentContextDigest });
        await forbidden(admin.store({ settings: other }).confirm({ ...r, intentDigest: otherDigest }, authorization));
      }
      await forbidden(service.confirm({ ...r, attemptId: randomUUID() }, authorization));
      await forbidden(service.confirm({ ...requestFor(), attemptId: r.attemptId }, authorization));
      await forbidden(service.confirm({ ...r, intentVersion: 1 }, authorization));
      await pending(r);
    });

    await t.test("a different configured owner with a valid same-company membership cannot spend the original", async () => {
      const r = await start();
      const ownerUid = "synthetic-rotated-owner";
      await member(ownerUid).set(office);
      const rotated = admin.store({ settings: { ...settings, ownerUid }, auth: sdkClaims({ uid: ownerUid, sub: ownerUid }) });
      await forbidden(rotated.confirm(r, authorization));
      await forbidden(rotated.start(r, authorization));
      await forbidden(rotated.start({ ...r, attemptId: randomUUID() }, authorization));
      await pending(r);
      assert.deepEqual(await service.confirm(r, authorization), receipt(r));
      await pinned(r);
    });

    await t.test("the current attempt and exact pending proof are reread after the authenticated snapshot", async () => {
      for (const changed of [{}, { startSecond: startSecond + 1 }, { bindingDigest: "c".repeat(64) },
        { ownerUid: "unexpected" }]) {
        const r = await start();
        const before = await pending(r);
        const replacement = Object.keys(changed).length === 0 ? {} : { ...before, ...changed };
        const db = afterSnapshot(admin.db, () => ref(r).set(replacement));
        await forbidden(admin.store({ db }).confirm(r, authorization));
        assert.deepEqual((await ref(r).get()).data(), replacement);
      }
    });

    await t.test("expiry inside Firestore read leaves the attempt pending", async () => {
      const r = await start();
      let readings = 0;
      const now = () => (++readings === 1 ? startSecond + 2 : startSecond + 300) * 1000;
      await forbidden(admin.store({ now }).confirm(r, authorization));
      assert(readings >= 2);
      await pending(r);
    });

    await t.test("a removed intent reservation is checked again in the spending transaction", async () => {
      const r = await start();
      const record = await pending(r);
      const db = afterSnapshot(admin.db, () => intentRef(r).delete());
      await forbidden(admin.store({ db }).confirm(r, authorization));
      assert.deepEqual((await ref(r).get()).data(), record);
    });

    async function legacyAttempt(state) {
      const request = requestFor();
      const { attemptId, ...binding } = request;
      const batch = admin.db.batch();
      batch.create(ref(request), { ...settings, ...binding, startSecond, state });
      batch.create(intentRef(request), { attemptId });
      await batch.commit();
      return request;
    }

    await t.test("an eligible legacy attempt consumes and erases its clear payload and cross-reference atomically", async () => {
      const r = await legacyAttempt("pending");
      assert.deepEqual(await service.confirm(r, authorization), receipt(r));
      await pinned(r);
      await forbidden(service.confirm(r, authorization));
      await forbidden(service.start({ ...r, attemptId: randomUUID() }, authorization));
    });

    await t.test("redaction expires unused attempts at five minutes, keeps their pins and leaves newer attempts usable", async () => {
      const expired = await start();
      const live = await start(startSecond + 1);
      const legacyPending = await legacyAttempt("pending");
      const legacyConsumed = await legacyAttempt("consumed");
      for (const target of [ref(legacyPending), intentRef(legacyPending)]) {
        // Use the wire format so these old literal field names are independent of SDK object conversion.
        const name = "projects/" + demoProject + "/databases/(default)/documents/" + target.path;
        const fields = { constructor: { stringValue: "old" }, toString: { stringValue: "old" },
          "legacy.note": { mapValue: { fields: { value: { stringValue: "old" } } } } };
        await openTransaction()("commit", { writes: [{ update: { name, fields },
          updateMask: { fieldPaths: ["constructor", "toString", "`legacy.note`"] }, currentDocument: { exists: true } }] });
      }
      const deadline = startSecond + ownerAttemptLifetimeSeconds;
      assert.equal(await redactBatch(deadline * 1000 - 1), 0);
      await pending(expired);
      const expiredStore = admin.store({ now: () => deadline * 1000,
        auth: sdkClaims({ auth_time: startSecond + 2 }) });
      await forbidden(expiredStore.confirm(expired, authorization));
      assert(await redactBatch(deadline * 1000) >= 3);
      for (const r of [expired, legacyPending, legacyConsumed]) {
        await pinned(r);
        await forbidden(expiredStore.confirm(r, authorization));
        await forbidden(expiredStore.start(r, authorization));
        await forbidden(expiredStore.start({ ...r, attemptId: randomUUID() }, authorization));
        await forbidden(expiredStore.start({ ...requestFor(), attemptId: r.attemptId }, authorization));
      }
      assert.equal(await redactBatch(deadline * 1000), 0);
      await pending(live);
      assert.deepEqual(await expiredStore.confirm(live, authorization), receipt(live));
      await pinned(live);
    });

    await t.test("redaction can win the race at expiry without releasing either key", async () => {
      const r = await start();
      const expiry = (startSecond + ownerAttemptLifetimeSeconds) * 1000;
      const db = afterSnapshot(admin.db, () => redactBatch(expiry));
      const transactions = t.mock.method(db, "runTransaction");
      let readings = 0;
      // The request fetched an unspent record before another server redacted it.
      const boundary = admin.store({ db, now: () => ++readings === 1 ? expiry - 1000 : expiry });
      await forbidden(boundary.confirm(r, authorization));
      assert.equal(transactions.mock.callCount(), 1);
      await pinned(r);
      await forbidden(boundary.start(r, authorization));
    });

    await t.test("lost transaction acknowledgement does not release a reservation or undo redaction", async () => {
      const r = requestFor();
      const db = afterSnapshot(admin.db, async () => {});
      db.runTransaction = async operation => {
        await admin.db.runTransaction(operation);
        throw new Error("synthetic transaction acknowledgement lost");
      };
      await assert.rejects(admin.store({ db, auth: sdkClaims({ auth_time: 100 }),
        now: () => startSecond * 1000 }).start(r, authorization), { code: "service_unavailable" });
      await pending(r);
      await forbidden(service.start(r, authorization));
      await assert.rejects(admin.store({ db }).confirm(r, authorization), { code: "service_unavailable" });
      await pinned(r);
      await forbidden(service.confirm(r, authorization));
    });

    await t.test("bounded sweeps drain expired data and closed pilot pins without touching membership", async () => {
      const rows = ownerRetentionBatchSize + 1;
      const batch = admin.db.batch();
      for (let i = 0; i < rows; i++) {
        const r = requestFor();
        batch.create(ref(r), { startSecond, bindingDigest: "a".repeat(64) });
        batch.create(intentRef(r), {});
      }
      await batch.commit();
      const pastAllAttempts = () => Date.now() + 86400_000;
      assert.equal(await redactBatch(pastAllAttempts()), ownerRetentionBatchSize);
      const leftover = await redactBatch(pastAllAttempts());
      assert(leftover > 0 && leftover < ownerRetentionBatchSize);
      assert.equal(await redactBatch(pastAllAttempts()), 0);
      assert.deepEqual(await deleteClosedPilotOwnerReservations(admin.db),
        { attempts: ownerRetentionBatchSize, intents: ownerRetentionBatchSize });
      const more = await deleteClosedPilotOwnerReservations(admin.db);
      assert(more.attempts > 0 && more.attempts < ownerRetentionBatchSize);
      assert(more.intents > 0 && more.intents < ownerRetentionBatchSize);
      assert.deepEqual(await deleteClosedPilotOwnerReservations(admin.db), { attempts: 0, intents: 0 });
      assert.deepEqual((await member(settings.ownerUid).get()).data(), office);
    });

    await t.test("retention runs distinguish backlog, partial failure and a verified drain", async () => {
      const deadline = (startSecond + ownerAttemptLifetimeSeconds) * 1000;
      const due = admin.db.collection(ownerAttemptCollection).where("startSecond", "==", startSecond);
      async function seedDue(size) {
        const batch = admin.db.batch();
        const requests = Array.from({ length: size }, requestFor);
        for (const r of requests) {
          batch.create(ref(r), { startSecond, bindingDigest: "a".repeat(64) });
          batch.create(intentRef(r), {});
        }
        await batch.commit();
        return requests;
      }

      const backlog = await seedDue(ownerRetentionBatchSize);
      const live = await start(startSecond + 1);
      assert.deepEqual(await runOwnerAttemptRetention({ redactBatch, now: () => deadline, maxBatches: 1 }),
        { status: "incomplete", code: "batch_limit" });
      assert.equal((await due.get()).size, 0);
      await pinned(backlog[0]);
      assert.deepEqual(await runOwnerAttemptRetention({ redactBatch, now: () => deadline, maxBatches: 1 }),
        { status: "complete", code: "drained" });
      await pending(live);

      await seedDue(2 * ownerRetentionBatchSize + 1);
      let transactions = 0;
      let clockReads = 0;
      async function loseSecondAcknowledgement(startedAt) {
        transactions += 1;
        const value = await redactBatch(startedAt);
        if (transactions === 2) throw new Error("lost acknowledgement with synthetic private details");
        return value;
      }
      assert.deepEqual(await runOwnerAttemptRetention({ redactBatch: loseSecondAcknowledgement, now: () => { clockReads += 1; return deadline; } }),
        { status: "failed", code: "store_unavailable" });
      assert.equal(transactions, 2);
      assert.equal(clockReads, 1);
      assert.equal((await due.get()).size, 1);
      assert.deepEqual(await runOwnerAttemptRetention({ redactBatch, now: () => deadline }),
        { status: "complete", code: "drained" });
      assert.equal((await due.get()).size, 0);
      await pending(live);
      await pinned(backlog[0]);
    });
  });
}
