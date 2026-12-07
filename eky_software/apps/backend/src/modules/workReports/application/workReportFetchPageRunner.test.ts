import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { receiveWorkReportPage, WorkReportReceptionError, type WorkReportOriginals } from './receiveWorkReportPage.js';
import { createWorkReportFetchOperations } from './workReportFetchOperations.js';
import { createWorkReportFetchPageRunner } from './workReportFetchPageRunner.js';

const source = {environmentId:'demo',cloudCompanyId:'company'};
const fixture = JSON.parse(readFileSync(new URL('../../../../../work-report-relay/test/fixtures/message.json',import.meta.url),'utf8'));
const actor = { actorId:'local-owner',companyId:'local-company',authenticationMode:'local' as const,permissions:[] };
const scope = {key:'private-authority',isCurrent:()=>true};
const row = (i:number,second=10) => ({report:{...fixture,reportId:'00000000-0000-4000-8000-'+String(i).padStart(12,'0')},
  receipt:{submittedByUid:'worker',cloudReceivedAt:'2026-01-01T01:01:'+String(second).padStart(2,'0')+'.123456Z'}});
type Payload = {rows: unknown[]; next: string|null};
afterEach(()=>{vi.useRealTimers();});
function latch(){
  let resolve!:()=>void;
  const promise=new Promise<void>(done=>{resolve=done;});
  return {resolve,promise};
}
function exercise(page:(index:number)=>Payload,write?: WorkReportOriginals['receive'],beforePage?:()=>Promise<void>, now?:()=>number) {
  const id=randomUUID();
  let pages=0;
  const originals:WorkReportOriginals={ writeScope:Symbol(),receive:write??(()=> 'imported') };
  const runner=createWorkReportFetchPageRunner(async(run)=>({
    close:()=>{}, async receivePage(_cursor,signal,round,received) {
      await beforePage?.();
      const input=page(pages++);
      return receiveWorkReportPage(actor,{ ...round, originals,
        authorizeReception:()=>({source,companyId:actor.companyId,writeScope:originals.writeScope,isCurrent:()=>run.isCurrent()&&!signal.aborted}),
        readPage:async()=>{received();return Buffer.from(JSON.stringify({responseVersion:1,source,items:input.rows,nextCursor:input.next}));},
        parseJson:bytes=>JSON.parse(Buffer.from(bytes).toString())});
    },
  }));
  const done=latch();
  const operations=createWorkReportFetchOperations(async(run,authority)=>{try{await runner(run,authority);}finally{done.resolve();}},now);
  operations.register(scope,id);
  return {done:async()=>{await done.promise;await setImmediate();return operations.read(scope,id);},
    pages:()=>pages,cancel:()=>operations.cancel(scope,id),operations,id};
}
it.each([
  [{ openFailure: 'WR_FETCH_RESPONSE_INVALID' as const }, 'WR_FETCH_RESPONSE_INVALID', 'cloudSession'],
  [undefined, 'WR_FETCH_ACCESS_DENIED', undefined],
] as const)('reports the existing fetch status for an open result of %j', async (openResult, reasonCode, stage) => {
  const stop = vi.fn();
  const runner = createWorkReportFetchPageRunner(async () => openResult);
  const operationId = randomUUID();
  const done = latch();
  const operations = createWorkReportFetchOperations(async (run, authority) => {
    try {
      await runner({ ...run, stop(reason, phase) { stop(reason, phase); run.stop(reason, phase); } }, authority);
    } finally { done.resolve(); }
  });
  operations.register(scope, operationId);
  await done.promise;
  await setImmediate();
  expect(stop).toHaveBeenCalledExactlyOnceWith(reasonCode, stage);
  expect(operations.read(scope, operationId)).toMatchObject({
    state: 'failed', reasonCode, newReportCount: 0, duplicateReportCount: 0,
  });
});
it('keeps cancellation as the first reason when an opening error arrives late', async () => {
  const runnerStarted = latch(), releaseOpen = latch();
  const runner = createWorkReportFetchPageRunner(async () => {
    runnerStarted.resolve();
    await releaseOpen.promise;
    return { openFailure: 'WR_FETCH_RESPONSE_INVALID' };
  });
  const operationId = randomUUID();
  const operations = createWorkReportFetchOperations(runner);
  operations.register(scope, operationId);
  await runnerStarted.promise;
  operations.cancel(scope, operationId);
  releaseOpen.resolve();
  await setImmediate();
  expect(operations.read(scope, operationId)).toMatchObject({
    state: 'stopped', reasonCode: 'WR_FETCH_CANCELLED', newReportCount: 0, duplicateReportCount: 0,
  });
});
it.each([1000,1001])('checks the extra page and respects the %i-row boundary',async n=>{
  const f=exercise(index=>{
    const start=index*20+1;
    const count=Math.max(0, Math.min(20,n-start+1));
    return {rows:Array.from({length:count},(_,i)=>row(start+i)),next:count===20?'c'+index:null};
  });
  const result=await f.done();
  expect(result).toMatchObject({state:n===1000?'completed':'stopped',newReportCount:1000,
    reasonCode:n===1000?null:'WR_FETCH_REPORT_LIMIT'});
  expect(f.pages()).toBe(51);
});
it.each(['id','order','cursor'])('rejects cross-page %s repetition, preserving earlier confirmed writes',async type=>{
  const f=exercise(index=>index===0 ? {rows:[row(10)],next:'one'} :
    index===1?{rows:[row(11)],next:'two'}:{rows:[type==='id'?row(10,11):row(1)],next:type==='cursor'?'one':null});
  expect(await f.done()).toMatchObject({state:'failed',reasonCode:'WR_FETCH_RESPONSE_INVALID',newReportCount:2});
});
it('the 400th page can end a round, but a cursor cannot trigger page 401',async()=>{
  for(const end of [true,false]){
    const f=exercise(i=>({rows:[row(i+1)],next:end&&i===399?null:'c'+i}));
    expect(await f.done()).toMatchObject({state:end?'completed':'stopped',reasonCode:end?null:'WR_FETCH_REQUEST_LIMIT',newReportCount:400});
    expect(f.pages()).toBe(400);
  }
});
it('an ambiguous write preserves the first confirmed count and keeps further registration closed',async()=>{
  let writes=0;
  const f=exercise(()=>({rows:[row(1),row(2)],next:null}),()=>{
    if(++writes===1)return 'alreadyReceived';
    throw new WorkReportReceptionError({stage:'resolveWrite',reasonCode:'WR_FETCH_LOCAL_SAVE_FAILED',errorCode:'WR_FETCH_WRITE_OUTCOME_UNKNOWN'},
      {stage:'persistReport',reasonCode:'WR_FETCH_LOCAL_SAVE_FAILED',errorCode:'WR_FETCH_LOCAL_WRITE_FAILED'});
  });
  expect(await f.done()).toMatchObject({state:'stopping',newReportCount:0,duplicateReportCount:1,
    writeOutcomePending:true,reasonCode:'WR_FETCH_LOCAL_SAVE_FAILED',completionErrorCode:null});
  expect(()=>f.operations.register(scope,randomUUID())).toThrow('WR_FETCH_BUSY');
});
it('a timed out first page closes before any write and a late result stays discarded',async()=>{
  vi.useFakeTimers();
  const released=latch();
  const f=exercise(()=>({rows:[row(1)],next:null}),undefined,()=>released.promise);
  await vi.advanceTimersByTimeAsync(30_001);
  released.resolve();
  expect(await f.done()).toMatchObject({state:'failed',reasonCode:'WR_FETCH_PAGE_TIMEOUT',newReportCount:0});
});

it.each(['opening', 'reading'] as const)('reports an opening timeout only while opening, with the deadline expiring during %s', async phase => {
  vi.useFakeTimers();
  const started = latch();
  const release = latch();
  const close = vi.fn();
  const observeOpenFailure = vi.fn();
  const runner = createWorkReportFetchPageRunner(async () => {
    if (phase === 'opening') {
      started.resolve();
      await release.promise;
    }
    return {
      close,
      async receivePage() {
        started.resolve();
        await release.promise;
        return { status: 'acceptedPage', nextCursor: null };
      },
    };
  });
  const operations = createWorkReportFetchOperations(runner, () => performance.now(), observeOpenFailure);
  const id = randomUUID();
  operations.register(scope, id);
  await started.promise;
  await vi.advanceTimersByTimeAsync(30_000);
  release.resolve();
  await setImmediate();
  expect(operations.read(scope, id)).toMatchObject({
    state: 'failed', reasonCode: 'WR_FETCH_PAGE_TIMEOUT', newReportCount: 0, duplicateReportCount: 0,
  });
  if (phase === 'opening') {
    expect(observeOpenFailure).toHaveBeenCalledExactlyOnceWith('WR_FETCH_PAGE_TIMEOUT', expect.any(String), 30_000);
  } else {
    expect(observeOpenFailure).not.toHaveBeenCalled();
  }
  expect(close).toHaveBeenCalledOnce();
});

it('the 15 minute registration deadline spans successful short pages and stops further writes',async()=>{
  let elapsed=0;
  const f=exercise(i=>({rows:[row(i+1)],next:'c'+i}),undefined,async()=>{ elapsed+=25_000; },()=>elapsed);
  expect(await f.done()).toMatchObject({state:'stopped',reasonCode:'WR_FETCH_TIME_LIMIT',newReportCount:35});
});
it('keeps cancellation as the first reason when a late real local save fails',async()=>{
  let f:ReturnType<typeof exercise>;
  f=exercise(()=>({rows:[row(1)],next:null}),()=>{
    f.cancel();
    throw new WorkReportReceptionError({stage:'persistReport',reasonCode:'WR_FETCH_LOCAL_SAVE_FAILED',errorCode:'WR_FETCH_LOCAL_WRITE_FAILED'});
  });
  expect(await f.done()).toMatchObject({state:'failed',reasonCode:'WR_FETCH_CANCELLED',
    completionErrorCode:'WR_FETCH_LOCAL_SAVE_FAILED',newReportCount:0,writeOutcomePending:false});
});
it('keeps the last permitted write when the report limit falls inside a page',async()=>{
  const f=exercise(index=>{
    const start=index===0?1:20+(index-1)*20;
    const count=index===0?19:index===50?2:20;
    return {rows:Array.from({length:count},(_,i)=>row(start+i)),next:index===50?null:'c'+index};
  });
  expect(await f.done()).toMatchObject({state:'stopped',reasonCode:'WR_FETCH_REPORT_LIMIT',newReportCount:1000});
});
it('counts a confirmed in-flight commit after cancellation and does not start the next report',async()=>{
  let f:ReturnType<typeof exercise>;
  const write=vi.fn<WorkReportOriginals['receive']>(()=>{f.cancel();return 'imported';});
  f=exercise(()=>({rows:[row(1),row(2)],next:null}),write);
  expect(await f.done()).toMatchObject({state:'stopped',reasonCode:'WR_FETCH_CANCELLED',
    completionErrorCode:null,newReportCount:1,writeOutcomePending:false});
  expect(write).toHaveBeenCalledTimes(1);
});
