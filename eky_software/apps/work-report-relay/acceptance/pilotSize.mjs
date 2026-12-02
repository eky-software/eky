import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { before, after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { demoProject, maxPageBytes, maxPageItems, maxReportBytes } from '../src/probeContract.mjs';

import { authHost, firestoreHost, endpoint, signIn } from '../test-support/emulatorClient.mjs';

const readSpacingMs = 1_250;
const submitSpacingMs = 7_000;
const pageDeadlineMs = 30_000;
const roundDeadlineMs = 15 * 60_000;
const maxPageRequests = 400;
const maxRoundReports = 1_000;
const dayMs = 86_400_000;
const fixture = async name => JSON.parse(await readFile(new URL(`../test/fixtures/${name}.json`, import.meta.url)));
const bathroom = await fixture('bathroom');
const message = await fixture('message');
let app, db;

before(() => {
  assert.equal(process.env.GCLOUD_PROJECT, demoProject);
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, firestoreHost);
  assert.ok(process.env.EKY_EMULATOR_APP_PROOF, 'The demo runner supplies the synthetic worker proof');
  app = initializeApp({ projectId: demoProject }, 'pilot-sizing');
  db = getFirestore(app);
});
after(async () => { if (app) await deleteApp(app); });

function reportId(number) {
  return `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
}

function ordinaryReport(number) {
  return { ...(number % 2 ? bathroom : message), reportId: reportId(number) };
}

const maximum = {
  ...message, entries: Array.from({ length: 26 }, () => ({
    workDate: '2026-01-12', description: 'ä'.repeat(4_900), materials: [],
  })), officeMessage: '',
};
maximum.officeMessage = 'x'.repeat(maxReportBytes - Buffer.byteLength(JSON.stringify(maximum)));
assert.equal(Buffer.byteLength(JSON.stringify(maximum)), maxReportBytes);
const maximumReport = number => ({ ...maximum, reportId: reportId(number) });

async function scenario(name, makeReport) {
  const companyId = `pilot-sizing-${name}`;
  const [office, worker] = await Promise.all(['office', 'worker'].map(role => signIn(`${companyId}-${role}`)));
  const batch = db.batch();
  for (const [actor, actions] of [[worker, ['submitOwn', 'readOwn']], [office, ['readCompany']]]) {
    const ref = db.collection('members').doc(Buffer.from(actor.uid).toString('base64url'));
    batch.create(ref, { active: true, companyId, actions });
  }
  await batch.commit();
  return { companyId, office, worker, makeReport, historyStart: Date.now() - 350 * dayMs };
}

// Populate historical receipt dates under the pilot's daily creation limit.
// Fresh reports still enter through the worker's authenticated HTTP endpoint.
async function seedHistory(context, first, last) {
  const company = db.collection('companies').doc(context.companyId);
  for (let start = first; start <= last; start += 12) {
    const batch = db.batch();
    for (let i = start; i <= Math.min(last, start + 11); i++) {
      const report = context.makeReport(i);
      const receivedMs = context.historyStart + i * 8 * 3_600_000;
      const cloudReceivedAt = Timestamp.fromMillis(receivedMs);
      batch.create(company.collection('reports').doc(report.reportId), {
        report, submittedByUid: context.worker.uid, cloudReceivedAt,
        expiresAt: Timestamp.fromMillis(receivedMs + 365 * dayMs),
      });
      batch.create(company.collection('usedReportIds').doc(report.reportId), { schemaVersion: 1 });
    }
    await batch.commit();
  }
}

async function submit(context, number) {
  const report = context.makeReport(number);
  const response = await fetch(endpoint + '/v1/work-reports', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(pageDeadlineMs),
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${context.worker.token}`,
      'X-Firebase-AppCheck': process.env.EKY_EMULATOR_APP_PROOF, 'X-Eky-Expected-Company': context.companyId,
    },
    body: JSON.stringify(report),
  });
  assert.equal(response.status, 200, 'Worker submission succeeds under the unchanged server quotas');
  const receipt = await response.json();
  assert.ok(receipt.reportId === report.reportId && receipt.receipt.submittedByUid === context.worker.uid);
  return receipt;
}

function startPacer(intervalMs) {
  let earliest = -Infinity;
  return async signal => {
    while (performance.now() < earliest) {
      await delay(Math.ceil(earliest - performance.now()), undefined, { signal });
    }
    earliest = performance.now() + intervalMs;
  };
}

async function readJson(response, limit) {
  assert.equal(response.status, 200, 'The protected relay read completed');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    assert.ok(bytes <= limit, 'Response bytes stay within the route limit');
    chunks.push(chunk);
  }
  return { value: JSON.parse(Buffer.concat(chunks, bytes)), bytes };
}

async function officeRound(context, pace, expectedNumber) {
  const roundStart = performance.now();
  const roundSignal = AbortSignal.timeout(roundDeadlineMs);
  const headers = { Authorization: `Bearer ${context.office.token}` };
  const read = async (path, limit, routeHeaders) => {
    const signal = AbortSignal.any([roundSignal, AbortSignal.timeout(pageDeadlineMs)]);
    await pace(signal);
    const response = await fetch(endpoint + path, { headers: { ...headers, ...routeHeaders }, redirect: 'error', signal });
    return readJson(response, limit);
  };
  const { value: access } = await read('/v1/office/report-access', 4 * 1024);
  assert.ok(access.uid === context.office.uid && access.source.cloudCompanyId === context.companyId &&
    access.source.environmentId === demoProject && access.source.firebaseProjectId === demoProject &&
    isDeepStrictEqual(access.actions, ['readCompany']), 'Office preflight confirms the expected identity and company');
  const pageHeaders = { 'X-Eky-Expected-Company': context.companyId };
  let pages = 0, bytes = 0, processed = 0, received = 0, reachedLimit = false;
  while (true) {
    assert.ok(++pages <= maxPageRequests, 'Page attempts stay within the round budget');
    const { value, bytes: pageBytes } = await read('/v1/office/work-reports', maxPageBytes, pageHeaders);
    bytes += pageBytes;
    assert.ok(value.responseVersion === 1 && value.source.cloudCompanyId === context.companyId &&
      value.source.environmentId === demoProject, 'Every page remains in the verified source');
    assert.ok(Array.isArray(value.items) && value.items.length <= maxPageItems);
    received += value.items.length;
    for (const item of value.items) {
      if (processed === maxRoundReports) { reachedLimit = true; break; }
      const number = expectedNumber(++processed);
      assert.ok(item.receipt.submittedByUid === context.worker.uid &&
        isDeepStrictEqual(item.report, context.makeReport(number)), 'Whole reports arrive intact and in receipt order');
    }
    if (reachedLimit || value.nextCursor === null) break;
    assert.ok(typeof value.nextCursor === 'string' && value.nextCursor.length <= 512 && value.items.length > 0);
    pageHeaders['X-Eky-Work-Report-Cursor'] = value.nextCursor;
  }
  const elapsedMs = Math.ceil(performance.now() - roundStart);
  assert.ok(elapsedMs <= roundDeadlineMs);
  assert.ok(elapsedMs >= pages * readSpacingMs, 'Monotonic pacing includes the preflight and every page start');
  return { pages, bytes, processed, received, reachedLimit, elapsedMs };
}

async function checkTotals(context, rounds) {
  const pages = rounds.reduce((sum, round) => sum + round.pages, 0);
  const received = rounds.reduce((sum, round) => sum + round.received, 0);
  const audits = await db.collection('officeReadAudit').where('companyId', '==', context.companyId).get();
  assert.equal(audits.size, pages, 'Every successful office page has one audit');
  assert.equal(audits.docs.reduce((sum, doc) => sum + doc.get('reportCount'), 0), received);
  const counters = await db.collection('companies').doc(context.companyId).collection('workReportRateLimits').get();
  const readTotal = counters.docs.filter(doc => /^read_hour_\d+_company$/u.test(doc.id))
    .reduce((sum, doc) => sum + doc.get('count'), 0);
  assert.equal(readTotal, pages + rounds.length, 'Each access check and page spent one shared read reservation');
}

test('pilot-sized office reads through Auth, Functions and Firestore', { concurrency: true }, async t => {
  await Promise.all([
    t.test('1000 maximum-sized reports fit a single paced round', async t => {
      const context = await scenario('maximum', maximumReport);
      await seedHistory(context, 1, 999);
      await submit(context, 1000);
      const round = await officeRound(context, startPacer(readSpacingMs), n => n);
      assert.equal(round.pages, 334, 'Three full-size reports fit a page');
      assert.equal(round.processed, 1000);
      assert.equal(round.received, 1000);
      assert.equal(round.reachedLimit, false);
      await checkTotals(context, [round]);
      t.diagnostic(`1000 maximum-size reports: ${round.pages} pages, 1 access check, ${round.bytes} response bytes, ${round.elapsedMs} ms`);
    }),
    t.test('repeated ordinary reads and the 1001-report boundary share the approved quotas', async t => {
      const context = await scenario('ordinary', ordinaryReport);
      await seedHistory(context, 1, 98);
      const paceSubmit = startPacer(submitSpacingMs);
      for (const number of [1000, 1001]) {
        await paceSubmit(AbortSignal.timeout(pageDeadlineMs));
        await submit(context, number);
      }
      const paceRead = startPacer(readSpacingMs);
      const rounds = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        const ordinary = await officeRound(context, paceRead, n => n <= 98 ? n : n + 901);
        assert.equal(ordinary.processed, 100);
        assert.equal(ordinary.received, 100);
        assert.equal(ordinary.reachedLimit, false);
        assert.equal(ordinary.pages, 6);
        rounds.push(ordinary);
      }
      await seedHistory(context, 99, 999);
      const overflow = await officeRound(context, paceRead, n => n);
      assert.equal(overflow.pages, 51);
      assert.equal(overflow.processed, 1000);
      assert.equal(overflow.received, 1001);
      assert.equal(overflow.reachedLimit, true);
      await checkTotals(context, [...rounds, overflow]);
      t.diagnostic(`Ordinary rounds: ${rounds.map(r => r.elapsedMs).join(' / ')} ms, 6 pages each; 1001-report dataset: 51 pages, ${overflow.elapsedMs} ms, 1000 processed`);
    }),
  ]);
});
