import assert from "node:assert/strict";
import Stripe from "stripe";
import { NextRequest } from "next/server";
import { POST as stripeWebhook } from "../app/api/webhooks/stripe/route";
import { POST as receiptPage } from "../app/thank-you/batch-receipt/route";
import { firestoreDb, isFirestoreMock } from "../lib/firebase-admin";
import { FINANCIAL_FACTS_COLLECTION, recordPaymentCaptureFact } from "../lib/financial-ledger";
import { WEDDING_RECEIPT_PATH, readWeddingReceipt, weddingReceiptHash } from "../lib/wedding/receipt";
import { sendWeddingBatchConfirmationEmail } from "../lib/wedding/email";

async function main() {
  assert.ok(isFirestoreMock);
  const stripe = new Stripe("sk_test_fixture_refunds");
  process.env.STRIPE_SECRET_KEY = "sk_test_fixture_refunds";
  const secret = "whsec_fixture_refunds";
  process.env.STRIPE_WEBHOOK_SECRET = secret;
  delete process.env.TEST_BYPASS_WEBHOOK_SIGNATURE;

  const code = "a".repeat(64);
  const origin = "https://sendmynotes.com";
  const batchId = "wb_dashboard_refunds";
  const intentId = "pi_dashboard_refunds";
  const chargeId = "ch_dashboard_refunds";
  const batchRef = firestoreDb.collection("weddingBatches").doc(batchId);
  const captureRef = firestoreDb.collection(FINANCIAL_FACTS_COLLECTION).doc("fact_cap_" + intentId);
  const now = Date.now();
  const providerTime = Math.floor(now / 1000);
  await firestoreDb.collection("weddingBatchReceiptAccess").doc(weddingReceiptHash(code)).set({
    batchId, profile: "corporate", expiresAt: now + 60_000, revokedAt: null,
  });
  await batchRef.set({
    status: "held",
    buyerEmail: "fixture@example.invalid",
    studioProfile: "corporate",
    paymentIntentId: intentId,
    paymentMode: "stripe_test",
    capturedCents: 1800,
    refundedCents: 0,
    dispatchStatus: "queued",
    quote: { count: 2 },
  });

  let nextEvent = 0;
  async function signedEvent(type: string, object: object, eventId = "evt_fixture_refund_" + ++nextEvent) {
    const payload = JSON.stringify({ id: eventId, type, livemode: false, created: providerTime, data: { object } });
    return stripeWebhook(new NextRequest(origin + "/api/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret }) },
      body: payload,
    }));
  }
  const refund = (id: string, amount: number, status = "succeeded", paymentIntentId = intentId) => ({
    id, status, amount, currency: "usd", payment_intent: paymentIntentId, charge: chargeId,
    metadata: {}, created: providerTime,
  });

  // The fine-grained refund can precede capture verification.
  const first = refund("re_dashboard_partial", 300);
  assert.equal((await signedEvent("refund.created", first, "evt_dashboard_partial")).status, 200);
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 0);
  await recordPaymentCaptureFact({
    paymentIntentId: intentId, operationId: batchId, amountCents: 1800, livemode: false,
  });
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 300);

  const duplicate = await signedEvent("refund.created", first, "evt_dashboard_partial");
  assert.equal((await duplicate.json()).duplicate, true);
  const overlap = await signedEvent("charge.refunded", {
    id: chargeId, payment_intent: intentId, livemode: false, created: providerTime, currency: "usd",
    amount_refunded: 300, metadata: {}, refunds: { data: [first], has_more: false },
  });
  assert.equal(overlap.status, 200);
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 300);
  assert.equal((await signedEvent("refund.updated", refund(first.id, 300, "pending"))).status, 200);
  assert.equal((await signedEvent("refund.created", refund("re_pending_separate", 500, "pending"))).status, 200);
  assert.equal((await signedEvent("refund.created", refund("re_foreign", 1000, "succeeded", "pi_unrelated"))).status, 200);
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 300);

  // Legacy copies of the same provider refund count once.
  const facts = firestoreDb.collection(FINANCIAL_FACTS_COLLECTION);
  const firstFact = (await facts.doc("fact_ref_" + first.id).get()).data()!;
  await facts.doc("fact_ref_legacy_alias").set(firstFact);
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 300);
  await captureRef.update({ amountCents: 1 });
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 0);
  await captureRef.update({ amountCents: 1800 });
  await captureRef.update({ livemode: true });
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 0);
  await captureRef.update({ livemode: false, operationId: "wb_unrelated" });
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 0);
  await captureRef.update({ operationId: batchId });

  // Local materialization can precede its ledger write. Its stable provider ID
  // keeps it distinct from the dashboard partial and deduplicates the later fact.
  await batchRef.update({ refundedCents: 900 });
  await firestoreDb.collection("weddingRefunds").doc("wr_fixture").set({
    batchId, paymentIntentId: intentId, providerId: "re_local_deferred", cents: 900, status: "succeeded",
  });
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 1200);
  assert.equal((await signedEvent("refund.updated", refund("re_local_deferred", 900))).status, 200);
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 1200);
  const htmlReceipt = await receiptPage(new NextRequest(origin + WEDDING_RECEIPT_PATH, {
    method: "POST", headers: { "sec-fetch-site": "same-origin", origin: "null" },
    body: new URLSearchParams({ code }),
  }));
  assert.equal(htmlReceipt.status, 200);
  assert.match(await htmlReceipt.text(), /Refunded<\/dt><dd>\$12\.00 USD/);

  let initialEmail = "";
  assert.equal((await sendWeddingBatchConfirmationEmail(batchId, {
    tokenSecret: "synthetic-email-receipt-secret",
    sendEmail: async payload => {
      initialEmail = payload.text;
      return { data: { id: "captured-email-fixture" } };
    },
  })).sent, true);
  assert.match(initialEmail, /Refunded: \$12.00 USD/);
  assert.equal((await signedEvent("refund.created", refund("re_full_remaining", 600, "pending"))).status, 200);
  assert.equal((await readWeddingReceipt(code))?.refundedCents, 1200);
  assert.equal((await signedEvent("refund.updated", refund("re_full_remaining", 600))).status, 200);
  const full = await readWeddingReceipt(code);
  assert.equal(full?.refundedCents, 1800);
  assert.equal(full?.mailingStatus, null);
  assert.equal((await batchRef.get()).data()?.refundedCents, 900);
  console.log("Verified studio receipt refund reconciliation, reordered signed webhook events, duplicates, and unrelated payments.");
}

void main();
