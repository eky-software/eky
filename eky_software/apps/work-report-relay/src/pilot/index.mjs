import { pilotWorkerFunction } from "./workerFunction.mjs";
import { workerAccessHandler } from "./workerAccessHttp.mjs";

export const workerReportAccess = pilotWorkerFunction({
  appName: "worker-access-pilot", serviceAccountParameter: "EKY_PILOT_RUNTIME_ACCOUNT", invoker: "public"
}, workerAccessHandler);
