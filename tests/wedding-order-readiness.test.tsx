import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FulfillmentProgress } from "../components/admin/FulfillmentProgress";
import { PricingHoldNotice } from "../components/admin/PricingHoldNotice";
import { estimatedContribution, fulfillmentHealth } from "../lib/wedding/fulfillment-health";
import { quoteWeddingBatch } from "../lib/wedding-pricing";
import { createPricingHold } from "../lib/large-order";

async function main() {
  assert(process.env.NODE_ENV === "test" && process.env.SMN_TEST_DATA_DIR);
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  if (emulator) assert(/^127\.0\.0\.1:\d+$/.test(emulator) && process.env.GOOGLE_CLOUD_PROJECT === "demo-readiness");
  Object.assign(process.env,{STAGING_REVIEW_ONLY:"false", HANDWRYTTEN_TEST_MODE:"false"});
  const {firestoreDb:db,isFirestoreMock}=await import("../lib/firebase-admin");
  assert(isFirestoreMock || emulator);
  const {setIncidentAlertSinkForTesting} = await import("../lib/incident-logger");
  const {sweepPersonalClaims,personalClaim,finishPersonalClaim} = await import("../lib/personal-dispatch");
  const {discoverDispatchBatches} = await import("../lib/wedding/dispatch");
  const {servicePricingHold} = await import("../lib/large-order-worker");
  const {postSupplierOrder} = await import("../lib/handwrytten-pacing");
  const at = Date.now();
  const emails:string[]=[];
  setIncidentAlertSinkForTesting({deliver: async ({incident}) => {
    emails.push(incident.id); return {success:true};
  }});
  await db.collection("system_config").doc("alerts").set({alertEmail:"operator@example.invalid"});
  const orders = db.collection("orders");
  for(const id of ["paid","promo","comp","queued"]) {
    const ref=orders.doc(id);
    const frozen={...personalClaim(), dispatchStartedAt:at - 300001};
    await ref.set({id,status:"DISPATCHING",createdAt:at-600000,...frozen,
      ...(id==="comp"?{origin:"ADMIN_COMP"}:id==="promo"?{paymentMethod:"PROMO_CODE"}:
        id==="queued"?{fulfillmentStatus:"SUPPLIER_SENDING"}:{})});
    await Promise.all([sweepPersonalClaims(at),sweepPersonalClaims(at)]);
    await sweepPersonalClaims(at);
    assert.equal((await ref.get()).data()?.status,"DISPATCH_UNCERTAIN");
    assert(!(await db.collection("handwryttenPending").doc(id).get()).exists);
    if(id==="paid") {
      await finishPersonalClaim(id,frozen.personalAttemptId,{status:"PROCESSING_HANDWRYTTEN", handwryttenOrderId:"late-matched"});
      assert.equal((await ref.get()).data()?.handwryttenOrderId,"late-matched");
    }
    if(id==="queued") {
      await ref.update({...personalClaim(),status:"DISPATCHING"});
      await assert.rejects(finishPersonalClaim(id,frozen.personalAttemptId,{status:"PROCESSING_HANDWRYTTEN",handwryttenOrderId:"late-other"}));
      assert.equal((await ref.get()).data()?.status,"DISPATCHING");
      assert.equal((await db.collection("personalLateResults").doc(frozen.personalAttemptId).get()).data()?.supplierOrderId,"late-other");
    }
  }
  assert.equal(emails.length,5);
  assert.equal(new Set(emails).size,5);
  const batches=db.collection("weddingBatches");
  for(let i=0;i<40;i++) await batches.doc("q"+String(i).padStart(2,"0")).set({
    dispatchStatus:"queued",dispatchEligibleAt:[16,39].includes(i)?at:at+99999});
  assert((await discoverDispatchBatches(db,at)).has("q16"));
  assert((await discoverDispatchBatches(db,at)).has("q39"));
  const hold = createPricingHold(11,at)!;
  assert(!createPricingHold(10,at));
  const batch=batches.doc("hold");
  await batch.set({paymentMode:"live",paymentIntentId:"pi_disputed",quote:{count:11},pricingHold:hold});
  await servicePricingHold("studio",batch.id,{now:()=>at,send:async()=>{throw Error("outage")}});
  await servicePricingHold("studio",batch.id,{now:()=>hold.until});
  assert.equal((await batch.get()).data()?.pricingHold.until,hold.until);
  await batch.update({dispatchStatus:"pricing_hold"});
  await db.collection("financial_facts").doc("dispute").set({factType:"dispute",paymentIntentId:"pi_disputed"});
  await servicePricingHold("studio",batch.id,{now:()=>hold.until+300001});
  assert.equal((await batch.get()).data()?.dispatchStatus,"held");
  const finalHold=(await batch.get()).data()?.pricingHold;
  const health=fulfillmentHealth({pricingHold:finalHold,quote:{count:1,lines:[{country:"US"}]},capturedCents:400},
    [{state:"accepted",statusReadError:"failed"}],at);
  const markup=renderToStaticMarkup(<><PricingHoldNotice hold={finalHold}/><FulfillmentProgress health={health}/></>);
  assert.match(markup,/Alert failed/);
  assert.match(markup,/blocks reissue/);
  assert.match(markup,/below estimated/);
  assert.match(markup,/1 lookup issues/);
  assert(fulfillmentHealth({quote:{count:1,lines:[{country:"CA"}]}},[],at).costUnknown);
  for(const n of [1,10,11,25,100,250]){
    const regular=quoteWeddingBatch(n).subtotalCents;
    const saved=quoteWeddingBatch(n,0,650).subtotalCents;
    console.log("modeled cents", n, [regular,saved,Math.round(regular*0.8)].map(p=>estimatedContribution(n,p)));
  }
  assert.equal(estimatedContribution(250,176000),48866);
  assert.equal(estimatedContribution(1,900),356);
  // Race two polling workers against a legacy acceptance with no queue marker.
  const parent=batches.doc("legacy_status");
  await parent.set({dispatchStatus:"complete",projectId:"legacy_project"});
  const delivery=parent.collection("deliveries").doc("h1");
  await delivery.set({state:"accepted",householdId:"h1",supplierOrderId:"legacy_order",stateVersion:1});
  const household=db.collection("weddingProjects").doc("legacy_project").collection("households").doc("h1");
  await household.set({paidBatchId:parent.id,handwryttenOrderId:"legacy_order",dispatchStatus:"accepted"});
  const {syncWeddingDeliveryStatuses}=await import("../lib/wedding/dispatch");
  let reads=0;
  const poll=()=>syncWeddingDeliveryStatuses({batchId:parent.id},{
    fetchStatus:async id=>{assert.equal(id,"legacy_order"); reads++;return {success:true,status:"mailed"};}
  });
  await Promise.all([poll(),poll()]);
  assert.equal(reads,1);
  assert.equal((await delivery.get()).data()?.stateVersion,2);
  assert.equal((await household.get()).data()?.dispatchStatus,"mailed");
  assert((await db.collection("studioStatusQueue").get()).empty);
  let posts=0;
  const call=()=>postSupplierOrder({}, "fixture",async()=>{ posts++;return Response.json({status:"ok"}); });
  await Promise.all([call(),call()]);
  assert.equal(posts,1);
  if(isFirestoreMock) {
    const original=Date.now;
    try {
      for(const tick of [300000,60000,0]){
        await db.collection("system_config").doc("handwrytten_submission").delete();
        let clock=at, last=0, wakeups=0;
        Date.now=()=>clock;
        const finish:Record<string,number>={};
        const waiting:string[]=Array.from({length:500},(_,i)=>i%2?"studioB":"studioA");
        waiting.splice(1,0,"personal");
        waiting.splice(6,0,"multi");
        while(waiting.length){
          wakeups++;
          const send=()=>postSupplierOrder({}, "fake",async()=>{
            assert(clock-last>=180000);
            const owner=waiting.shift()!;
            clock+=2000;
            last=clock;
            finish[owner]=(last-at)/1000;
            return Response.json({status:"ok"});
          });
          await Promise.all([send(),send()]);
          clock=tick ? at+(Math.floor((clock-at)/tick)+1)*tick : last+180000;
          if(wakeups===10) clock+=tick || 60000;
          assert(wakeups<2500);
        }
        assert.equal(Object.keys(finish).length,4);
        console.log("clock simulation", {tick,wakeups,claimChecks:2*wakeups,finish});
      }
    } finally { Date.now=original; }
  }
  console.log("PASS personal recovery, contention, dispatch rotation, hold, dispute and Admin");
}
main().catch(e=>{console.error(e);process.exitCode=1});
