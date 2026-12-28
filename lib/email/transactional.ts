import { resend } from "./resend";
import type { Order } from "@/lib/types";
import { calculateDeliveryEstimate } from "@/lib/delivery-estimate";
import { createOrderReadToken } from "@/lib/order-access-credentials";
import { deferredAddressPath, privateOrderPath } from "@/lib/order-tracking-links";
import {
  domesticTransit, internationalTransit, preparation, receiptDate, renderReceipt,
  RECEIPT_FROM, RECEIPT_REPLY_TO, usd,
} from "./receipt";

type ReceiptPayload = ReturnType<typeof renderReceipt> & { from: string; replyTo: string; to: string[] };
type ReceiptSender = (payload: ReceiptPayload) => Promise<{
  data?: { id?: string | null } | null;
  error?: { message?: string } | null;
}>;
type ReceiptKind = "payment" | "address-needed" | "address-received";
type ReceiptOrder = Order & { refundStatus?: string; refundedAmountInCents?: number };
export interface SendOrderPenningReceiptParams { order: ReceiptOrder; customerEmail: string }
export type SendDeferredAddressReceiptParams = SendOrderPenningReceiptParams & { manualResend?: boolean };

function deliveryTiming(order: Order, international: boolean, waiting: boolean) {
  const schedule = order.scheduledSendDate;
  if (waiting) return "After you add the address, preparation usually takes 1–2 business days. " + domesticTransit;
  const estimate = calculateDeliveryEstimate(schedule);
  if (estimate.isScheduled) {
    return `Requested mailing date · ${schedule}. ` + (international
      ? internationalTransit : `Estimated U.S. arrival · ${estimate.formattedRange}.`);
  }
  return international ? `${preparation} ${internationalTransit}`
    : `${preparation} ${domesticTransit} Estimated arrival · ${estimate.formattedRange}.`;
}

export function buildOrderReceipt(order: ReceiptOrder, kind: ReceiptKind, appUrl: string) {
  const reference = order.id.replace(/^order_/, "").slice(0, 8).toUpperCase();
  const readToken = order.viewToken && createOrderReadToken(order.id, order.viewToken);
  const action = readToken ? { label: "View my order", url: new URL(privateOrderPath(order.id, readToken), appUrl).href } : undefined;
  const count = order.multiSend?.recipients.length || 1;
  const quote = order.multiSend?.quote ?? order.quote;
  const country = quote?.countryCode || order.recipientAddress?.country || "US";
  const international = !["US", "USA", "UNITED STATES"].includes(country.toUpperCase()) || Boolean(quote?.internationalSurchargeCents);
  const total = order.purchaseMeasurement?.amountInCents ?? quote?.totalCents ?? order.finalAmountInCents ?? order.amountInCents;
  const savings = quote?.discountCents ?? order.discountAmountInCents ?? 0;
  const full = order.purchaseMeasurement?.refundStatus === "fully_refunded" ||
    ["full", "fully_refunded"].includes(order.refundStatus || "");
  const refund = full ? total : Math.min(total, Math.max(0, order.refundedAmountInCents || 0));
  const refunded = refund > 0 || order.refundStatus === "partial";
  const review = Boolean(order.fulfillmentError || ["FAILED", "DISPATCH_UNCERTAIN"].includes(order.status) ||
    (order.fulfillmentStatus !== "MULTI_SEND_PRICING_HOLD" &&
      /HOLD|HELD|PAUSED|FAILED|REJECTED|CHECKING|UNCERTAIN|PARTIAL|REQUIRED/.test(order.fulfillmentStatus || "")));
  const statusNote = action ? "Please check your order for the latest mailing status." : "Please contact us for the latest mailing status.";
  if (kind === "address-received") {
    return renderReceipt({
      subject: `Address received for your card (#${reference})`,
      status: "Address received", heading: "We’ve saved the mailing address.",
      preview: "There’s no additional charge for adding the address.",
      intro: "There’s no additional charge for adding the address." + (review ? " " + statusNote : ""),
      timing: review || refunded || order.status === "MAILED" ? undefined : deliveryTiming(order, international, false),
      reference, action,
    });
  }

  const waiting = !refunded && !review && kind === "address-needed";
  const addressUrl = waiting && order.viewToken ? new URL(deferredAddressPath(order.id, order.viewToken), appUrl).href : undefined;
  const cards = count === 1 ? "1 card" : `${count} cards`;
  const test = order.paymentMode === "stripe_test" || order.paymentMode === "local_mock";
  const status = test ? "Test payment received" : refunded ? "Refund update" : total ? "Payment received" : "Order confirmed";
  const heading = refunded ? (refund === total ? "Your payment was refunded." : "Part of your payment was refunded.")
    : review ? "Your order needs attention."
    : waiting ? "We’ve saved your note."
    : count > 1 ? `Your ${count} cards are confirmed.` : "Your note is in good hands.";
  const intro = refunded ? "Your original order details are below."
    : review ? statusNote
    : waiting ? (addressUrl ? "Add the mailing address when you have it so we can prepare your card." : "Please contact us for help adding the mailing address.")
    : order.status === "MAILED" ? "See your order for mailing details."
    : count > 1 ? "We’ll write each note in real ink and mail each card separately."
    : "We’ll write your words in real ink, address the envelope and take care of the postage.";
  return renderReceipt({
    subject: `${waiting ? "Add a mailing address for your card" : "Your SendMyNotes card receipt"} (#${reference})`,
    preview: refunded || review || test || !total ? `${status} · ${heading}` : `${usd(total)} paid. ${waiting ? "Your card is waiting for an address." : cards + ", mailing included."}`,
    status, heading, intro, reference, action, addressUrl, total, refund,
    date: receiptDate(order.deferredPaymentVerifiedAt ?? order.purchaseMeasurement?.verifiedAt),
    details: [
      `${cards} · ${international ? "International" : "U.S."} mailing included`,
      ...(savings > 0 ? [`Savings −${usd(savings)}`] : []),
    ],
    timing: review || refunded || order.status === "MAILED" ? undefined : deliveryTiming(order, international, waiting),
  });
}

async function send(
  { order, customerEmail, manualResend }: SendDeferredAddressReceiptParams, kind: ReceiptKind,
  sendEmail: ReceiptSender = payload => resend.emails.send(payload, manualResend ? undefined : {
    idempotencyKey: `${kind === "address-received" ? "address-received" : "order-receipt"}/${order.id}`,
  }),
) {
  if (!customerEmail || !customerEmail.includes("@")) return { success: false, error: "Invalid customer email address" };
  try {
    const content = buildOrderReceipt(order, kind, process.env.NEXT_PUBLIC_APP_URL || "https://sendmynotes.com");
    const result = await sendEmail({ from: RECEIPT_FROM, replyTo: RECEIPT_REPLY_TO, to: [customerEmail], ...content });
    if (!result.error && result.data?.id && !/^(sim_|mock_)/.test(result.data.id)) {
      return { success: true, id: result.data.id };
    }
  } catch {
    // Provider errors can contain a private order URL or an address credential.
  }
  return { success: false, error: "Email provider did not acknowledge the order email." };
}

export function sendDeferredAddressReceiptEmail(params: SendDeferredAddressReceiptParams, sender?: ReceiptSender) {
  return send(params, "address-needed", sender);
}
export function sendOrderPenningReceiptEmail(params: SendOrderPenningReceiptParams, sender?: ReceiptSender) {
  return send(params, "payment", sender);
}
export function sendAddressReceivedEmail(params: SendOrderPenningReceiptParams, sender?: ReceiptSender) {
  return send(params, "address-received", sender);
}
