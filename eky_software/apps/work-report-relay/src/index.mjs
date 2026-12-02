import { onRequest } from "firebase-functions/v2/https";
import { handleReportRequest } from "./probeHttp.mjs";
export { ownerWorkspaceConfirmation } from "./ownerHttp.mjs";

export const authorizationProbe = onRequest({
  region: "us-central1", cors: false, timeoutSeconds: 30, minInstances: 0, maxInstances: 2, concurrency: 4, cpu: 1
}, handleReportRequest);
