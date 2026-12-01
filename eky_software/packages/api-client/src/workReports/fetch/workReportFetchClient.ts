import { EkyApiError } from '../../http.js';
import { readBoundedJson } from '../read/workReportsHttp.js';
import { isWorkReportUuid } from '../read/workReportsRequest.js';
import type { WorkReportViewContext } from '../read/workReportsTypes.js';
import { exactFields, readFetchStatus, type WorkReportFetchStatus } from './workReportFetchStatus.js';

export interface WorkReportFetchApi {
  prepareWorkReportFetch(id: string, context: WorkReportViewContext, signal: AbortSignal): Promise<string>;
  startWorkReportFetch(id: string, permit: string, context: WorkReportViewContext, signal: AbortSignal): Promise<WorkReportFetchStatus>;
  getCurrentWorkReportFetch(context: WorkReportViewContext, signal: AbortSignal): Promise<WorkReportFetchStatus | null>;
  getWorkReportFetch(id: string, context: WorkReportViewContext, signal: AbortSignal): Promise<WorkReportFetchStatus>;
  cancelWorkReportFetch(id: string, context: WorkReportViewContext, signal: AbortSignal): Promise<WorkReportFetchStatus>;
}

const errorStatus = {
  WR_INVALID_REQUEST: 400, WR_REQUEST_TOO_LARGE: 413, WR_FORBIDDEN: 403, WR_CONTEXT_CHANGED: 409,
  WR_FETCH_NOT_FOUND: 404, WR_FETCH_BUSY: 409, WR_FETCH_START_PERMIT_INVALID: 409, WR_FETCH_ALREADY_REGISTERED: 409,
  WR_FETCH_UNAVAILABLE: 503, WR_FETCH_STATUS_UNAVAILABLE: 503,
} as const;
type Failure = keyof typeof errorStatus | 'invalidResponse' | 'temporary' | 'localAccess';

export class WorkReportFetchError extends EkyApiError {
  constructor(readonly code: Failure) { super('Work report fetch request failed.'); }
}

function reject(code: Failure): never { throw new WorkReportFetchError(code); }
function uuid(value: string) { if (!isWorkReportUuid(value)) reject('invalidResponse'); return value; }

type Action = 'prepare' | 'start' | 'current' | 'read' | 'cancel';
function classifyError(value: unknown, status: number, action: Action): Failure {
  if (exactFields(value, ['error', 'code']) && typeof value.error === 'string' && /^[\x20-\x7e]{1,160}$/u.test(value.error) &&
      typeof value.code === 'string' && Object.hasOwn(errorStatus, value.code)) {
    const code = value.code as keyof typeof errorStatus;
    if (errorStatus[code] !== status) return 'invalidResponse';
    if (code === 'WR_FETCH_ALREADY_REGISTERED' && action !== 'prepare') return 'invalidResponse';
    if (code === 'WR_FETCH_START_PERMIT_INVALID' && action !== 'start') return 'invalidResponse';
    if ((code === 'WR_FETCH_BUSY' || code === 'WR_FETCH_UNAVAILABLE') && action !== 'start' && action !== 'prepare') return 'invalidResponse';
    if (code === 'WR_FETCH_NOT_FOUND' && action === 'current') return 'invalidResponse';
    return code;
  }
  if (!exactFields(value, ['error']) || typeof value.error !== 'string' || !/^[\x20-\x7e]{1,160}$/u.test(value.error)) return 'invalidResponse';
  if (status === 401 || status === 403) return 'localAccess';
  return status >= 500 && status <= 599 ? 'temporary' : 'invalidResponse';
}

export function createWorkReportFetchApi(fetchImplementation: typeof fetch, baseUrl: string): WorkReportFetchApi {
  async function request(action: Action, path: string, context: WorkReportViewContext, signal: AbortSignal, body?: string) {
    uuid(context);
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
    if (deadline.aborted) return reject('temporary');
    let response: Response;
    let abortWait!: () => void;
    const aborted = new Promise<never>((_resolve, rejectWait) => {
      abortWait = () => rejectWait(new WorkReportFetchError('temporary'));
      deadline.addEventListener('abort', abortWait, { once: true });
    });
    try {
      response = await Promise.race([aborted, fetchImplementation(baseUrl + '/work-report-fetches' + path, {
        method: action === 'current' || action === 'read' ? 'GET' : 'POST', redirect: 'error', cache: 'no-store', signal: deadline,
        headers: { Accept: 'application/json', 'X-Eky-Work-Report-Context': context, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body }),
      })]);
    } catch { return reject('temporary'); }
    finally { deadline.removeEventListener('abort', abortWait); }
    if (deadline.aborted || !/^application\/json(?:\s*;|$)/iu.test(response.headers.get('content-type') ?? '')) {
      void response.body?.cancel().catch(() => undefined);
      return reject(deadline.aborted ? 'temporary' : 'invalidResponse');
    }
    let value: unknown;
    try { value = await readBoundedJson(response, response.ok ? 4096 : 8192, undefined, deadline); }
    catch { return reject(deadline.aborted ? 'temporary' : 'invalidResponse'); }
    if (deadline.aborted) return reject('temporary');
    if (!response.ok) return reject(classifyError(value, response.status, action));
    if (response.status !== 200 && !(response.status === 202 && (action === 'start' || action === 'cancel'))) return reject('invalidResponse');
    return { value, status: response.status };
  }

  function snapshot(value: unknown, id?: string) { return readFetchStatus(value, id) ?? reject('invalidResponse'); }
  return {
    async prepareWorkReportFetch(id, context, signal) {
      const { value } = await request('prepare', '/start-permit', context, signal, JSON.stringify({ operationId: uuid(id) }));
      if (!exactFields(value, ['operationId', 'startPermit']) || value.operationId !== id || !isWorkReportUuid(value.startPermit)) return reject('invalidResponse');
      return value.startPermit;
    },
    async startWorkReportFetch(id, permit, context, signal) {
      return snapshot((await request('start', '', context, signal, JSON.stringify({ operationId: uuid(id), startPermit: uuid(permit) }))).value, id);
    },
    async getCurrentWorkReportFetch(context, signal) {
      const { value } = await request('current', '/current', context, signal);
      if (!exactFields(value, ['operation'])) return reject('invalidResponse');
      return value.operation === null ? null : snapshot(value.operation);
    },
    async getWorkReportFetch(id, context, signal) {
      return snapshot((await request('read', '/' + uuid(id), context, signal)).value, id);
    },
    async cancelWorkReportFetch(id, context, signal) {
      const { value, status } = await request('cancel', '/' + uuid(id) + '/cancel', context, signal);
      const result = snapshot(value, id);
      if (status === 202 ? result.state !== 'stopping' : result.state === 'running' || result.state === 'stopping') return reject('invalidResponse');
      return result;
    },
  };
}
