import { strict as assert } from "node:assert";
import { OAuth2Client } from "google-auth-library";
import { NextRequest } from "next/server";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewCards } from "../components/admin/StudioReviewQueue";

async function main() {
  Object.assign(process.env, {
    NODE_ENV:"test", USE_MOCK_FIRESTORE:"true", STAGING_REVIEW_ONLY:"false",
    WEDDING_CHECKOUT_ENABLED:"true", PROMOTION_WEDDING_CHECKOUT_READY:"true",
    STRIPE_SECRET_KEY:"sk_live_review_fixture", STRIPE_PUBLISHABLE_KEY:"pk_live_review_fixture",
    ADMIN_AUTHORIZED_EMAILS:"admin@example.invalid", HANDWRYTTEN_WEBHOOK_SECRET:"fixture",
    WEDDING_SCHEDULER_IDENTITY:"scheduler@example.invalid", WEDDING_SCHEDULER_AUDIENCE:"https://local.invalid/cron",
  });
  const {firestoreDb:db,isFirestoreMock} = await import("../lib/firebase-admin");
  assert(isFirestoreMock && process.env.SMN_TEST_DATA_DIR);
  const {listWeddingReviews,sweepWeddingReviews,weddingReviewDetail} = await import("../lib/wedding/review");
  const {setIncidentAlertSinkForTesting} = await import("../lib/incident-logger");
  const {reserveWeddingRefund} = await import("../lib/wedding/refunds");
  const {weddingReceiptSummaryWithRefunds} = await import("../lib/wedding/receipt");
  const {POST:cron} = await import("../app/api/cron/wedding-reconcile/route");
  const {POST:webhook} = await import("../app/api/webhooks/handwrytten/route");
  const {GET:reviews,POST:admin} = await import("../app/api/admin/wedding/batches/route");
  const {POST:refund} = await import("../app/api/admin/wedding/refund/route");
  const {ADMIN_COOKIE_NAME,generateAdminSessionToken} = await import("../lib/admin-auth");
  const {syncWeddingDeliveryStatuses} = await import("../lib/wedding/dispatch");
  const {FINANCIAL_FACTS_COLLECTION} = await import("../lib/financial-ledger");
  const cookie = ADMIN_COOKIE_NAME + "=" + generateAdminSessionToken("admin@example.invalid");
  const request = (headers:Record<string,string>={},body?:object) =>
    new NextRequest("https://local.invalid/api/admin/wedding/batches?reviews=1",
      {headers:{host:"local.invalid","content-type":"application/json",...headers},
        ...(body ? {method:"POST",body:JSON.stringify(body)} : {})});
  assert.equal((await reviews(request())).status,403);
  assert.equal((await reviews(request({cookie:ADMIN_COOKIE_NAME+"="+generateAdminSessionToken("outside@example.invalid")}))).status,403);
  for (const action of [refund,admin]) assert.equal((await action(request({cookie,origin:"https://wrong.invalid"},{}))).status,403);
  assert.equal((await refund(request({cookie,origin:"https://local.invalid"},{}))).status,409);
  const now = Date.now(), age = now - 7200000;
  const batches = db.collection("weddingBatches");
  const batch = batches.doc("wb_001");
  const parent = {founderTest:true,status:"held",paymentMode:"live",paymentIntentId:"pi_synthetic",
    settledAt:age,quote:{count:3},capturedCents:2700,refundedCents:0,refundReservedCents:0,dispatchStatus:"checking"};
  await batch.set(parent);
  await db.collection(FINANCIAL_FACTS_COLLECTION).doc("fact_cap_pi_synthetic").set({
    amountCents:2700,provider:"stripe",currency:"usd",factType:"capture",livemode:true,commercialKind:"founder_test",
    providerObjectId:"pi_synthetic",operationId:batch.id});
  const child = (key:string) => batch.collection("deliveries").doc(key);
  const canary = "secret-marker@private.invalid";
  await child("a").set({ordinal:1,state:"accepted",attempts:1,supplierOrderId:"example",parentOrderId:batch.id});
  await child("b").set({ordinal:2,state:"quarantined",attempts:1,updatedAt:age,error:canary,diagnostic:{version:1,stage:"delivery",reason:canary}});
  await child("c").set({ordinal:3,status:"quarantined",attempts:1,updatedAt:age,error:canary});
  await batch.collection("cards").doc("b").set({line:{totalCents:900}});
  await db.collection("operational_controls").doc("wedding_dispatch").set({paused:true});
  await db.collection("system_config").doc("alerts").set({alertEmail:"ops@example.invalid"});
  const alerts:string[] = [];
  setIncidentAlertSinkForTesting({deliver:async ({incident})=>{
    assert(!JSON.stringify(incident).includes(canary));
    alerts.push(incident.id);
    return {success:alerts.length>1};
  }});
  await assert.rejects(reserveWeddingRefund(batch.id,"b","request","admin"),/supplier outcome/);
  const testCron = () => cron(new NextRequest("https://local.invalid/cron?reviewOnly=1",
    {method:"POST",headers:{authorization:"Bearer synthetic"}}));
  const transport = OAuth2Client.prototype.verifyIdToken;
  OAuth2Client.prototype.verifyIdToken = (async () => ({getPayload:()=>({email_verified:true,email:"scheduler@example.invalid"})})) as unknown as typeof transport;
  try {
    assert.equal((await testCron()).status,200);
    assert.equal((await testCron()).status,200);
  } finally { OAuth2Client.prototype.verifyIdToken = transport; }
  const first = await (await reviews(request({cookie}))).json();
  assert.equal(first.rows.length,1);
  assert.equal(first.rows[0].affected,2);
  assert.equal(first.rows[0].since,age);
  assert.equal(first.rows[0].founder,true);
  assert.equal(first.rows[0].alert,"failed");
  const html = renderToStaticMarkup(<ReviewCards detail={await weddingReviewDetail(batch.id)} />);
  assert(html.includes("No diagnostic recorded") && !html.includes(canary));
  assert.equal(alerts.length,1);
  await sweepWeddingReviews(now+16*60000);
  await sweepWeddingReviews(now+32*60000);
  assert.equal(alerts.length,2);
  assert.equal(alerts[0],alerts[1]);
  assert.equal((await listWeddingReviews()).rows[0].alert,"verified");
  assert.equal((await db.collection("system_incidents").get()).docs.length,1);
  assert.deepEqual((await batch.get()).data(),parent);
  assert.equal((await db.collection("weddingRefunds").get()).docs.length,0);
  const receipt = (status="complete") => weddingReceiptSummaryWithRefunds(batch.id,{...parent,dispatchStatus:status},null,db);
  assert.equal((await receipt("checking"))?.mailingStatus,"Checking mailing status");
  assert.equal((await receipt())?.mailingStatus,"Checking mailing status");
  const hook = () => webhook(request({"x-webhook-token":"fixture"},{order_id:"example",status:"mailed"}));
  await hook();
  assert.equal((await child("a").get()).data()?.state,"accepted");
  const legacy = db.collection("orders").doc("legacy");
  await legacy.set({status:"QUEUED_FOR_FULFILLMENT"});
  const leg = legacy.collection("deliveries").doc("item");
  await leg.set({state:"ACCEPTED",supplierOrderId:"example",parentOrderId:"legacy"});
  await hook();
  assert.equal((await leg.get()).data()?.state,"ACCEPTED");
  await child("a").update({supplierOrderId:"other"});
  await hook();
  assert.equal((await leg.get()).data()?.state,"MAILED");
  for (const id of ["b","c"]) await child(id).update({state:"accepted",status:"accepted"});
  assert.equal((await receipt())?.mailingStatus,"Accepted by our mailing partner");
  for (const id of ["a","b","c"]) await child(id).update({state:"mailed",status:"mailed"});
  assert.equal((await receipt())?.mailingStatus,"All cards marked mailed");
  await sweepWeddingReviews();
  assert.equal((await listWeddingReviews()).rows.length,0);
  await child("b").update({state:"dispatching",status:"dispatching",leaseExpiresAt:age,dispatchStartedAt:age});
  await assert.rejects(reserveWeddingRefund(batch.id,"b","request2","admin"),/supplier outcome/);
  await batch.update({dispatchStatus:"paused"});
  await sweepWeddingReviews();
  assert.equal((await child("b").get()).data()?.state,"quarantined");
  assert.equal((await batch.get()).data()?.dispatchStatus,"paused");
  assert.equal(alerts.length,3);
  assert.notEqual(alerts[2],alerts[0]);
  const big = batches.doc("wb_002");
  await big.set({...parent,quote:{count:250},dispatchStatus:"pricing_hold"});
  for(let i=0;i<250;i++) await big.collection("deliveries").doc("d"+i).set({state:"dispatching",leaseExpiresAt:age});
  const prep = batches.doc("wb_003");
  await prep.set({...parent,preparationState:"uncertain",dispatchStatus:"paused",quote:{count:1}});
  await prep.collection("deliveries").doc("d").set({state:"pending"});
  for (let i=0;i<45;i++) await batches.doc("wb_recent_"+i).set({...parent,createdAt:now});
  const old = batches.doc("wb_z");
  await old.set({...parent,createdAt:age, projectId:"old_fixture"});
  await old.collection("deliveries").doc("blocked").set({state:"quarantined"});
  await old.collection("deliveries").doc("a").set({householdId:"a",state:"accepted",supplierOrderId:"older"});
  await db.collection("weddingProjects").doc("old_fixture").collection("households").doc("a").set({
    paidBatchId:old.id,handwryttenOrderId:"older",dispatchStatus:"accepted",
  });
  for(let i=0;i<9;i++) assert.equal((await sweepWeddingReviews()).failed,0);
  const page = await listWeddingReviews();
  assert.equal(page.rows.find(r=>r.batchId===big.id)?.affected,250);
  assert.equal((await big.get()).data()?.dispatchStatus,"pricing_hold");
  assert.equal(page.rows.find(r=>r.batchId===prep.id)?.preparation,true);
  assert.equal(page.rows.find(r=>r.batchId===old.id)?.affected,1);
  assert.equal(alerts.length,6);
  assert.equal((await syncWeddingDeliveryStatuses({batchId:old.id},{fetchStatus:async id=>{
    assert.equal(id,"older"); return {success:true,status:"mailed"};
  }})).mailed,1);
  console.log("Studio review regression passed");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
