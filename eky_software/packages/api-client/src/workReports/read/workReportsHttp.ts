import { EkyApiError, isRecord } from '../../http.js';
import { isWorkReportUuid } from './workReportsRequest.js';
import type { WorkReportViewContext } from './workReportsTypes.js';

export const workReportReadBytes = Object.freeze({
  list: 1024 * 1024,
  detail: 768 * 1024,
  original: 384 * 1024,
  error: 8 * 1024,
});

const readErrorStatus = Object.freeze({
  WR_INVALID_REQUEST: 400,
  WR_FORBIDDEN: 403,
  WR_NOT_FOUND: 404,
  WR_CONTEXT_CHANGED: 409,
});
type WorkReportReadErrorCode = keyof typeof readErrorStatus;

export function getWorkReportReadErrorCode(error: unknown): WorkReportReadErrorCode | undefined {
  return error instanceof EkyApiError && isRecord(error.responseBody)
    ? readErrorCode(error.responseBody.code, error.status)
    : undefined;
}

export async function requestWorkReportJson(
  fetchImplementation: typeof fetch,
  url: string,
  context: WorkReportViewContext,
  maximumBytes: number,
  signal?: AbortSignal,
): Promise<unknown> {
  if (!isWorkReportUuid(context)) throw new EkyApiError('Invalid work report view context.');
  const headers = { Accept: 'application/json', 'X-Eky-Work-Report-Context': context };
  const response = await fetchImplementation(url, {
    method: 'GET',
    headers,
    redirect: 'error',
    ...(signal === undefined ? {} : { signal }),
  }).catch(() => { throw new EkyApiError('Work report request failed.'); });
  const body = await readBoundedJson(
    response,
    response.ok ? maximumBytes : workReportReadBytes.error,
  );
  if (response.status !== 200) {
    const code = readErrorEnvelope(body, response.status);
    throw new EkyApiError('Work report request failed.', {
      status: response.status,
      ...(code === undefined ? {} : { responseBody: { code } }),
    });
  }
  return body;
}

function readErrorCode(value: unknown, status: number | undefined): WorkReportReadErrorCode | undefined {
  if (typeof value !== 'string' || !Object.hasOwn(readErrorStatus, value)) return undefined;
  const code = value as WorkReportReadErrorCode;
  return readErrorStatus[code] === status ? code : undefined;
}

function readErrorEnvelope(body: unknown, status: number): WorkReportReadErrorCode | undefined {
  if (!isRecord(body) || Object.keys(body).length !== 2 ||
    typeof body.error !== 'string' || body.error.length < 1 || body.error.length > 160 ||
    /[\p{Cc}\uD800-\uDFFF]/u.test(body.error)) return undefined;
  return readErrorCode(body.code, status);
}

export async function readBoundedJson(
  response: Response,
  limit: number,
  tooLarge = () => new EkyApiError('Work report response exceeds its size limit.', {
    status: response.status,
  }),
  signal?: AbortSignal,
): Promise<unknown> {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const abort = () => { void reader?.cancel().catch(() => undefined); };
  signal?.addEventListener('abort', abort, { once: true });
  let bytes = 0;
  let json = '';
  try {
    signal?.throwIfAborted();
    if (reader === undefined) throw new Error();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        throw tooLarge();
      }
      json += decoder.decode(chunk.value, { stream: true });
    }
    signal?.throwIfAborted();
    return JSON.parse(json + decoder.decode()) as unknown;
  } catch (error) {
    if (reader !== undefined) void reader.cancel().catch(() => undefined);
    if (error instanceof EkyApiError) throw error;
    throw new EkyApiError('Invalid work report JSON response.', { status: response.status });
  } finally {
    signal?.removeEventListener('abort', abort);
    reader?.releaseLock();
  }
}
