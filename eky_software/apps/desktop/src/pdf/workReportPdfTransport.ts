import type { OpenWorkReportPdfRequest, WorkReportPdfFailure } from './workReportPdfProtocol.js';
import { workReportPdfByteLimit } from './workReportPdfProtocol.js';

export class WorkReportPdfError extends Error {
  constructor(readonly code: WorkReportPdfFailure) { super(code); }
}

export async function fetchWorkReportPdf(
  fetchResponse: (url: string, init: RequestInit) => Promise<Response>,
  backend: { port: number; sessionSecret: string },
  request: OpenWorkReportPdfRequest,
  signal: AbortSignal,
  assertCurrent: () => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const body = JSON.stringify({ expected: request.expected });
  if (Buffer.byteLength(body, 'utf8') > 1024) throw new WorkReportPdfError('WR_INVALID_REQUEST');
  assertCurrent();
  const response = await fetchResponse(`http://127.0.0.1:${backend.port}/work-reports/${request.reportId}/pdf`, {
    method: 'POST', cache: 'no-store', redirect: 'error', signal,
    headers: { 'content-type': 'application/json', 'accept': 'application/pdf', 'accept-encoding': 'identity',
      'x-eky-local-session': backend.sessionSecret },
    body,
  });
  const reader = response.body?.getReader();
  let complete = false;
  try {
    assertCurrent();
    if (response.status !== 200) {
      // Never surface a backend error payload in renderer IPC.
      switch (response.status) {
        case 401: throw new WorkReportPdfError('WR_CONTEXT_CHANGED');
        case 403: throw new WorkReportPdfError('WR_FORBIDDEN');
        case 404: throw new WorkReportPdfError('WR_NOT_FOUND');
        case 409: throw new WorkReportPdfError('WR_REVISION_CONFLICT');
        case 503: throw new WorkReportPdfError('WR_PDF_UNAVAILABLE');
        default: throw new WorkReportPdfError('WR_PDF_FAILED');
      }
    }
    const size = response.headers.get('content-length');
    const length = Number(size);
    if (!size || !/^[1-9][0-9]{0,7}$/u.test(size) || length < 12 || length > workReportPdfByteLimit ||
      response.headers.get('content-type') !== 'application/pdf' ||
      (response.headers.has('content-encoding') && response.headers.get('content-encoding') !== 'identity') || !reader) {
      throw new WorkReportPdfError('WR_PDF_FAILED');
    }
    const bytes = new Uint8Array(length);
    let received = 0;
    for (;;) {
      const chunk = await reader.read();
      assertCurrent();
      if (chunk.done) { complete = true; break; }
      if (chunk.value.byteLength > length - received) throw new WorkReportPdfError('WR_PDF_FAILED');
      bytes.set(chunk.value, received);
      received += chunk.value.byteLength;
    }
    const decoder = new TextDecoder('ascii');
    if (received !== length || !/^%PDF-[0-9]\.[0-9]/u.test(decoder.decode(bytes.subarray(0, 8))) ||
      !/%%EOF[\r\n]*$/u.test(decoder.decode(bytes.subarray(length - 12)))) throw new WorkReportPdfError('WR_PDF_FAILED');
    return bytes;
  } finally {
    if (reader) {
      try { if (!complete) await reader.cancel(); }
      catch { /* A failed response is already discarded; no preview is published. */ }
      finally { reader.releaseLock(); }
    }
  }
}
