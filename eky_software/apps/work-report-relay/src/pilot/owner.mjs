import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { createOwnerAttemptStore } from "../infrastructure/firebase/ownerAttemptStore.mjs";
import { readPilotOwnerSettings } from "./ownerSettings.mjs";
import { defineString } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { ownerWorkspaceHandler } from "./ownerHttp.mjs";

let store;
function getStore() {
  if (store) return store;
  const settings = readPilotOwnerSettings(process.env);
  const app = initializeApp({ projectId: settings.projectId }, "workspace-owner-pilot");
  store = createOwnerAttemptStore({ settings, auth: getAuth(app), db: getFirestore(app) });
  return store;
}

export const ownerWorkspaceConfirmation = onRequest({
  region: "europe-north1", serviceAccount: defineString("EKY_PILOT_OWNER_ACCOUNT"),
  invoker: "private", cors: false, minInstances: 0, maxInstances: 2,
  concurrency: 4, cpu: 1, memory: "256MiB", timeoutSeconds: 30
}, ownerWorkspaceHandler(getStore));
