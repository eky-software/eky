import { OAuth2Client } from 'google-auth-library';

import { assertWorkReportGoogleClientId, type WorkReportGoogleBrowserResult } from './workReportGoogleBrowserLogin.js';

type BrowserHandoff = Extract<WorkReportGoogleBrowserResult, { status: 'codeReceived' }>;
type ExchangeLifetime = Readonly<{
  // Main supplies the combined workspace cancellation and total exchange deadline.
  signal: AbortSignal;
  isCurrent: () => boolean;
}>;

const maxResponseBytes = 64 * 1024;
const rejected = 'googleIdTokenRejected';

export function createWorkReportGoogleIdTokenVerifier(clientId: string) {
  assertWorkReportGoogleClientId(clientId);
  return async (
    idToken: unknown, handoff: BrowserHandoff, lifetime: ExchangeLifetime,
  ): Promise<'verified' | typeof rejected> => {
    try {
      const { nonce } = handoff;
      if (handoff.status !== 'codeReceived' || handoff.clientId !== clientId ||
          typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(nonce) ||
          typeof idToken !== 'string' || idToken.length > maxResponseBytes ||
          !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(idToken) ||
          lifetime.signal.aborted || !lifetime.isCurrent()) return rejected;

      const client = new OAuth2Client({
        clientId,
        issuers: ['accounts.google.com', 'https://accounts.google.com'],
        transporterOptions: {
          signal: lifetime.signal, redirect: 'error', retryConfig: { retry: 0 },
          maxContentLength: maxResponseBytes,
        },
      });
      const ticket = await client.verifyIdToken({ idToken, audience: clientId });
      const claims = ticket.getPayload();
      const header: unknown = ticket.getEnvelope();
      const nowSeconds = Math.floor(Date.now() / 1000);
      if (typeof header !== 'object' || header === null || !('alg' in header) || header.alg !== 'RS256' ||
          !claims || claims.nonce !== nonce ||
          (claims.azp !== undefined && claims.azp !== clientId) ||
          typeof claims.sub !== 'string' || !claims.sub.length || claims.sub.length > 255 ||
          !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
          claims.iat > nowSeconds || claims.exp <= nowSeconds ||
          lifetime.signal.aborted || !lifetime.isCurrent()) return rejected;
      return 'verified';
    } catch {
      // SDK exceptions may include the complete token or the decoded payload.
      return rejected;
    }
  };
}
