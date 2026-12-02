import { applicationDefault } from "firebase-admin/app";
import { createOwnerRetentionBatch } from "../infrastructure/firebase/ownerRetentionBatch.mjs";
import { ownerRetentionTransport } from "../infrastructure/firebase/ownerRetentionTransport.mjs";
import { defineString } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { requireCompletedOwnerAttemptRetention } from "../ownerAttemptRetentionRun.mjs";
import { readPilotSourceSettings } from "./workerFunction.mjs";
import { ownerRetentionHandler } from "./ownerRetentionHttp.mjs";

let services;
export const ownerAttemptCleanup = onRequest({
  region: "europe-north1", serviceAccount: defineString("EKY_PILOT_OWNER_CLEANUP_ACCOUNT"),
  invoker: "private", cors: false, minInstances: 0, maxInstances: 1,
  concurrency: 1, cpu: 1, memory: "256MiB", timeoutSeconds: 30
}, ownerRetentionHandler(async markStage => {
  if (!services) {
    const { projectId } = readPilotSourceSettings(process.env);
    services = { projectId, credential: applicationDefault() };
  }
  const transport = ownerRetentionTransport(services.projectId, services.credential, fetch, markStage);
  const redactBatch = createOwnerRetentionBatch(services.projectId, transport);
  await requireCompletedOwnerAttemptRetention({ redactBatch });
}));
