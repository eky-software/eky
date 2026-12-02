import { readPilotSourceSettings } from "./workerFunction.mjs";
import { ProbeError } from "../probeContract.mjs";

export function readPilotOwnerSettings(env) {
  const { projectId, companyId } = readPilotSourceSettings(env);
  const ownerUid = env.EKY_PILOT_OWNER_UID;
  if (typeof ownerUid !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/u.test(ownerUid) ||
      env.EKY_EMULATOR_OWNER_UID !== undefined || env.EKY_EMULATOR_OWNER_COMPANY !== undefined) {
    throw new ProbeError("service_unavailable");
  }
  return { ownerUid, projectId, environmentId: projectId, cloudCompanyId: companyId };
}
