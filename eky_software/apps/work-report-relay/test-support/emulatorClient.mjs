import assert from 'node:assert/strict';
import { demoProject } from '../src/probeContract.mjs';

export const authHost = '127.0.0.1:19099';
export const firestoreHost = '127.0.0.1:18080';
export const endpoint = `http://127.0.0.1:15001/${demoProject}/us-central1/authorizationProbe`;

export async function signIn(name) {
  const postBody = new URLSearchParams({
    providerId: 'google.com',
    id_token: JSON.stringify({ sub: name, email: `${name}@example.test`, email_verified: true }),
  });
  const url = `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-local`;
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ requestUri: 'http://localhost', returnSecureToken: true, postBody: postBody.toString() }),
  });
  assert.equal(response.status, 200, 'Synthetic Google sign-in at the Auth emulator');
  const { localId, idToken } = await response.json();
  assert.ok(localId && idToken, 'Auth emulator issued an identity and a session');
  return { uid: localId, token: idToken };
}
