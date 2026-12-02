import { postWorkReportHttpsJson } from './workReportHttpsJson.js';

const maxResponseBytes = 64 * 1024;
const googleTokenEndpoint = 'https://oauth2.googleapis.com/token';
const firebaseIdpEndpoint = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp';

export function exchangeWorkReportGoogleCode(form: URLSearchParams, signal: AbortSignal) {
  return postWorkReportHttpsJson(googleTokenEndpoint, form.toString(), 'application/x-www-form-urlencoded', signal, maxResponseBytes);
}

export function exchangeWorkReportGoogleCredential(idToken: string, apiKey: string, signal: AbortSignal) {
  const endpoint = new URL(firebaseIdpEndpoint);
  endpoint.searchParams.set('key', apiKey);
  const body = JSON.stringify({
    requestUri: 'http://localhost',
    postBody: new URLSearchParams({ id_token: idToken, providerId: 'google.com' }).toString(),
    returnSecureToken: true,
  });
  return postWorkReportHttpsJson(endpoint, body, 'application/json', signal, maxResponseBytes);
}
