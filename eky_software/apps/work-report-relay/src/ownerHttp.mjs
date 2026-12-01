import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { createOwnerAttemptStore } from "./infrastructure/firebase/ownerAttemptStore.mjs";
import { assertLocalEmulators, demoProject } from "./probeContract.mjs";
import { ownerWorkspaceHandler } from "./pilot/ownerHttp.mjs";

let store;

function emulatorStore() {
  assertLocalEmulators(process.env);
  if (!store) {
    const settings = { ownerUid: process.env.EKY_EMULATOR_OWNER_UID, environmentId: demoProject,
      projectId: demoProject, cloudCompanyId: process.env.EKY_EMULATOR_OWNER_COMPANY };
    const app = initializeApp({ projectId: demoProject }, "owner-workspace-confirmation-emulator");
    store = createOwnerAttemptStore({ db: getFirestore(app), auth: getAuth(app), settings });
  }
  return store;
}

export const ownerWorkspaceConfirmation = onRequest({
  region: "us-central1", invoker: "private", cors: false, timeoutSeconds: 30,
  minInstances: 0, maxInstances: 2, concurrency: 4, cpu: 1
}, ownerWorkspaceHandler(emulatorStore));
