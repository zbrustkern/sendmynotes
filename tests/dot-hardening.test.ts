import { test } from "node:test";
import assert from "node:assert/strict";
import { publicBudget } from "../lib/stats/dot-throttle";
import { clientVerifier, consentQuery, authorize } from "../lib/stats/dot-consent";
import { createDotOAuth, clientId, redirectUri, scope } from "../lib/stats/dot-oauth";
import { deployments, dotRuntime, matchesIssuer } from "../lib/stats/dot-runtime";
import { mcpHandler, protectedResource } from "../lib/stats/dot-mcp";
import { limitPath } from "../lib/stats/business-health-limiter";
import { safeReport } from "../lib/stats/business-health-schema";
import { fixtureReport } from "./business-health-fixture";
import { NextRequest } from "next/server";

const production = { NODE_ENV:"production", K_SERVICE:"sendmynotes", FIREBASE_PROJECT_ID:"sendmynotes-2a417",
  DOT_REPORT_ENVIRONMENT:"production", DOT_REPORT_ENABLED:"true", DOT_MCP_ENABLED:"true" };
const staging = { ...production, DOT_REPORT_ENVIRONMENT:"staging", K_SERVICE:"sendmynotes-staging", FIREBASE_PROJECT_ID:"sendmynotes-staging" };
const {issuer} = deployments.production;
const resource = issuer + "/mcp";

test("production requires explicit, consistent runtime binding and cannot consume staging responses",async()=>{
  assert.equal(dotRuntime(production),deployments.production);
  assert.equal(dotRuntime(staging),deployments.staging);
  for (const change of [{K_SERVICE:"sendmynotes-staging"},{FIREBASE_PROJECT_ID:staging.FIREBASE_PROJECT_ID},
    {GCLOUD_PROJECT:"other"},{DOT_REPORT_ENVIRONMENT:undefined},{DOT_REPORT_ENVIRONMENT:"staging"},
    {FIREBASE_CONFIG:"{}"},{FIRESTORE_EMULATOR_HOST:"localhost"},{NODE_ENV:"test"}]) {
    assert.equal(dotRuntime({...production,...change}),null);
  }
  assert.equal(matchesIssuer(new Request(deployments.staging.issuer),issuer),false);
  assert.equal(matchesIssuer(new Request(issuer),issuer),true);
  assert.equal((await protectedResource(production).json()).resource,resource);
  assert.equal(protectedResource({...production,DOT_REPORT_ENABLED:"false"}).status,503);
  assert.notEqual(limitPath("production"),limitPath("staging"));
  const report=fixtureReport();
  assert(!safeReport(report,report.current.since,report.current.until,"production"));
  assert(safeReport({...report,environment:"production"},report.current.since,report.current.until,"production"));
  const params=new URLSearchParams({client_id:clientId,resource,scope,redirect_uri:redirectUri,state:"test",
    response_type:"code",code_challenge_method:"S256",code_challenge:"A".repeat(43)});
  assert(consentQuery(params,resource));
  assert(!consentQuery(params,deployments.staging.issuer+"/mcp"));
  const oauth=createDotOAuth(async()=>{throw Error("unexpected store")},production);
  const request=new Request(issuer+"/api/dot/oauth/token",{method:"POST",body:new URLSearchParams({
    client_id:clientId,grant_type:"refresh_token",refresh_token:"A".repeat(43),resource:deployments.staging.issuer+"/mcp"})});
  assert.equal((await oauth.token(request)).status,400);
});

test("public budgets are bounded per surface and refill over time",()=>{
  let now=0;
  const admit=publicBudget(()=>now);
  for(let i=0;i<30;i++) assert(admit("authorize"));
  assert(!admit("authorize"));
  assert(admit("revoke"));
  now=1999;
  assert(!admit("authorize"));
  now=2000;
  assert(admit("authorize"));
  assert(!admit("authorize"));
});

test("metadata checks coalesce, expire and never extend trust through an outage",async()=>{
  let now=0,calls=0;
  const verify=clientVerifier(async()=>{calls++; if(calls===2) throw Error("offline");return true},()=>now);
  assert((await Promise.all(Array.from({length:30},verify))).every(Boolean));
  assert.equal(calls,1);
  now=59999;assert(await verify());assert.equal(calls,1);
  now=60000;assert(!await verify());assert.equal(calls,2);
  now=64999;assert(!await verify());assert.equal(calls,2);
  now=65000;assert(await verify());assert.equal(calls,3);
});

test("OAuth and MCP floods stop before new metadata or datastore work",async()=>{
  const original={...process.env};
  Object.assign(process.env,staging);
  let verified=0,loads=0;
  try {
    const mcp=mcpHandler({verifyAccess:async()=>{verified++;return false},readReport:async()=>{throw Error()}},staging);
    const oauth=createDotOAuth(async()=>{loads++;throw Error()},staging);
    const host=deployments.staging.issuer;
    const denied=async (make:()=>Promise<Response>,limit:number)=>{
      for(let i=0;i<limit+5;i++){
        const r=await make();
        if(r.status===429){
          assert.match(r.headers.get("cache-control")!,/no-store/);
          assert(r.headers.has("retry-after"));
          return;
        }
      }
      assert.fail("expected throttling");
    };
    await denied(()=>authorize(new NextRequest(host+"/api/dot/oauth/authorize")),30);
    await denied(()=>mcp(new Request(host+"/mcp")),60);
    await denied(()=>mcp(new Request(host+"/mcp",{headers:{Authorization:"Bearer "+"A".repeat(43)}})),240);
    assert(verified<=241);
    for (const action of ["token","revoke"] as const) {
      const body: Record<string,string>=action==="token"?{grant_type:"refresh_token",refresh_token:"A".repeat(43),resource:host+"/mcp"}:{token:"A".repeat(43)};
      await denied(()=>oauth[action](new Request(host+"/api/dot/oauth/"+action,{method:"POST",
        body:new URLSearchParams({client_id:clientId,...body})})),action==="token"?90:30);
    }
    assert(loads>0 && loads<=121);
  } finally { process.env=original; }
});
