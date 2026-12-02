import { WorkReportSaveFailure } from '../application/workReportSave.js';
import { parseWorkReportSaveJson } from '../infrastructure/workReportJson.js';

const jsonUtf8 = /^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/i;

export async function requireNoWorkReportBody(request: Request): Promise<void> {
  if (request.headers.has('transfer-encoding') ||
    (request.headers.get('content-length') ?? '0') !== '0') {
    throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
  }
  // The Node HTTP adapter supplies an empty stream even for a bodyless POST.
  if (request.body === null) return;
  const reader = request.body.getReader();
  try {
    const chunk = await reader.read();
    if (!chunk.done) {
      void reader.cancel().catch(() => undefined);
      throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
    }
  } catch {
    throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
  } finally {
    reader.releaseLock();
  }
}

export async function readWorkReportMutationBody(request: Request, maximumBytes: number, signal?: AbortSignal): Promise<unknown> {
  const length = request.headers.get('content-length');
  if (length !== null) {
    if (!/^\d+$/.test(length)) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
    if (Number(length) > maximumBytes) throw new WorkReportSaveFailure('WR_REQUEST_TOO_LARGE');
  }

  if (request.body === null || !jsonUtf8.test(request.headers.get('content-type')?.trim() ?? '') ||
    request.headers.has('content-encoding')) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');

  const reader = request.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  const bytes = new Uint8Array(maximumBytes);
  let offset = 0;
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    while (true) {
      const chunk = await reader.read();
      signal?.throwIfAborted();
      if (chunk.done) break;
      if (chunk.value.byteLength > maximumBytes - offset) {
        cancel();
        throw new WorkReportSaveFailure('WR_REQUEST_TOO_LARGE');
      }
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
    if (length !== null && Number(length) !== offset) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
    return parseWorkReportSaveJson(bytes.subarray(0, offset));
  } catch (error) {
    if (error instanceof WorkReportSaveFailure) throw error;
    throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
  } finally {
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
