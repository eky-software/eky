import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { text as readStreamText } from 'node:stream/consumers';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { assertLocalEmulators, demoProject } from '../src/probeContract.mjs';
import { endpoint, signIn } from '../test-support/emulatorClient.mjs';

const ownAccess = '/v1/me/report-access';
const officeAccess = '/v1/office/report-access';
const ownRead = '/v1/me/work-reports';
const officeRead = '/v1/office/work-reports';
const workerActions = ['submitOwn', 'readOwn'];
const officeActions = ['readCompany'];
const hourMs = 3_600_000;
const retentionMs = 48 * hourMs;
let app, db, worker, office, outsider, company;
let scenario = 0;

function member(identity) {
  return db.collection('members').doc(Buffer.from(identity.uid).toString('base64url'));
}

function headers(identity, path, extra = {}) {
  const result = { ...extra };
  if (identity) result.Authorization = `Bearer ${identity.token}`;
  if (path.startsWith('/v1/me/')) result['X-Firebase-AppCheck'] = process.env.EKY_EMULATOR_APP_PROOF;
  return result;
}

function call(identity, path, extra) {
  return fetch(endpoint + path, { headers: headers(identity, path, extra), redirect: 'error' });
}

async function getWithBody(identity, path) {
  // Fetch prohibits a GET body, so exercise the Functions HTTP boundary directly.
  const body = '{}';
  const response = await new Promise((resolve, reject) => {
    const outgoing = request(endpoint + path, {
      method: 'GET',
      headers: headers(identity, path, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }),
      signal: AbortSignal.timeout(15_000),
    }, resolve);
    outgoing.on('error', reject);
    outgoing.end(body);
  });
  return new Response(await readStreamText(response), { status: response.statusCode, headers: response.headers });
}

function assertHeaders(response) {
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-type'), /^application\/json(?:;|$)/u);
}

async function accepted(response, identity, actions, cloudCompanyId = company) {
  assert.equal(response.status, 200);
  assertHeaders(response);
  const body = await response.text();
  assert.ok(Buffer.byteLength(body, 'utf8') <= 4_096);
  assert.deepEqual(JSON.parse(body), {
    responseVersion: 1,
    source: { environmentId: demoProject, firebaseProjectId: demoProject, cloudCompanyId },
    uid: identity.uid,
    actions,
  });
}

async function denied(response, status, code) {
  assert.equal(response.status, status);
  assertHeaders(response);
  const result = await response.json();
  assert.deepEqual(Object.keys(result).sort(), ['error', 'responseVersion']);
  assert.equal(result.responseVersion, 1);
  assert.deepEqual(Object.keys(result.error).sort(), ['code', 'message']);
  assert.equal(result.error.code, code);
  assert.equal(typeof result.error.message, 'string');
  if (status === 429) {
    const retryAfter = response.headers.get('retry-after');
    assert.match(retryAfter ?? '', /^[1-9]\d*$/u);
    assert.ok(Number(retryAfter) <= 3_600);
  } else {
    assert.equal(response.headers.get('retry-after'), null);
  }
}

function companyRef(companyId = company) {
  return db.collection('companies').doc(companyId);
}

function counters(companyId = company) {
  return companyRef(companyId).collection('workReportRateLimits');
}

async function rateState(companyId = company) {
  return Object.fromEntries((await counters(companyId).get()).docs.map(doc => [doc.id, doc.data()]));
}

function subject(identity) {
  return identity ? `uid_${createHash('sha256').update(identity.uid).digest('hex')}` : 'company';
}

function totalHourlyReads(state, identity) {
  return Object.entries(state)
    .filter(([key]) => key.startsWith('read_hour_') && key.endsWith(`_${subject(identity)}`))
    .reduce((sum, [, { count }]) => sum + count, 0);
}

async function seedReadHour(identity, count) {
  const batch = db.batch();
  const activeWindowStart = Math.floor(Date.now() / hourMs) * hourMs;
  for (const windowStartMs of [activeWindowStart, activeWindowStart + hourMs]) {
    const windowEndMs = windowStartMs + hourMs;
    batch.set(counters().doc(`read_hour_${windowStartMs}_${subject(identity)}`), {
      count, windowEndMs, expiresAt: Timestamp.fromMillis(windowEndMs + retentionMs),
    });
  }
  await batch.commit();
}

async function assertNoOfficeReadAudit() {
  assert.ok((await db.collection('officeReadAudit').where('companyId', '==', company).get()).empty);
}

before(async () => {
  assertLocalEmulators({ ...process.env, FUNCTIONS_EMULATOR: 'true' });
  assert.ok(process.env.EKY_EMULATOR_APP_PROOF, 'Run via the demo emulator suite');
  app = initializeApp({ projectId: demoProject }, 'access-tests');
  db = getFirestore(app);
  [worker, office, outsider] = await Promise.all(
    ['report-access-worker', 'report-access-office', 'report-access-outsider'].map(signIn),
  );
});

beforeEach(async () => {
  company = `report-access-company-${++scenario}`;
  const batch = db.batch();
  batch.set(member(worker), { active: true, companyId: company, actions: workerActions });
  batch.set(member(office), { active: true, companyId: company, actions: officeActions });
  await batch.commit();
});

after(async () => {
  if (app) await deleteApp(app);
});

test('access exposes the current verified context and only its permitted report actions', async () => {
  await member(worker).update({ actions: [...workerActions].reverse(), extra: 'private-membership-data' });
  await companyRef().collection('reports').doc('invalid-report-document').set({ report: 'private-report-data' });
  await accepted(await call(worker, ownAccess), worker, workerActions);
  await accepted(await call(office, officeAccess), office, officeActions);
  await assertNoOfficeReadAudit();

  const otherCompany = `${company}-other`;
  await member(worker).update({ companyId: otherCompany, actions: ['readOwn'] });
  await accepted(await call(worker, ownAccess), worker, ['readOwn'], otherCompany);
  await denied(await call(worker, ownRead, { 'X-Eky-Expected-Company': company }), 403, 'context_mismatch');
  assert.equal(totalHourlyReads(await rateState(otherCompany), worker), 1);
});

test('access rejects client-supplied context, continuation, query and GET bodies', async () => {
  for (const [identity, path] of [[worker, ownAccess], [office, officeAccess]]) {
    await denied(await call(identity, `${path}?companyId=${company}`), 400, 'invalid_request');
    await denied(await call(identity, path, { 'X-Eky-Expected-Company': company }), 400, 'invalid_request');
    await denied(await call(identity, path, { 'X-Eky-Expected-Company': '' }), 400, 'invalid_request');
    await denied(await call(identity, path, { 'X-Eky-Work-Report-Cursor': 'client-continuation' }), 400, 'invalid_request');
    await denied(await getWithBody(identity, path), 400, 'invalid_request');
  }
  assert.deepEqual(await rateState(), {});
  await assertNoOfficeReadAudit();
});

test('access fails closed for missing authentication or membership and another role', async () => {
  for (const path of [ownAccess, officeAccess]) {
    await denied(await call(undefined, path), 401, 'unauthorized');
    await denied(await call({ token: 'invalid-token' }, path), 401, 'unauthorized');
    await denied(await call(outsider, path), 403, 'forbidden');
  }
  await denied(await call(worker, officeAccess), 403, 'forbidden');
  await denied(await call(office, ownAccess), 403, 'forbidden');
  await member(worker).update({ actions: [...workerActions, ...officeActions] });
  await denied(await call(worker, ownAccess), 403, 'forbidden');
  await denied(await call(worker, officeAccess), 403, 'forbidden');
  await member(office).update({ active: false });
  await denied(await call(office, officeAccess), 403, 'forbidden');
  assert.deepEqual(await rateState(), {});
  await assertNoOfficeReadAudit();
});

test('both access routes check Firebase Auth disablement, session revocation and deletion', async () => {
  const auth = getAuth(app);
  const routeMembers = [[ownAccess, workerActions], [officeAccess, officeActions]];
  const actors = [];
  for (const [index, [path, actions]] of routeMembers.entries()) {
    const identity = await signIn(`report-access-lifecycle-${index}`);
    await member(identity).set({ active: true, companyId: company, actions });
    await accepted(await call(identity, path), identity, actions);
    actors.push({ identity, path });
  }
  const beforeAuthChanges = await rateState();

  for (const { identity, path } of actors) {
    await auth.updateUser(identity.uid, { disabled: true });
    await denied(await call(identity, path), 401, 'user_disabled');
    await auth.updateUser(identity.uid, { disabled: false });
  }
  // Firebase Auth records both the original sign-in and the revocation at whole-second precision.
  const signedInAt = Math.max(...actors.map(({ identity }) =>
    JSON.parse(Buffer.from(identity.token.split('.')[1], 'base64url').toString('utf8')).auth_time,
  ));
  const nextSecond = (signedInAt + 1) * 1_000;
  if (nextSecond > Date.now()) await delay(nextSecond - Date.now());

  for (const { identity, path } of actors) {
    await auth.revokeRefreshTokens(identity.uid);
    await denied(await call(identity, path), 401, 'session_revoked');
    await auth.deleteUser(identity.uid);
    await denied(await call(identity, path), 401, 'user_unavailable');
  }
  assert.deepEqual(await rateState(), beforeAuthChanges);
  await assertNoOfficeReadAudit();
});

test('access reserves the same account and company read budget used by report pages', async () => {
  await accepted(await call(worker, ownAccess), worker, workerActions);
  await accepted(await call(office, officeAccess), office, officeActions);
  const spent = await rateState();
  assert.equal(totalHourlyReads(spent, worker), 1);
  assert.equal(totalHourlyReads(spent, office), 1);
  assert.equal(totalHourlyReads(spent), 2);

  await seedReadHour(worker, 600);
  const uidLimit = await rateState();
  await denied(await call(worker, ownAccess), 429, 'rate_limited');
  await denied(await call(worker, ownRead, { 'X-Eky-Expected-Company': company }), 429, 'rate_limited');
  assert.deepEqual(await rateState(), uidLimit);
  await accepted(await call(office, officeAccess), office, officeActions);

  await seedReadHour(undefined, 1_200);
  const companyLimit = await rateState();
  await denied(await call(office, officeAccess), 429, 'rate_limited');
  await denied(await call(office, officeRead, { 'X-Eky-Expected-Company': company }), 429, 'rate_limited');
  assert.deepEqual(await rateState(), companyLimit);
  await assertNoOfficeReadAudit();
});

test('an unavailable quota transaction exposes no access context', async () => {
  await seedReadHour(undefined, 'invalid');
  const malformedState = await rateState();
  await denied(await call(worker, ownAccess), 503, 'service_unavailable');
  await denied(await call(office, officeAccess), 503, 'service_unavailable');
  assert.deepEqual(await rateState(), malformedState);
  await assertNoOfficeReadAudit();
});

test('simultaneous access checks share the last available company read slot', async () => {
  const startedAt = Date.now();
  await seedReadHour(undefined, 1199);
  const responses = await Promise.all([call(worker, ownAccess), call(office, officeAccess)]);
  const state = await rateState();
  const filledWindows = Object.entries(state).filter(([id, value]) =>
    id.startsWith('read_hour_') && id.endsWith('_company') && value.count === 1200);
  const successful = responses.filter(response => response.status === 200).length;
  assert.equal(successful, filledWindows.length);
  if (Math.floor(startedAt / hourMs) === Math.floor(Date.now() / hourMs)) assert.equal(successful, 1);
  for (const [index, response] of responses.entries()) {
    if (response.status === 200) {
      if (index === 0) await accepted(response, worker, workerActions);
      else await accepted(response, office, officeActions);
    } else await denied(response, 429, 'rate_limited');
  }
  assert.equal(totalHourlyReads(state), 2398 + successful);
  await assertNoOfficeReadAudit();
});
