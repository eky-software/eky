import { describe, expect, it, vi } from 'vitest';
import { createEkyApiClient, readWorkReportViewContext, WorkReportFetchError } from '../../index.js';
import { readFetchStatus, type WorkReportFetchStatus } from './workReportFetchStatus.js';

const id = '00000000-0000-4000-8000-000000000001';
const permit = '00000000-0000-4000-8000-000000000002';
const context = readWorkReportViewContext('00000000-0000-4000-8000-000000000003')!;
const signal = new AbortController().signal;
const running: WorkReportFetchStatus = { operationId: id, state: 'running', statusVersion: 1, newReportCount: 0, duplicateReportCount: 0,
  reasonCode: null, completionErrorCode: null, writeOutcomePending: false };
const stopping = { ...running, state: 'stopping', reasonCode: 'WR_FETCH_CANCELLED' };
function json(value: unknown, status = 200) { return Response.json(value, { status }); }
function fixture() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  return { fetch, api: createEkyApiClient({ baseUrl: 'eky://app', fetch }) };
}

it('uses only the five admitted application paths, context headers and exact request bodies', async () => {
  const { api, fetch } = fixture();
  fetch.mockResolvedValueOnce(json({ operation: null })).mockResolvedValueOnce(json({ operationId: id, startPermit: permit }))
    .mockResolvedValueOnce(json(running, 202)).mockResolvedValueOnce(json(running)).mockResolvedValueOnce(json(stopping, 202));
  expect(await api.getCurrentWorkReportFetch(context, signal)).toBeNull();
  expect(await api.prepareWorkReportFetch(id, context, signal)).toBe(permit);
  expect(await api.startWorkReportFetch(id, permit, context, signal)).toEqual(running);
  expect(await api.getWorkReportFetch(id, context, signal)).toEqual(running);
  expect(await api.cancelWorkReportFetch(id, context, signal)).toEqual(stopping);
  const root = 'eky://app/work-report-fetches';
  expect(fetch.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    [root+'/current', 'GET', undefined], [root+'/start-permit', 'POST', JSON.stringify({operationId:id})],
    [root, 'POST', JSON.stringify({operationId:id,startPermit:permit})], [root+'/'+id, 'GET', undefined], [root+'/'+id+'/cancel', 'POST', undefined],
  ]);
  for (const [, init] of fetch.mock.calls) {
    expect(init?.headers).toEqual({ Accept: 'application/json', 'X-Eky-Work-Report-Context': context, ...(init?.body ? {'Content-Type':'application/json'}:{}) });
    expect(init).toMatchObject({ cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal) });
  }
  await expect(api.prepareWorkReportFetch('UPPER', context, signal)).rejects.toBeInstanceOf(WorkReportFetchError);
  expect(fetch).toHaveBeenCalledTimes(5);
});

describe('exact bounded fetch responses', () => {
  it('enforces the state, reason, pending and completion matrix', () => {
    for (const state of ['running','stopping','stopped','completed','failed']) {
      for (const reasonCode of [null,'WR_FETCH_CANCELLED','WR_FETCH_NETWORK_FAILED']) {
        for (const completionErrorCode of [null,'WR_FETCH_STORAGE_FULL']) {
          for (const writeOutcomePending of [true,false]) {
            const value = { ...running, state, reasonCode, completionErrorCode, writeOutcomePending };
            const valid = (!writeOutcomePending || state === 'stopping') &&
              (!completionErrorCode || ['stopping','failed'].includes(state)) &&
              (state === 'running' || state === 'completed' ? reasonCode === null :
                state === 'stopped' ? reasonCode === 'WR_FETCH_CANCELLED' :
                  state === 'stopping' ? reasonCode !== null :
                    reasonCode === 'WR_FETCH_NETWORK_FAILED' || (reasonCode === 'WR_FETCH_CANCELLED' && !!completionErrorCode));
            expect(readFetchStatus(value, id) !== undefined).toBe(valid);
          }
        }
      }
    }
  });
  it('rejects count overflow, stale IDs, unknown fields and unapproved HTTP pairs', async () => {
    for (const data of [{...running,newReportCount:1000,duplicateReportCount:1},{...running,statusVersion:0},{...running,statusVersion:1.2},
      {...running,operationId:permit},{...running,private:true},{...running,completionErrorCode:undefined},{...running,state:'failed',reasonCode:'OTHER'}])
      expect(readFetchStatus(data,id)).toBeUndefined();
    const { fetch, api } = fixture();
    for (const response of [json(stopping), json(running,202), json({...running,state:'completed'},202)]) {
      fetch.mockResolvedValueOnce(response);
      await expect(api.cancelWorkReportFetch(id,context,signal)).rejects.toMatchObject({code:'invalidResponse'});
    }
    for (const response of [json({error:'Unavailable',code:'WR_FETCH_NOT_FOUND'},409),json({error:'Unavailable'},404),
      json({error:'Unavailable',code:'WR_FETCH_ALREADY_REGISTERED'},409),json({error:'Unavailable',code:'WR_FETCH_NOT_FOUND',extra:true},404)]) {
      fetch.mockResolvedValueOnce(response);
      await expect(api.getWorkReportFetch(id,context,signal)).rejects.toMatchObject({code:'invalidResponse'});
    }
    fetch.mockResolvedValueOnce(json({error:'Unavailable',code:'WR_FETCH_NOT_FOUND'},404));
    await expect(api.getWorkReportFetch(id,context,signal)).rejects.toMatchObject({code:'WR_FETCH_NOT_FOUND'});
  });
  it.each([200,503])('cuts the live stream at the %i response byte limit', async status => {
    const {fetch,api} = fixture();
    const cancel = vi.fn();
    const chunks = [new Uint8Array(status === 200 ? 4096 : 8192).fill(32), new Uint8Array([32])];
    fetch.mockResolvedValue(new Response(new ReadableStream({ pull(controller) {
      const part=chunks.shift(); if(part)controller.enqueue(part);
    }, cancel }), {status,headers:{'content-type':'application/json'}}));
    await expect(api.getWorkReportFetch(id,context,signal)).rejects.toMatchObject({code:'invalidResponse'});
    expect(cancel).toHaveBeenCalledOnce();
  });
});


it('closes a single 5-second request and interrupts an unfinished response stream', async () => {
  const deadline = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
  const { fetch, api } = fixture();
  let notify!: () => void;
  const reading = new Promise<void>(resolve => { notify = resolve; });
  const cancel = vi.fn();
  fetch.mockResolvedValue(new Response(new ReadableStream({ pull() { notify(); }, cancel }),
    { headers: { 'Content-Type': 'application/json' } }));
  try {
    const waiting = api.getCurrentWorkReportFetch(context, signal);
    await reading;
    deadline.abort();
    await expect(waiting).rejects.toMatchObject({ code: 'temporary' });
    expect(timeout).toHaveBeenCalledExactlyOnceWith(5000);
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
  } finally { timeout.mockRestore(); }
});

it('does not accept a permit for a different operation or with extra fields', async () => {
  const { fetch, api } = fixture();
  for (const value of [{operationId:permit,startPermit:permit},{operationId:id,startPermit:'invalid'},
    {operationId:id,startPermit:permit,extra:'synthetic'}]) {
    fetch.mockResolvedValueOnce(json(value));
    await expect(api.prepareWorkReportFetch(id,context,signal)).rejects.toMatchObject({code:'invalidResponse'});
  }
});
