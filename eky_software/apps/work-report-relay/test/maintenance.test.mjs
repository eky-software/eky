import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp, Transaction } from 'firebase-admin/firestore';
import { assertLocalEmulatorProject, demoProject } from '../src/probeContract.mjs';
import { changeEmulatorMembership } from '../src/infrastructure/firebase/probeMaintenance.mjs';
import { inspectEmulatorCompany, verifyEmulatorRestoration } from '../src/infrastructure/firebase/probeIntegrity.mjs';
import { endpoint, signIn } from '../test-support/emulatorClient.mjs';

const bathroom = JSON.parse(await readFile(new URL('./fixtures/bathroom.json', import.meta.url)));
const companyId = 'maintenance-membership-company';
const targetSubject = 'maintenance-third-worker';
const restoreCompany = 'maintenance-restoration-company';
const actions = ['submitOwn', 'readOwn'];
let app, db, operator, third, office;
const bearer = actor => `Bearer ${actor.token}`;
const target = () => ({ companyId, targetUid: third.uid, role: 'worker', googleSubject: targetSubject });
const matches = code => error => error.code === code || error.message === code;

before(async () => {
  assertLocalEmulatorProject(process.env);
  app = initializeApp({ projectId: demoProject }, 'maintenance-test-readback');
  db = getFirestore(app);
  [operator, third, office] = await Promise.all(['maintenance-operator', targetSubject, 'maintenance-office'].map(signIn));
  process.env.EKY_EMULATOR_OPERATOR_UID = operator.uid;
});
after(async () => {
  delete process.env.EKY_EMULATOR_OPERATOR_UID;
  await Promise.all(getApps().map(deleteApp));
});

async function access(actor, worker) {
  const headers = { Authorization: bearer(actor) };
  if (worker) headers['X-Firebase-AppCheck'] = process.env.EKY_EMULATOR_APP_PROOF;
  const response = await fetch(endpoint + (worker ? '/v1/me/report-access' : '/v1/office/report-access'), {
    headers, redirect: 'error', signal: AbortSignal.timeout(30_000),
  });
  await response.body.cancel();
  return response.status;
}

test('an operator grants a verified third account and closes access with an atomic and restricted change audit', async t => {
  const change = command => changeEmulatorMembership(bearer(operator), command);
  const member = db.collection('members').doc(Buffer.from(third.uid).toString('base64url'));
  const audits = db.collection('membershipAudit').where('targetUid', '==', third.uid);
  await change({ companyId, targetUid: office.uid, role: 'office', googleSubject: 'maintenance-office' });
  assert.equal(await access(office, false), 200);
  assert.equal(await access(third, true), 403);
  await assert.rejects(changeEmulatorMembership(bearer(office), target()), matches('forbidden'));
  await assert.rejects(change({ ...target(), googleSubject: 'different-google-subject' }), matches('forbidden'));
  assert.equal((await member.get()).exists, false);
  assert.equal((await audits.get()).size, 0);

  // Replace this transaction's generated audit destination with an existing
  // document. Firestore itself rejects the commit and rolls back the grant.
  const occupied = db.collection('membershipAudit').doc();
  await occupied.create({ fixture: true });
  const originalCreate = Transaction.prototype.create;
  const fault = t.mock.method(Transaction.prototype, 'create', function (ref, data) {
    if (ref.parent.id === 'membershipAudit') return originalCreate.call(this, occupied, data);
    return originalCreate.call(this, ref, data);
  });
  try {
    await assert.rejects(change(target()), error => error.code === 6);
  } finally {
    fault.mock.restore();
  }
  assert.equal((await member.get()).exists, false);
  assert.equal((await audits.get()).size, 0);
  assert.equal(await change(target()), 'changed');
  assert.equal(await change(target()), 'unchanged');
  assert.equal(await access(third, true), 200);
  await assert.rejects(change({ ...target(), companyId: 'unrelated-company' }), matches('context_mismatch'));
  assert.equal(await change({ companyId, targetUid: third.uid, role: 'closed' }), 'changed');
  assert.equal(await access(third, true), 403);
  assert.equal(await change({ companyId, targetUid: third.uid, role: 'closed' }), 'unchanged');
  assert.ok(isDeepStrictEqual((await member.get()).data(), { companyId, active: false, actions: [] }));
  const entries = (await audits.get()).docs;
  assert.equal(entries.length, 2);
  for (const doc of entries) {
    const data = doc.data();
    const grant = data.change === 'grant';
    assert.ok(grant || data.change === 'close');
    assert.ok(data.changedAt instanceof Timestamp);
    assert.ok(isDeepStrictEqual(data, {
      change: grant ? 'grant' : 'close', changedAt: data.changedAt, actorUid: operator.uid,
      targetUid: third.uid, companyId, previousActions: grant ? [] : actions, actions: grant ? actions : [],
    }), 'The change audit contains only approved references, time and permission changes');
  }
  assert.equal(new Set(entries.map(doc => doc.get('change'))).size, 2);
  const url = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${demoProject}/databases/(default)/documents/membershipAudit/${entries[0].id}`;
  for (const actor of [third, office]) {
    const response = await fetch(url, { headers: { Authorization: bearer(actor) }, redirect: 'error' });
    assert.equal(response.status, 403);
    await response.body.cancel();
  }
  await getAuth(app).updateUser(third.uid, { disabled: true });
  await assert.rejects(change(target()), matches('forbidden'));
});

test('bounded document-ID inspection detects hidden and missing records and compares a restored company with a trusted reference', async () => {
  const company = db.collection('companies').doc(restoreCompany);
  const reports = company.collection('reports');
  const markers = company.collection('usedReportIds');
  const reportRef = reports.doc(bathroom.reportId);
  const markerRef = markers.doc(bathroom.reportId);
  const retired = markers.doc('00000000-0000-4000-8000-000000000099');
  const received = Timestamp.fromMillis(Date.now() - 86_400_000);
  const expiresAt = new Timestamp(received.seconds + 365 * 86_400, received.nanoseconds);
  const original = { report: bathroom, cloudReceivedAt: received, expiresAt, submittedByUid: third.uid };
  const marker = { schemaVersion: 1 };
  const seed = db.batch();
  seed.create(reportRef, original);
  seed.create(markerRef, marker);
  seed.create(retired, marker);
  await seed.commit();
  const inspect = budget => inspectEmulatorCompany(bearer(operator), restoreCompany, budget);
  await assert.rejects(inspectEmulatorCompany(bearer(office), restoreCompany, 3), matches('forbidden'));
  await assert.rejects(inspect(2), matches('inventory_limit_reached'));
  const reference = await inspect(3);
  const verify = () => verifyEmulatorRestoration(bearer(operator), restoreCompany, 3, reference);
  assert.equal(reference.reports.count, 1);
  assert.equal(reference.usedReportIds.count, 2);

  await reportRef.update({ cloudReceivedAt: FieldValue.delete() });
  assert.equal((await reports.orderBy('cloudReceivedAt').get()).size, 0);
  await assert.rejects(inspect(3), matches('stored_report_invalid'));
  await reportRef.set(original);
  await markerRef.delete();
  await assert.rejects(inspect(3), matches('stored_report_invalid'));

  // A restore missing a retired marker looks consistent to a report-only
  // scanner. Restore the independently recorded marker before verification.
  const clear = db.batch();
  clear.delete(reportRef);
  clear.delete(retired);
  await clear.commit();
  const restore = db.batch();
  restore.create(reportRef, original);
  restore.create(markerRef, marker);
  await restore.commit();
  await assert.rejects(verify(), matches('restore_inventory_mismatch'));
  await retired.create(marker);
  const changedTime = new Timestamp(received.seconds + 60, received.nanoseconds);
  await reportRef.update({ cloudReceivedAt: changedTime, expiresAt: new Timestamp(expiresAt.seconds + 60, expiresAt.nanoseconds) });
  await assert.rejects(verify(), matches('restore_inventory_mismatch'));
  await reportRef.set(original);
  await retired.set({ schemaVersion: 2 });
  await assert.rejects(verify(), matches('stored_report_invalid'));
  await retired.set(marker);
  await verify();
});
