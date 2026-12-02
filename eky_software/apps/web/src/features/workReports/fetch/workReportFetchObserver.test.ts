import { WorkReportFetchError, readWorkReportViewContext, type WorkReportFetchApi, type WorkReportFetchStatus } from '@eky/api-client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWorkReportFetchObserver, createWorkReportFetchTracking, mayStartFetch } from './workReportFetchObserver.js';

const id='00000000-0000-4000-8000-000000000001', permit='00000000-0000-4000-8000-000000000002';
const ctx=readWorkReportViewContext('00000000-0000-4000-8000-000000000003')!;
const other=readWorkReportViewContext('00000000-0000-4000-8000-000000000004')!;
function state(operationId: string, changes: Partial<WorkReportFetchStatus> = {}): WorkReportFetchStatus {
  return { operationId,statusVersion:1,state:'running',newReportCount:0,duplicateReportCount:0,reasonCode:null,writeOutcomePending:false,completionErrorCode:null,...changes };
}
function deferred<T>() { let resolve!: (value:T)=>void; const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve}; }
function fixture() {
  const api = { getCurrentWorkReportFetch:vi.fn<WorkReportFetchApi['getCurrentWorkReportFetch']>().mockResolvedValue(null),
    prepareWorkReportFetch:vi.fn<WorkReportFetchApi['prepareWorkReportFetch']>().mockResolvedValue(permit),
    startWorkReportFetch:vi.fn<WorkReportFetchApi['startWorkReportFetch']>().mockImplementation(async op=>state(op)),
    getWorkReportFetch:vi.fn<WorkReportFetchApi['getWorkReportFetch']>().mockImplementation(async op=>state(op)),
    cancelWorkReportFetch:vi.fn<WorkReportFetchApi['cancelWorkReportFetch']>().mockImplementation(async op=>state(op,{statusVersion:2,state:'stopped',reasonCode:'WR_FETCH_CANCELLED'})) };
  const readContext = vi.fn<()=>Promise<typeof ctx|undefined>>().mockResolvedValue(ctx);
  return { api, readContext, ui:createWorkReportFetchObserver(api,ctx,readContext) };
}
const tick=()=>vi.advanceTimersByTimeAsync(0);
beforeEach(()=>{vi.useFakeTimers()});
afterEach(()=>{vi.useRealTimers()});

it('opens with GET current; a single explicit start has one permit and one POST; status and extra clicks never start again', async()=>{
  const {ui,api}=fixture();ui.setVisible(true); await tick();expect(ui.snapshot().phase).toBe('idle');
  await ui.check();expect(api.prepareWorkReportFetch).not.toHaveBeenCalled();
  await Promise.all([ui.start(),ui.start()]);const op=api.prepareWorkReportFetch.mock.calls[0]![0];
  expect(api.startWorkReportFetch).toHaveBeenCalledExactlyOnceWith(op,permit,ctx,expect.any(AbortSignal));
  expect(api.prepareWorkReportFetch).toHaveBeenCalledOnce();await vi.advanceTimersByTimeAsync(1000);
  expect(api.getWorkReportFetch).toHaveBeenCalledExactlyOnceWith(op,ctx,expect.any(AbortSignal));
  await Promise.all([ui.cancel(),ui.cancel()]);expect(api.cancelWorkReportFetch).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(5000); expect(ui.snapshot().status?.state).toBe('stopped');
  expect(api.getWorkReportFetch).toHaveBeenCalledOnce();
});
it.each(['hidden','context'])('drops a delayed permit on %s and never sends the start',async mode=>{
  const {ui,api,readContext}=fixture();ui.setVisible(true);await tick();
  const d=deferred<string>();api.prepareWorkReportFetch.mockReturnValueOnce(d.promise);const first=ui.start();await tick();
  if(mode==='hidden')ui.setVisible(false);else readContext.mockResolvedValue(other);
  d.resolve(permit);await first;expect(api.startWorkReportFetch).not.toHaveBeenCalled();
  if(mode==='hidden'){ui.setVisible(true);await tick();expect(api.getCurrentWorkReportFetch).toHaveBeenCalledTimes(2);}
  else expect(ui.snapshot().phase).toBe('changed');
});
it('checks lost start and cancel by known ID, preserves confirmed counts and rejects false terminal or version rewrites',async()=>{
  const {ui,api}=fixture();ui.setVisible(true);await tick();
  api.startWorkReportFetch.mockRejectedValueOnce(new WorkReportFetchError('temporary'));
  api.getWorkReportFetch.mockImplementationOnce(async op=>state(op,{statusVersion:4,newReportCount:2}));
  await ui.start();expect(ui.snapshot().status?.newReportCount).toBe(2);
  api.cancelWorkReportFetch.mockRejectedValueOnce(new WorkReportFetchError('temporary'));
  api.getWorkReportFetch.mockImplementationOnce(async op=>state(op,{statusVersion:3}));
  await ui.cancel();expect(ui.snapshot().status?.statusVersion).toBe(4);
  api.getWorkReportFetch.mockImplementationOnce(async op=>state(op,{statusVersion:4,newReportCount:7}));
  await ui.check();expect(ui.snapshot().phase).toBe('unknown');expect(ui.snapshot().status?.newReportCount).toBe(2);
  expect(api.startWorkReportFetch).toHaveBeenCalledOnce();expect(api.cancelWorkReportFetch).toHaveBeenCalledOnce();
});
it('retries only temporary GETs at 5, 10 and 30 seconds and preserves the budget across hide/reopen',async()=>{
  const {ui,api}=fixture();api.getCurrentWorkReportFetch.mockRejectedValue(new WorkReportFetchError('temporary'));
  ui.setVisible(true);await tick();await vi.advanceTimersByTimeAsync(4999);expect(api.getCurrentWorkReportFetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);await vi.advanceTimersByTimeAsync(10000);await vi.advanceTimersByTimeAsync(30000);
  expect(api.getCurrentWorkReportFetch).toHaveBeenCalledTimes(4);ui.setVisible(false);ui.setVisible(true);await tick();
  await vi.advanceTimersByTimeAsync(90000);expect(api.getCurrentWorkReportFetch).toHaveBeenCalledTimes(5);
  await ui.check();expect(api.getCurrentWorkReportFetch).toHaveBeenCalledTimes(6);
  expect(api.prepareWorkReportFetch).not.toHaveBeenCalled();expect(mayStartFetch(ui.snapshot())).toBe(false);
});
it('ignores a previous workspace current response including null; a confirmed missing status permits only a manual new attempt',async()=>{
  const {api,readContext}=fixture();const observe=createWorkReportFetchTracking(api,readContext);const a=observe('A',ctx);
  const late=deferred<WorkReportFetchStatus|null>();api.getCurrentWorkReportFetch.mockReturnValueOnce(late.promise);
  a.setVisible(true);
  const b=observe('B',other);readContext.mockResolvedValue(other);api.getCurrentWorkReportFetch.mockResolvedValueOnce(state(id));
  b.setVisible(true);await tick();late.resolve(null);await tick();expect(b.snapshot().status?.operationId).toBe(id);
  api.getWorkReportFetch.mockRejectedValueOnce(new WorkReportFetchError('WR_FETCH_NOT_FOUND'));await b.check();
  expect(b.snapshot().phase).toBe('missing');expect(mayStartFetch(b.snapshot())).toBe(true);
  expect(api.startWorkReportFetch).not.toHaveBeenCalled();
});


it.each(['WR_FETCH_ALREADY_REGISTERED','WR_FETCH_BUSY','WR_FETCH_START_PERMIT_INVALID','temporary'] as const)(
  'an admission response %s never replays either POST', async code => {
    const {api,ui}=fixture();ui.setVisible(true);await tick();
    if(code==='WR_FETCH_START_PERMIT_INVALID')api.startWorkReportFetch.mockRejectedValueOnce(new WorkReportFetchError(code));
    else api.prepareWorkReportFetch.mockRejectedValueOnce(new WorkReportFetchError(code));
    await ui.start();
    expect(api.prepareWorkReportFetch).toHaveBeenCalledOnce();
    expect(api.startWorkReportFetch).toHaveBeenCalledTimes(code==='WR_FETCH_START_PERMIT_INVALID'?1:0);
    expect(api.getCurrentWorkReportFetch).toHaveBeenCalledTimes(code==='WR_FETCH_BUSY'?2:1);
    expect(api.getWorkReportFetch).toHaveBeenCalledTimes(code==='WR_FETCH_ALREADY_REGISTERED'?1:0);
    expect(ui.snapshot().phase).toBe({WR_FETCH_BUSY:'idle',WR_FETCH_ALREADY_REGISTERED:'observed',
      WR_FETCH_START_PERMIT_INVALID:'permitInvalid',temporary:'prepareFailed'}[code]);
  });
