import assert from "node:assert/strict";
import { firestoreDb as db, getOrdersCollection, isFirestoreMock } from "../lib/firebase-admin";
import { fulfillHandwryttenOrder, submitPreparedHandwryttenOrder } from "../lib/handwrytten";
import { supplierBusy } from "../lib/handwrytten-pacing";
import { queueSupplierOrder, serviceSupplierQueue } from "../lib/handwrytten-wait";
import { calculateAdminCompQuote } from "../lib/admin-comp-pricing";
import { submitFreeOrderToSupplier } from "../lib/free-order-dispatch";
import { updateOrderStatus } from "../lib/firebase-admin";
import { logIncident } from "../lib/incident-logger";
import { evaluateFulfillmentRetryGate } from "../lib/investigation-service";
import type { Order } from "../lib/types";
import { processAdminCompOrder, processPaidOrder } from "../lib/order-processor";

async function main() {
  assert.ok(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV === "test");
  Object.assign(process.env, { HANDWRYTTEN_API_KEY: "fixture", HANDWRYTTEN_BACKPLATE_IMAGE_ID: "999",
    HANDWRYTTEN_TEST_MODE: "false", STAGING_REVIEW_ONLY: "false" });
  const originalTime = Date.now, originalFetch = global.fetch;
  const address = { firstName:"Sam", lastName:"Test", street1:"1 Main St", city:"Chicago", state:"IL", zip:"60601", country:"US" };
  const params = { orderId: "personal", imageUrl:"data:image/png;base64,iVBORw0KGgo=", printedGreeting:"Dear Sam,",
    handwrittenMessage:"Thanks!", fontId:"1", recipient:address, returnAddress:address, exactMessage:false };
  const posts: string[] = [];
  let now = originalTime(), lost = false, prepared = 0;
  Date.now = () => now;
  global.fetch = async (url, init) => {
    if (String(url).endsWith("/uploadCustomLogo")) return Response.json({status:"ok",id:1});
    if (String(url).endsWith("/createCustomCard")) return Response.json({status:"ok",card_id:++prepared});
    assert.equal(String(url), "https://api.handwrytten.com/v2/orders/singleStepOrder");
    posts.push(JSON.parse(String(init?.body)).message);
    now += 3500;
    if (lost) throw Error("simulated connection loss");
    return Response.json({status:"ok",order_id:"fake_" + posts.length});
  };
  try {
    const race = await Promise.all(Array.from({length:12}, () => submitPreparedHandwryttenOrder(params,"studio")));
    assert.equal(race.filter(r=>r.success).length,1);
    assert.equal(race.filter(r=>r.paced).length,11);
    const seed = async (id: string) => {
      const ref = getOrdersCollection().doc(id);
      await ref.set({id,status:"DISPATCHING", paymentMethod:"STRIPE", paymentMode:"live", stripePaymentId:"pi_"+id,
        amountInCents:900, frontImageUrl:params.imageUrl, printedMessage:params.printedGreeting, handwrittenNote:params.handwrittenMessage,
        recipientAddress:address, returnAddress:address, metaCapiTrackedAt:now, createdAt:now, updatedAt:now});
      await db.collection("financial_facts").doc("fact_cap_pi_"+id).set({provider:"stripe",providerObjectId:"pi_"+id,
        orderId:id, amountCents:900, currency:"usd", livemode:true, factType:"capture"});
      const r = await fulfillHandwryttenOrder({...params,orderId:id});
      assert.ok(r.paced, "a personal submit waits behind the batch");
      await queueSupplierOrder(id,"paid",r.paced);
      return ref;
    };
    const personal = await seed("personal");
    assert.equal((await processPaidOrder("personal","pi_personal")).alreadyProcessed,true);
    assert.equal((await evaluateFulfillmentRetryGate("personal")).allowed,false);
    now += 179999;
    await serviceSupplierQueue();
    assert.equal(posts.length,1);
    now++;
    process.env.STAGING_REVIEW_ONLY = "true";
    await serviceSupplierQueue();
    process.env.STAGING_REVIEW_ONLY = "false";
    const controls = db.collection("system_config").doc("operational_controls");
    await controls.set({fulfillment:{paused:true}});
    await serviceSupplierQueue();
    assert.equal(posts.length,1);
    await controls.set({fulfillment:{paused:false}});
    await Promise.all([serviceSupplierQueue(), serviceSupplierQueue()]);
    assert.equal((await personal.get()).data()?.handwryttenOrderId, "fake_2");
    assert.equal(prepared,1);
    assert.equal(posts[1],"Dear Sam,\n\nThanks!");
    const changed = await seed("changed");
    await changed.update({handwrittenNote:"Different"});
    now++;
    const refunded = await seed("refunded");
    await db.collection("financial_facts").doc("refund").set({paymentIntentId:"pi_refunded",factType:"refund",providerRefundStatus:"pending"});
    now++;
    const uncertain = await seed("uncertain");
    now += 180000;
    await serviceSupplierQueue();
    await serviceSupplierQueue();
    for (const ref of [changed,refunded]) assert.equal((await ref.get()).data()?.fulfillmentStatus,"SUPPLIER_REVIEW");
    lost = true;
    await serviceSupplierQueue();
    assert.equal((await uncertain.get()).data()?.status,"DISPATCH_UNCERTAIN");
    assert.ok(await supplierBusy());
    now += 180000;
    assert.equal(await supplierBusy(),false);
    await serviceSupplierQueue();
    assert.equal(posts.length,3,"no replay on unknown outcome");
    lost = false;
    await submitPreparedHandwryttenOrder(params,"next");
    const free = {id:"promo",status:"DISPATCHING",amountInCents:0,paymentMethod:"PROMO_CODE",
      recipientAddress:address,returnAddress:address,printedMessage:params.printedGreeting,
      handwrittenNote:params.handwrittenMessage,frontImageUrl:params.imageUrl,fontStyleId:"1"} as Order;
    await getOrdersCollection().doc("promo").set(free);
    assert.equal((await submitFreeOrderToSupplier(free, {isPaused:async()=>false, fulfill:fulfillHandwryttenOrder,
      updateStatus:updateOrderStatus,logIncident})).kind,"queued");
    now++;
    const quote = {...calculateAdminCompQuote({countryCode:"US",mode:"full_comp",now}),quoteId:"issued"};
    const comp = getOrdersCollection().doc("comp");
    await comp.set({...free,id:"comp",status:"PAYMENT_RECEIVED",paymentMethod:"STUDIO_COMP",origin:"ADMIN_COMP",
      adminCompQuote:quote,adminCompQuoteId:quote.quoteId});
    assert.equal((await processAdminCompOrder("comp")).status,"QUEUED_FOR_FULFILLMENT");
    assert.equal((await processAdminCompOrder("comp")).alreadyProcessed,true);
    now += 180000;
    await serviceSupplierQueue();
    assert.equal((await getOrdersCollection().doc("promo").get()).data()?.handwryttenOrderId,"fake_5");
    now += 180000;
    await serviceSupplierQueue();
    assert.equal((await comp.get()).data()?.fulfillmentStatus,"ADMIN_COMP_SUPPLIER_ACCEPTED");
    await db.collection("system_config").doc("handwrytten_submission").set({ nextAt: "invalid" });
    assert.ok((await submitPreparedHandwryttenOrder(params,"blocked")).paced);
    assert.equal(posts.length,6);
    console.log("Shared submission clock, checkout replay, guards, refund, drift and lost-response tests passed.");
  } finally {
    Date.now = originalTime;
    global.fetch = originalFetch;
  }
}
main().catch(err=>{ console.error(err); process.exitCode=1; });
