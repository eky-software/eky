import { timingSafeEqual } from "node:crypto";
import { assertLocalEmulators, ProbeError } from "../../probeContract.mjs";

const androidApp = "demo-android-worker";
const fixtureFormat = /^[A-Za-z0-9_-]{43}$/u;

// App Check has no Local Emulator Suite service. This verifier represents its
// two possible verified app identities only inside the guarded demo project.
function emulatorAppId(token) {
  assertLocalEmulators(process.env);
  const worker = process.env.EKY_EMULATOR_APP_PROOF;
  const other = process.env.EKY_EMULATOR_OTHER_APP_PROOF;
  if (!fixtureFormat.test(worker ?? "") || !fixtureFormat.test(other ?? "") || worker === other) {
    throw new ProbeError("service_unavailable");
  }
  if (!fixtureFormat.test(token)) throw new ProbeError("app_check_invalid");
  const bytes = Buffer.from(token);
  if (timingSafeEqual(bytes, Buffer.from(worker))) return androidApp;
  if (timingSafeEqual(bytes, Buffer.from(other))) return "demo-other-app";
  throw new ProbeError("app_check_invalid");
}

export function verifyEmulatorWorkerApp(headerValues) {
  if (headerValues?.length !== 1 || emulatorAppId(headerValues[0]) !== androidApp) {
    throw new ProbeError("app_check_invalid");
  }
}
