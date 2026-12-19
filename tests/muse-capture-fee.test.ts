import { NextRequest } from "next/server";
import { POST } from "../app/api/webhooks/stripe/route";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { firestoreDb, isFirestoreMock } from "../lib/firebase-admin";
import { recordCaptureFee } from "../lib/stripe-capture-fee";
import { setStripeClientFactoryForTests } from "../lib/stripe";

async function main() {
  assert.ok(isFirestoreMock && process.env.NODE_ENV === "test" && process.env.SMN_TEST_DATA_DIR);
  const ref = firestoreDb.collection("financial_facts").doc("fact_cap_pi_fixture");
  await ref.set({provider:"stripe", providerObjectId:"pi_fixture", factType:"capture", currency:"usd",
    amountCents:4500, stripeFeeCents:null, livemode:false});
  const charge = {id:"ch_fixture", payment_intent:"pi_fixture", livemode:false, currency:"usd",
    amount_captured:4500, paid:true, captured:true, status:"succeeded", balance_transaction:null as unknown};
  let calls = 0;
  setStripeClientFactoryForTests(() => ({charges:{retrieve:async () => {calls++;return charge;}}}) as unknown as Stripe);
  const read = () => recordCaptureFee("pi_fixture","ch_fixture",false);
  await read();
  const balance = {amount:4500, net:4350, currency:"usd", source:"ch_fixture", fee:150};
  for (const bad of [{amount:4600},{source:"ch_other"},{currency:"eur"},{net:4400}]) {
    charge.balance_transaction={...balance,...bad};
    await read();
    assert.equal((await ref.get()).data()?.stripeFeeCents,null);
  }
  charge.balance_transaction=balance;
  process.env.TEST_BYPASS_WEBHOOK_SIGNATURE = "true";
  const event = {id:"evt_fee_fixture", type:"charge.updated", livemode:false, data:{object:charge}};
  for (let i=0; i<2; i++) {
    const response = await POST(new NextRequest("http://localhost/api/webhooks/stripe",{
      method:"POST", body:JSON.stringify(event),
    }));
    assert.equal(response.status,200);
  }
  assert.equal((await ref.get()).data()?.stripeFeeCents,150);
  await read();
  assert.equal(calls,6);
  assert.equal((await ref.get()).data()?.stripeFeeCents,150);
  assert.equal((await ref.get()).data()?.netRevenueCents,4350);
  console.log("PASS missing, mismatched, verified and duplicate Stripe fee evidence");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
