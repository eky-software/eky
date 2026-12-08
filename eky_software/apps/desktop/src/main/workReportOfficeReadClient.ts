import type { DeviceProver } from './officeDeviceProof.js';
import { request } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { assertNoDuplicateWorkspaceRegistryKeys } from '../workspaces/registry/workspaceRegistryDuplicateKeys.js';
import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';

type CurrentContext = Readonly<{ signal: AbortSignal; isCurrent(): boolean; beforePageGet?(): void }>;
type OfficeSession = CurrentContext & Readonly<{
  purpose: 'confirmedOffice' | 'accessCheck' | 'ownerSetup';
  uid: string; firebaseProjectId: string; cloudCompanyId: string; idToken: string;
}>;
type Config = Readonly<{ firebaseProjectId: string; cloudCompanyId: string; deviceProver?: DeviceProver | undefined }>;
const statusByCode = {
  unauthorized: 401, session_revoked: 401, user_disabled: 401, user_unavailable: 401,
  forbidden: 403, context_mismatch: 403, invalid_request: 400, invalid_cursor: 400,
  not_found: 404, rate_limited: 429, stored_report_invalid: 500, internal_error: 500, service_unavailable: 503,
} as const;
type Code = keyof typeof statusByCode | 'context_ended' | 'response_invalid' | 'unsupported_response_version' |
  'request_limit' | 'pagination_invalid' | 'source_mismatch' | 'network_unavailable' | 'request_timeout';

export class WorkReportOfficeReadError extends Error {
  constructor(readonly code: Code, readonly retryAfterSeconds?: number) { super(code); }
}

const invalid = () => new WorkReportOfficeReadError('response_invalid');
function cursorValid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,512}$/u.test(value);
}

function parse(bytes: Buffer): Record<string, unknown> {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    assertNoDuplicateWorkspaceRegistryKeys(text);
    const result: unknown = JSON.parse(text);
    if (isPlainDataRecord(result)) return result;
  } catch { /* Discard parser diagnostics and response contents. */ }
  throw invalid();
}

async function get(url: string, headers: Record<string, string>, signal: AbortSignal, limit: number) {
  const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    const req = request(url, { method: 'GET', agent: false, headers, signal }, resolve);
    req.on('error', reject);
    req.end();
  });
  try {
    const status = response.statusCode;
    const distinct = response.headersDistinct;
    const type = distinct['content-type'];
    const encoding = distinct['content-encoding'];
    const length = distinct['content-length'];
    if (!distinct['cache-control']?.some(value => value.split(',').some(part => part.trim().toLowerCase() === 'no-store')) ||
        type?.length !== 1 || !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(type[0] ?? '') ||
        (encoding && (encoding.length !== 1 || encoding[0]?.toLowerCase() !== 'identity')) ||
        (length && (length.length !== 1 || !/^\d+$/u.test(length[0] ?? '') || Number(length[0]) > limit))) throw invalid();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > limit) throw invalid();
      chunks.push(chunk);
    }
    if (!response.complete || (length && Number(length[0]) !== size)) throw invalid();
    const bytes = Buffer.concat(chunks, size);
    const body = parse(bytes);
    if (body.responseVersion !== 1) {
      if (typeof body.responseVersion === 'number' && Number.isSafeInteger(body.responseVersion) && body.responseVersion > 1) {
        throw new WorkReportOfficeReadError('unsupported_response_version');
      }
      throw invalid();
    }
    if (status !== 200) {
      const error = body.error;
      if (!hasExactDataKeys(body, ['responseVersion', 'error']) || !isPlainDataRecord(error) ||
          !hasExactDataKeys(error, ['code', 'message']) || typeof error.message !== 'string' ||
          typeof error.code !== 'string' || !Object.hasOwn(statusByCode, error.code)) throw invalid();
      const code = error.code as keyof typeof statusByCode;
      if (status !== statusByCode[code]) throw invalid();
      const retry = distinct['retry-after'];
      const seconds = code === 'rate_limited' && retry?.length === 1 && /^[1-9]\d{0,3}$/u.test(retry[0] ?? '')
        ? Number(retry[0]) : undefined;
      throw new WorkReportOfficeReadError(code, seconds !== undefined && seconds <= 3600 ? seconds : undefined);
    }
    return { body, bytes };
  } finally { response.destroy(); }
}

export function createWorkReportOfficeReadClient({ firebaseProjectId, cloudCompanyId, deviceProver }: Config) {
  if (typeof firebaseProjectId !== 'string' || typeof cloudCompanyId !== 'string' ||
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(firebaseProjectId) || !/^[A-Za-z0-9_-]{1,128}$/u.test(cloudCompanyId)) {
    throw new WorkReportOfficeReadError('source_mismatch');
  }
  const endpoint = 'https://europe-north1-' + firebaseProjectId + '.cloudfunctions.net/officeReportRead/v1/office/';
  let lastStart = -Infinity;
  async function read(session: OfficeSession, context: CurrentContext, route: 'report-access' | 'work-reports', cursor: string | null) {
    const end = performance.now() + 30_000;
    const deadline = AbortSignal.timeout(30_000);
    const signal = AbortSignal.any([session.signal, context.signal, deadline]);
    function checkCurrent() {
      if (session.signal.aborted || context.signal.aborted || !session.isCurrent() || !context.isCurrent()) {
        throw new WorkReportOfficeReadError('context_ended');
      }
      if (deadline.aborted || performance.now() >= end) throw new WorkReportOfficeReadError('request_timeout');
    }
    checkCurrent();
    if (session.firebaseProjectId !== firebaseProjectId || session.cloudCompanyId !== cloudCompanyId) {
      throw new WorkReportOfficeReadError('source_mismatch');
    }
    if (session.purpose !== 'confirmedOffice' && session.purpose !== 'accessCheck' && session.purpose !== 'ownerSetup') throw new WorkReportOfficeReadError('forbidden');
    if (typeof session.uid !== 'string' || !session.uid || session.uid.length > 128 || /\p{Cs}/u.test(session.uid) ||
        typeof session.idToken !== 'string' || session.idToken.length > 8192 ||
        !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(session.idToken)) throw new WorkReportOfficeReadError('unauthorized');
    if (typeof deviceProver !== 'function') throw new WorkReportOfficeReadError('forbidden');
    const { idToken, uid } = session;
    const headers: Record<string, string> = {
      Accept: 'application/json', 'Accept-Encoding': 'identity', Authorization: 'Bearer ' + idToken,
    };
    if (route === 'work-reports') {
      if (session.purpose !== 'confirmedOffice') throw new WorkReportOfficeReadError('forbidden');
      headers['X-Eky-Expected-Company'] = cloudCompanyId;
      if (cursor !== null) {
        if (!cursorValid(cursor)) throw new WorkReportOfficeReadError('invalid_cursor');
        headers['X-Eky-Work-Report-Cursor'] = cursor;
      }
    }
    try {
      let wait;
      while ((wait = 1250 - (performance.now() - lastStart)) > 0) {
        await delay(Math.ceil(wait), undefined, { signal });
        checkCurrent();
      }
      const path = route === 'work-reports' ? '/v1/office/work-reports' : '/v1/office/report-access';
      let proof;
      try {
        proof = await deviceProver({ uid, path, cursor, token: idToken }, signal);
      } catch {
        checkCurrent();
        throw new WorkReportOfficeReadError('forbidden');
      }
      checkCurrent();
      if (typeof proof !== 'string' || !/^1\.[1-9][0-9]{0,11}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{86}$/u.test(proof)) {
        throw new WorkReportOfficeReadError('forbidden');
      }
      headers['X-Eky-Office-Device-Proof'] = proof;
      // Concurrent signers can complete out of order. Fence the actual HTTP start again.
      while ((wait = 1250 - (performance.now() - lastStart)) > 0) {
        await delay(Math.ceil(wait), undefined, { signal });
        checkCurrent();
      }
      if (route === 'work-reports') context.beforePageGet?.();
      checkCurrent();
      lastStart = performance.now();
      const result = await get(endpoint + route, headers, signal, route === 'report-access' ? 4096 : 1024 * 1024);
      checkCurrent();
      return { ...result, checkCurrent };
    } catch (error) {
      checkCurrent();
      if (error instanceof WorkReportOfficeReadError) throw error;
      throw new WorkReportOfficeReadError('network_unavailable');
    }
  }
  return {
    async checkAccess(session: OfficeSession, context: CurrentContext) {
      const { body, checkCurrent } = await read(session, context, 'report-access', null);
      checkCurrent();
      const { source, actions } = body;
      if (!hasExactDataKeys(body, ['responseVersion', 'source', 'uid', 'actions']) || !isPlainDataRecord(source) ||
          !hasExactDataKeys(source, ['environmentId', 'firebaseProjectId', 'cloudCompanyId']) ||
          !Array.isArray(actions) || actions.length !== 1 || actions[0] !== 'readCompany') throw invalid();
      if (body.uid !== session.uid || source.firebaseProjectId !== firebaseProjectId || source.environmentId !== firebaseProjectId ||
          source.cloudCompanyId !== cloudCompanyId) throw new WorkReportOfficeReadError('source_mismatch');
      return { uid: session.uid, source: { environmentId: firebaseProjectId, firebaseProjectId, cloudCompanyId }, actions: ['readCompany'] as const };
    },
    async readPage(session: OfficeSession, context: CurrentContext, cursor: string | null) {
      const { body, bytes, checkCurrent } = await read(session, context, 'work-reports', cursor);
      checkCurrent();
      const { source, items, nextCursor } = body;
      if (!hasExactDataKeys(body, ['responseVersion', 'source', 'items', 'nextCursor']) || !isPlainDataRecord(source) ||
          !hasExactDataKeys(source, ['environmentId', 'cloudCompanyId']) || !Array.isArray(items) || items.length > 20) throw invalid();
      if (source.environmentId !== firebaseProjectId || source.cloudCompanyId !== cloudCompanyId) throw new WorkReportOfficeReadError('source_mismatch');
      if (nextCursor !== null && (!cursorValid(nextCursor) || !items.length || nextCursor === cursor)) {
        throw new WorkReportOfficeReadError('pagination_invalid');
      }
      // The local reception transaction validates individual reports from these exact bytes.
      return { bytes, nextCursor };
    },
  };
}
