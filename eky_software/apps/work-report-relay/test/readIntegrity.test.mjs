import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { assertLocalEmulators, demoProject } from '../src/probeContract.mjs';
import { endpoint, signIn } from '../test-support/emulatorClient.mjs';
import { startLoopbackProbe } from '../test-support/loopbackProbe.mjs';

const ownRead = '/v1/me/work-reports';
const officeRead = '/v1/office/work-reports';
const submit = '/v1/work-reports';
const firestoreAborted = 10;
const reportFixture = JSON.parse(await readFile(new URL('./fixtures/message.json', import.meta.url), 'utf8'));
const receivedAtSecond = Math.floor(Date.now() / 1_000) - 60;
const cursorVariables = {
  originalKey: 'EKY_EMULATOR_CURSOR_KEY',
  nextKey: 'EKY_EMULATOR_CURSOR_NEXT_KEY',
  activeKid: 'EKY_EMULATOR_CURSOR_ACTIVE_KID',
};
let app, db, probeApp, worker, office, company;
let scenario = 0;

function member(identity) {
  return db.collection('members').doc(Buffer.from(identity.uid).toString('base64url'));
}

function companyRef(companyId = company) {
  return db.collection('companies').doc(companyId);
}

function call(identity, path, { baseUrl = endpoint, cursor, report } = {}) {
  const headers = {
    Authorization: `Bearer ${identity.token}`,
    'X-Eky-Expected-Company': company,
  };
  if (path !== officeRead) headers['X-Firebase-AppCheck'] = process.env.EKY_EMULATOR_APP_PROOF;
  if (cursor !== undefined) headers['X-Eky-Work-Report-Cursor'] = cursor;
  if (report !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(baseUrl + path, {
    method: report === undefined ? 'GET' : 'POST',
    headers,
    body: report === undefined ? undefined : JSON.stringify(report),
    redirect: 'error',
  });
}

async function readPage(identity, path, options) {
  const response = await call(identity, path, options);
  assert.equal(response.status, 200);
  return response.json();
}

async function denied(response, status, code, cursor) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('retry-after'), null);
  const body = await response.text();
  if (cursor) assert.ok(!body.includes(cursor), 'The response does not echo the cursor');
  const parsed = JSON.parse(body);
  assert.deepEqual(Object.keys(parsed).sort(), ['error', 'responseVersion']);
  assert.equal(parsed.responseVersion, 1);
  assert.deepEqual(Object.keys(parsed.error).sort(), ['code', 'message']);
  assert.equal(parsed.error.code, code);
}

function row(number, micros = number * 100) {
  const reportId = `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
  return { report: { ...reportFixture, reportId }, micros };
}

function seedRows(batch, rows) {
  for (const { report, micros } of rows) {
    batch.create(companyRef().collection('reports').doc(report.reportId), {
      report,
      submittedByUid: worker.uid,
      cloudReceivedAt: new Timestamp(receivedAtSecond, micros * 1_000),
    });
    batch.create(companyRef().collection('usedReportIds').doc(report.reportId), { schemaVersion: 1 });
  }
}

function assertRows(page, rows) {
  assert.deepEqual(page.items.map(({ report }) => report.reportId), rows.map(({ report }) => report.reportId));
}

function stageCursorRevision(configuration) {
  for (const [field, variable] of Object.entries(cursorVariables)) {
    if (configuration[field] === undefined) delete process.env[variable];
    else process.env[variable] = configuration[field];
  }
}

function preserveCursorEnvironment(t) {
  const configuration = Object.fromEntries(
    Object.entries(cursorVariables).map(([field, variable]) => [field, process.env[variable]]),
  );
  t.after(() => stageCursorRevision(configuration));
  return configuration;
}

function cursorExpiry(cursor, kid) {
  assert.ok(typeof cursor === 'string', 'The page has a continuation cursor');
  const [, keyId, encodedPayload] = cursor.split('.');
  assert.equal(keyId, kid);
  return JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'))[0];
}

async function auditCount() {
  return (await db.collection('officeReadAudit').where('companyId', '==', company).get()).size;
}

before(async () => {
  assertLocalEmulators({ ...process.env, FUNCTIONS_EMULATOR: 'true' });
  app = initializeApp({ projectId: demoProject }, 'read-integrity-tests');
  db = getFirestore(app);
  [worker, office] = await Promise.all(['read-integrity-worker', 'read-integrity-office'].map(signIn));
});

beforeEach(async () => {
  company = `read-integrity-company-${++scenario}`;
  const batch = db.batch();
  batch.set(member(worker), { active: true, companyId: company, actions: ['submitOwn', 'readOwn'] });
  batch.set(member(office), { active: true, companyId: company, actions: ['readCompany'] });
  await batch.commit();
});

after(async () => {
  await Promise.all([app, probeApp].filter(Boolean).map(deleteApp));
});

test('live pages apply the last anchor and a fresh scan catches additions before it', async () => {
  const prefix = Array.from({ length: 20 }, (_, index) => row(index + 1));
  const removedBefore = prefix[5];
  const removedAfter = row(22);
  const keptTail = row(23);
  const insertedBefore = row(101, 650);
  const insertedAfter = row(102, 2_100);
  const original = db.batch();
  seedRows(original, [...prefix, removedAfter, keptTail]);
  await original.commit();

  const readers = [[worker, ownRead], [office, officeRead]];
  const firstPages = [];
  for (const [identity, path] of readers) {
    const first = await readPage(identity, path);
    assertRows(first, prefix);
    assert.ok(typeof first.nextCursor === 'string');
    firstPages.push(first);
  }

  const mutations = db.batch();
  for (const removed of [removedBefore, removedAfter]) {
    mutations.delete(companyRef().collection('reports').doc(removed.report.reportId));
  }
  seedRows(mutations, [insertedBefore, insertedAfter]);
  await mutations.commit();

  for (const [index, [identity, path]] of readers.entries()) {
    const tail = await readPage(identity, path, { cursor: firstPages[index].nextCursor });
    assertRows(tail, [insertedAfter, keptTail]);
    assert.equal(tail.nextCursor, null);

    const restarted = await readPage(identity, path);
    assertRows(restarted, [...prefix.slice(0, 5), insertedBefore, ...prefix.slice(6)]);
    assert.ok(typeof restarted.nextCursor === 'string');
    const restartedTail = await readPage(identity, path, { cursor: restarted.nextCursor });
    assertRows(restartedTail, [insertedAfter, keptTail]);
    assert.equal(restartedTail.nextCursor, null);
  }
  assert.equal(await auditCount(), 4);
});

test('missing local cursor configuration differs from a cursor signed with another local key', async (t) => {
  const rows = Array.from({ length: 21 }, (_, index) => row(index + 1));
  const batch = db.batch();
  seedRows(batch, rows);
  await batch.commit();

  const first = await readPage(office, officeRead);
  assert.ok(typeof first.nextCursor === 'string');
  const probe = await startLoopbackProbe(t);
  probeApp = probe.app;
  const { baseUrl } = probe;
  const cursor = first.nextCursor;
  const originalConfig = preserveCursorEnvironment(t);
  const { originalKey } = originalConfig;
  for (const invalidConfig of [
    {},
    { originalKey, activeKid: 'local-next' },
    { originalKey, nextKey: '' },
    { originalKey, nextKey: originalKey },
    { originalKey, nextKey: randomBytes(32).toString('base64url'), activeKid: 'unknown' },
  ]) {
    stageCursorRevision(invalidConfig);
    await denied(await call(worker, ownRead, { baseUrl }), 503, 'service_unavailable');
    await denied(await call(office, officeRead, { baseUrl, cursor }), 503, 'service_unavailable', cursor);
  }
  stageCursorRevision({ originalKey: randomBytes(32).toString('base64url') });
  await denied(await call(office, officeRead, { baseUrl, cursor }), 400, 'invalid_cursor', cursor);
  assert.equal(await auditCount(), 1, 'Denied pages do not create further read audit entries');

  stageCursorRevision(originalConfig);
  const continuing = await readPage(office, officeRead, { baseUrl, cursor });
  assertRows(continuing, rows.slice(20));
  assert.equal(continuing.nextCursor, null);
  assert.equal(await auditCount(), 2);
});

test('both read routes continue between signing revisions and reject the retired key', async (t) => {
  const rows = Array.from({ length: 41 }, (_, index) => row(index + 1));
  const batch = db.batch();
  seedRows(batch, rows);
  await batch.commit();
  const probe = await startLoopbackProbe(t);
  probeApp = probe.app;
  const { baseUrl } = probe;
  const { originalKey } = preserveCursorEnvironment(t);
  const nextKey = randomBytes(32).toString('base64url');
  const readers = [[worker, ownRead], [office, officeRead]];

  // Stage both verification keys before changing which one signs.
  stageCursorRevision({ originalKey, nextKey });
  const initialPages = [];
  for (const [identity, path] of readers) {
    const first = await readPage(identity, path, { baseUrl });
    const expiry = cursorExpiry(first.nextCursor, 'local');
    assertRows(first, rows.slice(0, 20));
    initialPages.push({ cursor: first.nextCursor, expiry });
  }

  // The new signer accepts a cursor from the old signing revision and keeps its deadline.
  stageCursorRevision({ originalKey, nextKey, activeKid: 'local-next' });
  const nextCursors = [];
  for (const [index, [identity, path]] of readers.entries()) {
    const { cursor, expiry } = initialPages[index];
    const next = await readPage(identity, path, { baseUrl, cursor });
    assertRows(next, rows.slice(20, 40));
    assert.equal(cursorExpiry(next.nextCursor, 'local-next'), expiry);
    nextCursors.push(next.nextCursor);
  }

  // An old signer still receiving traffic accepts the new revision's cursor.
  stageCursorRevision({ originalKey, nextKey });
  for (const [index, [identity, path]] of readers.entries()) {
    const last = await readPage(identity, path, { baseUrl, cursor: nextCursors[index] });
    assertRows(last, rows.slice(40));
    assert.equal(last.nextCursor, null);
  }
  assert.equal(await auditCount(), 3);

  // With the old verifier removed from the serving configuration, neither read route accepts it.
  stageCursorRevision({ nextKey, activeKid: 'local-next' });
  for (const [index, [identity, path]] of readers.entries()) {
    const { cursor } = initialPages[index];
    await denied(await call(identity, path, { baseUrl, cursor }), 400, 'invalid_cursor', cursor);
  }
  assert.equal(await auditCount(), 3);
  for (const [index, [identity, path]] of readers.entries()) {
    const last = await readPage(identity, path, { baseUrl, cursor: nextCursors[index] });
    assertRows(last, rows.slice(40));
    assert.equal(last.nextCursor, null);
  }
  assert.equal(await auditCount(), 4);
});

for (const retry of [false, true]) {
  const stage = retry ? 'on the write transaction retry' : 'after quota admission';
  test(`a membership switch ${stage} cannot redirect a submission`, async (t) => {
    const otherCompany = `${company}-other`;
    const moveMembership = () => member(worker).update({ companyId: otherCompany });
    const probe = await startLoopbackProbe(t);
    probeApp = probe.app;
    const runTransaction = probe.db.runTransaction.bind(probe.db);
    let transactions = 0;
    let writeAttempts = 0;
    t.mock.method(probe.db, 'runTransaction', async (callback, options) => {
      const sequence = ++transactions;
      const result = await runTransaction(async tx => {
        if (sequence === 2 && ++writeAttempts === 1 && retry) {
          t.mock.method(tx, 'commit', async () => {
            // Release the emulator's locks, apply the concurrent membership
            // change, then let the SDK retry the interrupted callback.
            await tx.rollback();
            await moveMembership();
            throw Object.assign(new Error('Synthetic Firestore transaction contention'), { code: firestoreAborted });
          });
        }
        return callback(tx);
      }, options);
      if (sequence === 1 && !retry) await moveMembership();
      return result;
    });

    await denied(await call(worker, submit, { baseUrl: probe.baseUrl, report: reportFixture }),
      403, 'context_mismatch');
    assert.equal(transactions, 2);
    assert.equal(writeAttempts, retry ? 2 : 1);
    assert.equal((await member(worker).get()).get('companyId'), otherCompany);

    for (const companyId of [company, otherCompany]) {
      const ref = companyRef(companyId);
      for (const collection of ['reports', 'usedReportIds']) {
        assert.equal((await ref.collection(collection).doc(reportFixture.reportId).get()).exists, false);
      }
      const counters = await ref.collection('workReportRateLimits').get();
      assert.equal(counters.size, companyId === company ? 4 : 0);
      for (const counter of counters.docs) {
        assert.match(counter.id, /^submit_/u);
        assert.equal(counter.get('count'), 1);
      }
    }
  });
}
