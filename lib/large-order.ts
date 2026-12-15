export const LARGE_ORDER_MINIMUM = 11;
export const LARGE_ORDER_DELAY_MS = 24 * 60 * 60 * 1000;
export const LARGE_ORDER_NOTICE = `For orders of ${LARGE_ORDER_MINIMUM} or more cards, allow an extra 24 hours before preparation begins.`;

export function isLargeOrder(count: number) {
  return count >= LARGE_ORDER_MINIMUM;
}

// Store the deadline and the notification job on the paid parent in one commit.
// Never derive a new deadline on replay.
export type PricingHold = {
  count?: number;
  review?: "refund" | "payment";
  until: number;
  nextCheckAt: number | null;
  attempts: number;
  notifiedAt: number | null;
};

export function createPricingHold(count: number, paidAt: number): PricingHold | undefined {
  if (!isLargeOrder(count)) return;
  return { count, until: paidAt + LARGE_ORDER_DELAY_MS, nextCheckAt: paidAt, attempts: 0, notifiedAt: null };
}

export function pricingHoldActive(hold: PricingHold | undefined, now = Date.now()) {
  return !!hold && (!Number.isSafeInteger(hold.until) || now < hold.until);
}
