import { write } from "firebase-functions/logger";
import { ExpiredSession, ProbeError } from "./probeContract.mjs";

const operations = new Set(["submitOwn", "readOwn", "readCompany", "readOwnAccess", "readOfficeAccess", "ownerWorkspaceConfirmation"]);
const securityDenials = new Set([
  "unauthorized", "forbidden", "session_revoked", "user_disabled", "user_unavailable",
  "context_mismatch", "app_check_invalid", "invalid_cursor"
]);

export function recordOutcome(operation, error, emit = write) {
  if (!operations.has(operation)) return;
  const code = error instanceof ProbeError ? error.code : error ? "service_unavailable" : "ok";
  const securityDenial = securityDenials.has(code) && !(error instanceof ExpiredSession);
  try {
    emit({
      severity: code === "ok" ? "INFO" : "WARNING",
      message: "work_report_request", operation, code, securityDenial
    });
  } catch {
    // The mandatory read audit is part of the Firestore operation. A technical
    // log sink failure cannot change a committed receipt or release decision.
  }
}
