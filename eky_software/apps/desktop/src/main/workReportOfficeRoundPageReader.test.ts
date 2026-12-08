import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import * as https from 'node:https';
import { Readable } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { createWorkReportOfficeReadClient } from './workReportOfficeReadClient.js';
import { createWorkReportOfficeRoundPageReader } from './workReportOfficeRoundPageReader.js';

vi.mock('node:https', async original => ({ ...await original<typeof https>(), request: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); });
function fixture(failures: Map<number,string>) {
  const config = { firebaseProjectId: 'demo-project', cloudCompanyId: 'company' };
  const deviceProver = async () => ['1', '1234567890', 'a'.repeat(43), 'b'.repeat(86)].join('.');
  const signal = new AbortController().signal;
  const lease = { ...config, uid:'office', purpose:'confirmedOffice' as const, idToken:'a.b.c', signal, isCurrent:()=>true };
  const sessions = { getOfficeSession:vi.fn(async()=>lease), renewAfterUnauthorized:vi.fn(async()=>({...lease,idToken:'a.b.d'})),
    rejectSession:vi.fn(async()=>{}) };
  let calls=0, now=0;
  vi.spyOn(performance,'now').mockImplementation(()=>now);
  vi.mocked(https.request).mockImplementation(((_url: string, _options: https.RequestOptions, callback:(r:IncomingMessage)=>void) =>
    Object.assign(new EventEmitter(), {end() {
      const code=failures.get(++calls);
      now += 1251;
      const body=code ? {responseVersion:1,error:{code,message:'private'}} :
        {responseVersion:1,items:[],nextCursor:null,source:{environmentId:config.firebaseProjectId,cloudCompanyId:config.cloudCompanyId}};
      callback(Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{complete:true,statusCode:code?401:200,
        headersDistinct:{'content-type':['application/json'],'cache-control':['no-store']}}) as unknown as IncomingMessage);
    }})) as typeof https.request);
  return {read:createWorkReportOfficeRoundPageReader(lease,sessions,createWorkReportOfficeReadClient({ ...config, deviceProver }),()=>true),signal,
    sessions, calls:()=>calls};
}
it('allows the 400th actual native GET to finish, charges an earlier 401 retry, and blocks GET 401 before dispatch',async()=>{
  const f=fixture(new Map([[1,'unauthorized']]));
  for(let page=0;page<399;page++) await f.read(null,f.signal);
  expect(f.calls()).toBe(400);
  expect(f.sessions.renewAfterUnauthorized).toHaveBeenCalledTimes(1);
  await expect(f.read(null,f.signal)).rejects.toMatchObject({code:'request_limit'});
  expect(f.calls()).toBe(400);
});
it('only one renewal per round, including across different pages',async()=>{
  const f=fixture(new Map([[1,'unauthorized'],[3,'unauthorized']]));
  await f.read(null,f.signal);
  await expect(f.read(null,f.signal)).rejects.toMatchObject({code:'unauthorized'});
  expect(f.sessions.renewAfterUnauthorized).toHaveBeenCalledTimes(1);
  expect(f.calls()).toBe(3);
});
it('never opens a retry after cancellation, terminal auth or an account/epoch change',async()=>{
  const f=fixture(new Map([[1,'user_disabled']]));
  const rejected=vi.fn();
  await expect(f.read(null,f.signal,rejected)).rejects.toMatchObject({code:'user_disabled'});
  expect(rejected).toHaveBeenCalledOnce();
  expect(f.sessions.rejectSession).toHaveBeenCalledOnce();
  expect(f.sessions.renewAfterUnauthorized).not.toHaveBeenCalled();
  await expect(f.read(null,AbortSignal.abort())).rejects.toMatchObject({code:'context_ended'});
  const lease=await f.sessions.getOfficeSession();
  f.sessions.getOfficeSession.mockResolvedValue({...lease,signal:new AbortController().signal});
  await expect(f.read(null,f.signal)).rejects.toMatchObject({code:'context_ended'});
  expect(f.calls()).toBe(1);
});
