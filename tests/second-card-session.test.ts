import assert from "node:assert/strict";
import { NextRequest, NextResponse } from "next/server";
import { firestoreDb, isFirestoreMock } from "../lib/firebase-admin";
import { FINANCIAL_FACTS_COLLECTION, recordPaymentCaptureFact } from "../lib/financial-ledger";
import { offerCutoverRef, offerBalanceRef } from "../lib/offer-balances";
import { attachSecondCardCheckoutProof, attachSecondCardSession, issueSecondCardSession as decideSession, originalSecondCardCheckout, readSecondCardSession, resolveSecondCardPromotion } from "../lib/second-card/session";
import { eligibleSource, SECOND_CARD_WINDOW_MS, type SourceOrder } from "../lib/second-card/policy";
import { setSecondCardDiscountEnabled } from "../lib/second-card/settings";
import { evaluatePromotion, PROMOTION_SCHEDULES, type PromotionBasket } from "../lib/promotions-v2";
import { createOrderReadToken } from "../lib/order-access-credentials";
import { GET, POST } from "../app/api/second-card/session/route";

async function issueSecondCardSession(...args: Parameters<typeof decideSession>) {
  const result = await decideSession(...args);
  assert.ok(result !== "settling", "expected a final issuance decision");
  return result;
}

async function main() {
  assert.ok(isFirestoreMock, "This suite requires the isolated local Firestore fake.");
  assert.equal(process.env.NODE_ENV, "test");
  process.env.FIREBASE_PROJECT_ID = "sendmynotes-staging";
  process.env.STAGING_REVIEW_ONLY = "true";
  const now = Date.now();
  const sourceId = "order_" + "a".repeat(32), viewToken = "tok_" + "b".repeat(32);
  const source = {
    id: sourceId, createdAt: now - SECOND_CARD_WINDOW_MS - 1000, amountInCents: 900, finalAmountInCents: 900, customerEmail: "sender@example.invalid",
    contactPolicyVersion: 1, contactEmailChoice: "provided", contactEmailSyncStatus: "synced",
    paymentMethod: "STRIPE", paymentMode: "stripe_test", status: "PENDING_PAYMENT", viewToken,
    recipientAddress: { country: "US" }, stripePaymentId: "pi_synthetic_second_card", occasion: "birthday",
    purchaseMeasurement: { eligible: false, transactionId: sourceId, currency: "USD", amountInCents: 900,
      reason: "test_payment", verifiedAt: now, refundStatus: "unknown" },
  } as SourceOrder;
  const sourceRef = firestoreDb.collection("orders").doc(source.id);
  await sourceRef.set(source);
  const cap = {
    orderId: source.id, provider: "stripe", providerObjectId: source.stripePaymentId,
    factType: "capture", livemode: false, currency: "usd", amountCents: 900, occurredAtBasis:"provider_reported", occurredAt: now - 1200,
  };
  await firestoreDb.collection(FINANCIAL_FACTS_COLLECTION).doc("fact_cap_" + source.stripePaymentId).set(cap);
  await offerCutoverRef().set({state:"active",cutoverAt:now - 2000});

  const origin = "https://staging.example.invalid";
  const url = origin + "/api/second-card/session";
  const request = (cookie = "", extra: Record<string,string> = {}) => new NextRequest(url, {
    method: "POST", headers: {origin, host:"staging.example.invalid", cookie, "content-type":"application/json", ...extra},
    body: JSON.stringify({orderId:source.id, viewToken}),
  });
  const cookieString = (response: NextResponse) => response.cookies.getAll().map(c => c.name + "=" + c.value).join("; ");
  const originalProof = attachSecondCardCheckoutProof(NextResponse.json({}), source.id, viewToken);
  assert.equal(originalProof.cookies.getAll()[0].httpOnly, true);
  const proof = cookieString(originalProof);
  assert.equal(await originalSecondCardCheckout(request(proof), source, viewToken), true);
  assert.equal(await originalSecondCardCheckout(request(), source, viewToken), false);
  assert.equal(await originalSecondCardCheckout(request(proof, { authorization: "Bearer invalid" }), source, viewToken), false);
  assert.equal(await originalSecondCardCheckout(request(proof, { "sec-gpc": "1" }), source, viewToken), true);
  assert.equal(await issueSecondCardSession(request(), source.id, viewToken),null);
  assert.equal(await issueSecondCardSession(request(proof), source.id, createOrderReadToken(source.id,viewToken)),null);
  assert.equal(await issueSecondCardSession(request(proof, {"sec-gpc":"1"}), source.id, viewToken),null);
  assert.deepEqual(await (await POST(request(proof, {origin:"https://foreign.example"}))).json(),{eligible:false,retryable:false});
  const firstCapture = firestoreDb.collection(FINANCIAL_FACTS_COLLECTION).doc("fact_cap_" + source.stripePaymentId);
  await firstCapture.delete();
  const retryDecision = async () => (await POST(request(proof))).json();
  assert.deepEqual(await retryDecision(), {eligible:false, retryable:true}, "verified payment awaiting its capture record");
  await sourceRef.set({...source, discountCode:"FIRST"});
  assert.deepEqual(await retryDecision(), {eligible:false, retryable:false}, "discounted source is terminal even before capture");
  await sourceRef.set(source);
  await firstCapture.set({...cap, amountCents:700});
  assert.deepEqual(await retryDecision(), {eligible:false, retryable:false}, "conflicting capture is terminal");
  const {purchaseMeasurement, ...awaitingMeasurement} = source;
  await sourceRef.set(awaitingMeasurement);
  await firstCapture.set(cap);
  assert.deepEqual(await retryDecision(), {eligible:false, retryable:true}, "capture precedes purchase measurement");
  await sourceRef.set(source);
  await firstCapture.set({...cap, occurredAt:now, occurredAtBasis:"server_observed"});
  assert.equal(await issueSecondCardSession(request(proof),source.id,viewToken),null,
    "hours-old checkout observed successful only now cannot restart the clock");
  await firstCapture.set({...cap, occurredAt:now, occurredAtBasis:"server_observed", providerChargeCreatedAt:now-SECOND_CARD_WINDOW_MS-50});
  assert.equal(await issueSecondCardSession(request(proof),source.id,viewToken),null,
    "a captured charge older than two hours remains expired even on its first verification");
  await recordPaymentCaptureFact({paymentIntentId:source.stripePaymentId!, orderId:source.id, amountCents:900,
    currency:"usd", livemode:false, providerEventId:"evt_fixture_succeeded", occurredAt:cap.occurredAt});
  assert.equal((await firstCapture.get()).data()?.providerCaptureEventAt,cap.occurredAt,
    "a verified matching webhook adds provider time to the earlier server observation");
  const [session,retry] = await Promise.all([issueSecondCardSession(request(proof),source.id,viewToken), issueSecondCardSession(request(proof),source.id,viewToken)]);
  assert.ok(session);
  assert.deepEqual(session,retry);
  assert.equal(session.mode,"offer");
  assert.equal(session.scope,"staging_test");
  assert.equal(session.expiresAt,cap.occurredAt + SECOND_CARD_WINDOW_MS);
  const credential = attachSecondCardSession(NextResponse.json({}),session);
  assert.equal(credential.cookies.getAll()[0].httpOnly,true);
  const cookie = cookieString(credential);
  assert.equal((await readSecondCardSession(request(cookie)))?.codeId, session.codeId);
  assert.equal(await readSecondCardSession(request(cookie+"X")),null);
  assert.equal(await readSecondCardSession(request(cookie, {authorization:"Bearer invalid"})),null);
  const signedBuyer = {authorization:"Bearer mock_token_sender@example.invalid"};
  const nextAccount = {authorization:"Bearer mock_token_other@example.invalid"};
  assert.equal((await (await GET(request(cookie, signedBuyer))).json()).mode, "offer");
  assert.deepEqual(await (await GET(request(cookie, nextAccount))).json(), {eligible:false});
  assert.deepEqual(await (await POST(request(proof, nextAccount))).json(), {eligible:false,retryable:false});
  assert.equal(await originalSecondCardCheckout(request(proof, nextAccount), source, viewToken),false);
  const issued = await POST(request(proof));
  assert.deepEqual(await issued.json(),{eligible:true,mode:"offer",sourceOrderId:source.id,expiresAt:session.expiresAt});
  assert.equal(await resolveSecondCardPromotion(session,"wedding"),null);
  const resolved = await resolveSecondCardPromotion(session,"multisend");
  assert.ok(resolved);
  assert.equal(resolved.campaign.maxUses,1); assert.equal(resolved.code.maxUses,1);
  assert.equal(resolved.code.budgetCents,200);
  const basket = (count:number, country="US"): PromotionBasket => ({
    workflow: count===1 ? "single":"multisend", scheduleVersion:PROMOTION_SCHEDULES[count===1 ? "single":"multisend"],
    currency:"USD", revision:"test", lines:Array.from({length:count},(_,i)=>({id:"line"+i,productType:"card",countryCode:country,
      components:[{id:"base"+i,chargeType:"card_base",grossCents:900,taxPolicyVersion:"v1"}]})),
  });
  for (const count of [1,2,5,25]) {
    const decision=evaluatePromotion(resolved.policy,basket(count),now + 2000);
    assert.ok(decision.eligible);
    assert.equal(decision.netCents,count * 900 - 200);
  }
  assert.equal(evaluatePromotion(resolved.policy,basket(2,"CA"),now+2000).eligible,false);
  assert.equal(evaluatePromotion(resolved.policy,basket(1),session.expiresAt).reason,"expired");
  const balance = offerBalanceRef("code",session.codeId!);
  await balance.set({spentUses:1,spentCents:200});
  assert.deepEqual(await (await GET(request(cookie))).json(),{eligible:false});
  assert.deepEqual(await (await POST(request(proof))).json(), {eligible:false,retryable:false});
  await balance.set({heldUses:1,heldCents:200});
  assert.deepEqual(await (await POST(request(proof))).json(), {eligible:false,retryable:false});
  await balance.delete();
  await setSecondCardDiscountEnabled(false);
  assert.equal((await issueSecondCardSession(request(proof),source.id,viewToken))?.mode,"offer");
  for (const excluded of [
    {isFounderTest:true},{isComp:true},{isRedacted:true},{addressDeferred:true},{multiSend:{kind:"parent"}},
    {attribution:{optOut:true}},{occasion:"condolence"},{secondCardSourceOrderId:"previous"},{refundedAmountInCents:100},
    {discountCode:"EARLY"},{paymentMode:"local_mock"},{status:"FAILED"},
    {contactEmailChoice:"omitted",userId:undefined},{fulfillmentError:"dispatch issue"},
  ]) assert.equal(eligibleSource({...source,...excluded} as SourceOrder,"staging_test",now),false);
  assert.ok(eligibleSource({...source, status:"PAYMENT_RECEIVED",fulfillmentStatus:"STAGING_TEST_PAYMENT_HELD"},"staging_test",now));
  assert.equal(eligibleSource({...source,fulfillmentStatus:"RECONCILIATION_HELD"},"staging_test",now),false);
  assert.equal(eligibleSource(source,"live",now),false);
  const live={...source,paymentMode:"live",purchaseMeasurement:{...source.purchaseMeasurement!,eligible:true,reason:"eligible"}} as SourceOrder;
  assert.equal(eligibleSource(live,"live",now),true);
  assert.equal(eligibleSource(live,"live",now+SECOND_CARD_WINDOW_MS),false);
  const refundRef = firestoreDb.collection(FINANCIAL_FACTS_COLLECTION).doc("test-refund");
  await refundRef.set({factType:"refund",paymentIntentId:source.stripePaymentId,providerRefundStatus:"succeeded"});
  assert.equal(await readSecondCardSession(request(cookie)),null);
  await refundRef.delete();

  async function nextSource(idChar:string,email:string) {
    const id="order_"+idChar.repeat(32), pi="pi_"+idChar.repeat(8);
    const record={...source,id,customerEmail:email,stripePaymentId:pi,purchaseMeasurement:{...source.purchaseMeasurement!,transactionId:id}};
    await firestoreDb.collection("orders").doc(id).set(record);
    await firestoreDb.collection(FINANCIAL_FACTS_COLLECTION).doc("fact_cap_"+pi).set({...cap,orderId:id,providerObjectId:pi});
    const checkoutCookie=cookieString(attachSecondCardCheckoutProof(NextResponse.json({}),id,viewToken));
    return issueSecondCardSession(request(checkoutCookie),id,viewToken);
  }
  assert.equal(await nextSource("c",source.customerEmail),null);
  assert.equal((await nextSource("d","another@example.invalid"))?.mode,"baseline");
  await firestoreDb.collection("orders").doc("legacy-multi").set({...source, id:"legacy-multi",
    customerEmail:"MiXeD@example.invalid", multiSend:{kind:"parent"}, status:"MAILED"});
  assert.equal(await nextSource("e","mixed@example.invalid"),null);
  console.log("Second-card grant, payment scope, origination proof, duplicate, expiry, opt-out, cross-workflow and history checks passed.");
}
main().catch(err=>{console.error(err);process.exitCode=1;});
