import type { WeddingReceiptSummary } from "./receipt";
import { STUDIO_RECEIPT_PATH } from "./measurement";
import { weddingReceiptPaymentStatus } from "./receipt-status";
import {
  domesticTransit, internationalTransit, preparation, receiptDate, renderReceipt, usd,
} from "../email/receipt";

export function buildWeddingConfirmationEmailContent(
  summary: WeddingReceiptSummary, appUrl: string, code: string,
) {
  const { cardCount, capturedCents, refundedCents, studioLabel, reference, mailingStatus, test } = summary;
  const cards = cardCount === 1 ? "1 card" : `${cardCount} cards`;
  const status = weddingReceiptPaymentStatus(test);
  const refund = refundedCents > 0;
  const normal = !test && !refund && (!mailingStatus || mailingStatus === "Queued for preparation");
  const wedding = studioLabel === "Wedding thank-yous";
  const heading = refund ? (refundedCents === capturedCents ? "Your payment was refunded." : "Part of your payment was refunded.")
    : mailingStatus === "Mailing on hold" ? "Your order needs attention."
    : !normal ? studioLabel : wedding ? "Thank you for trusting us with your wedding notes."
    : cardCount === 1 ? "Your card is confirmed." : `Your ${cardCount} cards are confirmed.`;
  const intro = cardCount === 1 ? "We’ll write your note with a real pen and mail it in its own envelope."
    : "We’ll write each note with a real pen and mail each card in its own envelope.";
  return renderReceipt({
    subject: `${test ? "Test · " : ""}Your SendMyNotes receipt · ${studioLabel} · ${cards} (#${reference})`,
    preview: refund ? `${usd(refundedCents)} refunded on your order.`
      : `${usd(capturedCents)} · ${status}. ${normal ? intro : mailingStatus || ""}`,
    status: refund && !test ? "Refund update" : status,
    heading, intro: normal ? intro : (mailingStatus || ""),
    details: [
      `${studioLabel} · ${cards}`,
      ...(summary.pricingDetails ?? []),
      ...(summary.international === false ? ["U.S. mailing included"] : []),
    ],
    total: capturedCents, refund: refundedCents, date: receiptDate(summary.settledAt), reference,
    timing: normal ? `${preparation} ${summary.international ? internationalTransit : domesticTransit}` : undefined,
    action: { label: "View receipt", url: `${appUrl}${STUDIO_RECEIPT_PATH}#receipt=${code}` },
    backupCode: code,
  });
}
