import { POST as feeCron } from "../app/api/cron/stripe-fees/route";
import { recordPaymentCaptureFact } from "../lib/financial-ledger";
import { NextRequest } from "next/server";
import { POST } from "../app/api/webhooks/stripe/route";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { firestoreDb, isFirestoreMock } from "../lib/firebase-admin";
import { drainCaptureFees, repairRecentFees, recordCaptureFee, queueCaptureFee } from "../lib/stripe-capture-fee";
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
  assert.equal((await feeCron(new Request("http://localhost/api/cron/stripe-fees",{method:"POST"}))).status,401);
  const retries=firestoreDb.collection("stripe_fee_retries");
  const facts=firestoreDb.collection("financial_facts");
  let timeout = false;
  setStripeClientFactoryForTests(()=>({
    paymentIntents:{retrieve:async(id:string)=>({id, currency:"usd",amount_received:4500,livemode:false,status:"succeeded",latest_charge:"ch_"+id.slice(3)})},
    charges:{retrieve:async(id:string)=>{
      if(timeout) throw Error("synthetic timeout");
      return {...charge,id,payment_intent:"pi_"+id.slice(3),balance_transaction:{...balance,source:id}};
    }},
  }) as unknown as Stripe);
  async function update(key:string) {
    const e={...event,id:"evt_"+key,data:{object:{...charge,id:"ch_"+key,payment_intent:"pi_"+key}}};
    assert.equal((await POST(new NextRequest("http://localhost/api/webhooks/stripe",{
      method:"POST",body:JSON.stringify(e),
    }))).status,200);
  }
  for (const key of ["personal","studio"]) {
    await update(key);
    const id="pi_"+key;
    assert((await retries.doc(id).get()).exists);
    const input={paymentIntentId:id,livemode:false,amountCents:4500,
      ...(key==="studio"?{operationId:"wb_fixture"}:{orderId:"ordinary"})};
    await recordPaymentCaptureFact(input);
    await recordPaymentCaptureFact(input);
    const results=await Promise.all([drainCaptureFees(false),drainCaptureFees(false)]);
    assert.equal(results.reduce((n,r)=>n+r.done,0),1);
    assert.equal((await facts.doc("fact_cap_"+id).get()).data()?.stripeFeeCents,150);
    assert(!(await retries.doc(id).get()).exists);
  }
  const late=facts.doc("fact_cap_pi_late");
  await late.set({...(await ref.get()).data(),providerObjectId:"pi_late",stripeFeeCents:null,recordedAt:Date.now()});
  timeout=true;
  await update("late");
  assert((await retries.doc("pi_late").get()).exists);
  assert.equal((await drainCaptureFees(false)).deferred,1);
  timeout=false;
  assert.equal((await drainCaptureFees(false,Date.now()+120000)).done,1);
  assert.equal((await late.get()).data()?.stripeFeeCents,150);
  await late.update({stripeFeeCents:null});
  assert.equal(await repairRecentFees(false),1);
  assert.equal((await drainCaptureFees(false)).done,1);
  await queueCaptureFee("pi_missing",false);
  await queueCaptureFee("pi_missing",false);
  await queueCaptureFee("pi_wrong_mode",true);
  assert(!(await retries.doc("pi_wrong_mode").get()).exists);
  let future=Date.now();
  for(let attempt=1;attempt<=6;attempt++) {
    const run=await drainCaptureFees(false,future);
    assert.equal(run.attempted,1);
    const record=(await retries.doc("pi_missing").get()).data()!;
    assert.equal(record.attempts,attempt);
    assert.equal(record.exhausted,attempt===6);
    future=record.nextRetryAt+1;
  }
  assert.equal((await drainCaptureFees(false,future)).cleaned,1);
  console.log("PASS missing, mismatched, verified and duplicate Stripe fee evidence");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
