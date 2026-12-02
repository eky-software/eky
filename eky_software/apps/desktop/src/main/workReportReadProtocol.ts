import { net } from 'electron';

import type { WorkReportReadTransportFailure } from '../observability/desktopOperationalEvent.js';
import { createBackendRequestHeaders, createBackendResponseHeaders, isCanonicalWorkReportUuid } from './protocolPolicy.js';

export const workReportViewContextHeaderName = 'X-Eky-Work-Report-Context';
const maximumWorkReportErrorResponseBytes = 8 * 1024;

interface WorkReportProxyResult {
  response: Response;
  failure?: WorkReportReadTransportFailure | undefined;
}

const workReportTransportErrors = {
  WR_INVALID_REQUEST: [400, 'Invalid work report request.'],
  WR_CONTEXT_CHANGED: [409, 'Work report view context changed.'],
  WR_REQUEST_TOO_LARGE: [413, 'Work report request is too large.'],
  WR_FETCH_UNAVAILABLE: [503, 'Work report fetch is temporarily unavailable.'],
  WR_FETCH_STATUS_UNAVAILABLE: [503, 'Work report fetch status is temporarily unavailable.'],
  WR_WRITE_UNAVAILABLE: [503, 'Work report writes are unavailable.'],
} as const;

export function workReportTransportError(code: keyof typeof workReportTransportErrors): Response {
  const [status, error] = workReportTransportErrors[code];
  return Response.json({ error, code }, {
    status,
    headers: createBackendResponseHeaders(new Headers()),
  });
}

function badGateway(saveRequest: boolean, failure?: WorkReportReadTransportFailure): WorkReportProxyResult {
  return {
    response: Response.json({ error: saveRequest ? 'Work report request could not be completed.' : 'Paikallista raporttia ei voitu lukea.' }, {
      status: 502,
      headers: createBackendResponseHeaders(new Headers()),
    }),
    failure: saveRequest ? undefined : failure,
  };
}

async function readBoundedBody(
  body: ReadableStream<Uint8Array>,
  maximumBytes: number,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer> | 'oversized' | undefined> {
  const buffer = new Uint8Array(maximumBytes);
  const reader = body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  let length = 0;
  let complete = false;
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    if (signal?.aborted) { cancel(); return undefined; }
    while (isCurrent()) {
      const { done, value } = await reader.read();
      if (!isCurrent() || signal?.aborted) return undefined;
      if (done) {
        complete = true;
        return buffer.subarray(0, length);
      }
      if (value.byteLength > maximumBytes - length) return 'oversized';
      buffer.set(value, length);
      length += value.byteLength;
    }
    return undefined;
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (!complete && !signal?.aborted) cancel();
    reader.releaseLock();
  }
}

export async function proxyWorkReportRequest(
  request: Request,
  runtimeSessionSecret: string,
  targetUrl: URL,
  successLimit: number,
  isViewCurrent: () => boolean,
  requestLimit?: number,
  openingDocument?: string,
  fetchContextSignal?: AbortSignal,
): Promise<WorkReportProxyResult> {
  const saveRequest = requestLimit !== undefined;
  const isCurrent = () => isViewCurrent() && !fetchContextSignal?.aborted;
  const fetchSignal = fetchContextSignal && AbortSignal.any([request.signal, fetchContextSignal]);
  if (!isCurrent()) return { response: workReportTransportError('WR_CONTEXT_CHANGED') };

  let interruptionStage: WorkReportReadTransportFailure['stage'] | undefined;
  try {
    let requestBody: Uint8Array<ArrayBuffer> | undefined;
    if (requestLimit !== undefined) {
      const contentLength = request.headers.get('content-length');
      if (contentLength !== null && !/^\d+$/.test(contentLength)) {
        void request.body?.cancel().catch(() => undefined);
        return { response: workReportTransportError('WR_INVALID_REQUEST') };
      }
      if (requestLimit === 0) {
        if (request.body !== null || Number(contentLength) !== 0 || request.headers.has('transfer-encoding')) {
          void request.body?.cancel().catch(() => undefined);
          return { response: workReportTransportError('WR_INVALID_REQUEST') };
        }
      } else {
        if (Number(contentLength) > requestLimit) {
          void request.body?.cancel().catch(() => undefined);
          return { response: workReportTransportError('WR_REQUEST_TOO_LARGE') };
        }
        if (request.body === null) return { response: workReportTransportError('WR_INVALID_REQUEST') };
        const body = await readBoundedBody(request.body, requestLimit, () => isCurrent() && !request.signal.aborted, fetchSignal);
        if (!isCurrent()) return { response: workReportTransportError('WR_CONTEXT_CHANGED') };
        if (request.signal.aborted || body === undefined) return badGateway(true);
        if (body === 'oversized') return { response: workReportTransportError('WR_REQUEST_TOO_LARGE') };
        if (body.byteLength === 0) return { response: workReportTransportError('WR_INVALID_REQUEST') };
        requestBody = body;
      }
    }
    if (request.signal.aborted) return badGateway(saveRequest);
    const url = targetUrl.toString();
    if (!isCurrent()) return { response: workReportTransportError('WR_CONTEXT_CHANGED') };
    const requestHeaders = createBackendRequestHeaders(request.headers, runtimeSessionSecret);
    if (requestLimit === 0) requestHeaders.delete('content-type');
    if (request.method === 'POST' && targetUrl.pathname === '/work-report-fetches' && openingDocument !== undefined && isCanonicalWorkReportUuid(openingDocument)) {
      requestHeaders.set('x-eky-internal-fetch-document', openingDocument);
    }
    interruptionStage = 'responseHeaders';
    const response = await net.fetch(url, {
      method: request.method,
      headers: requestHeaders,
      ...(requestBody === undefined ? {} : { body: requestBody }),
      redirect: 'error',
      cache: 'no-store',
      signal: fetchSignal ?? request.signal,
    });
    interruptionStage = undefined;
    if (!isCurrent()) {
      void response.body?.cancel().catch(() => undefined);
      return { response: workReportTransportError('WR_CONTEXT_CHANGED') };
    }

    interruptionStage = 'responseBody';
    const body = response.body === null ? null : await readBoundedBody(
      response.body,
      response.ok ? successLimit : maximumWorkReportErrorResponseBytes,
      isCurrent, fetchSignal,
    );
    interruptionStage = undefined;
    if (!isCurrent()) return { response: workReportTransportError('WR_CONTEXT_CHANGED') };
    if (body === 'oversized') {
      return badGateway(saveRequest, { stage: 'responseBody', errorCode: 'WORK_REPORT_READ_RESPONSE_TOO_LARGE' });
    }
    if (body === undefined || fetchSignal?.aborted) return badGateway(saveRequest);

    const headers = createBackendResponseHeaders(response.headers);
    // Count decoded bytes, never trust or forward the backend's length.
    headers.delete('content-length');
    return { response: new Response(body, { headers, status: response.status, statusText: response.statusText }) };
  } catch {
    if (!isCurrent()) return { response: workReportTransportError('WR_CONTEXT_CHANGED') };
    return badGateway(saveRequest, interruptionStage === undefined ? undefined : {
      stage: interruptionStage, errorCode: 'WORK_REPORT_READ_TRANSPORT_INTERRUPTED',
    });
  }
}
