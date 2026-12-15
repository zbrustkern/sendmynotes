import type { PaymentMode } from "./payment-mode";

/** Display only. These signals never authorize payment or fulfillment. */
export function personalCheckoutNotice({ stagingReviewOnly, paymentMode, publishableKey, isMock }: {
  stagingReviewOnly: boolean;
  paymentMode?: PaymentMode | null;
  publishableKey?: string | null;
  isMock: boolean;
}) {
  const live = paymentMode === "live" || Boolean(publishableKey?.startsWith("pk_live_"));
  const test = paymentMode === "stripe_test" || paymentMode === "local_mock" ||
    Boolean(publishableKey?.startsWith("pk_test_")) || isMock;
  if (live && (test || stagingReviewOnly)) return {
    test: false,
    title: "Payment configuration mismatch",
    description: "Live and test settings disagree. Payment safety is not confirmed. Contact support before paying.",
  };
  if (live || (!test && !stagingReviewOnly)) return null;
  return {
    test: true,
    title: stagingReviewOnly ? "Staging test checkout" : isMock || paymentMode === "local_mock" ? "Local mock checkout" : "Test checkout",
    description: stagingReviewOnly
      ? "Staging holds orders before physical mailing. No physical cards will be sent from this checkout."
      : isMock || paymentMode === "local_mock"
        ? "This checkout uses simulated payments."
        : "Stripe is configured for test payments.",
  };
}
