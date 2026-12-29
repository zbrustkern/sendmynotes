import { personalClaim, finishPersonalClaim } from "@/lib/personal-dispatch";
import { firestoreDb as db, getOrdersCollection, getImageCachePoolCollection } from "./firebase-admin";
import { isAdminCompQuoteSnapshotValid } from "./admin-comp-pricing";
import { buildSingleStepOrderPayload, submitPreparedHandwryttenOrder } from "./handwrytten";
import { orderFingerprint, supplierBusy } from "./handwrytten-pacing";
import { logIncident } from "./incident-logger";
import { isProductionInternationalEnabled, normalizeCountryCode } from "./mailing-destinations";
import { isStagingRuntime } from "./staging-runtime";
import type { HandwryttenOrderResult, Order } from "./types";

type Job = NonNullable<HandwryttenOrderResult["paced"]> & {
  kind: "paid" | "comp" | "promo";
  createdAt: number;
};
const waiting = () => db.collection("handwryttenPending");

export function ownedBySupplierQueue(order: Order) {
  return ["SUPPLIER_WAIT", "SUPPLIER_REVIEW"].includes(order.fulfillmentStatus || "");
}

// Only a locally denied POST creates a job. Never sweep arbitrary queued, failed,
// or uncertain orders. Reuse the prepared artwork without copying personal data.
export async function queueSupplierOrder(id: string, kind: Job["kind"], paced: NonNullable<HandwryttenOrderResult["paced"]>, createdAt = Date.now(), attempt?: string) {
  const ref = getOrdersCollection().doc(id);
  await db.runTransaction(async tx => {
    const order = (await tx.get(ref)).data();
    if (order?.status !== "DISPATCHING" || order.personalAttemptId !== attempt || order.handwryttenOrderId || order.multiSend) throw Error("Supplier claim changed");
    tx.create(waiting().doc(id), { ...paced, kind, createdAt });
    tx.update(ref, { status: "QUEUED_FOR_FULFILLMENT", fulfillmentStatus: "SUPPLIER_WAIT",
      fulfillmentError: "", updatedAt: Date.now(), ...(kind === "comp" ? { adminCompLifecycle: "paid_ready" } : {}) });
  });
}

async function authorized(tx: FirebaseFirestore.Transaction, id: string, order: Order, job: Job) {
  if (order.isTest || order.isInternationalPreview || order.addressDeferred || order.address_deferred ||
      order.multiSend || order.adminCompLifecycle === "review_only_held" ||
      order.paymentMode === "stripe_test" || order.paymentMode === "local_mock") return false;
  if (normalizeCountryCode(order.recipientAddress?.country || "US") !== "US" && !isProductionInternationalEnabled()) return false;
  if (job.kind === "promo") return order.paymentMethod === "PROMO_CODE" && order.amountInCents === 0;
  if (job.kind === "comp") return order.origin === "ADMIN_COMP" && order.amountInCents === 0 &&
    order.adminCompQuote && order.adminCompQuoteId === order.adminCompQuote.quoteId &&
    order.adminCompQuote.customerPayableCents === 0 && isAdminCompQuoteSnapshotValid(order.adminCompQuote);
  const pi = order.stripePaymentId;
  if (job.kind !== "paid" || !pi || !pi.startsWith("pi_")) return false;
  const facts = db.collection("financial_facts");
  const capture = (await tx.get(facts.doc("fact_cap_" + pi))).data();
  if (capture?.factType !== "capture" || capture.livemode !== true || capture.provider !== "stripe" ||
      capture.providerObjectId !== pi || capture.orderId !== id || capture.currency !== "usd" ||
      capture.amountCents <= 0 || capture.amountCents !== (order.finalAmountInCents ?? order.amountInCents)) return false;
  const adjustments = await tx.get(facts.where("paymentIntentId", "==", pi));
  return !adjustments.docs.some(d => {
    const f = d.data();
    return f.factType === "dispute" || (f.factType === "refund" && !["failed", "canceled"].includes(f.providerRefundStatus));
  });
}

function preparedParams(id: string, order: Order) {
  return { orderId: id, imageUrl: order.frontImageUrl, printedGreeting: order.printedMessage,
    handwrittenMessage: order.handwrittenNote, fontId: order.fontStyleId || "1",
    recipient: order.recipientAddress, returnAddress: order.returnAddress,
    scheduledSendDate: order.scheduledSendDate, exactMessage: false };
}

export async function serviceSupplierQueue() {
  if (isStagingRuntime() || process.env.HANDWRYTTEN_TEST_MODE === "true" ||
      !(process.env.HANDWRYTTEN_API_KEY || process.env["handwrytten-api-key"])) return;
  const first = (await waiting().orderBy("createdAt").limit(1).get()).docs[0];
  if (!first || await supplierBusy()) return;
  const id = first.id;
  const ref = getOrdersCollection().doc(id);
  const claim = await db.runTransaction(async tx => {
    const job = (await tx.get(first.ref)).data() as Job | undefined;
    if (!job || (await tx.get(db.collection("system_config").doc("operational_controls"))).data()?.fulfillment?.paused) return;
    const order = (await tx.get(ref)).data() as Order | undefined;
    if (!order || order.status !== "QUEUED_FOR_FULFILLMENT" || order.fulfillmentStatus !== "SUPPLIER_WAIT" ||
        order.handwryttenOrderId) {
      tx.delete(first.ref);
      return;
    }
    const params = preparedParams(id, order);
    let matches = false;
    try {
      matches = !!job.cardId && orderFingerprint(buildSingleStepOrderPayload(params, job.cardId, false)) === job.fingerprint;
    } catch { /* invalid or changed destination */ }
    const allowed = matches && await authorized(tx, id, order, job);
    // Consume the job before any network call. A crash requires reconciliation.
    tx.delete(first.ref);
    if (!allowed) {
      tx.update(ref, { fulfillmentStatus: "SUPPLIER_REVIEW", fulfillmentError: "Check order details and payment before sending.", updatedAt: Date.now() });
      return { held: true as const };
    }
    const active = personalClaim();
    tx.update(ref, { status: "DISPATCHING", fulfillmentStatus: "SUPPLIER_SENDING", ...active, updatedAt: Date.now() });
    return { held: false as const, order, params, job, active };
  });
  if (!claim) return;
  if (claim.held) {
    await logIncident({ type: "HANDWRYTTEN", severity: "warning", category: "OPERATOR_ACTION",
      summary: "Waiting order needs review before supplier submission.", metadata: { orderId: id } });
    return;
  }
  const { order, params, job } = claim;
  const result = await submitPreparedHandwryttenOrder(params, job.cardId);
  if (result.paced) return queueSupplierOrder(id, job.kind, result.paced, job.createdAt, claim.active.personalAttemptId);
  const comp = job.kind === "comp";
  if (!result.success || !result.order_id) {
    await finishPersonalClaim(id, claim.active.personalAttemptId, { status: "DISPATCH_UNCERTAIN", fulfillmentStatus: "SUPPLIER_UNCONFIRMED",
      fulfillmentError: result.error || "Reconcile before retrying.", ...(comp ? { adminCompLifecycle: "failed" as const } : {}) });
    await logIncident({ type: "HANDWRYTTEN", severity: "error", category: "OPERATOR_ACTION",
      summary: "Waiting supplier order needs reconciliation.", metadata: { orderId: id, details: result.details } });
    return;
  }
  await finishPersonalClaim(id, claim.active.personalAttemptId, { status: "PROCESSING_HANDWRYTTEN", handwryttenOrderId: result.order_id,
    fulfillmentStatus: comp ? "ADMIN_COMP_SUPPLIER_ACCEPTED" : "SUPPLIER_ACCEPTED", fulfillmentError: "",
    ...(comp ? { adminCompLifecycle: "supplier_accepted" as const } : {}) });
  if (job.kind === "paid") {
    const { afterPaidDispatch } = await import("./order-processor");
    await afterPaidDispatch(id, order, result, false, order.customerEmail);
  } else if (job.kind === "promo") {
    const cached = (await getImageCachePoolCollection().where("imageUrl", "==", order.frontImageUrl).limit(1).get()).docs[0];
    if (cached) await cached.ref.update({ status: "CLAIMED" });
  }
}
