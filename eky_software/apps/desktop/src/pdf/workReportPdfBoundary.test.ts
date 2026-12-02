import { describe, expect, it, vi } from 'vitest';

import { showWorkReportPreview } from './workReportPdfPreviewResponse.js';
import { readOpenWorkReportPdfRequest, workReportPdfByteLimit, type OpenWorkReportPdfRequest } from './workReportPdfProtocol.js';
import { fetchWorkReportPdf } from './workReportPdfTransport.js';

const runtime = '11111111-1111-4111-8111-111111111111';
const resource = '22222222-2222-4222-8222-222222222222';
const reportId = '33333333-3333-4333-8333-333333333333';
const input: OpenWorkReportPdfRequest = {
  formatVersion: 1, viewContext: runtime, reportId,
  expected: { content: { source: 'original', revision: null }, officeNotesRevision: null, handlingStateRevision: resource },
};
const backend = { port: 43100, sessionSecret: 'synthetic-secret' };
const pdf = new TextEncoder().encode('%PDF-1.7\nsynthetic\n%%EOF\n');
const url = `eky://work-report-pdf/${resource}.pdf`;
const assertCurrent = () => undefined;

function response(bytes = pdf, headers: Record<string, string> = {}) {
  return new Response(bytes, { headers: {
    'content-type': 'application/pdf', 'content-length': String(bytes.length), ...headers,
  } });
}

describe('Work Report PDF main boundary', () => {
  it('accepts only frozen revision identifiers, never a company, URL, output or byte source', () => {
    expect(readOpenWorkReportPdfRequest(input)).toEqual(input);
    expect(readOpenWorkReportPdfRequest({ ...input, destination: 'synthetic' })).toBeUndefined();
    expect(readOpenWorkReportPdfRequest({ ...input, reportId: '../other' })).toBeUndefined();
    expect(readOpenWorkReportPdfRequest({ ...input, expected: { ...input.expected,
      content: { source: 'workingCopy', revision: null } } })).toBeUndefined();
  });

  it('posts only the expected revisions on the main-authenticated fixed route', async () => {
    const fetch = vi.fn(async () => response());
    const signal = new AbortController().signal;
    expect(await fetchWorkReportPdf(fetch, backend, input, signal, assertCurrent)).toEqual(pdf);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`http://127.0.0.1:43100/work-reports/${reportId}/pdf`, {
      method: 'POST', cache: 'no-store', redirect: 'error', signal,
      headers: { 'content-type': 'application/json', accept: 'application/pdf', 'accept-encoding': 'identity',
        'x-eky-local-session': backend.sessionSecret },
      body: JSON.stringify({ expected: input.expected }),
    });
  });

  it.each([
    { 'content-type': 'text/html' }, { 'content-encoding': 'gzip' }, { 'content-length': '10485761' },
    { 'content-length': String(pdf.length - 1) }, { 'content-length': String(pdf.length + 1) },
  ])('rejects a PDF with invalid response metadata or length: %j', async headers => {
    await expect(fetchWorkReportPdf(async () => response(pdf, headers as Record<string, string>),
      backend, input, new AbortController().signal, assertCurrent)).rejects.toMatchObject({ code: 'WR_PDF_FAILED' });
  });

  it('maps a conflict without projecting private backend error contents', async () => {
    await expect(fetchWorkReportPdf(async () => new Response('private synthetic detail', { status: 409 }),
      backend, input, new AbortController().signal, assertCurrent)).rejects.toMatchObject({
      message: 'WR_REVISION_CONFLICT', code: 'WR_REVISION_CONFLICT',
    });
  });

  it('serves exact, noncached preview bytes, including ranges, only while the address is current', async () => {
    let current = true;
    const active = { url, bytes: pdf, isCurrent: () => current };
    const complete = showWorkReportPreview(active, new Request(url));
    expect(complete.headers.get('cache-control')).toBe('no-store');
    expect(complete.headers.get('content-type')).toBe('application/pdf');
    expect(new Uint8Array(await complete.arrayBuffer())).toEqual(pdf);
    const part = showWorkReportPreview(active, new Request(url, { headers: { range: 'bytes=1-4' } }));
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 1-4/${pdf.length}`);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(pdf.subarray(1, 5));
    expect(showWorkReportPreview(active, new Request(url, { headers: { range: 'bytes=0-1,3-4' } })).status).toBe(416);
    expect(showWorkReportPreview(active, new Request(`eky://work-report-pdf/${runtime}.pdf`)).status).toBe(404);
    current = false;
    expect(showWorkReportPreview(active, new Request(url, { method: 'HEAD' })).status).toBe(404);
  });

  it('cancels a response if its document stops before reading it', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    let current = true;
    await expect(fetchWorkReportPdf(async () => {
      current = false;
      return new Response(body);
    }, backend, input, new AbortController().signal, () => {
      if (!current) throw new Error('synthetic closed context');
    })).rejects.toThrow('synthetic closed context');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('revokes an accepted range stream even when the consumer has not requested its next chunk', async () => {
    const lifetime = new AbortController();
    const active = { url, bytes: new Uint8Array(128 * 1024), closed: lifetime.signal, isCurrent: () => true };
    const reply = showWorkReportPreview(active, new Request(url, { headers: { range: 'bytes=0-100000' } }));
    const reader = reply.body!.getReader();
    expect((await reader.read()).value).toHaveLength(64 * 1024);
    lifetime.abort();
    await expect(reader.read()).rejects.toThrow('PDF_VIEW_CLOSED');
    reader.releaseLock();
  });

  it('serves the 10 MiB limit as views of one bounded buffer and cancels an oversized body before reading it', async () => {
    const header = new TextEncoder().encode('%PDF-1.7\n');
    const tail = new TextEncoder().encode('%%EOF\n');
    const padding = new Uint8Array(64 * 1024);
    let remaining = workReportPdfByteLimit - header.length - tail.length;
    let first = true;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (first) { first = false; controller.enqueue(header); }
        else if (remaining > 0) {
          const chunk = padding.subarray(0, remaining);
          remaining -= chunk.length;
          controller.enqueue(chunk);
        } else { controller.enqueue(tail); controller.close(); }
      },
    }, { highWaterMark: 0 });
    const bytes = await fetchWorkReportPdf(async () => new Response(stream, {
      headers: { 'content-type': 'application/pdf', 'content-length': String(workReportPdfByteLimit) },
    }), backend, input, new AbortController().signal, assertCurrent);
    expect(bytes.buffer.byteLength).toBe(workReportPdfByteLimit);
    const active = { url, bytes, isCurrent: () => true };
    const view = showWorkReportPreview(active, new Request(url, { headers: { range: 'bytes=1-70000' } }));
    const reader = view.body!.getReader();
    const a = (await reader.read()).value!;
    const b = (await reader.read()).value!;
    expect(a.buffer).toBe(bytes.buffer);
    expect(b.buffer).toBe(bytes.buffer);
    expect([a.byteOffset, a.byteLength, b.byteOffset, b.byteLength]).toEqual([1, 65_536, 65_537, 4_464]);
    expect((await reader.read()).done).toBe(true);
    reader.releaseLock();

    const pull = vi.fn();
    const cancel = vi.fn();
    const oversized = new ReadableStream({ pull, cancel }, { highWaterMark: 0 });
    await expect(fetchWorkReportPdf(async () => new Response(oversized, {
      headers: { 'content-type': 'application/pdf', 'content-length': String(workReportPdfByteLimit + 1) },
    }), backend, input, new AbortController().signal, assertCurrent)).rejects.toMatchObject({ code: 'WR_PDF_FAILED' });
    expect(pull).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
  });
});
