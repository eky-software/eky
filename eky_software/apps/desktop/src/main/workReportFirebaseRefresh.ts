import { isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';
import { validWorkReportRefreshToken } from './workReportFirebaseCredentialStore.js';
import { postWorkReportHttpsJsonResponse } from './workReportHttpsJson.js';

type SessionFailure = 'sign_in_required' | 'user_disabled' | 'user_unavailable' | 'session_revoked' |
  'context_ended' | 'temporarily_unavailable' | 'remove_failed';

export class WorkReportFirebaseSessionError extends Error {
  constructor(readonly code: SessionFailure) { super(code); }
}

export async function refreshWorkReportFirebaseCredential(options: {
  firebaseApiKey: string; firebaseProjectId: string; firebaseProjectNumber: string; uid: string;
}, refreshToken: string, signal: AbortSignal) {
  const endpoint = new URL('https://securetoken.googleapis.com/v1/token');
  endpoint.searchParams.set('key', options.firebaseApiKey);
  const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken });
  const { status, body } = await postWorkReportHttpsJsonResponse(endpoint, form.toString(),
    'application/x-www-form-urlencoded', signal, 64 * 1024, undefined, true);
  signal.throwIfAborted();
  if (status === 400 && isPlainDataRecord(body.error) && body.error.code === 400) {
    switch (body.error.message) {
      case 'USER_DISABLED': throw new WorkReportFirebaseSessionError('user_disabled');
      case 'USER_NOT_FOUND': throw new WorkReportFirebaseSessionError('user_unavailable');
      case 'TOKEN_EXPIRED':
      case 'INVALID_REFRESH_TOKEN': throw new WorkReportFirebaseSessionError('sign_in_required');
    }
  }
  if (status !== 200 || body.user_id !== options.uid ||
      (body.project_id !== options.firebaseProjectNumber && body.project_id !== options.firebaseProjectId) ||
      body.token_type !== 'Bearer' || typeof body.id_token !== 'string' ||
      !validWorkReportRefreshToken(body.refresh_token) || typeof body.expires_in !== 'string' ||
      !/^[1-9][0-9]{0,3}$/u.test(body.expires_in) || Number(body.expires_in) > 3600) {
    throw new WorkReportFirebaseSessionError('temporarily_unavailable');
  }
  return { idToken: body.id_token, refreshToken: body.refresh_token, lifetimeMs: Number(body.expires_in) * 1000 };
}
