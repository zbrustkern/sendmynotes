import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Stripe from "stripe";
import type { SecondCardSession } from "../lib/second-card/policy";

async function main() {
  // This fixture takes checkout through the local provider and in-memory ledger only.
  for (const key of Object.keys(process.env)) if (/FIREBASE|GOOGLE|GCLOUD|K_SERVICE|STRIPE|HANDWRYTTEN|RESEND/.test(key)) delete process.env[key];
  Object.assign(process.env, { NODE_ENV: "test", ALLOW_LOCAL_MOCK_PAYMENTS: "true", SMN_TEST_DATA_DIR: mkdtempSync(join(tmpdir(), "smn-second-checkout-")) });
  const { NextRequest, NextResponse } = await import("next/server");
  const { firestoreDb: db, getOrdersCollection, getOrderById, isFirestoreMock } = await import("../lib/firebase-admin");
  assert.ok(isFirestoreMock);
  Object.assign(process.env, { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "sendmynotes-staging", STAGING_REVIEW_ONLY: "true" });
  const { POST: checkout } = await import("../app/api/checkout/create-intent/route");
  const { claimReceiptEmailDelivery } = await import("../lib/receipt-email-delivery");
  const { POST: confirm } = await import("../app/api/checkout/confirm-order/route");
  const { POST: contact } = await import("../app/api/checkout/contact/route");
  const { setStripeClientFactoryForTests } = await import("../lib/stripe");
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_local_fixture_only", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_local_fixture_only" });
  type FixtureIntent = { id: string; status: string; amount: number; amount_received: number; currency: string;
    livemode: false; metadata: Record<string, string>; client_secret: string };
  const intents = new Map<string, FixtureIntent>();
  setStripeClientFactoryForTests(() => ({
    paymentIntents: {
      create: async (params: { amount: number; metadata: Record<string, string>; currency: string }) => {
        const id = "pi_" + params.metadata.orderId;
        const intent: FixtureIntent = { ...params, id, status: "requires_payment_method", amount_received: 0, livemode: false, client_secret: "secret_fixture_" + id };
        intents.set(id, intent);
        return intent;
      },
      retrieve: async (id: string) => intents.get(id),
      update: async (id: string, data: { metadata?: Record<string, string> }) => {
        const intent = intents.get(id)!;
        Object.assign(intent.metadata, data.metadata);
        return intent;
      },
    },
  } as unknown as Stripe));
  const { POST: preview } = await import("../app/api/discount/validate/route");
  const { attachSecondCardSession } = await import("../lib/second-card/session");
  const { secondCardPolicy, SECOND_CARD_SESSIONS } = await import("../lib/second-card/policy");
  const { PROMOTION_CAMPAIGNS, PROMOTION_CODES, PROMOTION_POLICIES } = await import("../lib/promotions-v2-store");
  const { offerCutoverRef } = await import("../lib/offer-balances");
  const { getActiveOfferReservation } = await import("../lib/offer-engine");
  const { updateFeatureFlag, FEATURE_FLAG_KEYS } = await import("../lib/feature-flags");
  await offerCutoverRef().set({ state: "active", cutoverAt: Date.now() - 1000 });
  await updateFeatureFlag(FEATURE_FLAG_KEYS.MULTI_SEND, true);

  const address = { firstName: "Taylor", lastName: "Test", street1: "123 Main St", city: "Chicago", state: "IL", zip: "60601", country: "US" };
  function makeOrder() {
    return { checkoutDraftKey: randomBytes(24).toString("hex"), frontImageUrl: "/presets/thank-you-botanical.jpg", handwrittenNote: "Thank you.",
      recipientAddress: address, returnAddress: address, contactPolicyVersion: 1, secondCard: "offer" };
  }
  async function seed(mode: SecondCardSession["mode"]) {
    const now = Date.now();
    const sourceOrderId = "order_" + randomBytes(16).toString("hex");
    const session: SecondCardSession = { sourceOrderId, mode, scope: "staging_test", buyerKey: "fixture", issuedAt: now, expiresAt: now + 600_000 };
    await getOrdersCollection().doc(sourceOrderId).set({ id: sourceOrderId, createdAt: now - 1000, status: "PAYMENT_RECEIVED", amountInCents: 900,
      customerEmail: "fictional@example.test", paymentMode: "stripe_test", isTest: true, stripePaymentId: "pi_fixture", paymentMethod: "STRIPE", recipientAddress: address,
      purchaseMeasurement: { transactionId: sourceOrderId, currency: "USD", amountInCents: 900, verifiedAt: now, reason: "test_payment" } });
    await db.collection("financial_facts").doc("fact_cap_pi_fixture").set({ factType: "capture", currency: "usd", provider: "stripe", paymentIntentId: "pi_fixture",
      providerObjectId: "pi_fixture", orderId: sourceOrderId, amountCents: 900, livemode: false, occurredAtBasis:"provider_reported", occurredAt: now });
    if (mode === "offer") {
      session.campaignId = "second_card_" + randomBytes(16).toString("hex");
      session.codeId = "private_" + randomBytes(32).toString("hex");
      const policy = secondCardPolicy(session.campaignId, now, session.expiresAt);
      await db.collection(PROMOTION_CAMPAIGNS).doc(session.campaignId).set({ id: session.campaignId, status: "active", revision: 1, policyVersionId: policy.id, maxUses: 1, budgetCents: 200 });
      await db.collection(PROMOTION_POLICIES).doc(policy.id).set(policy);
      await db.collection(PROMOTION_CODES).doc(session.codeId).set({ id: session.codeId, campaignId: session.campaignId, distribution: "private", maxUses: 1, budgetCents: 200 });
    }
    await db.collection(SECOND_CARD_SESSIONS).doc(sourceOrderId).set(session);
    const response = NextResponse.json({});
    attachSecondCardSession(response, session);
    return { session, cookie: response.headers.get("set-cookie")!.split(";")[0] };
  }
  function request(payload: object, cookie = "") {
    return new NextRequest("http://localhost/api/checkout", { method: "POST", headers: { origin: "http://localhost", host: "localhost", cookie }, body: JSON.stringify(payload) });
  }
  const denied = await checkout(request(makeOrder()));
  assert.equal(denied.status, 400);
  assert.equal((await denied.json()).reason, "second_card_unavailable");

  for (const quantity of [1, 2]) {
    const { session, cookie } = await seed("offer");
    const input = makeOrder();
    const recipients = [1, 2].map(i => ({ id: "r" + i, address: { ...address, firstName: "Sender" + i, street1: i + " Main St" }, greeting: { mode: "inherit" } }));
    const priceSpec = quantity === 1 ? { country: "US" } : { workflow: "multisend", recipients: recipients.map(r => ({ id: r.id, country: "US" })) };
    const price = await (await preview(request({ action: "price", secondCard: "offer", ...priceSpec }, cookie))).json();
    const expected = quantity * 900 - 200;
    assert.equal(price.price?.totalCents, expected, JSON.stringify(price));
    assert.equal(price.price.discountCents, 200);
    assert.equal(price.code, undefined);
    const explicit = await preview(request({ action: "price", secondCard: "offer", code: "OTHER", ...priceSpec }, cookie));
    assert.equal(explicit.status, 400, "explicit promo cannot silently stack or claim the thank-you");
    const checkoutId = randomUUID();
    const payload = quantity === 1 ? input : { ...input, multiSend: { version: 1, checkoutId,
      note: { salutation: "", text: "Thank you.", signOff: "", style: "hwDavid" }, recipients } };
    const response = await checkout(request(payload, cookie));
    const saved = await response.json();
    assert.equal(response.status, 200, JSON.stringify(saved));
    assert.equal(saved.amountInCents, expected);
    assert.equal(saved.discountCode, undefined, "private grant ID stays server-side");
    const fresh = await getOrderById(saved.orderId);
    assert.equal(fresh?.secondCardSourceOrderId, session.sourceOrderId);
    assert.equal(fresh?.secondCardMode, "offer");
    assert.equal(fresh?.discountAmountInCents, 200);
    assert.equal(fresh?.checkoutPrice?.lines.reduce((sum, l) => sum + l.netCents, 0), expected);
    const receiptCookie = response.headers.get("set-cookie")?.split(";")[0] || "";
    const retry = await checkout(request(payload, cookie + (receiptCookie ? "; " + receiptCookie : "")));
    assert.equal((await retry.json()).paymentIntentId, saved.paymentIntentId, "same checkout reuses the reserved quote/intent");
    const another = await checkout(request(makeOrder(), cookie));
    assert.ok(another.status >= 400, "second simultaneous checkout cannot use one grant twice");
    const hold = await getActiveOfferReservation(saved.orderId);
    assert.ok(hold && fresh?.discountCode && fresh.checkoutPaymentRequest);
    const proof = { orderId: saved.orderId, viewToken: saved.viewToken };
    assert.equal((await contact(request({ ...proof, customerEmail: "" }))).status, 200);
    const intent = intents.get(saved.paymentIntentId)!;
    intent.amount_received = intent.amount;
    intent.status = "succeeded";
    const verify = { ...proof, paymentIntentId: intent.id, verifyOnly: quantity === 1 };
    const paid = await confirm(request(verify));
    const verified = await paid.json();
    assert.equal(paid.status, 200, JSON.stringify(verified));
    assert.equal(verified.purchaseMeasurement.amountInCents, expected);
    assert.equal(verified.purchaseMeasurement.reason, "test_payment");
    assert.equal((await getOrderById(saved.orderId))?.fulfillmentStatus, quantity === 1 ? "STAGING_TEST_PAYMENT_HELD" : "MULTI_SEND_HELD");
    assert.equal(await claimReceiptEmailDelivery(saved.orderId), null, "staging checkout and webhook cannot dispatch a receipt");
    assert.equal((await confirm(request(verify))).status, 200, "capture retry remains idempotent");
    const consumed = (await db.collection("offer_redemptions").doc("redemption_" + saved.orderId).get()).data();
    assert.equal(consumed?.verifiedCaptureId, intent.id);
    assert.equal(await getActiveOfferReservation(saved.orderId), null, "settled quote has no active hold");
    assert.ok((await checkout(request(makeOrder(), cookie))).status >= 400);
  }
  const { cookie, session } = await seed("baseline");
  const baseline = await checkout(request({ ...makeOrder(), secondCard: "baseline" }, cookie));
  const ordinary = await baseline.json();
  assert.equal(ordinary.amountInCents, 900);
  assert.equal((await getOrderById(ordinary.orderId))?.secondCardSourceOrderId, session.sourceOrderId);
  assert.equal((await getOrderById(ordinary.orderId))?.secondCardMode, "baseline");
  console.log("Second-card single and multi-send pricing, signed session, amount display, immutable retries, capture settlement, one-use limits and the baseline path passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
