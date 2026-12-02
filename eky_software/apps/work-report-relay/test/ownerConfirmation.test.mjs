import test from "node:test";
import assert from "node:assert/strict";
import {pairIntentContextDigest, pairIntentDigest, matchesCurrentIntent, pairIntentVersion} from "../src/pairIntent.mjs";
function selection(grantFetch = true) {
  return {attemptId:"attempt-1",environmentId:"synthetic-pilot",projectId:"demo-eky",cloudCompanyId:"company-a",cloudCompanyName:"Cloud A",
    workspaceId:"workspace-a",lineage:"lineage-a",localCompanyId:"local-a", localCompanyName:"Local A",
    runtimeGeneration:"runtime-1",bindingGeneration:"binding-1",officeActor:"actor-a",grantFetch};
}
import { verifyOwnerConfirmation } from "../src/ownerConfirmation.mjs";
import { verifiedUid } from "../src/infrastructure/firebase/probeIdentity.mjs";

// Synthetic substitute for a trusted attempt store. A deployment needs atomic consumption across instances.
function fixture(overrides = {}) {
  const settings = {ownerUid:"owner-1", environmentId:"synthetic-pilot", projectId:"demo-eky", cloudCompanyId:"company-a"};
  const claims = {uid:"owner-1", sub:"owner-1", aud:"demo-eky", iss:"https://securetoken.google.com/demo-eky",
    firebase:{sign_in_provider:"google.com"}, auth_time:101, iat:102, ...overrides};
  const auth = {async verifyIdToken(token, checkRevoked) {
    assert.equal(token,"synthetic.token.value"); assert.equal(checkRevoked,true); return claims;
  }};
  let active = true;
  const attempt = {startSecond:100,environmentId:"synthetic-pilot",projectId:"demo-eky",cloudCompanyId:"company-a",
    intentVersion:pairIntentVersion,intentContextDigest:pairIntentContextDigest(selection()),
    intentDigest:pairIntentDigest(selection()), isCurrent:()=>active,
    async consume(expected) {
      await Promise.resolve();
      if (!active || !expected || expected.intentDigest !== attempt.intentDigest ||
          expected.projectId !== attempt.projectId || expected.cloudCompanyId !== attempt.cloudCompanyId ||
          expected.environmentId !== attempt.environmentId || expected.intentVersion !== attempt.intentVersion ||
          expected.intentContextDigest !== attempt.intentContextDigest ||
          expected.startSecond !== attempt.startSecond || expected.ownerUid !== settings.ownerUid) return false;
      active=false;
      return true;
    }};
  return {auth, settings, attempt, authorization:"Bearer synthetic.token.value",now:()=>102000};
}
for(const [name,changes] of [
  ["office account with same email and readCompany",{uid:"office-1",sub:"office-1",email:"owner@example.invalid",readCompany:true}],
  ["worker",{uid:"worker-1",sub:"worker-1"}],
  ["different issuer",{iss:"https://securetoken.google.com/demo-other"}],
  ["different project",{aud:"demo-other"}],
  ["different sign-in provider",{firebase:{sign_in_provider:"password"}}],
  ["refreshed token from old login",{auth_time:90,iat:102}],
  ["same-second login",{auth_time:100}],
  ["future login",{auth_time:103}],
  ["missing login time",{auth_time:undefined}]]){
  test(name,async()=>{const input=fixture(changes);await assert.rejects(verifyOwnerConfirmation(input),{code:"forbidden"});assert(input.attempt.isCurrent());});
}
test("fresh owner accepted once, with exact v2 intent",async()=>{
  const input=fixture();
  assert.deepEqual(await verifyOwnerConfirmation(input),{
    intentDigest:input.attempt.intentDigest,intentVersion:pairIntentVersion,action:"confirmWorkspacePair"
  });
  await assert.rejects(verifyOwnerConfirmation(input),{code:"forbidden"});
});
test("two simultaneous confirmations yield one receipt",async()=>{
  const input=fixture();const results=await Promise.allSettled([verifyOwnerConfirmation(input),verifyOwnerConfirmation(input)]);
  assert.deepEqual(results.map(r=>r.status).sort(),["fulfilled","rejected"]);
});
test("attempt expiration, wrong cloud company and missing owner setting",async()=>{
  for(const mutate of [x=>x.now=()=>400000,x=>x.attempt.cloudCompanyId="company-b",x=>x.attempt.projectId="demo-other"]){
    const x=fixture();mutate(x);await assert.rejects(verifyOwnerConfirmation(x),{code:"forbidden"});assert(x.attempt.isCurrent());
  }
  const x=fixture();x.settings.ownerUid="";await assert.rejects(verifyOwnerConfirmation(x),{code:"service_unavailable"});
});
test("selection changes during SDK verification",async()=>{
  const x=fixture();const verify=x.auth.verifyIdToken;
  x.auth.verifyIdToken=async(...args)=>{x.attempt.intentDigest="b".repeat(64);return verify(...args);};
  await assert.rejects(verifyOwnerConfirmation(x),{code:"forbidden"});
});
for(const [sdkCode,expected] of [["auth/id-token-revoked","session_revoked"],["auth/user-disabled","user_disabled"],["auth/user-not-found","user_unavailable"]]){
  test(sdkCode,async()=>{const x=fixture();x.auth.verifyIdToken=async()=>{throw Object.assign(Error(),{code:sdkCode});};
    await assert.rejects(verifyOwnerConfirmation(x),{code:expected});assert(x.attempt.isCurrent());});
}
test("ordinary report identity retains its existing contract",async()=>{
  const x=fixture({uid:"worker-1",sub:"worker-1",auth_time:1});assert.equal(await verifiedUid(x.auth,x.authorization),"worker-1");
});

test("an asynchronous store refusal cannot confirm", async () => {
  const input=fixture();
  input.attempt.consume=async()=>false;
  await assert.rejects(verifyOwnerConfirmation(input), {code:"forbidden"});
});
test("expiry during atomic consumption cannot produce a usable result", async () => {
  const input=fixture();
  let clock=102000;
  input.now=()=>clock;
  input.attempt.consume=async()=>{clock=400000;return true;};
  await assert.rejects(verifyOwnerConfirmation(input), {code:"forbidden"});
});
test("main rejects any changed selection including a new visit to the same workspace", async () => {
  const input=fixture(), current=selection();
  const result=await verifyOwnerConfirmation(input);
  assert(matchesCurrentIntent(result,current));
  for(const key of Object.keys(current)) {
    const changed={...current,[key]: key==="grantFetch" ? false : current[key]+"-new"};
    assert.equal(matchesCurrentIntent(result,changed),false,key);
  }
});
test("pair can be confirmed with fetch disabled, and cannot authorize enabling it", async () => {
  const input=fixture(), current=selection(false);
  input.attempt.intentContextDigest=pairIntentContextDigest(current);
  input.attempt.intentDigest=pairIntentDigest(current);
  const result=await verifyOwnerConfirmation(input);
  assert(matchesCurrentIntent(result,current));
  assert.equal(matchesCurrentIntent(result,selection(true)),false);
});

test("rejects a different environment with the same Firebase project and cloud company", async () => {
  const wrongEnvironment = { ...selection(), environmentId: "synthetic-other" };
  assert.equal(pairIntentContextDigest(wrongEnvironment), pairIntentContextDigest(selection()));
  assert.notEqual(pairIntentDigest(wrongEnvironment), pairIntentDigest(selection()));

  const wrongAttempt = fixture();
  wrongAttempt.attempt.environmentId = wrongEnvironment.environmentId;
  wrongAttempt.attempt.intentDigest = pairIntentDigest(wrongEnvironment);
  await assert.rejects(verifyOwnerConfirmation(wrongAttempt), { code: "forbidden" });
  assert(wrongAttempt.attempt.isCurrent());

  const wrongDigest = fixture();
  // Even a matching environment column cannot authorize a digest for another environment.
  wrongDigest.attempt.intentDigest = pairIntentDigest(wrongEnvironment);
  await assert.rejects(verifyOwnerConfirmation(wrongDigest), { code: "forbidden" });
  assert(wrongDigest.attempt.isCurrent());
});

test("rejects v1 and checks the environment again across atomic consumption", async () => {
  const obsolete = fixture();
  obsolete.attempt.intentVersion = 1;
  await assert.rejects(verifyOwnerConfirmation(obsolete), { code: "forbidden" });
  assert(obsolete.attempt.isCurrent());

  const input = fixture();
  const consume = input.attempt.consume;
  input.attempt.consume = async expected => {
    assert.equal(expected.environmentId, input.settings.environmentId);
    assert.equal(expected.projectId, input.settings.projectId);
    assert.equal(expected.cloudCompanyId, input.settings.cloudCompanyId);
    assert.equal(expected.intentVersion, 2);
    const consumed = await consume(expected);
    input.attempt.environmentId = "synthetic-other";
    return consumed;
  };
  await assert.rejects(verifyOwnerConfirmation(input), { code: "forbidden" });
});
