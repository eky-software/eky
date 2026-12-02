import { ExpiredSession, ProbeError } from "../../probeContract.mjs";

export async function verifiedGoogleClaims(auth, authorization) {
  const bearer = /^Bearer ([A-Za-z0-9._-]+)$/u.exec(authorization ?? "");
  if (!bearer || bearer[1].length > 8192) throw new ProbeError("unauthorized");
  let claims;
  try {
    claims = await auth.verifyIdToken(bearer[1], true);
  } catch (error) {
    switch (error.code) {
      case "auth/argument-error":
      case "auth/invalid-argument":
      case "auth/invalid-id-token": throw new ProbeError("unauthorized");
      case "auth/id-token-expired": throw new ExpiredSession();
      case "auth/id-token-revoked": throw new ProbeError("session_revoked");
      case "auth/user-disabled": throw new ProbeError("user_disabled");
      case "auth/user-not-found": throw new ProbeError("user_unavailable");
      default: throw new ProbeError("service_unavailable");
    }
  }
  if (claims.firebase?.sign_in_provider !== "google.com") throw new ProbeError("forbidden");
  return claims;
}

export async function verifiedUid(auth, authorization) {
  return (await verifiedGoogleClaims(auth, authorization)).uid;
}
