export const demoProject = "demo-eky-work-reports";
export const companyIdPattern = /^[A-Za-z0-9_-]{1,128}$/u;
export const reportIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const maxReportBytes = 256 * 1024;
export const maxAccessResponseBytes = 4 * 1024;
export const maxPageBytes = 1024 * 1024;
export const maxPageItems = 20;

const errors = {
  unauthorized: [401, "A valid sign-in is required."],
  session_revoked: [401, "The session has been revoked."],
  user_unavailable: [401, "The user is unavailable."],
  user_disabled: [401, "The user is disabled."],
  forbidden: [403, "This operation is not allowed."],
  app_check_invalid: [403, "The application could not be verified."],
  context_mismatch: [403, "The company context does not match."],
  invalid_request: [400, "The request is invalid."],
  invalid_cursor: [400, "The continuation cursor is invalid."],
  invalid_report: [400, "The report does not match the v1 format."],
  stored_report_invalid: [500, "A stored report could not be read."],
  not_found: [404, "The operation does not exist."],
  report_conflict: [409, "The report cannot be accepted."],
  report_id_unavailable: [409, "The report cannot be accepted."],
  payload_too_large: [413, "The report exceeds the size limit."],
  unsupported_media_type: [415, "The media type is unsupported."],
  rate_limited: [429, "Too many report requests. Try again later."],
  service_unavailable: [503, "The report service is temporarily unavailable."]
};

export class ProbeError extends Error {
  constructor(code) {
    const [status, message] = errors[code];
    super(message);
    this.code = code;
    this.status = status;
  }
}

export class RateLimitError extends ProbeError {
  constructor(retryAfterSeconds) {
    super("rate_limited");
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class ExpiredSession extends ProbeError {
  constructor() { super("unauthorized"); }
}

export function assertLocalEmulatorProject(env) {
  if (env.GCLOUD_PROJECT !== demoProject ||
      env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:19099" ||
      env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18080") {
    throw new ProbeError("service_unavailable");
  }
}

export function assertLocalEmulators(env) {
  assertLocalEmulatorProject(env);
  if (env.FUNCTIONS_EMULATOR !== "true") throw new ProbeError("service_unavailable");
}

export function source(companyId) {
  return { environmentId: demoProject, cloudCompanyId: companyId };
}
