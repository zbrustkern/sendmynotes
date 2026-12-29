import { firestoreDb, getOrdersCollection, updateOrderStatus } from "./firebase-admin";
import { effectiveOrderEmail } from "./checkout-contact-policy";
import { sendDeferredAddressReceiptEmail, sendOrderPenningReceiptEmail } from "./email/transactional";
import type { Order } from "./types";

/** Shared atomic claim prevents webhook and contact recovery from sending twice. */
export async function claimReceiptEmailDelivery(orderId: string, candidate?: string | null): Promise<Order | null> {
  if (process.env.STAGING_REVIEW_ONLY === "true") return null;
  return firestoreDb.runTransaction(async (tx: any) => {
    const ref = getOrdersCollection().doc(orderId);
    const snapshot = await tx.get(ref);
    const order = snapshot.exists ? snapshot.data() as Order : null;
    if (!order || order.receiptEmailSentAt || order.addressDeferredEmailSentAt) return null;
    if (order.isInternationalPreview || !effectiveOrderEmail(order, candidate)) return null;
    if (order.receiptEmailDeliveryStatus === "pending" && Date.now() - (order.receiptEmailDeliveryStartedAt || 0) < 120_000) return null;
    tx.update(ref, { receiptEmailDeliveryStatus: "pending", receiptEmailDeliveryStartedAt: Date.now(), updatedAt: Date.now() });
    return { ...order, customerEmail: effectiveOrderEmail(order, candidate) };
  });
}

async function finishReceiptEmailDelivery(orderId: string, deferred: boolean, error?: string): Promise<void> {
  if (error) {
    await updateOrderStatus(orderId, { receiptEmailDeliveryStatus: "failed", receiptEmailDeliveryError: error } as any);
    return;
  }
  await updateOrderStatus(orderId, {
    receiptEmailDeliveryStatus: "sent", receiptEmailDeliveryError: "",
    ...(deferred ? { addressDeferredEmailSentAt: Date.now() } : { receiptEmailSentAt: Date.now() }),
  } as any);
}

/** Checkout, webhook and recovery share one claim, recipient choice and provider acknowledgment. */
export async function deliverPaidReceipt(orderId: string, candidate?: string | null) {
  const order = await claimReceiptEmailDelivery(orderId, candidate);
  if (!order) return;
  const deferred = Boolean(order.addressDeferred || order.address_deferred || order.status === "AWAITING_RECIPIENT_ADDRESS");
  const send = deferred ? sendDeferredAddressReceiptEmail : sendOrderPenningReceiptEmail;
  const result = await send({ order, customerEmail: order.customerEmail });
  if (!result.success) {
    const message = result.error || "Receipt delivery failed.";
    await finishReceiptEmailDelivery(orderId, deferred, message);
    throw new Error(message);
  }
  await finishReceiptEmailDelivery(orderId, deferred);
}
