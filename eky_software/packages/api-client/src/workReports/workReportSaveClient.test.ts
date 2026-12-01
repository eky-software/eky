import { describe, expect, it, vi } from 'vitest';
import { createEkyApiClient } from '../client.js';
import { readWorkReportViewContext } from './read/workReportsRequest.js';
import { getWorkReportSaveErrorCode, WorkReportSaveRejected } from './workReportSaveErrors.js';

const reportId = '11111111-1111-4111-8111-111111111111';
const mutationId = '22222222-2222-4222-8222-222222222222';
const revision = '33333333-3333-4333-8333-333333333333';
const context = readWorkReportViewContext('44444444-4444-4444-8444-444444444444')!;
const entryId = '55555555-5555-4555-8555-555555555555';
const receipt = { reportId, mutationId, section: 'officeNotes', outcome: 'changed', revision };
const mutationPath = `http://localhost/work-reports/${reportId}/save-results/${mutationId}`;
const notes = { section: 'officeNotes', mutationId, expectedRevision: null, officeNotes: 'Huomio' } as const;

function harness(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  return { fetch, api: createEkyApiClient({ baseUrl: 'http://localhost', fetch }) };
}

describe('Work Reports save transport', () => {
  it('sends three separate closed PUT bodies with their own revision and context', async () => {
    const { api, fetch } = harness(
      Response.json(receipt),
      Response.json({ ...receipt, section: 'workingCopy' }),
      Response.json({ ...receipt, section: 'handlingState', outcome: 'unchanged' }),
    );
    await expect(api.saveWorkReportSection(reportId, notes, context)).resolves.toEqual(receipt);
    const content = { title: 'Report', site: { address: 'Site' }, entries: [{ entryId, workHoursHundredths: 725 }] };
    await api.saveWorkReportSection(reportId, { section: 'workingCopy', expectedRevision: null, mutationId, content }, context);
    await api.saveWorkReportSection(reportId, { section: 'handlingState', expectedRevision: revision, mutationId, handlingState: 'handled' }, context);
    expect(fetch.mock.calls.map(([url, init]) => ({
      url, method: init?.method, headers: init?.headers, body: JSON.parse(String(init?.body)),
    }))).toEqual([
      { url: `http://localhost/work-reports/${reportId}/office-notes`, method: 'PUT',
        headers: { Accept: 'application/json', 'X-Eky-Work-Report-Context': context, 'Content-Type': 'application/json' },
        body: { mutationId, expectedRevision: null, officeNotes: 'Huomio' } },
      { url: `http://localhost/work-reports/${reportId}/working-copy`, method: 'PUT', headers: expect.any(Object),
        body: { mutationId, expectedRevision: null, content } },
      { url: `http://localhost/work-reports/${reportId}/handling-state`, method: 'PUT', headers: expect.any(Object),
        body: { mutationId, expectedRevision: revision, handlingState: 'handled' } },
    ]);
  });

  it('looks up the bound receipt and sends a bodyless, separately named close', async () => {
    const result = { reportId, mutationId, status: 'committed', receipt };
    const close = { reportId, mutationId, closed: true };
    const { api, fetch } = harness(Response.json(result), Response.json(close));
    await expect(api.getWorkReportSaveResult(reportId, mutationId, 'officeNotes', context)).resolves.toEqual(result);
    await expect(api.closeWorkReportSave(reportId, mutationId, context)).resolves.toEqual(close);
    expect(fetch.mock.calls).toEqual([
      [mutationPath, expect.objectContaining({ method: 'GET', headers: { Accept: 'application/json', 'X-Eky-Work-Report-Context': context } })],
      [`${mutationPath}/close`, expect.objectContaining({ method: 'POST' })],
    ]);
    expect(fetch.mock.calls[1]?.[1]).not.toHaveProperty('body');
    expect(fetch.mock.calls[1]?.[1]?.headers).not.toHaveProperty('Content-Type');
  });

  it.each([
    { ...receipt, section: 'workingCopy' },
    { ...receipt, mutationId: revision },
    { ...receipt, revision: null },
    { ...receipt, outcome: 'unchanged' },
    { ...receipt, payload: 'not part of the DTO' },
  ])('does not accept a mismatched or malformed receipt', async value => {
    const { api, fetch } = harness(Response.json(value));
    const error = await api.saveWorkReportSection(reportId, notes, context).catch(error => error);
    expect(getWorkReportSaveErrorCode(error)).toBe('WR_CLIENT_RESPONSE_INVALID');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects a receipt in an unknown result, a false close and a large response', async () => {
    const { api } = harness(
      Response.json({ reportId, mutationId, status: 'unknown', receipt }),
      Response.json({ reportId, mutationId, closed: false }),
      Response.json({ ...receipt, data: 'x'.repeat(4_096) }),
    );
    const failures = await Promise.all([
      api.getWorkReportSaveResult(reportId, mutationId, 'officeNotes', context).catch(error => error),
      api.closeWorkReportSave(reportId, mutationId, context).catch(error => error),
      api.saveWorkReportSection(reportId, notes, context).catch(error => error),
    ]);
    expect(failures.map(getWorkReportSaveErrorCode)).toEqual([
      'WR_CLIENT_RESPONSE_INVALID', 'WR_CLIENT_RESPONSE_INVALID', 'WR_CLIENT_RESPONSE_TOO_LARGE',
    ]);
  });

  it('validates status/code pairs and does not expose untrusted fallback fields', async () => {
    const { api, fetch } = harness(
      Response.json({ error: 'Do not display.', code: 'WR_CONTEXT_CHANGED' }, { status: 409 }),
      Response.json({ error: 'Do not display.', code: 'WR_REVISION_CONFLICT' }, { status: 500 }),
      Response.json({ error: 'Do not display.', code: 'WR_VALIDATION_FAILED', fieldErrorsTruncated: false,
        fieldErrors: [{ field: 'entry.workHoursHundredths', code: 'OUT_OF_RANGE', entryId }] }, { status: 400 }),
    );
    const stale = await api.saveWorkReportSection(reportId, notes, context).catch(error => error);
    expect(stale).toMatchObject({ message: 'Work report request rejected.', code: 'WR_CONTEXT_CHANGED' });
    const impossible = await api.saveWorkReportSection(reportId, notes, context).catch(error => error);
    expect(getWorkReportSaveErrorCode(impossible)).toBe('WR_CLIENT_RESPONSE_INVALID');
    const content = { title: 'Report', site: { name: 'Site' }, entries: [{ entryId, workHoursHundredths: 5_000 }] };
    const fieldError = await api.saveWorkReportSection(reportId,
      { section: 'workingCopy', content, mutationId, expectedRevision: null }, context).catch(error => error);
    expect(fieldError).toBeInstanceOf(WorkReportSaveRejected);
    expect(fieldError).toMatchObject({ fieldErrors: [{ field: 'entry.workHoursHundredths', code: 'OUT_OF_RANGE', entryId }] });
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
