import { effectiveOrderEmail, normalizeCheckoutEmail } from "../checkout-contact-policy";
import { isSensitiveOccasionOrder } from "../post-purchase/sympathy";
import { PROMOTION_SCHEDULES, PROMOTION_SELECTION, type PromotionPolicy } from "../promotions-v2";
import type { Order } from "../types";

export const SECOND_CARD_WINDOW_MS = 2 * 60 * 60 * 1000;
export const SECOND_CARD_DISCOUNT_CENTS = 200;
export const SECOND_CARD_SESSIONS = "second_card_sessions";
export type SecondCardScope = "live" | "staging_test";
export type SecondCardMode = "offer" | "baseline";
export interface SecondCardSession {
  sourceOrderId: string;
  mode: SecondCardMode;
  scope: SecondCardScope;
  buyerKey: string;
  issuedAt: number;
  expiresAt: number;
  campaignId?: string;
  codeId?: string;
}
export type SourceOrder = Order & {
  secondCardSourceOrderId?: string;
  commercialKind?: string;
  refundStatus?: string;
  refundedAmountInCents?: number;
  disputeStatus?: string;
};
export const validOrderId = (value: unknown): value is string =>
  typeof value === "string" && /^order_[a-f0-9]{32}$/.test(value);

export function sourceBuyerEmail(order: SourceOrder): string {
  return normalizeCheckoutEmail(effectiveOrderEmail(order)) || "";
}

export function restrictedSource(order: SourceOrder) {
  const evidence = order.attribution?.attributionV2;
  return Boolean(order.isRedacted || order.attribution?.optOut || order.attribution?.gpc ||
    [evidence?.firstObservedMissingReason, evidence?.currentSessionMissingReason].some(value =>
      value === "consent_denied" || value === "gpc_restricted"));
}

export function eligibleSourceOrder(order: SourceOrder, scope: SecondCardScope): boolean {
  const email = sourceBuyerEmail(order);
  const hasIdentity = !!order.userId || !!email && !/^(anonymous|guest|redacted|deleted|no-?reply|no-?email|placeholder)@/i.test(email);
  const country = (order.quote?.countryCode || order.recipientAddress?.country || "").toUpperCase();
  const fulfillmentStatus = scope === "staging_test" && order.fulfillmentStatus === "STAGING_TEST_PAYMENT_HELD"
    ? "" : order.fulfillmentStatus;
  if (!hasIdentity || order.amountInCents !== 900 ||
      (order.finalAmountInCents ?? 900) !== 900 || order.discountCode || order.secondCardSourceOrderId ||
      order.paymentMethod !== "STRIPE" || !order.stripePaymentId || order.multiSend || order.isFounderTest || order.isComp ||
      order.origin === "ADMIN_COMP" || order.isInternationalPreview || order.addressDeferred || order.address_deferred ||
      !["US","USA","UNITED STATES"].includes(country) || isSensitiveOccasionOrder(order) || restrictedSource(order) ||
      order.fulfillmentError || /fail|uncertain|awaiting|support|cancel|held|hold|reconfirm|recovery/i.test([order.status, fulfillmentStatus].join(" ")) ||
      (order.refundedAmountInCents || 0) > 0 ||
      ["partial","full","fully_refunded"].includes(order.refundStatus || "") || order.disputeStatus === "disputed" ||
      ["studio_comp","admin_comp_balance","free_promo","friends_family"].includes(order.commercialKind || "")) return false;
  return scope === "live"
    ? order.paymentMode === "live" && !order.isTest && order.commercialKind !== "founder_test"
    : order.paymentMode === "stripe_test";
}

export function eligibleSource(order: SourceOrder, scope: SecondCardScope, now: number): boolean {
  const paid = order.purchaseMeasurement;
  if (!paid || !eligibleSourceOrder(order, scope) || paid.transactionId !== order.id || paid.currency !== "USD" ||
      paid.amountInCents !== 900 || !Number.isSafeInteger(paid.verifiedAt) || paid.verifiedAt > now ||
      paid.verifiedAt + SECOND_CARD_WINDOW_MS <= now || paid.refundStatus === "fully_refunded") return false;
  return scope === "live" ? paid.eligible && paid.reason === "eligible" : paid.reason === "test_payment";
}

export function otherPaidOrder(order: SourceOrder, scope: SecondCardScope): boolean {
  if (order.isComp || order.isFounderTest || order.origin === "ADMIN_COMP" || !(order.amountInCents > 0) ||
      order.paymentMethod && order.paymentMethod !== "STRIPE") return false;
  if (scope === "live" && (order.isTest || order.paymentMode === "stripe_test" || order.paymentMode === "local_mock")) return false;
  if (scope === "staging_test" && order.paymentMode !== "stripe_test") return false;
  return Boolean(order.purchaseMeasurement?.verifiedAt ||
    (order.stripePaymentId && !["PENDING_PAYMENT", "PAYMENT_VERIFICATION_FAILED"].includes(order.status)));
}

export function secondCardPolicy(campaignId: string, issuedAt: number, expiresAt: number): PromotionPolicy {
  return {
    id: campaignId + "_r1", campaignId, version: 1, compatibility: "second_card_session_v1",
    workflow: "single", scheduleVersion: PROMOTION_SCHEDULES.single, countryCodes: ["US"], match: "all",
    startsAt: issuedAt, endsAt: expiresAt, audience: "any", chargeTypes: ["card_base"],
    benefit: { type: "fixed_order", amountCents: SECOND_CARD_DISCOUNT_CENTS },
    payableFloor: "reject", selectionStrategy: PROMOTION_SELECTION,
  };
}
