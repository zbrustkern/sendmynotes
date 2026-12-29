import { randomUUID } from "node:crypto";
import { firestoreDb as db, getOrdersCollection, sanitizeFirestoreData } from "./firebase-admin";
import { logIncident } from "./incident-logger";
import { isStagingRuntime } from "./staging-runtime";
import type { Order } from "./types";

export function personalClaim() {
  return { personalAttemptId: randomUUID(), dispatchStartedAt: Date.now() };
}

const expired = {
  status: "DISPATCH_UNCERTAIN" as const,
  fulfillmentStatus: "SUPPLIER_UNCONFIRMED",
  fulfillmentError: "Supplier claim expired. Confirm the outcome before any further action.",
  personalReviewPending: true,
};

// A worker may return after the sweep. Accept its ID only for that exact claim.
// A changed owner or conflicting ID requires investigation, never another POST.
export async function finishPersonalClaim(id: string, attempt: string | undefined, patch: Partial<Order>) {
  const ref = getOrdersCollection().doc(id);
  const saved = await db.runTransaction(async tx => {
    const order = (await tx.get(ref)).data() as Order | undefined;
    if (!order || !attempt || attempt !== order.personalAttemptId || order.multiSend ||
        order.handwryttenOrderId || !["DISPATCHING", "DISPATCH_UNCERTAIN"].includes(order.status) ||
        (order.status === "DISPATCH_UNCERTAIN" && !patch.handwryttenOrderId)) {
      if (patch.handwryttenOrderId && order?.handwryttenOrderId !== patch.handwryttenOrderId && attempt) {
        tx.set(db.collection("personalLateResults").doc(attempt), {
          orderId: id, supplierOrderId: patch.handwryttenOrderId, observedAt: Date.now(),
        });
      }
      return false;
    }
    const update = sanitizeFirestoreData({ ...patch, updatedAt: Date.now(),
      ...(patch.handwryttenOrderId ? { personalReviewPending: false, fulfillmentError: "",
        fulfillmentStatus: patch.fulfillmentStatus || "SUPPLIER_ACCEPTED" } : {}),
    });
    const { repairChangedOrder } = await import("./second-card/history-migration");
    await repairChangedOrder(tx, order, { ...order, ...update });
    tx.update(ref, update);
    return true;
  });
  if (!saved) {
    await logIncident({ type:"HANDWRYTTEN", severity:"error", category:"OPERATOR_ACTION",
      summary:"Personal supplier result arrived after the claim changed. Reconcile before retrying.",
      metadata:{ orderId:id, operationId:attempt, groupingKey:"late-personal/" + attempt } });
    throw Error("Supplier claim changed. Check the recorded outcome.");
  }
}

export function expiredPersonalClaim() {
  return { ...expired, updatedAt: Date.now() };
}

// Rotate over active claims, including old documents without a start time.
// Queue removal is final. Neither recovery nor the alert path can enqueue mail.
export async function sweepPersonalClaims(now = Date.now()) {
  if (isStagingRuntime() || process.env.HANDWRYTTEN_TEST_MODE === "true") return;
  const orders = getOrdersCollection();
  const checkpoint = db.collection("system_config").doc("personal_claim_review");
  const after = (await checkpoint.get()).data()?.after;
  const query = orders.where("status","==","DISPATCHING").orderBy("__name__").limit(26);
  const page = await (after ? query.startAfter(after) : query).get();
  for (const doc of page.docs.slice(0,25)) {
    const prior = doc.data();
    await db.runTransaction(async tx => {
      const live = (await tx.get(doc.ref)).data();
      if (!live || live.status !== "DISPATCHING" || live.multiSend || live.isTest ||
          live.handwryttenOrderId || live.personalAttemptId !== prior.personalAttemptId ||
          live.dispatchStartedAt !== prior.dispatchStartedAt) return;
      if (Number.isSafeInteger(live.dispatchStartedAt) && live.dispatchStartedAt > now - 300_000) return;
      tx.update(doc.ref, expiredPersonalClaim());
    });
  }
  await checkpoint.set({ after: page.size > 25 ? page.docs[24].id : null, checkedAt: now });
  // Persist the pending signal before attempting notification. Incident grouping
  // deduplicates overlapping sweeps and a crash after logging.
  const pending = await orders.where("personalReviewPending","==",true).limit(25).get();
  for (const doc of pending.docs) {
    const row = doc.data();
    const key = "expired-personal/" + doc.id + "/" + (row.personalAttemptId || row.dispatchStartedAt || "legacy");
    await logIncident({ type:"HANDWRYTTEN", severity:"error", category:"OPERATOR_ACTION",
      summary:"Personal supplier submission needs confirmation. Do not resend.",
      metadata:{orderId:doc.id, groupingKey:key, operationId:key} });
    await db.runTransaction(async tx => {
      const live = (await tx.get(doc.ref)).data();
      if (live?.personalReviewPending && live.personalAttemptId === row.personalAttemptId &&
          live.dispatchStartedAt === row.dispatchStartedAt) tx.update(doc.ref, { personalReviewPending:false });
    });
  }
}
