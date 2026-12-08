import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Stripe from "stripe";
import { NextRequest } from "next/server";

async function main() {
  Object.assign(process.env, {
    NODE_ENV: "test",
    SMN_TEST_DATA_DIR: mkdtempSync(join(tmpdir(), "studio-refund-evidence-")),
    STAGING_REVIEW_ONLY: "true",
    STRIPE_SECRET_KEY: "sk_test_refund_evidence_fixture",
    STRIPE_PUBLISHABLE_KEY: "pk_test_refund_evidence_fixture",
    STRIPE_WEBHOOK_SECRET: "whsec_refund_evidence_fixture",
  });
  for (const key of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "K_SERVICE", "FIREBASE_CONFIG", "GOOGLE_CLOUD_PROJECT", "TEST_BYPASS_WEBHOOK_SIGNATURE", "stripe-webhook-secret"]) delete process.env[key];
  const { firestoreDb: db, isFirestoreMock } = await import("../lib/firebase-admin");
  assert.ok(isFirestoreMock);
  globalThis.fetch = async () => { throw new Error("Network calls are forbidden in this fixture."); };
  const signer = new Stripe(process.env.STRIPE_SECRET_KEY!);
  const { setStripeClientFactoryForTests } = await import("../lib/stripe");
  // Only local signature operations are available; provider API calls fail.
  setStripeClientFactoryForTests(() => ({ webhooks: signer.webhooks }) as Stripe);
  const { POST: webhook } = await import("../app/api/webhooks/stripe/route");
  const { applyWeddingRefund, reserveWeddingRefund } = await import("../lib/wedding/refunds");
  const { recordPaymentCaptureFact, FINANCIAL_FACTS_COLLECTION } = await import("../lib/financial-ledger");
  const facts = db.collection(FINANCIAL_FACTS_COLLECTION);
  const providerTime = 1_798_797_600;
  let eventNumber = 0;

  async function send(type: string, refund: Stripe.Refund, eventId = `evt_evidence_${++eventNumber}`) {
    const object = type === "charge.refunded" ? {
      id: typeof refund.charge === "string" ? refund.charge : refund.charge?.id,
      payment_intent: refund.payment_intent, currency: "usd", livemode: false,
      created: providerTime - 86400, amount_refunded: refund.amount,
      refunds: { data: [refund], has_more: false }, metadata: {},
    } : refund;
    const payload = JSON.stringify({ id: eventId, type, livemode: false, created: providerTime + 3600, data: { object } });
    return webhook(new NextRequest("http://localhost/api/webhooks/stripe", {
      method: "POST", body: payload,
      headers: { "stripe-signature": signer.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! }) },
    }));
  }

  async function fixture(suffix: string, expanded: boolean) {
    const batchId = `wb_evidence_${suffix}`, intentId = `pi_evidence_${suffix}`, chargeId = `ch_evidence_${suffix}`;
    const batch = db.collection("weddingBatches").doc(batchId);
    await batch.set({ id: batchId, projectId: `project_${suffix}`, status: "held", paymentIntentId: intentId,
      paymentMode: "stripe_test", capturedCents: 900, refundedCents: 0, refundReservedCents: 0 });
    await batch.collection("cards").doc("household").set({ line: { totalCents: 900 } });
    await db.collection("weddingProjects").doc(`project_${suffix}`).collection("households").doc("household").set({});
    await recordPaymentCaptureFact({ paymentIntentId: intentId, operationId: batchId, amountCents: 900, livemode: false });
    const job = await reserveWeddingRefund(batchId, "household", "request", "fixture-admin");
    const refund = {
      id: `re_evidence_${suffix}`, amount: 900, currency: "usd", status: "succeeded", created: providerTime,
      charge: expanded ? { id: chargeId } : chargeId,
      payment_intent: expanded ? { id: intentId } : intentId,
      metadata: { weddingRefundId: job.id, weddingBatchId: batchId },
    } as unknown as Stripe.Refund;
    return { batch, job, refund, intentId, chargeId };
  }

  for (const first of ["studio", "webhook"]) {
    for (const type of ["refund.created", "charge.refunded"]) {
      for (const expanded of [false, true]) {
        const suffix = `${first}_${type.replace(".", "_")}_${expanded}`;
        const { batch, job, refund, intentId, chargeId } = await fixture(suffix, expanded);
        const apply = () => applyWeddingRefund(refund);
        if (first === "studio") await apply();
        // Generic provider evidence can arrive before the studio callback;
        // metadata-bearing refund callbacks route directly to applyWeddingRefund.
        assert.equal((await send(type, { ...refund, metadata: {} })).status, 200);
        if (first === "webhook") {
          assert.equal((await db.collection("weddingRefunds").doc(job.id).get()).data()?.status, "reserved");
          await apply();
        }
        const original = (await facts.doc(`fact_ref_${refund.id}`).get()).data()!;
        assert.equal(original.relatedChargeId, chargeId);
        assert.equal(original.paymentIntentId, intentId);
        assert.equal(original.occurredAt, providerTime * 1000, "provider time survives either writer order");
        assert.equal(original.providerRefundStatus, "succeeded");
        await apply();
        const replayId = `evt_replay_${suffix}`;
        assert.equal((await send("refund.updated", refund, replayId)).status, 200);
        assert.equal((await (await send("refund.updated", refund, replayId)).json()).duplicate, true);
        assert.equal((await send("charge.refunded", refund)).status, 200);
        assert.deepEqual((await facts.doc(`fact_ref_${refund.id}`).get()).data(), original);
        assert.equal((await facts.where("providerObjectId", "==", refund.id).get()).size, 1);
        assert.equal((await batch.get()).data()?.refundedCents, 900);
        assert.equal((await batch.get()).data()?.refundReservedCents, 0);
        assert.equal((await db.collection("weddingRefunds").doc(job.id).get()).data()?.ledgerPending, false);
        await assert.rejects(applyWeddingRefund({ ...refund, charge: "ch_conflicting" }), /immutable linked refund fact/);
        assert.deepEqual((await facts.doc(`fact_ref_${refund.id}`).get()).data(), original);
      }
    }
  }

  const pending = await fixture("pending", false);
  await applyWeddingRefund({ ...pending.refund, status: "pending" });
  assert.equal((await facts.doc(`fact_ref_${pending.refund.id}`).get()).exists, false);
  assert.equal((await send("refund.created", { ...pending.refund, status: "pending", metadata: {} })).status, 200);
  await applyWeddingRefund(pending.refund);
  assert.equal((await send("refund.updated", pending.refund)).status, 200);
  const settled = (await facts.doc(`fact_ref_${pending.refund.id}`).get()).data()!;
  assert.equal(settled.providerRefundStatus, "succeeded");
  assert.equal(settled.occurredAt, providerTime * 1000);

  const failed = await fixture("failed", false);
  await applyWeddingRefund({ ...failed.refund, status: "failed" });
  assert.equal((await facts.doc(`fact_ref_${failed.refund.id}`).get()).exists, false);
  assert.equal((await failed.batch.get()).data()?.refundedCents, 0);

  // Legacy missing-charge evidence must remain visible for reconciliation,
  // rather than weakening the immutable ledger comparison or silently repairing it.
  const legacy = await fixture("legacy", false);
  assert.equal((await send("charge.refunded", legacy.refund)).status, 200);
  const ref = facts.doc(`fact_ref_${legacy.refund.id}`);
  const { relatedChargeId: _charge, ...oldFact } = (await ref.get()).data()!;
  await ref.set(oldFact);
  await assert.rejects(applyWeddingRefund(legacy.refund), /immutable linked refund fact/);
  assert.equal((await db.collection("weddingRefunds").doc(legacy.job.id).get()).data()?.ledgerPending, true);
  assert.equal((await send("refund.updated", legacy.refund)).status, 500);
  assert.deepEqual((await ref.get()).data(), oldFact);
  console.log("Studio refund evidence: 8 writer-order/reference-shape cases, pending/failed, replay and legacy conflict checks passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
