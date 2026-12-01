import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const ownerTest = process.argv[2] === "--owner";
const ownerHttpTest = process.argv[2] === "--owner-http";
const testCommand = ownerHttpTest ? "node acceptance/ownerWorkspaceHttp.mjs" : ownerTest ? "node acceptance/ownerAttemptFirestore.mjs"
  : process.argv[2] === "--pilot" ? "node --test acceptance/pilotSize.mjs" : "node --test";
const emulators = ownerTest ? "auth,firestore" : "auth,firestore,functions";
try {
  execSync(`firebase emulators:exec --config firebase.json --project demo-eky-work-reports --only ${emulators} "${testCommand}"`, {
    env: {
      ...process.env,
      GCLOUD_PROJECT: "demo-eky-work-reports",
      ...(ownerHttpTest ? { EKY_EMULATOR_OWNER_UID: "emulator-workspace-owner", EKY_EMULATOR_OWNER_COMPANY: "company-a" } : {}),
      EKY_EMULATOR_CURSOR_KEY: randomBytes(32).toString("base64url"),
      EKY_EMULATOR_APP_PROOF: randomBytes(32).toString("base64url"),
      EKY_EMULATOR_OTHER_APP_PROOF: randomBytes(32).toString("base64url")
    },
    stdio: "inherit"
  });
} catch (error) {
  process.exitCode = error.status || 1;
}
