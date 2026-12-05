import assert from "node:assert/strict";
import test from "node:test";
import { summarizePilot, type PilotFact, type PilotParent, type PilotSession } from "../lib/second-card/report";

test("pilot separates issued modes, held data, captures, and later refunds", () => {
  const sessions: PilotSession[] = [
    {id:"first", mode:"offer", scope:"live", viewedAt:3, clickedAt:4},
    {id:"regular", mode:"baseline", scope:"live"},
    {id:"fixture", mode:"offer", scope:"staging_test", viewedAt:3},
  ];
  const paid: PilotParent = {id:"next",secondCardSourceOrderId:"first",secondCardMode:"offer",stripePaymentId:"pi_a",amountInCents:700};
  const capture: PilotFact = {orderId:"next",provider:"stripe",factType:"capture",providerObjectId:"pi_a",livemode:true,commercialKind:"discounted_paid",amountCents:700,currency:"usd"};
  const refund = {...capture, factType:"refund", providerObjectId:"re_a", paymentIntentId:"pi_a", providerRefundStatus:"succeeded", amountCents:200};
  const facts = [capture, capture, refund, refund, {...refund,providerObjectId:"re_pending",providerRefundStatus:"pending"}];
  const report = summarizePilot(sessions, [paid, {...paid,id:"pending"}], facts, "live");
  assert.deepEqual(report.offer,{reviewedIndependent:0,issued:1,viewed:1,clicked:1,repeatSessions:1,paidOrders:1,capturedCents:700,refundedCents:200,unresolvedAdjustments:1});
  assert.equal(report.baseline.issued,1);
  assert.equal(summarizePilot(sessions,[paid],facts,"live",[{orderId:"next",classification:"friends_family"}]).offer.paidOrders,0);
  assert.equal(summarizePilot(sessions,[paid],facts,"live",[{orderId:"first",classification:"founder_test"}]).offer.issued,0);
  assert.equal(summarizePilot(sessions,[paid],facts,"live",[{orderId:"next",classification:"independent_customer",paymentIntentId:"pi_a",amountInCents:700,liveMode:true,currency:"USD"}]).offer.reviewedIndependent,1);
  assert.equal(summarizePilot(sessions,[paid],facts,"staging_test").offer.paidOrders,0);
  assert.equal(summarizePilot(sessions,[{...paid,amountInCents:900}],facts,"live").offer.paidOrders,0);
});
