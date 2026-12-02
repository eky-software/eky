import { pilotWorkerFunction } from "./workerFunction.mjs";
import { workerSubmitHandler } from "./workerSubmitHttp.mjs";

export const workerReportSubmit = pilotWorkerFunction({
  appName: "worker-submit-pilot", serviceAccountParameter: "EKY_PILOT_SUBMIT_ACCOUNT", invoker: "private"
}, workerSubmitHandler);
