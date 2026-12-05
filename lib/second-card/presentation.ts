import { isCustomerPurchaseOrder } from "../customer-purchase-classification";
import { isSensitiveOccasionOrder } from "../post-purchase/sympathy";
import type { Order } from "../types";

const paidStates = new Set(["PAYMENT_RECEIVED", "DISPATCHING", "QUEUED_FOR_FULFILLMENT", "PROCESSING_HANDWRYTTEN", "MAILED", "COMPLETED"]);

/** Compute on the stored order. A shared receipt receives only the presentation decision. */
export function canWriteAnotherCard(order: Order & { fullyRefunded?: boolean; refundedAmountInCents?: number; refundStatus?: string; disputeStatus?: string }, deliveries: { parentOrderId: string; recipientId: string; state: string }[] = []): boolean {
  const amount = order.quote?.totalCents ?? order.finalAmountInCents ?? order.amountInCents;
  const capture = order.purchaseMeasurement;
  if (!isCustomerPurchaseOrder(order) || !paidStates.has(order.status) || !order.stripePaymentId ||
      (order.paymentMethod && order.paymentMethod !== "STRIPE") || !Number.isSafeInteger(amount) || amount <= 0 ||
      order.paymentMode === "local_mock" || order.isInternationalPreview || order.addressDeferred || order.address_deferred ||
      order.fulfillmentError || isSensitiveOccasionOrder(order) || order.fullyRefunded || (order.refundedAmountInCents || 0) > 0 ||
      ["partial", "full", "fully_refunded"].includes(order.refundStatus || "") || order.disputeStatus === "disputed") return false;
  if (capture && (capture.transactionId !== order.id || capture.amountInCents !== amount || capture.currency !== "USD" ||
      !["eligible", "test_payment"].includes(capture.reason) || capture.refundStatus === "fully_refunded")) return false;
  if (order.multiSend) {
    return order.fulfillmentStatus === "MULTI_SEND_COMPLETE" && order.multiSend.recipients.length > 0 &&
      order.multiSend.recipients.every(recipient => deliveries.some(delivery => delivery.parentOrderId === order.id &&
        delivery.recipientId === recipient.id && ["ACCEPTED", "MAILED"].includes(delivery.state)));
  }
  if (!order.recipientAddress?.street1?.trim()) return false;
  if (order.fulfillmentStatus === "STAGING_TEST_PAYMENT_HELD") return order.paymentMode === "stripe_test" && capture?.reason === "test_payment";
  return !order.fulfillmentStatus || paidStates.has(order.fulfillmentStatus);
}
