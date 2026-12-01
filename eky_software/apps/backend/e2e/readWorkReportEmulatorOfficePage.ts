import { maxWorkReportPageBytes } from '../src/modules/workReports/domain/workReportSource.js';

const officeReadUrl = 'http://127.0.0.1:15001/demo-eky-work-reports/us-central1/authorizationProbe/v1/office/work-reports';
const companyIdPattern = /^[A-Za-z0-9_-]{1,128}$/u;
const cursorPattern = /^[A-Za-z0-9._-]{1,512}$/u;
const pageBudgetMilliseconds = 30_000;
const failure = () => new Error('WORK_REPORT_EMULATOR_OFFICE_READ_FAILED');

export async function readWorkReportEmulatorOfficePage(
  input: {
    readonly officeToken: string;
    readonly companyId: string;
    readonly cursor?: string;
    readonly signal?: AbortSignal;
  },
  fetchImplementation: typeof fetch = fetch,
): Promise<Uint8Array> {
  if (process.env.EKY_E2E !== '1' || !companyIdPattern.test(input.companyId) ||
      input.officeToken.length === 0 || /\s/u.test(input.officeToken) ||
      (input.cursor !== undefined && !cursorPattern.test(input.cursor))) {
    throw failure();
  }
  const timeout = AbortSignal.timeout(pageBudgetMilliseconds);
  const signal = input.signal === undefined ? timeout : AbortSignal.any([timeout, input.signal]);
  try {
    signal.throwIfAborted();
    const headers = new Headers({
      accept: 'application/json',
      authorization: 'Bearer ' + input.officeToken,
      'x-eky-expected-company': input.companyId,
    });
    if (input.cursor !== undefined) headers.set('x-eky-work-report-cursor', input.cursor);
    const response = await fetchImplementation(officeReadUrl, {
      method: 'GET', headers, redirect: 'error', cache: 'no-store', signal,
    });
    const contentType = response.headers.get('content-type') ?? '';
    const cacheControl = response.headers.get('cache-control') ?? '';
    if (response.redirected || response.status !== 200 ||
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(contentType) ||
        !cacheControl.split(',').some(directive => directive.trim().toLowerCase() === 'no-store') ||
        response.body === null) {
      void response.body?.cancel().catch(() => undefined);
      throw failure();
    }

    const reader = response.body.getReader();
    const buffer = new Uint8Array(maxWorkReportPageBytes);
    let size = 0;
    let completed = false;
    try {
      while (true) {
        signal.throwIfAborted();
        const result = await reader.read();
        signal.throwIfAborted();
        if (result.done) {
          completed = true;
          return buffer.subarray(0, size);
        }
        if (result.value.byteLength > maxWorkReportPageBytes - size) throw failure();
        buffer.set(result.value, size);
        size += result.value.byteLength;
      }
    } finally {
      if (!completed) void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  } catch {
    throw failure();
  }
}
