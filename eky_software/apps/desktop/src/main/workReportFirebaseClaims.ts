export function readWorkReportFirebaseClaims(idToken: string, uid: string, projectId: string) {
  if (typeof idToken !== 'string' || idToken.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(idToken)) {
    throw Error('FIREBASE_CREDENTIAL_REJECTED');
  }
  // Consistency checks on the response from the pinned TLS origin. Server verification
  // of the Firebase token and revocation precedes any business use.
  const payload = idToken.split('.')[1]!;
  let claims: unknown;
  try {
    claims = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(payload, 'base64url')));
  } catch { throw Error('FIREBASE_CREDENTIAL_REJECTED'); }
  if (!isRecord(claims) || claims.aud !== projectId || claims.iss !== 'https://securetoken.google.com/' + projectId ||
      claims.sub !== uid || !isRecord(claims.firebase) || claims.firebase.sign_in_provider !== 'google.com' || claims.firebase.tenant !== undefined) {
    throw Error('FIREBASE_CREDENTIAL_REJECTED');
  }
  return claims;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function workReportFirebaseExpiry(idToken: string, uid: string, projectId: string) {
  const { exp, iat } = readWorkReportFirebaseClaims(idToken, uid, projectId);
  const now = Date.now();
  if (typeof exp !== 'number' || typeof iat !== 'number' || !Number.isSafeInteger(exp) || !Number.isSafeInteger(iat) ||
      iat <= 0 || iat * 1000 > now + 60_000 || exp <= iat || exp - iat > 3600 || exp * 1000 <= now) {
    throw Error('FIREBASE_CREDENTIAL_REJECTED');
  }
  return exp * 1000;
}
