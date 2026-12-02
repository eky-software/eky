import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { isDeepStrictEqual } from 'node:util';
import { assertLocalEmulatorProject, companyIdPattern, demoProject, ProbeError } from '../../probeContract.mjs';
import { verifiedUid } from './probeIdentity.mjs';
import { readCompany, readOwn, submitOwn } from './probeStore.mjs';

const appName = 'eky-local-relay-maintenance';
const actionsByRole = new Map([['office', [readCompany]], ['worker', [submitOwn, readOwn]]]);

// Private process entry only. The test operator is selected by the demo runner,
// independently of the caller, membership data and the target being changed.
export async function emulatorOperator(authorization, companyId) {
  assertLocalEmulatorProject(process.env);
  if (typeof companyId !== 'string' || !companyIdPattern.test(companyId)) throw new ProbeError('invalid_request');
  const allowedUid = process.env.EKY_EMULATOR_OPERATOR_UID;
  if (!allowedUid) throw new ProbeError('forbidden');
  const app = getApps().find(existing => existing.name === appName) ?? initializeApp({ projectId: demoProject }, appName);
  const auth = getAuth(app);
  const actorUid = await verifiedUid(auth, authorization);
  if (actorUid !== allowedUid) throw new ProbeError('forbidden');
  return { db: getFirestore(app), actorUid, auth };
}

export async function changeEmulatorMembership(authorization, { companyId, targetUid, role, googleSubject }) {
  const { db, auth, actorUid } = await emulatorOperator(authorization, companyId);
  if (typeof targetUid !== 'string' || !targetUid.isWellFormed() || targetUid.length < 1 || targetUid.length > 128 ||
      (role !== 'closed' && !actionsByRole.has(role))) throw new ProbeError('invalid_request');
  const active = role !== 'closed';
  const actions = active ? actionsByRole.get(role) : [];
  if (active) {
    const target = await auth.getUser(targetUid);
    if (target.disabled || typeof googleSubject !== 'string' || !googleSubject ||
        !target.providerData.some(provider => provider.providerId === 'google.com' && provider.uid === googleSubject)) {
      throw new ProbeError('forbidden');
    }
  }
  const member = db.collection('members').doc(Buffer.from(targetUid).toString('base64url'));
  const audit = db.collection('membershipAudit').doc();
  return db.runTransaction(async tx => {
    const previous = (await tx.get(member)).data();
    if (!previous && !active) throw new ProbeError('not_found');
    if (previous && previous.companyId !== companyId) throw new ProbeError('context_mismatch');
    if (previous && (typeof previous.active !== 'boolean' || !Array.isArray(previous.actions) ||
        !previous.actions.every(action => [readCompany, readOwn, submitOwn].includes(action)))) {
      throw new ProbeError('service_unavailable');
    }
    const next = { companyId, active, actions };
    if (isDeepStrictEqual(previous, next)) return 'unchanged';
    tx.set(member, next);
    tx.create(audit, {
      actorUid, targetUid, companyId, change: active ? 'grant' : 'close', changedAt: FieldValue.serverTimestamp(),
      previousActions: previous?.active ? previous.actions : [], actions,
    });
    return 'changed';
  });
}
