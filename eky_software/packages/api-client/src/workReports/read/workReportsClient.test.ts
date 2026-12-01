import { describe, expect, it, vi } from 'vitest';

import bathroom from '../../../../../apps/work-report-relay/test/fixtures/bathroom.json';
import message from '../../../../../apps/work-report-relay/test/fixtures/message.json';
import { createEkyApiClient, EkyApiError, getWorkReportReadErrorCode, readWorkReportViewContext } from '../../index.js';
import { workReportReadBytes } from './workReportsHttp.js';
import type { WorkReportContentSource } from './workReportsTypes.js';

const context = readWorkReportViewContext('967d9af3-8266-4176-9a05-c5bb50718db8')!;
const received = {
  cloudReceivedAt: '2026-11-16T08:30:00.123456Z', localImportedAt: '2026-11-16T09:00:00.000Z',
};
const row = {
  reportId: bathroom.reportId, title: bathroom.title,
  site: { name: bathroom.site.name, address: bathroom.site.address },
  contentSource: 'original', handlingState: 'unhandled', cloudReceivedAt: received.cloudReceivedAt,
};
const page = { reports: [row], handlingState: 'unhandled', page: 1, pageSize: 20, totalCount: 1, totalPages: 1 };
const detail = {
  reportId: bathroom.reportId, authorName: bathroom.authorName,
  content: {
    source: 'original', revision: null,
    value: { title: bathroom.title, site: bathroom.site, entries: bathroom.entries },
  },
  officeMessage: bathroom.officeMessage, officeNotes: { text: '', revision: null },
  handlingState: { value: 'unhandled', revision: '1428c55a-8841-4e56-8639-49fc1374e47d' }, received,
};

function clientReturning(body: unknown, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(body, { status }));
  return { fetch, client: createEkyApiClient({ baseUrl: '', fetch }) };
}

function detailWithContentBytes(source: WorkReportContentSource, targetBytes: number) {
  // Each pair contributes two UTF-8 bytes and a six-byte JSON escape.
  const pair = '\u00e4\u0001';
  const bytesPerPair = 8;
  const pairsPerEntry = 2_000;
  const entries = Array.from({ length: Math.ceil(targetBytes / (pairsPerEntry * bytesPerPair)) }, (_, index) => ({
    ...(source === 'workingCopy'
      ? { entryId: `a07cf0ac-0c44-41ad-ba15-${String(index).padStart(12, '0')}` }
      : { workDate: '2026-01-12' }),
    description: 'x',
  }));
  const value = { ...detail.content.value, entries };
  const encoder = new TextEncoder();
  let remaining = targetBytes - encoder.encode(JSON.stringify(value)).byteLength;
  for (const entry of entries) {
    const pairs = Math.min(pairsPerEntry, Math.floor(remaining / bytesPerPair));
    entry.description += pair.repeat(pairs);
    remaining -= pairs * bytesPerPair;
    if (remaining < bytesPerPair) {
      entry.description += 'x'.repeat(remaining);
      break;
    }
  }
  expect(encoder.encode(JSON.stringify(value)).byteLength).toBe(targetBytes);
  return {
    ...detail,
    content: { source, revision: source === 'workingCopy' ? '011d3db6-6b73-4760-9a23-e784c240bdca' : null, value },
  };
}

describe('Work Reports read client', () => {
  it('serializes only allowlisted query keys, using stable defaults and a captured context', async () => {
    const { client, fetch } = clientReturning({ workReportPage: page });
    const signal = new AbortController().signal;
    const query = { handlingState: 'unhandled' as const, search: 'ä %_+&', companyId: 'not-in-query' };
    await expect(client.listWorkReports(query, context, signal)).resolves.toEqual(page);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      '/work-reports?handlingState=unhandled&search=%C3%A4%20%25_%2B%26&sort=cloudReceivedAtDesc&page=1&pageSize=20',
      { method: 'GET', redirect: 'error', headers: { Accept: 'application/json', 'X-Eky-Work-Report-Context': context }, signal },
    );
  });

  it('uses a requested group, sort and page size, preserving a server-reported missing page', async () => {
    const result = { ...page, reports: [], handlingState: 'handled', page: 3, pageSize: 5 };
    const { client, fetch } = clientReturning({ workReportPage: result });
    await expect(client.listWorkReports({
      handlingState: 'handled', sort: 'siteAsc', page: 3, pageSize: 5,
    }, context)).resolves.toEqual(result);
    expect(fetch.mock.calls[0]?.[0]).toBe('/work-reports?handlingState=handled&sort=siteAsc&page=3&pageSize=5');
  });

  it('rejects invalid queries, path IDs and view context before sending a request', async () => {
    const { client, fetch } = clientReturning({ workReportPage: page });
    for (const query of [
      { search: 'a'.repeat(201) }, { search: 'a\n' }, { search: '\ud800' },
      { search: '\u0344'.repeat(101) }, { page: 1_000_001 }, { page: 1.5 },
    ]) {
      await expect(client.listWorkReports({ handlingState: 'unhandled', ...query }, context)).rejects.toBeInstanceOf(EkyApiError);
    }
    await expect(client.getWorkReport(bathroom.reportId + '/original', context)).rejects.toBeInstanceOf(EkyApiError);
    await expect(client.getWorkReport(bathroom.reportId, '' as typeof context)).rejects.toBeInstanceOf(EkyApiError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { ...page, totalCount: 2 },
    { ...page, reports: [row, row], totalCount: 2 },
    { ...page, reports: [{ ...row, handlingState: 'handled' }] },
    { ...page, reports: [{ ...row, officeMessage: 'unexpected' }] },
    { ...page, reports: [{ ...row, cloudReceivedAt: '2026-02-30T08:30:00.123456Z' }] },
  ])('rejects an inconsistent, non-projected or invalid list page', async invalidPage => {
    const { client } = clientReturning({ workReportPage: invalidPage });
    await expect(client.listWorkReports({ handlingState: 'unhandled' }, context)).rejects.toBeInstanceOf(EkyApiError);
  });

  it('reads normal detail and the separately requested message-only original without changing the returned snapshot', async () => {
    const normal = clientReturning({ workReport: detail });
    await expect(normal.client.getWorkReport(bathroom.reportId, context)).resolves.toEqual(detail);
    expect(normal.fetch.mock.calls[0]?.[0]).toBe(`/work-reports/${bathroom.reportId}`);
    const original = { report: message, received };
    const lookup = clientReturning({ originalWorkReport: original });
    await expect(lookup.client.getOriginalWorkReport(message.reportId, context)).resolves.toEqual(original);
    expect(lookup.fetch.mock.calls[0]?.[0]).toBe(`/work-reports/${message.reportId}/original`);
  });

  it('accepts a working copy without a date but rejects duplicate working-copy line IDs', async () => {
    const entry = { entryId: 'a07cf0ac-0c44-41ad-ba15-adc2d839e42c', workHoursHundredths: 725 };
    const working = {
      ...detail, content: {
        source: 'workingCopy', revision: '011d3db6-6b73-4760-9a23-e784c240bdca',
        value: { ...detail.content.value, entries: [entry] },
      },
    };
    await expect(clientReturning({ workReport: working }).client.getWorkReport(bathroom.reportId, context)).resolves.toEqual(working);
    working.content.value.entries.push(entry);
    await expect(clientReturning({ workReport: working }).client.getWorkReport(bathroom.reportId, context))
      .rejects.toBeInstanceOf(EkyApiError);
  });

  it('accepts only a boolean detail capability and leaves missing capability unset', async () => {
    for (const canManageWorkReports of [true, false]) {
      const workReport = { ...detail, canManageWorkReports };
      await expect(clientReturning({ workReport }).client.getWorkReport(bathroom.reportId, context))
        .resolves.toEqual(workReport);
    }
    await expect(clientReturning({ workReport: detail }).client.getWorkReport(bathroom.reportId, context))
      .resolves.not.toHaveProperty('canManageWorkReports');
    for (const canManageWorkReports of [null, 1, 'true']) {
      await expect(clientReturning({ workReport: { ...detail, canManageWorkReports } })
        .client.getWorkReport(bathroom.reportId, context)).rejects.toBeInstanceOf(EkyApiError);
    }
  });

  it('does not accept the detail capability in a list page or original response', async () => {
    await expect(clientReturning({ workReportPage: { ...page, reports: [{ ...row, canManageWorkReports: true }] } })
      .client.listWorkReports({ handlingState: 'unhandled' }, context)).rejects.toBeInstanceOf(EkyApiError);
    await expect(clientReturning({ originalWorkReport: { report: message, received, canManageWorkReports: true } })
      .client.getOriginalWorkReport(message.reportId, context)).rejects.toBeInstanceOf(EkyApiError);
  });

  it.each([
    { source: 'original', limit: 256 * 1024 },
    { source: 'workingCopy', limit: 512 * 1024 },
  ] as const)('enforces the $source content.value limit in serialized UTF-8 bytes', async ({ source, limit }) => {
    const atLimit = detailWithContentBytes(source, limit);
    await expect(clientReturning({ workReport: atLimit }).client.getWorkReport(bathroom.reportId, context))
      .resolves.toEqual(atLimit);

    const overLimit = detailWithContentBytes(source, limit + 1);
    await expect(clientReturning({ workReport: overLimit }).client.getWorkReport(bathroom.reportId, context))
      .rejects.toMatchObject({ message: 'Invalid work report response.', status: 200, responseBody: undefined });
  });

  it('enforces the separate 768 KiB detail-response limit even for small content', async () => {
    const json = JSON.stringify({ workReport: detail });
    const atLimit = json + ' '.repeat(768 * 1024 - new TextEncoder().encode(json).byteLength);
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(atLimit))
      .mockResolvedValueOnce(new Response(atLimit + ' '));
    const client = createEkyApiClient({ baseUrl: '', fetch });

    await expect(client.getWorkReport(bathroom.reportId, context)).resolves.toEqual(detail);
    await expect(client.getWorkReport(bathroom.reportId, context)).rejects.toMatchObject({
      message: 'Work report response exceeds its size limit.', status: 200, responseBody: undefined,
    });
  });

  it.each([
    { schemaVersion: 2 },
    { reportId: bathroom.reportId },
    { authorName: null },
    { entries: [{ workDate: '2026-01-12', workHoursHundredths: 0 }] },
  ])('rejects a malformed, unsupported or differently addressed original', async override => {
    const { client } = clientReturning({ originalWorkReport: { report: { ...message, ...override }, received } });
    await expect(client.getOriginalWorkReport(message.reportId, context)).rejects.toBeInstanceOf(EkyApiError);
  });

  it('preserves only a safe read error classification, not the fallback text', async () => {
    const { client } = clientReturning({ code: 'WR_CONTEXT_CHANGED', error: 'Raportin katselukonteksti vaihtui.' }, 409);
    const error = await client.getWorkReport(bathroom.reportId, context).catch((error: unknown) => error);
    expect(error).toMatchObject({ status: 409, responseBody: { code: 'WR_CONTEXT_CHANGED' }, message: 'Work report request failed.' });
    expect(getWorkReportReadErrorCode(error)).toBe('WR_CONTEXT_CHANGED');
    const unexpected = clientReturning({ code: 'WR_CONTEXT_CHANGED', error: 'unexpected', context }, 409);
    await expect(unexpected.client.getWorkReport(bathroom.reportId, context)).rejects.toMatchObject({ responseBody: undefined });
  });

  it('accepts valid JSON exactly at the original response byte limit', async () => {
    const original = { report: message, received };
    const json = JSON.stringify({ originalWorkReport: original });
    const bytes = new TextEncoder().encode(json).byteLength;
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      new Response(json + ' '.repeat(workReportReadBytes.original - bytes)));
    const client = createEkyApiClient({ baseUrl: '', fetch });
    await expect(client.getOriginalWorkReport(message.reportId, context)).resolves.toEqual(original);
  });

  it.each([200, 404])('enforces streamed response byte limits without trusting headers (status %s)', async status => {
    const responseLimit = status === 200 ? workReportReadBytes.original : workReportReadBytes.error;
    const cancel = vi.fn();
    let sent = false;
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(new ReadableStream({
      pull(controller) {
        controller.enqueue(new Uint8Array(sent ? 1 : responseLimit).fill(32));
        sent = true;
      },
      cancel,
    }), { status, headers: { 'content-length': '1' } }));
    const client = createEkyApiClient({ baseUrl: '', fetch });
    await expect(client.getOriginalWorkReport(message.reportId, context)).rejects.toMatchObject({
      message: 'Work report response exceeds its size limit.', status, responseBody: undefined,
    });
    expect(cancel).toHaveBeenCalledOnce();
  });
});
