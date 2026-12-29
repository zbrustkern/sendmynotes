import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { ReviewCards } from "../components/admin/StudioReviewQueue";
import { digest, priceWeddingSelection } from "../lib/wedding/finance";

async function main() {
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  assert(process.env.NODE_ENV === "test" && process.env.SMN_TEST_DATA_DIR);
  if (emulator) assert(/^127\.0\.0\.1:\d+$/.test(emulator) && process.env.GOOGLE_CLOUD_PROJECT === "demo-reissue");
  const actor = "operator@example.invalid";
  Object.assign(process.env,{ADMIN_AUTHORIZED_EMAILS:actor, K_REVISION:"fixture", STAGING_REVIEW_ONLY:"false",
    HANDWRYTTEN_API_KEY:"synthetic", STRIPE_SECRET_KEY:"sk_live_fixture", STRIPE_PUBLISHABLE_KEY:"pk_live_fixture",
    HANDWRYTTEN_TEST_MODE:"false",WEDDING_CHECKOUT_ENABLED:"true", PROMOTION_WEDDING_CHECKOUT_READY:"true"});
  const {firestoreDb:db,isFirestoreMock} = await import("../lib/firebase-admin");
  assert(isFirestoreMock || emulator);
  const {ADMIN_COOKIE_NAME,generateAdminSessionToken} = await import("../lib/admin-auth");
  const {POST} = await import("../app/api/admin/wedding/reissue/route");
  const {sweepWeddingReviews,weddingReviewDetail} = await import("../lib/wedding/review");
  const {runWeddingDispatchPass} = await import("../lib/wedding/dispatch");
  const {reserveWeddingRefund} = await import("../lib/wedding/refunds");
  const site = "https://local.invalid";
  const cookie = ADMIN_COOKIE_NAME+"="+generateAdminSessionToken(actor);
  const send = (body:object, origin=site, auth=cookie) => POST(new NextRequest(site+"/api/admin/wedding/reissue",
    {method:"POST",headers:{host:"local.invalid",origin,cookie:auth,"content-type":"application/json"},body:JSON.stringify(body)}));
  async function post(body:object, expected=200) {
    const result = await send(body);
    const data = await result.json();
    assert.equal(result.status,expected,JSON.stringify(data));
    assert.match(result.headers.get("cache-control")!,/no-store/);
    return data;
  }
  const gate = db.collection("operational_controls").doc("studio_reissue");
  const enable = (version:number) => gate.set({revision:"fixture",enabled:true,version});
  await enable(1);
  const project = db.collection("weddingProjects").doc("project");
  const batch = db.collection("weddingBatches").doc("wb_fixture");
  const facts = db.collection("financial_facts");
  const pending = db.collection("studioReissueQueue");
  const history = db.collection("studioReissueHistory");
  const delivery = (id:string) => batch.collection("deliveries").doc(id);
  const address = {firstName:"Example",lastName:"Name",street1:"1 Main St",city:"Chicago",state:"IL",zip:"60601",country:"US"};
  const ids = ["one","two","three"];
  const cards = ids.map(householdId=>({householdId,revision:1,handwriting:"1",note:"Thank you, "+householdId+"!",
    recipient:{address},returnAddress:address,cover:{id:"cover",url:"/unused.png",orientation:"portrait"}}));
  const quote = priceWeddingSelection(project.id,0,cards.map(card=>({id:card.householdId,revision:1,
    contentHash:digest(card),country:"US",region:"IL",postal:"60601"})));
  const now=Date.now();
  await project.set({paidHouseholds:Object.fromEntries(ids.map(id=>[id,batch.id]))});
  await batch.set({id:batch.id,projectId:project.id,quote,preparedCount:3,completedCount:3,status:"held",settledAt:now-600000,
    paymentMode:"live",storageEnv:"production",paymentIntentId:"pi_fixture",dispatchMode:"auto",dispatchStatus:"checking",
    capturedCents:2700,refundedCents:0,refundReservedCents:0,preparedCardEnv:"live",preparedCardId:"shared",
    coverOrientation:"portrait",preparedOrientation:"portrait",preparationState:"ready"});
  const capture = facts.doc("fact_cap_pi_fixture");
  await capture.set({provider:"stripe",providerObjectId:"pi_fixture",currency:"usd",livemode:true,amountCents:2700,
    factType:"capture",operationId:batch.id});
  for (const [index,id] of ids.entries()) {
    await project.collection("households").doc(id).set({paidBatchId:batch.id,paymentStatus:"held"});
    await batch.collection("cards").doc(id).set({card:cards[index],line:quote.lines[index],refundStatus:null});
    const state = index===0 ? "accepted" : "quarantined";
    await delivery(id).set({state,status:state,householdId:id,contentHash:digest(cards[index]),ordinal:index+1,
      stateVersion:3,attempts:1,fence:1,updatedAt:now-500000,dispatchStartedAt:now-600000,
      ...(index===0 ? {supplierOrderId:"original",outcome:"accepted"} : {outcome:"unknown"})});
  }
  const original = (await delivery("one").get()).data();
  const untouched = (await delivery("three").get()).data();
  const input = (id="two")=>({action:"preview",key:randomUUID(),batchId:batch.id,householdId:id,ordinal:ids.indexOf(id)+1,
    stateVersion:3,fence:1,attempts:1,reference:"CASE-1234",evidence:"supplier_confirmed_no_order_or_charge"});
  const approve = async (body=input())=>{
    const {reviewedAt,proof} = await post(body);
    return {...body,action:"approve",reviewedAt,proof,confirmBillable:true};
  };
  assert.equal((await send(input(),site,"")).status,403);
  assert.equal((await send(input(),"https://other.invalid")).status,403);
  await post(input(),423);
  process.env.STUDIO_REISSUE_ENABLED="true";
  process.env.STAGING_REVIEW_ONLY="true";
  await post(input(),423);
  const lockCheck = await post({},423);
  assert.equal(lockCheck.error,"Reissue is disabled.");
  assert((await pending.get()).empty && (await history.get()).empty);
  const detail = await weddingReviewDetail(batch.id);
  assert(!JSON.stringify(detail).includes("householdId"));
  const sample = renderToStaticMarkup(<ReviewCards detail={detail} sample/>);
  assert(!sample.includes("Practice reissuing card 1"));
  assert(sample.includes("Practice reissuing card 2") && sample.includes("Practice reissuing card 3"));
  process.env.STAGING_REVIEW_ONLY="false";
  for (const invalid of [input("one"),{...input(),evidence:"missing"},{...input(),fence:2},{...input(),stateVersion:4},
    {...input(),actor:"spoof"},{...input(),reference:"someone@example.invalid"},{...input(),householdIds:ids}]) await post(invalid,409);
  const proposal = await approve();
  for (const invalid of [{...proposal,confirmBillable:false},{...proposal,reference:"ALTERED"},{...proposal,reviewedAt:now-360000}]) await post(invalid,409);
  assert.equal((await pending.get()).size,0);
  const second = await approve();
  const concurrent = await Promise.all([send(proposal),send(second)]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
  const winner = concurrent[0].ok ? proposal : second;
  assert.equal((await post(winner)).status,"approved");
  await post({...winner,reference:"DIFFERENT"},409);
  assert.equal((await pending.get()).size,1);
  const cancel = {action:"cancel",key:winner.key,batchId:batch.id,householdId:"two",ordinal:2,attempts:1,stateVersion:3,fence:1};
  await post(cancel);
  await post(cancel);
  await post(winner === proposal ? second : proposal,409);
  await post(winner,409);
  assert.equal((await pending.get()).size,0,"approval replay cannot restore canceled work");
  let calls=0;
  const pass = (extra:Parameters<typeof runWeddingDispatchPass>[1]={}) => runWeddingDispatchPass({scheduledReissues:true},{
    submitOrder:async params=>{
      calls++;
      assert.equal(params.handwrittenMessage,"Thank you, two!");
      return {success:true,order_id:"replacement"};
    },...extra});
  const invalidated = async (change:()=>Promise<unknown>, restore:()=>Promise<unknown>)=>{
    const body = await approve();
    await post(body);
    await change();
    await pass();
    assert.equal((await history.doc(body.key).get()).data()?.status,"invalidated");
    await post(body,409);
    assert.equal(calls,0);
    await restore();
  };
  await invalidated(()=>enable(2),async()=>{});
  await invalidated(()=>capture.update({amountCents:1}),()=>capture.update({amountCents:2700}));
  await invalidated(()=>batch.update({preparedCardId:"other"}),()=>batch.update({preparedCardId:"shared"}));
  await invalidated(()=>batch.update({refundReservedCents:900}),()=>batch.update({refundReservedCents:0}));
  await invalidated(()=>batch.update({dispatchStatus:"paused"}),()=>batch.update({dispatchStatus:"checking"}));
  await invalidated(()=>delivery("two").update({lateAcceptedOrderId:"late"}),()=>delivery("two").update({lateAcceptedOrderId:null}));
  const frozen = batch.collection("cards").doc("two");
  await invalidated(()=>frozen.update({card:{...cards[1],note:"changed"}}),()=>frozen.update({card:cards[1]}));
  // A settled refund for another card remains a batch-wide reissue block.
  await invalidated(()=>batch.update({refundedCents:900}),()=>batch.update({refundedCents:0}));
  const refund = facts.doc("fixture-refund");
  await invalidated(()=>refund.set({paymentIntentId:"pi_fixture",factType:"refund"}),()=>refund.delete());
  const expired=await approve();
  await post(expired);
  await pass({now:()=>now+3600000});
  assert.equal((await history.doc(expired.key).get()).data()?.status,"expired");
  await post(expired,409);
  const live=await approve();
  await post(live);
  assert.equal((await delivery("two").get()).data()?.state,"quarantined");
  await runWeddingDispatchPass({targetBatchId:batch.id,scheduledReissues:true});
  await runWeddingDispatchPass();
  assert.equal((await pending.get()).size,1);
  await assert.rejects(reserveWeddingRefund(batch.id,"two","test","actor"),/supplier outcome/);
  const run=()=>pass({submitOrder:async(params,cardId)=>{
    calls++;
    assert.equal(cardId,"shared");
    assert.equal(params.handwrittenMessage,"Thank you, two!");
    await assert.rejects(reserveWeddingRefund(batch.id,"two","test","actor"),/supplier outcome/);
    await refund.set({paymentIntentId:"pi_fixture",factType:"refund"});
    return {success:true,order_id:"replacement"};
  }});
  await Promise.all([run(),run()]);
  const result=(await delivery("two").get()).data()!;
  assert.deepEqual([result.state,result.attempts,result.fence,result.supplierOrderId,result.refundConflict],["accepted",2,2,"replacement",true]);
  assert.equal(calls,1);
  assert.equal((await project.collection("households").doc("two").get()).data()?.handwryttenOrderId,"replacement");
  assert.deepEqual((await delivery("one").get()).data(),original);
  assert.deepEqual((await delivery("three").get()).data(),untouched);
  await refund.delete();
  await post(live,409);
  await pass();
  assert.equal(calls,1);
  assert.equal((await pending.get()).size,0);
  const last = await approve(input("three"));
  await post(last);
  await pass({submitOrder:async()=>{calls++;throw Error("simulated lost connection");}});
  await pass();
  assert.equal((await delivery("three").get()).data()?.state,"quarantined");
  await post(last,409);
  await post(input("three"),409);
  const next = (await weddingReviewDetail(batch.id)).cards[2].reissue!;
  await post({...input("three"),...next},409);
  const fresh = await approve({...input("three"),...next,reference:"NEW-ANSWER"});
  await post(fresh);
  await pass({submitOrder:async()=>({success:true,order_id:"original"})});
  const collision = (await delivery("three").get()).data()!;
  assert.equal(collision.state,"quarantined");
  assert.equal(collision.lateAcceptedOrderId,"original");
  assert(!collision.supplierOrderId);
  assert.deepEqual((await delivery("one").get()).data(),original);
  await pass();
  assert.equal(calls,2);
  assert.equal((await pending.get()).size,0);
  assert(!JSON.stringify((await history.get()).docs.map(d=>d.data())).includes("CASE-1234"));
  assert.equal((await db.collection("weddingRefunds").get()).size,0);
  if (!emulator) {
    // A separate synthetic checkout exercises both approvals through the real
    // shared pacing code with only the network boundary replaced.
    const ref = db.collection("weddingBatches").doc("wb_paced");
    const secondProject = db.collection("weddingProjects").doc("second");
    const {id: _id,...price} = quote;
    await ref.set({...(await batch.get()).data(),id:ref.id,projectId:secondProject.id,dispatchStatus:"checking",
      quote:{...price,id:digest([secondProject.id,price])},paymentIntentId:"pi_paced"});
    await facts.doc("fact_cap_pi_paced").set({...(await capture.get()).data(),operationId:ref.id,providerObjectId:"pi_paced"});
    await secondProject.set({paidHouseholds:Object.fromEntries(ids.map(id=>[id,ref.id]))});
    for (const [i,id] of ids.entries()) {
      await secondProject.collection("households").doc(id).set({paidBatchId:ref.id,paymentStatus:"held"});
      await ref.collection("cards").doc(id).set((await batch.collection("cards").doc(id).get()).data()!);
      await ref.collection("deliveries").doc(id).set(i===0 ? {...original,supplierOrderId:"first_paced"} :
        {...untouched, ordinal:i+1, householdId:id,contentHash:quote.lines[i].contentHash});
    }
    const realNow=Date.now;
    let clock=realNow();
    Date.now=()=>clock;
    try {
      const notes:string[]=[];
      for (const id of ["two","three"]) {
        await post(await approve({...input(id),batchId:ref.id}));
        clock++;
      }
      const worker=()=>runWeddingDispatchPass({scheduledReissues:true},{fetchImpl:async (url,init)=>{
        assert.equal(String(url),"https://api.handwrytten.com/v2/orders/singleStepOrder");
        notes.push(JSON.parse(String(init?.body)).message);
        return Response.json({order_id:"fake_paced_"+notes.length,status:"ok"});
      }});
      assert.equal((await worker()).accepted,1);
      clock+=179999;
      assert.equal((await worker()).dispatched,0);
      assert.equal((await pending.get()).size,1);
      clock++;
      assert.equal((await worker()).accepted,1);
      assert.deepEqual(notes,["Thank you, two!","Thank you, three!"]);
      assert.equal((await ref.get()).data()?.dispatchStatus,"complete");
      assert.equal((await pending.get()).size,0);
      assert.equal((await ref.collection("deliveries").doc("one").get()).data()?.attempts,1);
      assert.equal((await facts.get()).size,2);
      console.log("PASS two reissues under the shared 180-second transport guard, accepted sibling unchanged");
    } finally { Date.now=realNow; }
    await sweepWeddingReviews();
  }
  console.log("PASS individual recovery, stale approvals, concurrent grants and claims, isolation, cancellation, expiry, holds, refunds and no replay",emulator?"emulator":"mock");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
