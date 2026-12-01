import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { defineSecret, defineString } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { officeCursorCodec } from "./officeCursorSecret.mjs";
import { officeReportHandler } from "./officeHttp.mjs";
import { readPilotSourceSettings } from "./workerFunction.mjs";

const keyring = defineSecret("EKY_OFFICE_CURSOR_KEYRING");
let services;
function getServices() {
  if (services) return services;
  const settings = readPilotSourceSettings(process.env);
  const codec = officeCursorCodec(keyring.value(), settings.projectId);
  const app = initializeApp({ projectId: settings.projectId }, "office-read-pilot");
  services = { settings, auth: getAuth(app), db: getFirestore(app), getCursorCodec: () => codec };
  return services;
}

export const officeReportRead = onRequest({
  region: "europe-north1", serviceAccount: defineString("EKY_PILOT_OFFICE_ACCOUNT"),
  secrets: [keyring], invoker: "private", cors: false, minInstances: 0, maxInstances: 2,
  concurrency: 4, cpu: 1, memory: "256MiB", timeoutSeconds: 30
}, officeReportHandler(getServices));
