import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { firestoreDb as db, isFirestoreMock } from "../lib/firebase-admin";
import { logIncident, setIncidentAlertSinkForTesting } from "../lib/incident-logger";
import { createWeddingProject, inviteWeddingMember, redeemWeddingInvite } from "../lib/wedding/project";
import { studioCookieName } from "../lib/wedding/server";
import type { StudioProfileId } from "../lib/wedding/profiles";
import { POST } from "../app/api/wedding/diagnostic/route";
import { recordObservation } from "../lib/wedding/diagnostic-server";
import { requestFailed } from "../components/wedding/diagnostic";
import { WeddingRequestError } from "../components/wedding/client";
import { requestCardProof } from "../components/wedding/proof-request";

async function run() {
  assert.ok(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV==="test");
  const collection = db.collection("system_incidents");
  const rows = async () => (await collection.get()).docs.map(d=>d.data());
  let sent = 0;
  setIncidentAlertSinkForTesting({ deliver:async()=>{ sent++;return {success:true}; } });
  await db.collection("system_config").doc("alerts").set({alertEmail:"test@example.invalid"});
  const owner = {...await createWeddingProject(randomUUID(),false,{profile:"corporate",occasion:"christmas-thank-you"}),
    role:"owner" as const,verified:false,pilot:false};
  const origin = "https://cards.example";
  const base = {issue:"proof_image",outcome:"blocked",operationId:randomUUID()};
  function post(body:object, extra:Record<string,string>={}, identity=owner, profile:StudioProfileId="corporate"){
    return POST(new Request(origin+"/api/wedding/diagnostic",{
      method:"POST",body:JSON.stringify(body),headers:{origin,host:"cards.example","content-type":"application/json",
        cookie:studioCookieName(profile)+"="+identity.token,"x-smn-project":identity.projectId,"x-smn-studio":profile,
        "user-agent":"Instagram raw-agent-secret","referer":origin+"/?secret=discard",...extra}}));
  }
  for (const bad of [{issue:"create"},{severity:"error"},{issue:"constructor"},{issue:"__proto__"},
      {details:"Name"},{operationId:"not-allowed"},{outcome:"error"}]) {
    assert.equal((await post({...base,...bad})).status,400);
  }
  assert.equal((await post({...base,note:"x".repeat(1030)})).status,413);
  assert.equal((await post(base,{cookie:""})).status,401);
  assert.equal((await post(base,{origin:"https://elsewhere.example"})).status,403);
  assert.equal((await post(base,{"x-smn-project":"other"})).status,409);
  const link = await inviteWeddingMember(owner,{kind:"partner"});
  const partner = await redeemWeddingInvite(link.link.split("=")[1]);
  assert.equal((await post({...base,issue:"checkout_open"},{cookie:studioCookieName("corporate")+"="+partner.token})).status,403);
  await post(base,{"sec-gpc":"1"});
  process.env.STUDIO_DIAGNOSTICS_DISABLED="true";
  await post(base);
  delete process.env.STUDIO_DIAGNOSTICS_DISABLED;
  const project=db.collection("weddingProjects").doc(owner.projectId);
  await project.update({attribution:{optOut:true}});
  await post(base);
  await project.update({attribution:null});
  assert.equal((await rows()).length,0);
  // First observation arrives through a proxy that replaces the original UA.
  assert.equal((await post(base,{"user-agent":"proxy","x-smn-browser":"Instagram"})).status,204);
  for(let i=0;i<9;i++) assert.equal((await post(base)).status,204);
  assert.equal((await rows())[0].occurrenceCount,1);
  await post({...base,operationId:randomUUID()});
  await post({...base,outcome:"recovered"});
  const [first] = await rows();
  assert.equal(first.occurrenceCount,2);
  assert.equal(first.severity,"warning");
  assert.equal(first.metadata.studio,"Christmas thank-yous");
  assert.equal(first.metadata.browser,"Instagram");
  assert.equal(first.metadata.environment,"staging");
  const json=JSON.stringify(first);
  for(const raw of [owner.token,owner.projectId,owner.actorId,"raw-agent-secret","discard","@"])
    assert.equal(json.includes(raw),false);
  await collection.doc(first.id).update({resolved:true});
  await post({...base,operationId:randomUUID()});
  assert.equal((await rows()).length,2);
  for (const profile of ["wedding","kids","corporate"] as const) {
    const identity={...owner,...await createWeddingProject(randomUUID(),false,{profile})};
    assert.equal((await post({...base,issue:"recipient",operationId:randomUUID()},{"user-agent":"proxy","x-smn-browser":"untrusted value"},identity,profile)).status,204);
  }
  assert.ok((await rows()).filter(r=>r.metadata.issue==="recipient").every(r=>r.metadata.browser==="Unknown"));
  assert.deepEqual(new Set((await rows()).map(r=>r.metadata.studio)),new Set(["Christmas thank-yous","Group","Kids’ birthday","Wedding"]));
  await recordObservation({studio:"Wedding",browser:"Unknown",environment:"staging",build:"unknown"},
    {issue:"create",outcome:"blocked",operationId:randomUUID()});
  assert.equal((await rows()).filter(r=>r.metadata.issue==="create").length,1);
  assert.equal(sent,0);
  for(let i=0;i<2;i++)await logIncident({type:"WEBHOOK",severity:"error",summary:"Signed webhook failure fixture"});
  assert.equal(sent,1);
  setIncidentAlertSinkForTesting(null);
  for (const e of [new Error("validation"),new WeddingRequestError("",409),new WeddingRequestError("",429)])
    assert.equal(requestFailed(e),false);
  for (const e of [new TypeError("fetch failed"),new WeddingRequestError("",408),new WeddingRequestError("",503)])
    assert.equal(requestFailed(e),true);
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(requestCardProof({},controller.signal),{name:"AbortError"});
  process.env.PROMOTION_NETWORK_SOURCE="firebase-app-hosting";
  process.env.PROMOTION_NETWORK_HASH_SECRET="local-only-test-key-for-sprint-0048";
  const network={"x-fah-client-ip":"192.0.2.1"};
  for(let i=0;i<12;i++)assert.equal((await post(base,network)).status,204);
  assert.equal((await post(base,network)).status,429);
  assert.ok((await db.collection("weddingNetworkLimits").get()).docs.every(row=>row.data().bucket==="wedding_diagnostic"));
  console.log("PASS studio diagnostics, groups, privacy, authorization, isolated quota and delivery");
}
run().catch(error=>{console.error(error);process.exitCode=1});
