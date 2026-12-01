import { readFileSync } from 'node:fs';

import type { ActorContext } from '@eky/auth';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { receiveWorkReportPage } from '../src/modules/workReports/application/receiveWorkReportPage.js';
import { maxWorkReportPageBytes } from '../src/modules/workReports/domain/workReportSource.js';
import { parseBoundedWorkReportJson } from '../src/modules/workReports/infrastructure/workReportJson.js';
import { readWorkReportEmulatorOfficePage } from './readWorkReportEmulatorOfficePage.js';

const companyId = 'synthetic-office';
const input = { companyId, officeToken: 'synthetic.office.token' };
const readFailure = 'WORK_REPORT_EMULATOR_OFFICE_READ_FAILED';
const jsonHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const target = 'http://127.0.0.1:15001/demo-eky-work-reports/us-central1/authorizationProbe/v1/office/work-reports';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('synthetic office emulator page input', () => {
  it('uses only the fixed local office route and sends the cursor as a header', async () => {
    vi.stubEnv('EKY_E2E', '1');
    const fetchPage = vi.fn<typeof fetch>(async (url, options) => {
      expect(url).toBe(target);
      expect(options).toMatchObject({ method: 'GET', redirect: 'error', cache: 'no-store' });
      expect(options?.body).toBeUndefined();
      const headers = new Headers(options?.headers);
      expect(headers.get('authorization') === 'Bearer ' + input.officeToken).toBe(true);
      expect(headers.get('x-eky-expected-company')).toBe(companyId);
      expect(headers.get('x-firebase-appcheck')).toBeNull();
      return new Response('{}', { headers: jsonHeaders });
    });
    expect(Buffer.from(await readWorkReportEmulatorOfficePage(input, fetchPage)).toString()).toBe('{}');
    expect(new Headers(fetchPage.mock.calls[0]?.[1]?.headers).get('x-eky-work-report-cursor')).toBeNull();
    await readWorkReportEmulatorOfficePage({ ...input, cursor: 'v1.synthetic.page.cursor' }, fetchPage);
    expect(new Headers(fetchPage.mock.calls[1]?.[1]?.headers).get('x-eky-work-report-cursor'))
      .toBe('v1.synthetic.page.cursor');
  });

  it('accepts an exact-limit body before handing it to the reception validator', async () => {
    vi.stubEnv('EKY_E2E', '1');
    const json = '"' + 'x'.repeat(maxWorkReportPageBytes - 2) + '"';
    const bytes = await readWorkReportEmulatorOfficePage(input, async () => new Response(json, { headers: jsonHeaders }));
    expect(bytes.byteLength).toBe(maxWorkReportPageBytes);
  });

  it('refuses absent test mode and an already cancelled request before fetch', async () => {
    const fetchPage = vi.fn<typeof fetch>();
    vi.stubEnv('EKY_E2E', '0');
    await expect(readWorkReportEmulatorOfficePage(input, fetchPage)).rejects.toThrow(readFailure);
    vi.stubEnv('EKY_E2E', '1');
    await expect(readWorkReportEmulatorOfficePage({ ...input, signal: AbortSignal.abort() }, fetchPage))
      .rejects.toThrow(readFailure);
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it.each([
    'http failure', 'unexpected type', 'missing no-store', 'oversized',
  ])('rejects %s without returning upstream content', async reason => {
    vi.stubEnv('EKY_E2E', '1');
    const fetchPage = vi.fn<typeof fetch>(async () => {
      switch (reason) {
        case 'http failure':
          return new Response('private upstream error', { status: 403, headers: jsonHeaders });
        case 'unexpected type':
          return new Response('wrong type', { headers: { ...jsonHeaders, 'content-type': 'text/plain' } });
        case 'missing no-store':
          return new Response('{}', { headers: { 'content-type': 'application/json' } });
        case 'oversized':
          return new Response(new Uint8Array(maxWorkReportPageBytes + 1), {
            headers: { ...jsonHeaders, 'content-length': '1' },
          });
        default:
          throw new Error('Unknown fixture case');
      }
    });
    await expect(readWorkReportEmulatorOfficePage(input, fetchPage)).rejects.toThrow(readFailure);
  });

  it('passes bytes to the existing receiver and cannot make a foreign company page write', async () => {
    vi.stubEnv('EKY_E2E', '1');
    const report = JSON.parse(readFileSync(new URL('../../work-report-relay/test/fixtures/message.json', import.meta.url), 'utf8')) as unknown;
    const actor: ActorContext = {
      actorId: 'local-owner', companyId: 'synthetic-workspace-a', authenticationMode: 'local', permissions: [],
    };
    const source = { environmentId: 'demo-eky-work-reports', cloudCompanyId: companyId };
    const writeScope = Symbol('test write scope');
    const write = vi.fn(() => 'imported' as const);
    const run = (cloudCompanyId: string) => receiveWorkReportPage(actor, {
      authorizeReception: () => ({ companyId: actor.companyId, source, writeScope, isCurrent: () => true }),
      parseJson: parseBoundedWorkReportJson,
      originals: { writeScope, receive: write },
      readPage: () => readWorkReportEmulatorOfficePage(input, async () => new Response(JSON.stringify({
        responseVersion: 1, source: { ...source, cloudCompanyId }, nextCursor: null,
        items: [{ report, receipt: { submittedByUid: 'synthetic-worker', cloudReceivedAt: '2026-11-25T08:00:00.123456Z' } }],
      }), { headers: jsonHeaders })),
    });

    await expect(run('synthetic-foreign')).resolves.toMatchObject({
      status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_SOURCE_MISMATCH' },
    });
    expect(write).not.toHaveBeenCalled();
    await expect(run(companyId)).resolves.toMatchObject({ status: 'acceptedPage', imported: 1, nextCursor: null });
    expect(write).toHaveBeenCalledTimes(1);
  });
});
