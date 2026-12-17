import assert from "node:assert/strict";
import React from "react";
import { mock } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { firestoreDb, isFirestoreMock } from "../lib/firebase-admin";
import { weddingReceiptMailingStatus } from "../lib/wedding/receipt-status";
import { createPricingHold } from "../lib/large-order";
import { serviceDuePricingHolds, servicePricingHold } from "../lib/large-order-worker";
import { SupplierClaimLink } from "../components/admin/SupplierClaimLink";
import { OrderPolicyNotice } from "../components/OrderPolicyNotice";
import ReturnPolicy from "../app/return-policy/page";
import Terms from "../app/terms/page";
import { STUDIO_PROFILES } from "../lib/wedding/profiles";

async function main() {
  assert.ok(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV === "test");
  const at = Date.parse("2026-11-01T03:00:00Z"); // crosses the Chicago fall clock change
  assert.equal(createPricingHold(10, at), undefined);
  assert.equal(createPricingHold(100, at)?.until, at + 86_400_000);
  const hold = createPricingHold(250, at)!;
  assert.equal(hold.until - at, 86_400_000);
  const studio = firestoreDb.collection("weddingBatches");
  const seed = { pricingHold: hold, paymentMode: "live", paymentIntentId: "pi_synthetic", quote: { count: 250 } };
  const ref = studio.doc("fixture");
  await ref.set({ ...seed, dispatchStatus: "pricing_hold" });
  const keys: string[] = [];
  let time = at;
  const options = {
    now: () => time,
    send: async (alert: { text: string; key: string }) => {
      assert.match(alert.text, /250 cards/);
      keys.push(alert.key);
      if (keys.length === 1) throw new Error("simulated timeout");
    },
  };
  process.env.STAGING_REVIEW_ONLY = "true";
  await servicePricingHold("studio", ref.id, options);
  delete process.env.STAGING_REVIEW_ONLY;
  assert.equal(keys.length, 0);
  await servicePricingHold("studio", ref.id, options);
  assert.equal((await ref.get()).data()?.pricingHold.notifiedAt, null);
  time += 300_000;
  await serviceDuePricingHolds("studio", options);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal((await ref.get()).data()?.pricingHold.notifiedAt, time);
  for (const dispatchStatus of ["paused", "awaiting_release", "held", "complete"]) {
    await studio.doc(dispatchStatus).set({ ...seed, dispatchStatus });
  }
  await firestoreDb.collection("financial_facts").doc("refund").set({
    paymentIntentId: seed.paymentIntentId, factType: "refund", providerRefundStatus: "succeeded",
  });
  const outage = studio.doc("outage");
  await outage.set({ ...seed, paymentIntentId: "pi_other", dispatchStatus: "pricing_hold" });
  time = hold.until;
  await serviceDuePricingHolds("studio", options);
  assert.equal((await ref.get()).data()?.dispatchStatus, "held", "refund stops automatic release");
  assert.equal((await outage.get()).data()?.dispatchStatus, "queued", "email outage cannot strand a paid order");
  assert.equal(keys.length, 2);
  for (const status of ["paused", "awaiting_release", "held", "complete"]) {
    assert.equal((await studio.doc(status).get()).data()?.dispatchStatus, status);
  }
  const missing = studio.doc("missing-intent");
  await missing.set({ ...seed, dispatchStatus: "pricing_hold", paymentIntentId: null });
  const healthy = studio.doc("sibling");
  await healthy.set({ ...seed, dispatchStatus: "pricing_hold", paymentIntentId: "pi_sibling" });
  const broken = studio.doc("broken");
  await broken.set({ ...seed, dispatchStatus: "pricing_hold", paymentIntentId: "pi_broken",
    pricingHold: {...hold, nextCheckAt: at - 1} });
  const log = mock.method(console, "error", () => {});
  try {
    const failure = mock.method(firestoreDb, "runTransaction");
    try {
      failure.mock.mockImplementationOnce(async () => { throw Object.assign(new Error("private@example.invalid"), {code: 14}); });
      await serviceDuePricingHolds("studio", options);
    } finally {
      failure.mock.restore();
    }
    assert.equal((await broken.get()).data()?.dispatchStatus, "pricing_hold");
    assert.equal((await healthy.get()).data()?.dispatchStatus, "queued");
    assert.equal((await missing.get()).data()?.pricingHold.review, "payment");
    assert.equal((await missing.get()).data()?.dispatchStatus, "held");
    const scan = mock.method(studio, "where", () => { throw new Error("private@example.invalid"); });
    try { await serviceDuePricingHolds("studio", options); } finally { scan.mock.restore(); }
    await serviceDuePricingHolds("studio", options);
    assert.equal((await broken.get()).data()?.dispatchStatus, "queued");
    const alert = studio.doc("alert-diagnostics");
    await alert.set({ ...seed, dispatchStatus: "pricing_hold" });
    await servicePricingHold("studio", alert.id, {now: () => at, send: async () => {
      throw {name: "rate_limit_exceeded", statusCode: 429, message: "private@example.invalid"};
    }});
    const diagnostics = JSON.stringify(log.mock.calls.map(c => c.arguments));
    assert.match(diagnostics, /rate_limit_exceeded/);
    assert.match(diagnostics, /429/);
    assert.match(diagnostics, /Queue scan failed/);
    assert.match(diagnostics, /Order check failed/);
    assert.doesNotMatch(diagnostics, /private@example/);
  } finally {
    log.mock.restore();
  }
  const policy = renderToStaticMarkup(<ReturnPolicy />);
  const terms = renderToStaticMarkup(<Terms />);
  assert.match(policy, /60 days of purchase/);
  assert.match(policy, /transit damage/);
  assert.match(policy, /Legally required remedies/);
  assert.match(terms, /href="\/return-policy"/);
  assert.doesNotMatch(policy + terms, /zero charge|free immediate|50% re-order|within 7 days/);
  for (const profile of Object.values(STUDIO_PROFILES)) {
    assert.ok(profile.faqItems.some(item => item.answer.includes("1–2 business days") && item.answer.includes("2–7 business days")));
    assert.doesNotMatch(JSON.stringify(profile.faqItems), /extra 24 hours|pricing.hold/i);
  }
  assert.doesNotMatch(policy + terms + renderToStaticMarkup(<OrderPolicyNotice />), /extra 24 hours|pricing.hold|supplier pricing/i);
  assert.equal(weddingReceiptMailingStatus("pricing_hold"), "Queued for preparation");
  assert.equal(renderToStaticMarkup(<SupplierClaimLink supplierId="bad&bcc=other" />), "");
  assert.match(renderToStaticMarkup(<SupplierClaimLink supplierId="hw_1" />), /mailto:contact@handwrytten.com.*hw_1/);
  console.log("Large order alerts, release exceptions, checkout and claims passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
