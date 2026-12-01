import { initializeApp } from "firebase-admin/app";
import { getAppCheck } from "firebase-admin/app-check";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { defineString } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { companyIdPattern, ProbeError } from "../probeContract.mjs";

export function readPilotSourceSettings(env) {
  const projectId = env.EKY_PILOT_PROJECT;
  const companyId = env.EKY_PILOT_COMPANY;
  if (!projectId || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(projectId) || projectId.startsWith("demo-") ||
      !(env.GCLOUD_PROJECT === projectId || env.GOOGLE_CLOUD_PROJECT === projectId) ||
      [env.GCLOUD_PROJECT, env.GOOGLE_CLOUD_PROJECT].some(value => value !== undefined && value !== projectId) ||
      !companyId || !companyIdPattern.test(companyId) ||
      ["FUNCTIONS_EMULATOR", "FIREBASE_AUTH_EMULATOR_HOST", "FIRESTORE_EMULATOR_HOST", "FIREBASE_EMULATOR_HUB",
        "EKY_EMULATOR_APP_PROOF", "EKY_EMULATOR_OTHER_APP_PROOF"].some(key => env[key] !== undefined)) {
    throw new ProbeError("service_unavailable");
  }
  return { projectId, companyId };
}

export function readPilotSettings(env) {
  const source = readPilotSourceSettings(env);
  const appId = env.EKY_PILOT_ANDROID_APP_ID;
  if (!/^1:[0-9]+:android:[0-9a-f]+$/u.test(appId ?? "")) throw new ProbeError("service_unavailable");
  return { ...source, appId };
}

export function pilotWorkerFunction({ appName, serviceAccountParameter, invoker }, buildHandler) {
  const serviceAccount = defineString(serviceAccountParameter);
  let services;
  function getServices() {
    if (services) return services;
    const settings = readPilotSettings(process.env);
    const app = initializeApp({ projectId: settings.projectId }, appName);
    services = { settings, auth: getAuth(app), appCheck: getAppCheck(app), db: getFirestore(app) };
    return services;
  }
  return onRequest({
    region: "europe-north1", serviceAccount, invoker, cors: false,
    minInstances: 0, maxInstances: 2, concurrency: 4, cpu: 1, memory: "256MiB", timeoutSeconds: 30
  }, buildHandler(getServices));
}
