import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { NextRequest } from "next/server";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StudioReissue } from "../components/admin/StudioReissue";
import { digest, priceWeddingSelection } from "../lib/wedding/finance";

async function main() {
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  assert(process.env.NODE_ENV === "test" && process.env.SMN_TEST_DATA_DIR);
  if (emulator) assert(/^127\.0\.0\.1:\d+$/.test(emulator) && process.env.GOOGLE_CLOUD_PROJECT === "demo-reissue");
  const actor="ops@example.invalid";
  Object.assign(process.env,{STAGING_REVIEW_ONLY:"false",K_REVISION:"failure-fixture",STUDIO_REISSUE_ENABLED:"true",
    STRIPE_SECRET_KEY:"sk_live_fixture",STRIPE_PUBLISHABLE_KEY:"pk_live_fixture",ADMIN_AUTHORIZED_EMAILS:actor,
    WEDDING_CHECKOUT_ENABLED:"true",WEDDING_SCHEDULER_IDENTITY:actor,WEDDING_SCHEDULER_AUDIENCE:"https://local.invalid",
    HANDWRYTTEN_API_KEY:"fixture",HANDWRYTTEN_TEST_MODE:"false"});
  const {firestoreDb:db,isFirestoreMock}=await import("../lib/firebase-admin");
  assert(isFirestoreMock || emulator);
  const {reissueAction}=await import("../lib/wedding/reconciliation");
  const {runWeddingDispatchPass,resumeWeddingDispatch}=await import("../lib/wedding/dispatch");
  const {setIncidentAlertSinkForTesting}=await import("../lib/incident-logger");
  const {sweepWeddingReviews}=await import("../lib/wedding/review");
  const {weddingReceiptSummaryWithRefunds}=await import("../lib/wedding/receipt");
  const {POST:cron}=await import("../app/api/cron/wedding-reconcile/route");
  const {buildSingleStepOrderPayload,submitPreparedHandwryttenOrder}=await import("../lib/handwrytten");
  const {orderFingerprint}=await import("../lib/handwrytten-pacing");
  const {queueSupplierOrder}=await import("../lib/handwrytten-wait");
  const history=db.collection("studioReissueHistory");
  const facts=db.collection("financial_facts");
  const controls=db.collection("operational_controls");
  const slot=db.collection("system_config").doc("handwrytten_submission");
  const alerts:string[]=[];
  await db.collection("system_config").doc("alerts").set({alertEmail:actor});
  await controls.doc("studio_reissue").set({enabled:true,revision:"failure-fixture",version:1});
  setIncidentAlertSinkForTesting({deliver:async ({idempotencyKey})=>{
    assert(idempotencyKey);
    alerts.push(idempotencyKey);
    return {success:true};
  }});
  const address={firstName:"Demo",lastName:"Friend",street1:"1 Main St",city:"Chicago",state:"IL",zip:"60601",country:"US"};
  const card={householdId:"two",revision:1,handwriting:"1",note:"Only this card",recipient:{address},
    returnAddress:address,cover:{id:"demo",url:"/unused.png",orientation:"portrait"}};
  const parent=db.collection("weddingBatches").doc("wb_recovery");
  const project=db.collection("weddingProjects").doc("pr_recovery");
  const delivery=parent.collection("deliveries").doc("two");
  const task=db.collection("weddingFulfillmentReviews").doc(parent.id);
  const header={batchId:parent.id,householdId:"two",ordinal:1,attempts:1,fence:1,stateVersion:3};
  const quote=priceWeddingSelection(project.id,0,[{id:"two",country:"US",region:"IL",postal:"60601",contentHash:digest(card),revision:1}]);
  const old=Date.now()-900000;
  await parent.set({id:parent.id,projectId:project.id,quote,paymentIntentId:"pi_recovery",preparedCount:1,completedCount:1,
    paymentMode:"live",storageEnv:"production",dispatchMode:"auto",dispatchStatus:"checking",capturedCents:900,refundedCents:0,
    refundReservedCents:0,status:"held",settledAt:old,preparedCardId:"shared",preparedCardEnv:"live",preparationState:"ready",
    coverOrientation:"portrait",preparedOrientation:"portrait"});
  await project.set({paidHouseholds:{two:parent.id}});
  await project.collection("households").doc("two").set({paidBatchId:parent.id,paymentStatus:"held"});
  await parent.collection("cards").doc("two").set({line:quote.lines[0],card,refundStatus:null});
  await facts.doc("fact_cap_pi_recovery").set({factType:"capture",operationId:parent.id,provider:"stripe",
    providerObjectId:"pi_recovery",amountCents:900,currency:"usd",livemode:true});
  await delivery.set({...header,contentHash:digest(card),state:"quarantined",status:"quarantined",outcome:"unknown",dispatchStartedAt:old,updatedAt:old});
  const approve=async(reference:string)=>{
    const d=(await delivery.get()).data()!;
    const args={...header,stateVersion:d.stateVersion,fence:d.fence,attempts:d.attempts,reference,key:randomUUID(),
      evidence:"supplier_confirmed_no_order_or_charge"};
    const {reviewedAt,proof}=await reissueAction({...args,action:"preview"},actor);
    const approval={...args,action:"approve",reviewedAt,proof,confirmBillable:true};
    await reissueAction(approval,actor);
    return approval;
  };
  const sweep=async(at=Date.now())=>{assert.equal((await sweepWeddingReviews(at)).failed,0);};
  const worker=(submitOrder:typeof submitPreparedHandwryttenOrder)=>runWeddingDispatchPass({scheduledReissues:true},{submitOrder});
  const count=async(n:number)=>{
    await sweep(); await sweep();
    assert.equal(alerts.length,n);
    assert.equal(new Set(alerts).size,n);
    assert.equal((await task.get()).data()?.alert,"verified");
  };
  for(const expiresAt of [null,old]) {
    const html=renderToStaticMarkup(<StudioReissue target={header} sample={false} pending="demo" expiresAt={expiresAt}/>);
    assert(!html.includes("Waiting for the worker") && !html.includes("1969"));
    assert(html.includes(expiresAt ? "Approval expired" : "Approval time unavailable"));
  }
  await count(1);
  const blocked=await approve("RACE-01");
  let http=0;
  // Win the shared slot *after* the delivery claim and before real transport.
  const lost=await worker(async(params,cardId)=>{
    assert.equal((await history.doc(blocked.key).get()).data()?.status,"consumed");
    await slot.set({owner:"other-checkout",nextAt:Date.now()+180000});
    return submitPreparedHandwryttenOrder(params,cardId,async()=>{http++;throw Error("unexpected network");});
  });
  const rolled=(await delivery.get()).data()!;
  assert.deepEqual([lost.dispatched,http,rolled.state,rolled.attempts,rolled.reissueAttempt,rolled.reissueKey],
    [0,0,"quarantined",1,false,null]);
  assert.equal((await history.doc(blocked.key).get()).data()?.status,"paced_without_submission");
  await assert.rejects(reissueAction(blocked,actor));
  const expiring=await approve("RACE-01");
  await runWeddingDispatchPass({scheduledReissues:true},{now:()=>Date.now()+1900000,fetchImpl:async()=>{http++;throw Error();}});
  assert.equal((await history.doc(expiring.key).get()).data()?.status,"expired");
  assert.equal(http,0);
  await slot.delete();
  await sweep();
  const initial=alerts.length;
  const crashed=await approve("RACE-01");
  const late=await worker(async()=>{
    const live=(await delivery.get()).data()!;
    assert.equal(live.reissueKey,crashed.key);
    await sweep(live.leaseExpiresAt+1);
    const stale=(await delivery.get()).data()!;
    assert.deepEqual([stale.state,stale.diagnostic.reason,stale.dispatchAttemptId,stale.reissueKey,stale.reissueAttempt],
      ["quarantined","lease_expired",null,null,false]);
    assert.equal((await history.doc(crashed.key).get()).data()?.status,"lease_expired");
    await count(initial+1);
    return {success:true,order_id:"late-recovery"};
  });
  assert.equal(late.accepted,0);
  const conflict=(await delivery.get()).data()!;
  assert.equal(conflict.state,"quarantined");
  assert.equal(conflict.lateAcceptedOrderId,"late-recovery");
  assert.equal((await db.collection("studioReissueSupplierIds").doc(digest("late-recovery")).get()).data()?.batchId,parent.id);
  const record=(await history.doc(crashed.key).get()).data()!;
  assert(record.leaseExpiredAt && record.status==="late_acceptance");
  await count(initial+2);
  // Separate fixture after the permanent late-acceptance block.
  await delivery.set({...header,contentHash:digest(card),state:"quarantined",status:"quarantined",outcome:"unknown",dispatchStartedAt:old,updatedAt:old});
  await sweep();
  for (const code of [401,402,403,429]) {
    const before=alerts.length;
    const approved=await approve("AUTH-"+code);
    const outcome=await runWeddingDispatchPass({scheduledReissues:true},{
      alertFounder:async()=>{}, fetchImpl:async()=>Response.json({status:"error"},{status:code})});
    assert.equal(outcome.systemicPause,true);
    assert.equal((await controls.doc("wedding_dispatch").get()).data()?.paused,true);
    assert.equal((await delivery.get()).data()?.state,"quarantined");
    assert.equal((await history.doc(approved.key).get()).data()?.status,"unconfirmed");
    await count(before+1);
    await assert.rejects(reissueAction(approved,actor));
    await assert.rejects(approve("AUTH-"+code));
    const shared = db.collection("system_config").doc("operational_controls");
    assert.equal((await shared.get()).data()?.fulfillment?.paused, true);
    await shared.set({fulfillment:{paused:false,version:2}});
    await resumeWeddingDispatch({actor,reason:"synthetic recovery"});
    await parent.update({dispatchStatus:"checking"});
    await slot.delete();
  }
  const before=alerts.length;
  await approve("DISPUTE-01");
  await worker(async()=>{
    await facts.doc("dispute").set({factType:"dispute",paymentIntentId:"pi_recovery"});
    return {success:true,order_id:"accepted-under-review"};
  });
  assert.equal((await delivery.get()).data()?.state,"accepted");
  assert.equal((await delivery.get()).data()?.refundConflict,true);
  const b=(await parent.get()).data()!;
  assert.equal(b.dispatchStatus,"checking");
  for(const dispatchStatus of ["checking","complete"]) {
    const receipt=await weddingReceiptSummaryWithRefunds(parent.id,{...b,dispatchStatus},null,db);
    assert.equal(receipt?.mailingStatus,"Checking mailing status");
  }
  await parent.update({dispatchStatus:"complete"});
  await count(before+1);
  assert.equal((await parent.get()).data()?.dispatchStatus,"checking");
  if (isFirestoreMock) {
    await facts.doc("dispute").delete();
    await delivery.set({...header,contentHash:digest(card),state:"quarantined",status:"quarantined",outcome:"unknown",dispatchStartedAt:old,updatedAt:old});
    await project.collection("households").doc("two").set({paidBatchId:parent.id,paymentStatus:"held"});
    await parent.update({dispatchStatus:"partial"});
    await approve("CRON-01");
    const params={imageUrl:"/unused.png",fontId:"1",recipient:address,returnAddress:address,handwrittenMessage:"Personal queue"};
    for(let i=0;i<11;i++) {
      const id="waiting-"+i;
      await db.collection("orders").doc(id).set({id,status:"DISPATCHING",amountInCents:0,paymentMethod:"PROMO_CODE",
        recipientAddress:address,returnAddress:address,handwrittenNote:params.handwrittenMessage,frontImageUrl:params.imageUrl,fontStyleId:"1"});
      await queueSupplierOrder(id,"promo",{cardId:id,fingerprint:orderFingerprint(buildSingleStepOrderPayload(params,id,false))});
    }
    const messages:string[]=[],unexpected:string[]=[];
    const verify=OAuth2Client.prototype.verifyIdToken,realFetch=global.fetch;
    OAuth2Client.prototype.verifyIdToken=(async()=>({getPayload:()=>({email_verified:true,email:actor})})) as unknown as typeof verify;
    global.fetch=async(url,init)=>{
      if(String(url).startsWith("https://api.handwrytten.com/v2/orders/details?")) return Response.json({status:"processing"});
      if(String(url)!=="https://api.handwrytten.com/v2/orders/singleStepOrder") {
        unexpected.push(String(url)); throw Error("unexpected provider call");
      }
      messages.push(JSON.parse(String(init?.body)).message);
      return Response.json({order_id:"fixture-priority-"+messages.length});
    };
    try {
      const run=()=>cron(new NextRequest("https://local.invalid/cron",{method:"POST",headers:{authorization:"Bearer synthetic"}}));
      assert.equal((await run()).status,200);
      assert.deepEqual(messages,["Only this card"]);
      assert.equal((await db.collection("handwryttenPending").get()).size,11);
      await slot.delete();
      assert.equal((await run()).status,200);
      assert.deepEqual(messages,["Only this card","Personal queue"]);
      assert.deepEqual(unexpected,[]);
      assert.equal((await facts.get()).size,1);
    } finally {global.fetch=realFetch; OAuth2Client.prototype.verifyIdToken=verify;}
  }
  setIncidentAlertSinkForTesting(null);
  console.log("PASS pacing race, expired evidence, repeated alerts, late response, systemic pause, financial conflict and slot priority");
}
main().catch(error=>{console.error(error); process.exitCode=1;});
