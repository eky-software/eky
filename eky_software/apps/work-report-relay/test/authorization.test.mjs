import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { get } from 'node:http';
import { text as readStreamText } from 'node:stream/consumers';
import { gzipSync } from 'node:zlib';
import { after, before, beforeEach, test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { emulatorPageSettings } from '../src/emulatorPageSettings.mjs';
import { readReportPage } from '../src/infrastructure/firebase/readReportPage.mjs';
import { officeAuditExpiresAt, pendingReportExpiry, storedReportExpiry } from '../src/infrastructure/firebase/reportRetention.mjs';
import { maxPageBytes, maxPageItems, maxReportBytes } from '../src/probeContract.mjs';
import { officeReadRoute, ownReadRoute } from '../src/readCursor.mjs';
import { authHost, endpoint, firestoreHost, signIn } from '../test-support/emulatorClient.mjs';
import { startLoopbackProbe } from '../test-support/loopbackProbe.mjs';

const project = 'demo-eky-work-reports';
const officePath = '/v1/office/work-reports';
const ownPath = '/v1/me/work-reports';
const submitPath = '/v1/work-reports';
const daySeconds = 24 * 60 * 60;
const reportRetentionSeconds = 365 * daySeconds;
const fixtureReceivedAtSeconds = Math.floor(Date.now() / 1000) - daySeconds;
const faultRequestTimeoutMs = 15_000;
const firestoreAlreadyExists = 6;
const rateWindowMs = { minute: 60_000, hour: 3_600_000, day: 86_400_000 };
let company, otherCompany;
let scenarioNumber = 0;
const workerActions = ['submitOwn', 'readOwn'];
const officeActions = ['readCompany'];

const fixture = async (name) =>
  JSON.parse(await readFile(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const bathroom = await fixture('bathroom');
const message = await fixture('message');
let app, db, worker, colleague, office, foreignWorker, foreignOffice, outsider;
let faultProbeApp;

function member(identity) {
  return db.collection('members').doc(Buffer.from(identity.uid).toString('base64url'));
}

function call(identity, path, {
  body, rawBody, contentEncoding, cursor, expectedCompany = company, baseUrl = endpoint, signal,
} = {}) {
  const headers = { 'X-Eky-Expected-Company': expectedCompany };
  if (path === ownPath || path === submitPath) headers['X-Firebase-AppCheck'] = process.env.EKY_EMULATOR_APP_PROOF;
  if (identity) headers.Authorization = `Bearer ${identity.token}`;
  if (cursor !== undefined) headers['X-Eky-Work-Report-Cursor'] = cursor;
  const payload = rawBody ?? JSON.stringify(body);
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  if (contentEncoding) headers['Content-Encoding'] = contentEncoding;
  return fetch(baseUrl + path, {
    method: payload === undefined ? 'GET' : 'POST',
    headers,
    body: payload,
    signal,
    redirect: 'error',
  });
}

async function callWithRawHeaders(identity, path, fields) {
  // Preserve repeated fields and send a conditional GET without fetch adding
  // its own Cache-Control policy.
  const response = await new Promise((resolve, reject) => {
    const request = get(endpoint + path, {
      headers: {
        Authorization: `Bearer ${identity.token}`,
        'X-Eky-Expected-Company': company,
        ...fields,
      },
      signal: AbortSignal.timeout(faultRequestTimeoutMs),
    }, resolve);
    request.on('error', () => reject(new Error('The HTTP header test request failed')));
  });
  const body = await readStreamText(response);
  return new Response(response.statusCode === 304 ? null : body, { status: response.statusCode });
}

function parseResponseJson(body) {
  try {
    return JSON.parse(body);
  } catch {
    assert.fail('Expected a valid JSON response');
  }
}

async function accepted(response) {
  assert.equal(response.status, 200);
  return parseResponseJson(await response.text());
}

async function denied(response, status, code, cursor) {
  assert.equal(response.status, status);
  const body = await response.text();
  if (cursor) assert.ok(!body.includes(cursor), 'The error does not echo the cursor');
  const result = parseResponseJson(body);
  assert.ok(result?.error?.code === code, `Expected error code ${code}`);
  assert.ok(isDeepStrictEqual(Object.keys(result).sort(), ['error', 'responseVersion']),
    'The error response contains no page');
  return result;
}

async function auditUnavailable(response) {
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-type'), /^application\/json(?:;|$)/u);
  const expected = {
    responseVersion: 1,
    error: { code: 'service_unavailable', message: 'The report service is temporarily unavailable.' },
  };
  assert.ok(isDeepStrictEqual(parseResponseJson(await response.text()), expected),
    'An unavailable service operation yields only the safe error envelope');
}

async function runFaultedOfficeRead(t, configureFirestore) {
  const probe = await startLoopbackProbe(t);
  faultProbeApp = probe.app;
  configureFirestore(probe.db);
  const response = await call(office, officePath, {
    baseUrl: probe.baseUrl,
    signal: AbortSignal.timeout(faultRequestTimeoutMs),
  });
  assert.equal(response.headers.get('retry-after'), null);
  await auditUnavailable(response);
}

function mockLostCommitAcknowledgment(t, faultDb, matches = () => true) {
  let committed;
  const runTransaction = faultDb.runTransaction.bind(faultDb);
  t.mock.method(faultDb, 'runTransaction', (callback, ...options) => runTransaction(async tx => {
    const result = await callback(tx);
    if (!committed && matches(result)) {
      const commit = tx.commit.bind(tx);
      t.mock.method(tx, 'commit', async () => {
        await commit();
        if (!committed) {
          committed = { result };
          // The writes are durable. Deliver gRPC UNAVAILABLE to the SDK
          // transaction runner in place of the commit acknowledgment.
          throw Object.assign(new Error('Synthetic lost Firestore commit acknowledgment'), { code: 14 });
        }
      });
    }
    return result;
  }, ...options));
  return () => committed;
}

function companyAudit(companyId = company) {
  return db.collection('officeReadAudit').where('companyId', '==', companyId);
}

function assertAuditEntry(entry, reportCount) {
  assert.ok(isDeepStrictEqual(Object.keys(entry).sort(), ['actorUid', 'companyId', 'expiresAt', 'recordedAt', 'reportCount']),
    'The audit contains only approved fields');
  assert.ok(entry.actorUid === office.uid && entry.companyId === company, 'The audit uses the verified actor and company');
  assert.ok(entry.recordedAt instanceof Timestamp && Number.isFinite(entry.recordedAt.toMillis()));
  assert.ok(entry.expiresAt.isEqual(officeAuditExpiresAt(entry.recordedAt)), 'The audit keeps its own deadline');
  assert.ok(entry.reportCount === reportCount, `The audit records ${reportCount} reports`);
}

function assertCompleteOfficePage(page, submission) {
  assertPage(page, [{ report: bathroom, receipt: submission.receipt }]);
}

function pageItem(number, micros = 123456, author = worker, report = message, receivedAtSeconds = fixtureReceivedAtSeconds) {
  const reportId = `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
  const second = new Date(receivedAtSeconds * 1000).toISOString().slice(0, 19);
  return {
    report: { ...report, reportId },
    receipt: {
      submittedByUid: author.uid,
      cloudReceivedAt: `${second}.${String(micros).padStart(6, '0')}Z`,
    },
  };
}

function companyReports(companyId = company) {
  return db.collection('companies').doc(companyId).collection('reports');
}

function companyReportMarkers(companyId = company) {
  return companyReports(companyId).parent.collection('usedReportIds');
}

function timestampFromReceipt(receipt) {
  const timestamp = receipt.cloudReceivedAt;
  return new Timestamp(Date.parse(`${timestamp.slice(0, 19)}Z`) / 1000, Number(timestamp.slice(-7, -1)) * 1000);
}

function expectedExpiry(receivedAt) {
  return new Timestamp(receivedAt.seconds + reportRetentionSeconds, receivedAt.nanoseconds);
}

async function seedPageItems(items, companyId = company, { legacy = false } = {}) {
  const batch = db.batch();
  const reports = companyReports(companyId);
  for (const { report, receipt } of items) {
    const cloudReceivedAt = timestampFromReceipt(receipt);
    batch.create(reports.doc(report.reportId), {
      report,
      submittedByUid: receipt.submittedByUid,
      cloudReceivedAt,
      ...(!legacy && { expiresAt: expectedExpiry(cloudReceivedAt) }),
    });
    batch.create(companyReportMarkers(companyId).doc(report.reportId), { schemaVersion: 1 });
  }
  await batch.commit();
}

function pageEnvelope(items, nextCursor = null) {
  return { responseVersion: 1, source: { environmentId: project, cloudCompanyId: company }, items, nextCursor };
}

async function readPage(identity, path, { expectedBytes, ...options } = {}) {
  const response = await call(identity, path, options);
  assert.equal(response.status, 200);
  const body = Buffer.from(await response.arrayBuffer());
  assert.ok(body.length <= maxPageBytes, 'The actual UTF-8 response fits the page limit');
  if (expectedBytes !== undefined) assert.equal(body.length, expectedBytes);
  return parseResponseJson(body.toString('utf8'));
}

function assertPage(page, items, continues = false) {
  // Use predicates for both checks so a failed assertion cannot print a cursor.
  const cursor = page?.nextCursor;
  assert.ok(continues ? typeof cursor === 'string' && /^[A-Za-z0-9_.-]{1,512}$/u.test(cursor) : cursor === null,
    continues ? 'Expected a continuation cursor' : 'Expected the last page');
  assert.ok(isDeepStrictEqual(page, pageEnvelope(items, cursor)), 'Page envelope and ordered items match');
  return cursor;
}

async function assertOfficeAuditCounts(...counts) {
  const audit = await companyAudit().get();
  assert.equal(audit.size, counts.length);
  const entries = audit.docs.map(doc => doc.data()).sort((a, b) => a.reportCount - b.reportCount);
  counts.sort((a, b) => a - b).forEach((count, index) => assertAuditEntry(entries[index], count));
}

before(async () => {
  assert.equal(process.env.GCLOUD_PROJECT, project, 'Run via the demo emulator suite');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, firestoreHost);
  app = initializeApp({ projectId: project });
  db = getFirestore(app);
  [worker, colleague, office, foreignWorker, foreignOffice, outsider] = await Promise.all(
    ['worker', 'colleague', 'office', 'other-worker', 'other-office', 'no-membership'].map(signIn),
  );
});

beforeEach(async () => {
  // Independent company scopes also allow each scenario to run by itself.
  company = `example-company-${++scenarioNumber}`;
  otherCompany = `${company}-b`;
  const memberships = db.batch();
  for (const [identity, companyId, actions] of [
    [worker, company, workerActions], [colleague, company, workerActions],
    [office, company, officeActions], [foreignWorker, otherCompany, workerActions],
    [foreignOffice, otherCompany, officeActions],
  ]) {
    memberships.set(member(identity), { active: true, companyId, actions });
  }
  await memberships.commit();
});

after(async () => {
  await Promise.all([app, faultProbeApp].filter(Boolean).map(deleteApp));
});

test('the original receipt survives a lost response and concurrent retries', async () => {
  const lost = await call(worker, submitPath, { body: bathroom });
  assert.equal(lost.status, 200);
  await lost.body.cancel(); // Client lost the receipt after the server committed.
  const original = await accepted(await call(worker, ownPath));
  assert.equal(original.items.length, 1);
  const first = original.items[0].receipt;
  assert.equal(first.submittedByUid, worker.uid);
  assert.match(first.cloudReceivedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
  const retries = await Promise.all([1, 2].map(async () =>
    accepted(await call(worker, submitPath, { body: bathroom }))));
  for (const retry of retries) {
    assert.deepEqual(retry, { responseVersion: 1, source: { environmentId: project, cloudCompanyId: company },
      reportId: bathroom.reportId, receipt: first });
  }
  const changed = { ...bathroom, title: 'Korjattu synteettinen otsikko' };
  await denied(await call(worker, submitPath, { body: changed }), 409, 'report_conflict');
  const mine = await accepted(await call(worker, ownPath));
  assert.deepEqual(mine.items, [{ report: bathroom, receipt: first }]);
  const stored = (await companyReports().doc(bathroom.reportId).get()).data();
  assert.ok(stored.cloudReceivedAt.isEqual(timestampFromReceipt(first)));
  assert.ok(stored.expiresAt.isEqual(expectedExpiry(stored.cloudReceivedAt)));
  assert.equal(stored.expiryPending, undefined);
  assert.deepEqual((await companyReportMarkers().doc(bathroom.reportId).get()).data(), { schemaVersion: 1 });
});

test('a worker sees only their own reports and the office reads only its company', async () => {
  await accepted(await call(worker, submitPath, { body: bathroom }));
  await accepted(await call(colleague, submitPath, { body: message }));
  await accepted(await call(foreignWorker, submitPath, { body: bathroom, expectedCompany: otherCompany }));
  const mine = await accepted(await call(worker, ownPath));
  const theirs = await accepted(await call(colleague, ownPath));
  const ours = await accepted(await call(office, officePath));
  const other = await accepted(await call(foreignOffice, officePath, { expectedCompany: otherCompany }));
  assert.deepEqual(mine.items.map(item => item.report), [bathroom]);
  assert.deepEqual(theirs.items.map(item => item.report), [message]);
  assert.deepEqual(ours.items.map(item => item.receipt.submittedByUid).sort(), [worker.uid, colleague.uid].sort());
  assert.deepEqual(other.items.map(item => item.receipt.submittedByUid), [foreignWorker.uid]);
  await denied(await call(office, officePath, { expectedCompany: otherCompany }), 403, 'context_mismatch');
  await denied(await call(worker, submitPath, { body: message, expectedCompany: otherCompany }), 403, 'context_mismatch');
  const audit = await companyAudit().get();
  assert.equal(audit.size, 1);
  assertAuditEntry(audit.docs[0].data(), 2);
});

test('an audit create rejected by Firestore returns no office page and a fresh read succeeds', async (t) => {
  // An actual empty-page read creates a record whose ID can be reused to
  // force the next create to fail its document-must-not-exist precondition.
  assert.deepEqual((await accepted(await call(office, officePath))).items, []);
  const audit = companyAudit();
  const before = await audit.get();
  assert.equal(before.size, 1);
  const existing = before.docs[0];
  assertAuditEntry(existing.data(), 0);
  const submitted = await accepted(await call(worker, submitPath, { body: bathroom }));

  let firestoreFailure;
  await runFaultedOfficeRead(t, (faultDb) => {
    const collection = faultDb.collection.bind(faultDb);
    const auditPath = existing.ref.parent.path;
    const auditTarget = collection(auditPath).doc(existing.id);
    t.mock.method(faultDb, 'collection', (path) => {
      const ref = collection(path);
      if (path === auditPath) t.mock.method(ref, 'doc', () => auditTarget);
      return ref;
    });

    const runTransaction = faultDb.runTransaction.bind(faultDb);
    t.mock.method(faultDb, 'runTransaction', async (...args) => {
      try {
        return await runTransaction(...args);
      } catch (error) {
        firestoreFailure = error;
        throw error;
      }
    });
  });
  assert.equal(firestoreFailure?.code, firestoreAlreadyExists,
    'Firestore commit rejected the duplicate create with ALREADY_EXISTS');
  const unchanged = await audit.get();
  assert.deepEqual(unchanged.docs.map(doc => doc.id), [existing.id]);
  assert.deepEqual(unchanged.docs[0].data(), existing.data());

  assertCompleteOfficePage(await accepted(await call(office, officePath)), submitted);
  const recovered = await audit.get();
  assert.equal(recovered.size, 2);
  assertAuditEntry(recovered.docs.find(doc => doc.id !== existing.id).data(), 1);
});

test('losing the audit commit acknowledgment returns no office page and a fresh read succeeds', async (t) => {
  const submitted = await accepted(await call(worker, submitPath, { body: bathroom }));
  const audit = companyAudit();
  assert.equal((await audit.get()).size, 0);

  let committedTransaction;
  await runFaultedOfficeRead(t, (faultDb) => {
    committedTransaction = mockLostCommitAcknowledgment(t, faultDb, result => Array.isArray(result?.items));
  });
  assertCompleteOfficePage(committedTransaction()?.result, submitted);
  const committed = await audit.get();
  assert.equal(committed.size, 1, 'The audit was committed even though no page was released');
  const first = committed.docs[0];
  assertAuditEntry(first.data(), 1);

  assertCompleteOfficePage(await accepted(await call(office, officePath)), submitted);
  const recovered = await audit.get();
  assert.equal(recovered.size, 2, 'The fresh request has its own audit record');
  assert.deepEqual(recovered.docs.find(doc => doc.id === first.id).data(), first.data());
  assertAuditEntry(recovered.docs.find(doc => doc.id !== first.id).data(), 1);
});

test('office writes, office access by a worker, and missing membership or session are denied', async () => {
  await denied(await call(office, submitPath, { body: message }), 403, 'forbidden');
  await denied(await call(worker, officePath), 403, 'forbidden');
  await denied(await call(outsider, ownPath), 403, 'forbidden');
  await denied(await call(undefined, officePath), 401, 'unauthorized');
  await denied(await call(colleague, submitPath, { body: { ...message, officeMessage: '' } }), 400, 'invalid_report');
  const ours = await accepted(await call(office, officePath));
  assert.equal(ours.items.length, 0);
});

test('Firestore rules block direct report reads and writes by authenticated clients', async () => {
  await accepted(await call(worker, submitPath, { body: bathroom }));
  const url = `http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents/companies/${company}/reports/${bathroom.reportId}`;
  for (const identity of [worker, office]) {
    const headers = { Authorization: `Bearer ${identity.token}`, 'Content-Type': 'application/json' };
    assert.equal((await fetch(url, { headers, redirect: 'error' })).status, 403);
    assert.equal((await fetch(url, {
      method: 'PATCH', headers, body: JSON.stringify({ fields: {} }), redirect: 'error',
    })).status, 403);
  }
});

test('closing the membership denies the next request with the same Firebase session', async () => {
  await accepted(await call(worker, ownPath));
  await member(worker).update({ active: false });
  await denied(await call(worker, ownPath), 403, 'forbidden');
  await denied(await call(worker, submitPath, { body: bathroom }), 403, 'forbidden');
  await accepted(await call(office, officePath));
  await member(office).update({ active: false });
  await denied(await call(office, officePath), 403, 'forbidden');
});

test('a full page continues to an empty last page, which is audited for the office', async () => {
  const items = Array.from({ length: 20 }, (_, index) => pageItem(index + 1));
  await seedPageItems(items);

  const conditional = await callWithRawHeaders(office, officePath, { 'If-None-Match': '*' });
  const officeCursor = assertPage(await accepted(conditional), items, true);
  await assertOfficeAuditCounts(items.length);
  assertPage(await readPage(office, officePath, { cursor: officeCursor }), []);
  await assertOfficeAuditCounts(items.length, 0);

  const workerCursor = assertPage(await readPage(worker, ownPath), items, true);
  assertPage(await readPage(worker, ownPath, { cursor: workerCursor }), []);
  await assertOfficeAuditCounts(items.length, 0);
});

test('scoped continuations preserve microsecond and UUID order after the shared anchor is deleted', async () => {
  const micros = 123456;
  const prefix = Array.from({ length: maxPageItems - 1 }, (_, index) => pageItem(index + 10, micros));
  const anchor = pageItem(30, micros + 1);
  const tied = [pageItem(31, micros + 1), pageItem(32, micros + 1)];
  const laterWithSmallerId = pageItem(1, micros + 2);
  const colleagueItem = pageItem(33, micros + 1, colleague);
  const firstItems = [...prefix, anchor];
  const officeTail = [...tied, colleagueItem, laterWithSmallerId];
  await Promise.all([
    seedPageItems([...firstItems, ...officeTail].reverse()),
    seedPageItems([pageItem(3, micros, foreignWorker)], otherCompany),
  ]);

  const officeCursor = assertPage(await readPage(office, officePath), firstItems, true);
  const workerCursor = assertPage(await readPage(worker, ownPath), firstItems, true);
  await assertOfficeAuditCounts(maxPageItems);

  await companyReports().doc(anchor.report.reportId).delete();

  assertPage(await readPage(worker, ownPath, { cursor: workerCursor }), [...tied, laterWithSmallerId]);
  assertPage(await readPage(office, officePath, { cursor: officeCursor }), officeTail);
  await assertOfficeAuditCounts(maxPageItems, officeTail.length);
  assert.equal((await companyAudit(otherCompany).get()).size, 0);
});

test('both routes enforce the UTF-8 page boundary including the continuation cursor', async () => {
  const wide = largeReport();
  const items = Array.from({ length: 5 }, (_, index) => pageItem(index + 1, 123456, worker, wide));
  await seedPageItems(items);
  // The fifth report already requires a continuation before adding the ASCII padding.
  const candidate = items.slice(0, 4);
  const baselineCursor = assertPage(await readPage(worker, ownPath), candidate, true);
  const unpaddedBytes = Buffer.byteLength(JSON.stringify(pageEnvelope(candidate, baselineCursor)));
  const counts = [];

  for (const candidateBytes of [maxPageBytes - 1, maxPageBytes, maxPageBytes + 1]) {
    const padding = candidateBytes - unpaddedBytes;
    const share = Math.floor(padding / candidate.length);
    const remainder = padding % candidate.length;
    const batch = db.batch();
    for (const [index, { report }] of candidate.entries()) {
      const length = share + Number(index < remainder);
      assert.ok(length > 0 && length <= 10_000, 'Synthetic report padding stays within the message limit');
      report.officeMessage = 'x'.repeat(length);
      assert.ok(Buffer.byteLength(JSON.stringify(report)) <= maxReportBytes);
      batch.update(companyReports().doc(report.reportId), { 'report.officeMessage': report.officeMessage });
    }
    await batch.commit();
    assert.ok(Buffer.byteLength(JSON.stringify(pageEnvelope(candidate))) <= maxPageBytes,
      'The candidate page fits without a cursor');
    const fits = candidateBytes <= maxPageBytes;
    const firstCount = fits ? candidate.length : candidate.length - 1;
    counts.push(firstCount, items.length - firstCount);

    for (const [identity, path] of [[office, officePath], [worker, ownPath]]) {
      const first = await readPage(identity, path, { expectedBytes: fits ? candidateBytes : undefined });
      const cursor = assertPage(first, items.slice(0, firstCount), true);
      assert.equal(Buffer.byteLength(JSON.stringify(pageEnvelope(candidate, cursor))), candidateBytes);
      assertPage(await readPage(identity, path, { cursor }), items.slice(firstCount));
    }
  }
  await assertOfficeAuditCounts(...counts);
});

test('continuations recheck the authorized UID, company, route and current membership without auditing denials', async () => {
  const items = Array.from({ length: maxPageItems + 1 }, (_, index) => pageItem(index + 1));
  await seedPageItems(items);
  const firstItems = items.slice(0, maxPageItems);
  const officeCursor = assertPage(await readPage(office, officePath), firstItems, true);
  const workerCursor = assertPage(await readPage(worker, ownPath), firstItems, true);
  await assertOfficeAuditCounts(maxPageItems);

  const invalidCursor = 'synthetic-invalid-cursor';
  await denied(await call(office, officePath, { cursor: invalidCursor }), 400, 'invalid_cursor', invalidCursor);
  await denied(await call(office, officePath, { cursor: '' }), 400, 'invalid_cursor');
  await denied(await call(office, officePath, { cursor: `${officeCursor}, ${officeCursor}` }),
    400, 'invalid_cursor', officeCursor);
  const repeated = await callWithRawHeaders(office, officePath, { 'X-Eky-Work-Report-Cursor': [officeCursor, officeCursor] });
  await denied(repeated, 400, 'invalid_cursor', officeCursor);
  await denied(await call(undefined, officePath, { cursor: officeCursor }), 401, 'unauthorized', officeCursor);
  await denied(await call(colleague, ownPath, { cursor: workerCursor }), 400, 'invalid_cursor', workerCursor);
  await member(colleague).update({ actions: officeActions });
  await denied(await call(colleague, officePath, { cursor: officeCursor }), 400, 'invalid_cursor', officeCursor);

  await member(office).update({ companyId: otherCompany });
  await denied(await call(office, officePath, { cursor: officeCursor, expectedCompany: otherCompany }),
    400, 'invalid_cursor', officeCursor);
  await member(office).update({ companyId: company, actions: workerActions });
  await denied(await call(office, ownPath, { cursor: officeCursor }), 400, 'invalid_cursor', officeCursor);
  await denied(await call(office, officePath, { cursor: officeCursor }), 403, 'forbidden', officeCursor);

  await member(worker).update({ active: false });
  await denied(await call(worker, ownPath, { cursor: workerCursor }), 403, 'forbidden', workerCursor);
  await assertOfficeAuditCounts(maxPageItems);
  assert.equal((await companyAudit(otherCompany).get()).size, 0);
});

test('a stored report ID mismatch rejects the whole page and leaves no office audit', async () => {
  const good = pageItem(1);
  const invalid = pageItem(2);
  await seedPageItems([good, invalid]);
  await companyReports().doc(invalid.report.reportId).update({ 'report.reportId': pageItem(3).report.reportId });

  await denied(await call(office, officePath), 500, 'stored_report_invalid');
  await denied(await call(worker, ownPath), 500, 'stored_report_invalid');
  await assertOfficeAuditCounts();
});

test('an expired original stays unavailable before deletion, after deletion and after restoration', async () => {
  const expired = pageItem(1001, 123456, worker, message, fixtureReceivedAtSeconds - reportRetentionSeconds);
  const active = pageItem(1002);
  await seedPageItems([expired, active]);
  const originalRef = companyReports().doc(expired.report.reportId);
  const persisted = (await originalRef.get()).data();
  assert.ok(persisted, 'The expired document is still stored before physical cleanup');

  assertPage(await readPage(worker, ownPath), [active]);
  assertPage(await readPage(office, officePath), [active]);
  const rejection = await denied(await call(worker, submitPath, { body: expired.report }), 409, 'report_id_unavailable');
  const otherAuthor = await denied(await call(colleague, submitPath, { body: expired.report }), 409, 'report_id_unavailable');
  assert.deepEqual(otherAuthor, rejection);
  assert.ok((await originalRef.get()).get('cloudReceivedAt').isEqual(persisted.cloudReceivedAt));

  await originalRef.delete();
  const afterCleanup = await denied(await call(worker, submitPath, { body: expired.report }), 409, 'report_id_unavailable');
  assert.deepEqual(afterCleanup, rejection);
  assert.equal((await originalRef.get()).exists, false);
  assert.deepEqual((await companyReportMarkers().doc(expired.report.reportId).get()).data(), { schemaVersion: 1 });

  await originalRef.create(persisted); // Restore the original receipt and deadline verbatim.
  assertPage(await readPage(worker, ownPath), [active]);
  assertPage(await readPage(office, officePath), [active]);
  const afterRestore = await denied(await call(worker, submitPath, { body: expired.report }), 409, 'report_id_unavailable');
  assert.deepEqual(afterRestore, rejection);
  assert.ok((await originalRef.get()).get('expiresAt').isEqual(persisted.expiresAt));
  await assertOfficeAuditCounts(1, 1);
  await accepted(await call(foreignWorker, submitPath, { body: expired.report, expectedCompany: otherCompany }));
});

test('pages exclude the exact retention boundary and continue after that anchor is deleted', async () => {
  const anchors = Array.from({ length: maxPageItems }, (_, index) => pageItem(1100 + index));
  const next = pageItem(1200, 123457);
  await seedPageItems([...anchors, next]);
  const deadline = expectedExpiry(timestampFromReceipt(anchors[0].receipt));
  const before = new Timestamp(deadline.seconds, deadline.nanoseconds - 1000);
  const companyRef = companyReports().parent;
  const readAt = (uid, route, requestedAt, cursorHeaders) => db.runTransaction(tx =>
    readReportPage(tx, companyRef, uid, route, cursorHeaders, requestedAt, emulatorPageSettings));
  const ownCursor = assertPage(await readAt(worker.uid, ownReadRoute, before), anchors, true);
  const officeCursor = assertPage(await readAt(office.uid, officeReadRoute, before), anchors, true);

  assertPage(await readAt(worker.uid, ownReadRoute, deadline), [next]);
  assertPage(await readAt(office.uid, officeReadRoute, deadline), [next]);
  await companyReports().doc(anchors.at(-1).report.reportId).delete();
  assertPage(await readAt(worker.uid, ownReadRoute, deadline, [ownCursor]), [next]);
  assertPage(await readAt(office.uid, officeReadRoute, deadline, [officeCursor]), [next]);
});

test('a replay finalizes a provisional or legacy TTL without changing the receipt', async () => {
  const provisional = pageItem(1300);
  const legacy = pageItem(1301);
  await seedPageItems([provisional]);
  await seedPageItems([legacy], company, { legacy: true });
  const provisionalDeadline = expectedExpiry(timestampFromReceipt(provisional.receipt));
  await companyReports().doc(provisional.report.reportId).update({
    expiresAt: new Timestamp(provisionalDeadline.seconds + 299, provisionalDeadline.nanoseconds),
    expiryPending: true,
  });
  assertPage(await readPage(worker, ownPath), [provisional, legacy]);

  for (const item of [provisional, legacy]) {
    const ref = companyReports().doc(item.report.reportId);
    const replay = await accepted(await call(worker, submitPath, { body: item.report }));
    assert.deepEqual(replay, { responseVersion: 1, source: pageEnvelope([]).source,
      reportId: item.report.reportId, receipt: item.receipt });
    const finalized = (await ref.get()).data();
    assert.ok(finalized.cloudReceivedAt.isEqual(timestampFromReceipt(item.receipt)));
    assert.ok(finalized.expiresAt.isEqual(expectedExpiry(finalized.cloudReceivedAt)));
    assert.equal(finalized.expiryPending, undefined);
  }
});

test('a failed deadline finalization leaves one durable report and a retry returns its original receipt', async t => {
  const report = pageItem(1302).report;
  const probe = await startLoopbackProbe(t);
  faultProbeApp = probe.app;
  let intercepted = false;
  const runTransaction = probe.db.runTransaction.bind(probe.db);
  t.mock.method(probe.db, 'runTransaction', (callback, ...options) => runTransaction(async tx => {
    const result = await callback(tx);
    // This result identifies the post-commit transaction that read the receipt.
    if (result?.submittedByUid === worker.uid && typeof result.cloudReceivedAt === 'string') {
      t.mock.method(tx, 'commit', async () => {
        intercepted = true;
        throw Object.assign(new Error('Synthetic TTL finalization failure'), { code: 7 });
      });
    }
    return result;
  }, ...options));

  await auditUnavailable(await call(worker, submitPath, {
    body: report, baseUrl: probe.baseUrl, signal: AbortSignal.timeout(faultRequestTimeoutMs),
  }));
  assert.ok(intercepted, 'The failure occurred between original commit and deadline finalization');
  const ref = companyReports().doc(report.reportId);
  const original = (await ref.get()).data();
  assert.equal(original.expiryPending, true);
  assert.ok(original.expiresAt > expectedExpiry(original.cloudReceivedAt));
  assert.deepEqual((await companyReportMarkers().doc(report.reportId).get()).data(), { schemaVersion: 1 });

  const replay = await accepted(await call(worker, submitPath, { body: report }));
  assert.ok(original.cloudReceivedAt.isEqual(timestampFromReceipt(replay.receipt)));
  const finalized = (await ref.get()).data();
  assert.ok(finalized.cloudReceivedAt.isEqual(original.cloudReceivedAt));
  assert.ok(finalized.expiresAt.isEqual(expectedExpiry(original.cloudReceivedAt)));
  assert.equal(finalized.expiryPending, undefined);
  assert.equal((await companyReports().get()).size, 1);
  assert.equal(rateCount(await rateState(), 'create', 'day', worker), 1);
});

test('a company change between creation and deadline finalization prevents acknowledgment', async t => {
  const report = pageItem(1303).report;
  const probe = await startLoopbackProbe(t);
  faultProbeApp = probe.app;
  const runTransaction = probe.db.runTransaction.bind(probe.db);
  t.mock.method(probe.db, 'runTransaction', async (callback, ...options) => {
    const result = await runTransaction(callback, ...options);
    if (result?.reportRef && result.markerRef) {
      // The original and its marker are durable before changing membership.
      await member(worker).update({ companyId: otherCompany });
    }
    return result;
  });

  await denied(await call(worker, submitPath, {
    body: report, baseUrl: probe.baseUrl, signal: AbortSignal.timeout(faultRequestTimeoutMs),
  }), 403, 'context_mismatch');
  const original = (await companyReports().doc(report.reportId).get()).data();
  assert.equal(original.expiryPending, true);
  assert.ok(original.expiresAt > expectedExpiry(original.cloudReceivedAt));
  assert.deepEqual((await companyReportMarkers().doc(report.reportId).get()).data(), { schemaVersion: 1 });
  assert.equal((await companyReports(otherCompany).get()).empty, true);
  assert.equal((await companyReportMarkers(otherCompany).get()).empty, true);
  assert.equal((await rateCounters(otherCompany).get()).empty, true);

  await member(worker).update({ companyId: company });
  const replay = await accepted(await call(worker, submitPath, { body: report }));
  assert.ok(original.cloudReceivedAt.isEqual(timestampFromReceipt(replay.receipt)));
  const finalized = (await companyReports().doc(report.reportId).get()).data();
  assert.ok(finalized.expiresAt.isEqual(expectedExpiry(original.cloudReceivedAt)));
  assert.equal(finalized.expiryPending, undefined);
  assert.equal(rateCount(await rateState(), 'create', 'day', worker), 1);
});

test('a missing or malformed replay marker closes the affected page and blocks the ID', async () => {
  const item = pageItem(1400);
  await seedPageItems([item]);
  const marker = companyReportMarkers().doc(item.report.reportId);
  await marker.delete();
  await denied(await call(worker, ownPath), 500, 'stored_report_invalid');
  await denied(await call(office, officePath), 500, 'stored_report_invalid');
  await auditUnavailable(await call(worker, submitPath, { body: item.report }));
  assert.equal((await marker.get()).exists, false);

  await marker.create({ schemaVersion: 1, expiresAt: expectedExpiry(timestampFromReceipt(item.receipt)) });
  await denied(await call(worker, ownPath), 500, 'stored_report_invalid');
  await denied(await call(office, officePath), 500, 'stored_report_invalid');
  await auditUnavailable(await call(worker, submitPath, { body: item.report }));
  await companyReports().doc(item.report.reportId).delete();
  await auditUnavailable(await call(worker, submitPath, { body: item.report }));
  assert.equal((await companyReports().doc(item.report.reportId).get()).exists, false);
  await assertOfficeAuditCounts();
});

test('an inconsistent physical report deadline blocks an active page and old content never regains visibility', async () => {
  const active = pageItem(1500);
  const expired = pageItem(1501, 123456, worker, message, fixtureReceivedAtSeconds - reportRetentionSeconds);
  await seedPageItems([active, expired]);
  const activeDeadline = expectedExpiry(timestampFromReceipt(active.receipt));
  const activeRef = companyReports().doc(active.report.reportId);
  await activeRef.update({ expiresAt: new Timestamp(activeDeadline.seconds, activeDeadline.nanoseconds - 1000) });
  await denied(await call(worker, ownPath), 500, 'stored_report_invalid');
  await denied(await call(office, officePath), 500, 'stored_report_invalid');
  await assertOfficeAuditCounts();

  await activeRef.update({ expiresAt: activeDeadline });
  await companyReports().doc(expired.report.reportId).update({ expiresAt: activeDeadline });
  assertPage(await readPage(worker, ownPath), [active]);
  assertPage(await readPage(office, officePath), [active]);
  await assertOfficeAuditCounts(1);
});

test('office audit retention carries a leap-day record to the last day of February UTC', () => {
  const recordedAt = new Timestamp(Date.parse('2024-02-29T15:16:17Z') / 1000, 123456000);
  const expected = new Timestamp(Date.parse('2025-02-28T15:16:17Z') / 1000, 123456000);
  assert.ok(officeAuditExpiresAt(recordedAt).isEqual(expected));
});

test('a provisional deadline remains after the exact TTL throughout the Firestore transaction window', () => {
  const readTime = new Timestamp(fixtureReceivedAtSeconds, 999999499);
  const expiresAt = pendingReportExpiry(readTime);
  const earliest = new Timestamp(readTime.seconds, 999000000);
  const latest = new Timestamp(readTime.seconds + 270, 999000000);
  for (const [cloudReceivedAt, bufferSeconds] of [[earliest, 300], [latest, 30]]) {
    const { deadline, needsFinalization } = storedReportExpiry({ cloudReceivedAt, expiresAt, expiryPending: true });
    assert.ok(deadline.isEqual(expectedExpiry(cloudReceivedAt)));
    assert.equal(needsFinalization, true);
    assert.equal(expiresAt.seconds - deadline.seconds, bufferSeconds);
    assert.equal(expiresAt.nanoseconds, deadline.nanoseconds);
  }
});

function workshopReport() {
  return {
    schemaVersion: 1,
    reportId: '6a353189-c638-40cc-90ea-e2886b758d67',
    title: 'Pihavaraston oven kunnostus',
    authorName: 'Esimerkkiasentaja',
    site: { address: 'Mallipolku 8', organizationName: 'Esimerkkikiinteistöt' },
    entries: [
      {
        workDate: '2024-02-29',
        description: 'Saranat vaihdettu',
        workHoursHundredths: 725,
        materials: [{ name: 'Tiivistelista', quantityHundredths: 375, unit: 'jm' }],
      },
      { workDate: '2024-03-01', description: '  Oven säätö ja koekäyttö 🔧  ', materials: [] },
    ],
  };
}

function largeReport() {
  return {
    ...workshopReport(),
    entries: Array.from({ length: 26 }, () => ({
      workDate: '2024-03-01', description: 'ä'.repeat(4900), materials: [],
    })),
    officeMessage: '',
  };
}

async function assertReportAndMarkerAbsent(reportId) {
  const scope = db.collection('companies').doc(company);
  const [report, marker] = await db.getAll(
    scope.collection('reports').doc(reportId),
    scope.collection('usedReportIds').doc(reportId),
  );
  assert.equal(report.exists, false, 'Rejected submission must leave the report absent');
  assert.equal(marker.exists, false, 'Rejected submission must leave its ID available');
}

test('the office reads a freely filled v1 report with an address, custom unit and no message', async () => {
  const body = workshopReport();
  const submitted = await accepted(await call(worker, submitPath, { body }));
  assert.equal(submitted.reportId, body.reportId);
  const page = await accepted(await call(office, officePath));
  assert.deepEqual(page.items, [{ report: body, receipt: submitted.receipt }]);
});

test('HTTP validation reads the original bytes and accepts only uncompressed reports', async () => {
  const body = workshopReport();
  const json = JSON.stringify(body);
  const ambiguous = [
    json.replace('"schemaVersion":1', '"schemaVersion":1.0'),
    json.replace('"schemaVersion":1', '"schemaVersion":1,"schemaVersion":1'),
  ];
  for (const rawBody of ambiguous) {
    await denied(await call(worker, submitPath, { rawBody }), 400, 'invalid_report');
  }
  await denied(await call(worker, submitPath, { rawBody: gzipSync(json), contentEncoding: 'gzip' }),
    415, 'unsupported_media_type');
  await assertReportAndMarkerAbsent(body.reportId);
});

for (const [reason, change] of [
  ['a nonexistent leap day', entry => { entry.workDate = '2025-02-29'; }],
  ['more than 24 hours in one entry', entry => { entry.workHoursHundredths = 2401; }],
  ['zero material quantity', entry => { entry.materials[0].quantityHundredths = 0; }],
  ['an out-of-range material quantity', entry => { entry.materials[0].quantityHundredths = 100_000_000; }],
  ['a fractional hundredth', entry => { entry.materials[0].quantityHundredths = 12.5; }],
]) {
  test(`${reason} returns 400 / invalid_report and the corrected report can use the same ID`, async () => {
    const corrected = workshopReport();
    const invalid = structuredClone(corrected);
    change(invalid.entries[0]);
    await denied(await call(worker, submitPath, { body: invalid }), 400, 'invalid_report');
    await assertReportAndMarkerAbsent(corrected.reportId);
    const receipt = await accepted(await call(worker, submitPath, { body: corrected }));
    assert.equal(receipt.reportId, corrected.reportId);
  });
}

test('the 256 KiB UTF-8 limit accepts exactly 262144 bytes and rejects 262145', async () => {
  const report = largeReport();
  // Each description is below its own 5000-code-unit limit. The last field
  // fills the remaining byte budget with ASCII so one character adds one byte.
  report.officeMessage = 'x'.repeat(maxReportBytes - Buffer.byteLength(JSON.stringify(report)));
  const oversized = { ...report, officeMessage: report.officeMessage + 'x' };
  assert.equal(Buffer.byteLength(JSON.stringify(report)), maxReportBytes);
  assert.equal(Buffer.byteLength(JSON.stringify(oversized)), maxReportBytes + 1);
  assert.ok(oversized.officeMessage.length <= 10_000);

  await denied(await call(worker, submitPath, { body: oversized }), 413, 'payload_too_large');
  await assertReportAndMarkerAbsent(report.reportId);
  const submitted = await accepted(await call(worker, submitPath, { body: report }));
  const page = await accepted(await call(office, officePath));
  assert.equal(page.items.length, 1);
  assert.deepEqual(page.items[0].receipt, submitted.receipt);
  assert.ok(isDeepStrictEqual(page.items[0].report, report), 'The entire maximum-sized report is readable');
});

function rateCounters(companyId = company) {
  return db.collection('companies').doc(companyId).collection('workReportRateLimits');
}

function rateSubject(identity) {
  return identity ? `uid_${createHash('sha256').update(identity.uid, 'utf8').digest('hex')}` : 'company';
}

async function seedRateCounters(entries, { nowMs = Date.now(), offsets = [0, 1] } = {}) {
  const batch = db.batch();
  for (const [group, window, identity, count] of entries) {
    const durationMs = rateWindowMs[window];
    // Seed the next bucket as well so admission assertions survive rollover.
    for (const offset of offsets) {
      const startMs = (Math.floor(nowMs / durationMs) + offset) * durationMs;
      const windowEndMs = startMs + durationMs;
      const expiresAt = Timestamp.fromMillis(windowEndMs + 2 * rateWindowMs.day);
      batch.set(rateCounters().doc(`${group}_${window}_${startMs}_${rateSubject(identity)}`),
        { count, windowEndMs, expiresAt });
    }
  }
  await batch.commit();
}

async function rateState(companyId = company) {
  return Object.fromEntries((await rateCounters(companyId).get()).docs.map(doc => [doc.id, doc.data()]));
}

function rateCount(state, group, window, identity) {
  return Object.entries(state)
    .filter(([id]) => id.startsWith(`${group}_${window}_`) && id.endsWith(`_${rateSubject(identity)}`))
    .reduce((count, [, counter]) => count + counter.count, 0);
}

async function rateLimited(response, maximumSeconds) {
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const retryAfter = response.headers.get('retry-after');
  assert.match(retryAfter ?? '', /^[1-9]\d*$/u);
  assert.ok(Number(retryAfter) <= maximumSeconds, 'Retry-After is bounded by the rate-limit window');
  const body = await denied(response, 429, 'rate_limited');
  assert.equal(body.responseVersion, 1);
  assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message']);
}

test('unauthorized requests do not allocate quota in either company', async () => {
  await denied(await call(undefined, officePath), 401, 'unauthorized');
  await denied(await call({ token: 'invalid-token' }, ownPath), 401, 'unauthorized');
  await denied(await call(outsider, ownPath), 403, 'forbidden');
  await denied(await call(worker, officePath), 403, 'forbidden');
  await denied(await call(office, submitPath, { body: message }), 403, 'forbidden');
  await denied(await call(worker, submitPath, { body: message, expectedCompany: otherCompany }),
    403, 'context_mismatch');
  await member(worker).update({ active: false });
  await denied(await call(worker, ownPath), 403, 'forbidden');
  assert.deepEqual(await rateState(), {});
  assert.deepEqual(await rateState(otherCompany), {});
  await assertReportAndMarkerAbsent(message.reportId);
  await assertOfficeAuditCounts();
});

test('a worker at the read minute limit leaves same-company and same-UID other-company access available', async () => {
  const item = pageItem(1);
  await seedPageItems([item]);
  await seedRateCounters([['read', 'minute', worker, 60]]);
  const seeded = await rateState();

  await rateLimited(await call(worker, ownPath), 60);
  assert.deepEqual(await rateState(), seeded, 'No other bucket is charged by the rejected reservation');
  assertPage(await readPage(colleague, ownPath), []);
  assertPage(await readPage(office, officePath), [item]);
  await assertOfficeAuditCounts(1);
  const read = await rateState();
  for (const window of ['minute', 'hour']) {
    assert.equal(rateCount(read, 'read', window), 2, 'Both routes consume the same company read budget');
    assert.equal(rateCount(read, 'read', window, colleague), 1);
    assert.equal(rateCount(read, 'read', window, office), 1);
  }

  await member(worker).update({ companyId: otherCompany });
  const other = await accepted(await call(worker, ownPath, { expectedCompany: otherCompany }));
  assert.equal(other.source.cloudCompanyId, otherCompany);
  assert.deepEqual(other.items, []);
  assert.deepEqual(await rateState(), read);
  assert.equal(rateCount(await rateState(otherCompany), 'read', 'minute', worker), 1);
});

test('both read routes respect the company hour limit while submission remains available', async () => {
  const item = pageItem(1);
  await seedPageItems([item]);
  await seedRateCounters([['read', 'hour', undefined, 1200]]);
  const seeded = await rateState();

  await rateLimited(await call(worker, ownPath), 3600);
  await rateLimited(await call(office, officePath), 3600);
  assert.deepEqual(await rateState(), seeded);
  await assertOfficeAuditCounts();
  assert.equal((await accepted(await call(worker, submitPath, { body: message }))).reportId, message.reportId);
});

test('a failed report validation spends a submit attempt and both submit scopes can reject a new report', async () => {
  await seedRateCounters([['submit', 'minute', worker, 9]]);
  const seeded = await rateState();
  await denied(await call(worker, submitPath, { body: { ...message, officeMessage: '' } }), 400, 'invalid_report');
  await assertReportAndMarkerAbsent(message.reportId);
  const invalid = await rateState();
  assert.equal(rateCount(invalid, 'submit', 'minute', worker), rateCount(seeded, 'submit', 'minute', worker) + 1);
  assert.equal(rateCount(invalid, 'submit', 'hour', worker), 1);
  assert.equal(rateCount(invalid, 'submit', 'minute'), 1);
  assert.equal(rateCount(invalid, 'submit', 'hour'), 1);
  assert.ok(Object.keys(invalid).every(id => id.startsWith('submit_')));

  await seedRateCounters([['submit', 'minute', worker, 10]]);
  const uidFull = await rateState();
  await rateLimited(await call(worker, submitPath, { body: message }), 60);
  assert.deepEqual(await rateState(), uidFull);
  assert.equal((await accepted(await call(colleague, submitPath, { body: bathroom }))).reportId, bathroom.reportId);

  await seedRateCounters([['submit', 'hour', undefined, 120]]);
  const companyFull = await rateState();
  await rateLimited(await call(colleague, submitPath, { body: message }), 3600);
  assert.deepEqual(await rateState(), companyFull);
  await assertReportAndMarkerAbsent(message.reportId);
  const page = await accepted(await call(office, officePath));
  assert.deepEqual(page.items.map(item => item.report), [bathroom]);
  await assertOfficeAuditCounts(1);
});

test('a malformed active counter fails closed without partial reservation or an office audit', async () => {
  const item = pageItem(1);
  await seedPageItems([item]);
  await seedRateCounters([
    ['read', 'hour', office, 1], ['read', 'hour', undefined, 'malformed-count'],
  ]);
  const seeded = await rateState();
  const unavailable = await call(office, officePath);
  assert.equal(unavailable.headers.get('retry-after'), null);
  await auditUnavailable(unavailable);
  assert.deepEqual(await rateState(), seeded);
  await assertOfficeAuditCounts();
});

test('losing the quota commit acknowledgment charges the request once without releasing an office page', async (t) => {
  const item = pageItem(1);
  await seedPageItems([item]);
  let committedTransaction;

  await runFaultedOfficeRead(t, (faultDb) => {
    committedTransaction = mockLostCommitAcknowledgment(t, faultDb);
  });

  assert.ok(committedTransaction(), 'The fault occurs after a real Firestore commit');
  const first = await rateState();
  await assertOfficeAuditCounts();
  assertPage(await readPage(office, officePath), [item]);
  const second = await rateState();
  await assertOfficeAuditCounts(1);
  for (const [state, count] of [[first, 1], [second, 2]]) {
    for (const window of ['minute', 'hour']) {
      assert.equal(rateCount(state, 'read', window, office), count);
      assert.equal(rateCount(state, 'read', window), count);
    }
  }
});

test('the UTC daily cap rejects new IDs but specifically permits replay with the original receipt', async () => {
  const original = await accepted(await call(worker, submitPath, { body: bathroom }));
  const first = await rateState();
  assert.equal(rateCount(first, 'create', 'day', worker), 1);
  assert.equal(rateCount(first, 'create', 'day'), 1);
  await seedRateCounters([['create', 'day', worker, 20]]);
  await rateLimited(await call(worker, submitPath, { body: message }), 86_400);
  await assertReportAndMarkerAbsent(message.reportId);
  await accepted(await call(colleague, submitPath, { body: message }));

  const newReport = pageItem(2).report;
  await seedRateCounters([['create', 'day', undefined, 40]]);
  const dailyFull = await rateState();
  assert.deepEqual(await accepted(await call(worker, submitPath, { body: bathroom })), original);
  await rateLimited(await call(colleague, submitPath, { body: newReport }), 86_400);
  await assertReportAndMarkerAbsent(newReport.reportId);
  const after = await rateState();
  for (const [id, counter] of Object.entries(dailyFull).filter(([id]) => id.startsWith('create_'))) {
    assert.deepEqual(after[id], counter, 'Replays and rejected new IDs preserve both daily counters');
  }
  assert.equal(rateCount(after, 'create', 'day', colleague), 1);
  for (const window of ['minute', 'hour']) {
    assert.equal(rateCount(after, 'submit', window, worker), 3);
    assert.equal(rateCount(after, 'submit', window, colleague), 2);
    assert.equal(rateCount(after, 'submit', window), 5);
  }

  await seedRateCounters([['submit', 'hour', worker, 60]]);
  const attemptsFull = await rateState();
  await rateLimited(await call(worker, submitPath, { body: bathroom }), 3600);
  assert.deepEqual(await rateState(), attemptsFull);
});

test('concurrent submissions can create only one report in the final company slot of a UTC day', async () => {
  const seededAt = Date.now();
  await seedRateCounters([['create', 'day', undefined, 39]], { nowMs: seededAt });
  const requests = [[worker, bathroom], [colleague, message]];
  const responses = await Promise.all(requests.map(([identity, body]) => call(identity, submitPath, { body })));
  const state = await rateState();
  const occupiedCompanyDays = Object.entries(state)
    .filter(([id, counter]) => id.startsWith('create_day_') && id.endsWith('_company') && counter.count === 40);
  const successful = responses.filter(response => response.status === 200).length;
  assert.ok(successful >= 1);
  assert.equal(successful, occupiedCompanyDays.length, 'A new UTC day offers its own final slot');
  if (Math.floor(seededAt / rateWindowMs.day) === Math.floor(Date.now() / rateWindowMs.day)) {
    assert.equal(successful, 1);
  }
  assert.equal(rateCount(state, 'create', 'day'), 78 + successful);
  assert.equal(rateCount(state, 'submit', 'hour'), 2, 'Both submissions use an attempt');

  for (const [index, [identity, report]] of requests.entries()) {
    const response = responses[index];
    if (response.status === 200) {
      assert.equal((await accepted(response)).reportId, report.reportId);
      assert.equal((await companyReports().doc(report.reportId).get()).exists, true);
      assert.equal((await rateCounters().parent.collection('usedReportIds').doc(report.reportId).get()).exists, true);
      assert.equal(rateCount(state, 'create', 'day', identity), 1);
    } else {
      await rateLimited(response, 86_400);
      await assertReportAndMarkerAbsent(report.reportId);
      assert.equal(rateCount(state, 'create', 'day', identity), 0);
    }
  }
});

test('expired counters awaiting cleanup do not consume the fresh window budget', async () => {
  await seedRateCounters([
    ['read', 'minute', worker, 60], ['read', 'minute', undefined, 120],
    ['read', 'hour', office, 600], ['read', 'hour', undefined, 1200],
    ['submit', 'minute', worker, 10], ['submit', 'hour', undefined, 120],
    ['create', 'day', worker, 20], ['create', 'day', undefined, 40],
  ], { nowMs: Date.now() - 4 * rateWindowMs.day, offsets: [0] });
  const expired = await rateState();
  assert.ok(Object.values(expired).every(counter => counter.expiresAt.toMillis() < Date.now()));

  const { receipt } = await accepted(await call(worker, submitPath, { body: message }));
  const item = { report: message, receipt };
  assertPage(await readPage(worker, ownPath), [item]);
  assertPage(await readPage(office, officePath), [item]);
  await assertOfficeAuditCounts(1);
  const fresh = await rateState();
  for (const [id, counter] of Object.entries(expired)) {
    assert.deepEqual(fresh[id], counter, 'The old counter remains untouched even though the new window is available');
    delete fresh[id];
  }
  assert.equal(rateCount(fresh, 'read', 'minute'), 2);
  assert.equal(rateCount(fresh, 'submit', 'minute'), 1);
  assert.equal(rateCount(fresh, 'create', 'day'), 1);
});
