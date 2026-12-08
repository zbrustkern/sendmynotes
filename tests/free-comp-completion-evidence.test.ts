import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";

async function main() {
  Object.assign(process.env, {
    NODE_ENV: "test",
    SMN_TEST_DATA_DIR: mkdtempSync(join(tmpdir(), "free-comp-completion-")),
    STAGING_REVIEW_ONLY: "true",
  });
  for (const key of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "K_SERVICE", "FIREBASE_CONFIG", "GOOGLE_CLOUD_PROJECT", "RESEND_API_KEY"]) delete process.env[key];
  const { firestoreDb: db, isFirestoreMock, getOrdersCollection, saveDiscountCode } = await import("../lib/firebase-admin");
  assert.ok(isFirestoreMock);
  globalThis.fetch = async () => { throw new Error("Network calls are forbidden in this fixture."); };
  const { setStripeClientFactoryForTests } = await import("../lib/stripe");
  setStripeClientFactoryForTests(() => { throw new Error("Stripe calls are forbidden in this fixture."); });
  const { POST: completeFree } = await import("../app/api/checkout/complete-free-order/route");
  const { issueOfferPriceQuote, reserveOfferForCheckout } = await import("../lib/offer-engine");
  const { issueAdminCompQuote } = await import("../lib/admin-comp-pricing");
  const { createAdminCompOrder } = await import("../lib/admin-comp-service");
  const orders = getOrdersCollection();
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    await db.collection("system_config").doc("operational_controls").set({ fulfillment: { paused: true, version: 1 } });
    await saveDiscountCode({ id: "COMPLETION100", code: "COMPLETION100", type: "PERCENTAGE", value: 100,
      description: "Local completion fixture", isActive: true, usedCount: 0, totalDiscountGivenCents: 0, createdAt: now, updatedAt: now });
    const address = { firstName: "Pat", lastName: "Example", street1: "1 Main St", city: "Chicago", state: "IL", zip: "60601", country: "US" };
    async function seedFree(id: string, overrides: Record<string, unknown> = {}) {
      const issued = await issueOfferPriceQuote({ code: "COMPLETION100" });
      assert.equal(issued.valid, true);
      const quoteId = issued.quote!.quoteId;
      await orders.doc(id).set({ id, status: "PENDING_PAYMENT", viewToken: `token_${id}`,
        amountInCents: 0, finalAmountInCents: 0, discountAmountInCents: 900, discountCode: "COMPLETION100", quoteId,
        quote: { countryCode: "US", totalCents: 0, discountCents: 900 }, paymentMethod: "PROMO_CODE",
        recipientAddress: address, returnAddress: address, frontImageUrl: "https://example.invalid/card.png",
        handwrittenNote: "Thank you.", printedMessage: "", fontStyleId: "1", customerEmail: "",
        createdAt: now - 86400_000, updatedAt: now - 1000, ...overrides });
      const held = await reserveOfferForCheckout({ code: "COMPLETION100", orderId: id, sessionId: `session_${id}`, quoteId });
      assert.equal(held.reserved, true, held.error);
      return orders.doc(id);
    }
    const post = (id: string, extra = {}) => completeFree(new NextRequest("http://localhost/api/checkout/complete-free-order", {
      method: "POST", body: JSON.stringify({ orderId: id, viewToken: `token_${id}`, ...extra }),
    }));

    // A non-test free checkout can complete while supplier submission is paused.
    const queued = await seedFree("free_queued");
    const completedAt = now;
    assert.equal((await post(queued.id)).status, 200);
    assert.equal((await queued.get()).data()?.status, "QUEUED_FOR_FULFILLMENT");
    assert.equal((await queued.get()).data()?.completedAt, completedAt);
    now += 1000;
    assert.equal((await post(queued.id, { completedAt: now + 999999 })).status, 200);
    assert.equal((await queued.get()).data()?.completedAt, completedAt, "queued retry and client input cannot move completion day");
    assert.equal((await queued.get()).data()?.updatedAt, now, "mutable update time can advance independently");

    const testOrder = await seedFree("free_test", { isTest: true });
    const testCompletedAt = now;
    assert.equal((await post(testOrder.id)).status, 200);
    assert.equal((await testOrder.get()).data()?.status, "PROCESSING_HANDWRYTTEN");
    assert.equal((await testOrder.get()).data()?.completedAt, testCompletedAt);
    now += 1000;
    assert.equal((await (await post(testOrder.id)).json()).alreadyProcessed, true);
    assert.equal((await testOrder.get()).data()?.completedAt, testCompletedAt);

    const rejected = await seedFree("free_rejected");
    await rejected.update({ quoteId: "missing_authoritative_quote" });
    assert.equal((await post(rejected.id)).status, 400);
    assert.equal((await rejected.get()).data()?.completedAt, undefined, "failed redemption cannot complete a draft");
    const payable = await seedFree("free_payable", { amountInCents: 900, finalAmountInCents: 900 });
    assert.equal((await post(payable.id)).status, 400);
    assert.equal((await payable.get()).data()?.completedAt, undefined);

    // Do not manufacture today's completion time for legacy terminal orders.
    for (const status of ["PROCESSING_HANDWRYTTEN", "AWAITING_RECIPIENT_ADDRESS", "DISPATCH_UNCERTAIN"]) {
      const legacy = await seedFree(`legacy_${status}`, { status });
      assert.equal((await post(legacy.id)).status, status === "DISPATCH_UNCERTAIN" ? 409 : 200);
      assert.equal((await legacy.get()).data()?.completedAt, undefined);
    }

    const actor = "fixture-admin@example.invalid";
    const compRequest = (quoteId: string, idempotencyKey: string) => ({
      quoteId, idempotencyKey, frontImageAssetId: "preset:thank-you-botanical", handwrittenNote: "Thank you.",
      fontStyleId: "1", recipientAddress: address, returnAddress: address,
    });
    for (const reviewOnly of [true, false]) {
      process.env.STAGING_REVIEW_ONLY = String(reviewOnly);
      const quote = await issueAdminCompQuote({ mode: "full_comp", destinationCountryCode: "US", reason: "Local completion fixture" }, actor);
      const request = compRequest(quote.quoteId, `completion-comp-${reviewOnly}`);
      const compCompletedAt = now;
      const first = await createAdminCompOrder(request, actor);
      const ref = orders.doc(first.response.orderId);
      assert.equal((await ref.get()).data()?.completedAt, compCompletedAt);
      assert.equal((await ref.get()).data()?.status, reviewOnly ? "PAYMENT_RECEIVED" : "QUEUED_FOR_FULFILLMENT");
      now += 1000;
      await ref.update({ updatedAt: now });
      const retry = await createAdminCompOrder(request, actor);
      assert.equal(retry.duplicate, true);
      assert.equal(retry.response.orderId, first.response.orderId);
      assert.equal((await ref.get()).data()?.completedAt, compCompletedAt);
      await assert.rejects(createAdminCompOrder({ ...request, handwrittenNote: "Changed" }, actor), /different order content/);
      assert.equal((await ref.get()).data()?.completedAt, compCompletedAt);
    }
    for (const reviewOnly of [true, false]) {
      process.env.STAGING_REVIEW_ONLY = String(reviewOnly);
      const quote = await issueAdminCompQuote({ mode: "individual_adjustments", destinationCountryCode: "US",
        adjustments: [{ lineId: "card_a2", waivedCents: 200 }], reason: "Unpaid completion fixture" }, actor);
      const result = await createAdminCompOrder(compRequest(quote.quoteId, `completion-unpaid-${reviewOnly}`), actor);
      const unpaid = (await orders.doc(result.response.orderId).get()).data()!;
      assert.equal(unpaid.status, "PENDING_PAYMENT");
      assert.equal(unpaid.completedAt, undefined, "positive-balance comp drafts are not completed exclusions");
    }
    console.log("Free/comp completion evidence passed: accepted/held/queued, retries, rejected drafts, unpaid comps and legacy timestamps.");
  } finally {
    Date.now = realNow;
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
