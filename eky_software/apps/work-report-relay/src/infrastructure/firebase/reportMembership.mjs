import { companyIdPattern, ProbeError } from "../../probeContract.mjs";

export const submitOwn = "submitOwn";
export const readOwn = "readOwn";
export const readCompany = "readCompany";
const reportActions = [submitOwn, readOwn, readCompany];

export async function readMembership(db, tx, uid) {
  const key = Buffer.from(uid, "utf8").toString("base64url");
  const member = (await tx.get(db.collection("members").doc(key))).data();
  if (member?.active !== true || typeof member.companyId !== "string" ||
      !companyIdPattern.test(member.companyId) || !Array.isArray(member.actions) ||
      !member.actions.every((permission) => reportActions.includes(permission)) ||
      (member.actions.includes(readCompany) && member.actions.some((permission) => permission !== readCompany))) {
    throw new ProbeError("forbidden");
  }
  return member;
}

export async function readMemberActions(db, tx, uid, candidates, requiredCompany) {
  const member = await readMembership(db, tx, uid);
  if (requiredCompany !== undefined && member.companyId !== requiredCompany) throw new ProbeError("forbidden");
  const actions = candidates.filter(permission => member.actions.includes(permission));
  if (actions.length === 0) throw new ProbeError("forbidden");
  return { companyId: member.companyId, actions };
}
