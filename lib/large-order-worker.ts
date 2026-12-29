import { getResendClient } from "./email/resend";
import { firestoreDb, isFirestoreMock, ORDERS_COLLECTION } from "./firebase-admin";
import { FINANCIAL_FACTS_COLLECTION } from "./financial-ledger";
import { isStagingRuntime } from "./staging-runtime";
import { pricingHoldActive, type PricingHold } from "./large-order";

type Queue = "studio" | "multi";
type Alert = { key: string; subject: string; text: string };
type Options = { now?: () => number; send?: (alert: Alert) => Promise<void> };

function parentCollection(queue: Queue) {
  return firestoreDb.collection(queue === "studio" ? "weddingBatches" : ORDERS_COLLECTION);
}

// Provider bodies and exception text can contain private addresses and credentials.
function diagnostic(error: unknown) {
  const e = error as { name?: string; statusCode?: number; code?: string | number; message?: string };
  const tag = (value: unknown) => typeof value === "number" || (typeof value === "string" && /^[a-z0-9_-]{1,48}$/i.test(value)) ? value : undefined;
  const message = e?.message;
  return {
    name: tag(e?.name) ?? "unknown", status: tag(e?.statusCode), code: tag(e?.code),
    reason: message && ["Alert unavailable", "Email unavailable", "No email ID"].includes(message) ? message : undefined,
  };
}

async function sendAlert(alert: Alert) {
  const to = process.env.LARGE_ORDER_ALERT_EMAIL?.trim();
  if (!to || isFirestoreMock || process.env.NODE_ENV !== "production" ||
      process.env.DISABLE_LIVE_EXTERNAL_EFFECTS === "true") throw new Error("Alert unavailable");
  const client = await getResendClient();
  if (!client) throw new Error("Email unavailable");
  const result = await client.emails.send({
    from: process.env.RESEND_FROM_EMAIL || "SendMyNotes <alerts@sendmynotes.com>",
    to: [to], text: alert.text, subject: alert.subject,
  }, { idempotencyKey: alert.key, signal: AbortSignal.timeout(6000) });
  if (result.error) throw result.error;
  if (!result.data?.id) throw new Error("No email ID");
}

// A short transaction leases the alert. No provider call inside a retryable transaction.
// The same job wakes the existing queue after 24 hours, even during an email outage.
export async function servicePricingHold(queue: Queue, id: string, options: Options = {}) {
  if (isStagingRuntime() || process.env.HANDWRYTTEN_TEST_MODE === "true") return;
  const ref = parentCollection(queue).doc(id);
  const now = options.now ?? Date.now;
  const claim = await firestoreDb.runTransaction(async tx => {
    const row = (await tx.get(ref)).data();
    const hold = row?.pricingHold as PricingHold | undefined;
    const at = now();
    if (!row || !hold || hold.nextCheckAt == null || hold.nextCheckAt > at || row.paymentMode !== "live") return;
    const studio = queue === "studio";
    if (!pricingHoldActive(hold, at)) {
      // Keep the refund check due if studio materialization is still catching up.
      if (studio && !row.dispatchStatus) {
        tx.update(ref, { pricingHold: { ...hold, nextCheckAt: at + 300_000 } });
        return;
      }
      // Never override manual release, capture review, global pauses or already processed work.
      const waiting = studio ? row.dispatchStatus === "pricing_hold" : row.fulfillmentStatus === "MULTI_SEND_PRICING_HOLD";
      const update: FirebaseFirestore.DocumentData = { pricingHold: { ...hold, nextCheckAt: null } };
      if (waiting) {
        const intent = studio ? row.paymentIntentId : row.stripePaymentId;
        const missingIntent = typeof intent !== "string" || !intent.trim();
        const facts = missingIntent ? null : await tx.get(firestoreDb.collection(FINANCIAL_FACTS_COLLECTION).where("paymentIntentId", "==", intent));
        const refund = facts?.docs.some(doc => {
          const fact = doc.data();
          return fact.factType === "dispute" || (fact.factType === "refund" && !["failed", "canceled"].includes(fact.providerRefundStatus));
        });
        const review = missingIntent ? "payment" : refund || row.refundedCents > 0 || row.refundReservedCents > 0 ? "refund" : null;
        if (review) update.pricingHold.review = review;
        const reason = missingIntent ? "Missing payment reference. Reconcile before release." : "Check refunds and disputes before releasing this order.";
        if (studio) {
          update.dispatchStatus = review ? "held" : "queued";
          update.dispatchEligibleAt = review ? null : at;
          if (review) update.dispatchError = reason;
        } else {
          update.fulfillmentStatus = review ? "MULTI_SEND_HELD" : "MULTI_SEND_QUEUED";
          if (review) update.fulfillmentError = reason;
        }
        update.updatedAt = at;
      }
      tx.update(ref, update);
      return;
    }
    if (hold.notifiedAt) return;
    const attempts = hold.attempts + 1;
    tx.update(ref, { pricingHold: { ...hold, attempts, nextCheckAt: Math.min(at + 4 * 60_000, hold.until) } });
    return { attempts, until: hold.until, count: studio ? row.quote.count : row.multiSend.recipients.length };
  });
  if (!claim) return;
  const deadline = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium", timeStyle: "long", timeZone: "America/Chicago",
  }).format(claim.until);
  try {
    await (options.send ?? sendAlert)({
      key: "pricing-" + queue + "-" + id,
      subject: "Review Handwrytten pricing for " + claim.count + " cards by " + deadline,
      text: [
        "SendMyNotes received payment for " + claim.count + " cards. Order " + id + ".",
        "Check the Handwrytten account used for API orders and activate any applicable discount before " + deadline + ".",
        "https://www.handwrytten.com/pricing/",
        "The 24-hour hold ends automatically at that time. No reply is needed.",
      ].join("\n\n"),
    });
    await firestoreDb.runTransaction(async tx => {
      const hold = (await tx.get(ref)).data()?.pricingHold as PricingHold | undefined;
      if (hold?.attempts === claim.attempts && hold.nextCheckAt != null) {
        tx.update(ref, { pricingHold: { ...hold, notifiedAt: now(), nextCheckAt: hold.until } });
      }
    });
  } catch (error) {
    console.error("[Pricing hold] Founder notification not confirmed. Retry pending.", { queue, id, attempt: claim.attempts, ...diagnostic(error) });
  }
}

export async function serviceDuePricingHolds(queue: Queue, options: Options = {}) {
  if (isStagingRuntime() || process.env.HANDWRYTTEN_TEST_MODE === "true") return;
  try {
    const due = await parentCollection(queue)
      .where("pricingHold.nextCheckAt", ">", 0)
      .where("pricingHold.nextCheckAt", "<=", (options.now ?? Date.now)())
      .orderBy("pricingHold.nextCheckAt").limit(10).get();
    await Promise.all(due.docs.map(async doc => {
      try {
        await servicePricingHold(queue, doc.id, options);
      } catch (error) {
        // The transaction left the job due. Let siblings and ordinary orders continue.
        console.error("[Pricing hold] Order check failed.", { queue, id: doc.id, ...diagnostic(error) });
      }
    }));
  } catch (error) {
    console.error("[Pricing hold] Queue scan failed.", { queue, ...diagnostic(error) });
  }
}
