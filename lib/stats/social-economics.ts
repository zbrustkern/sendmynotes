import { INTERNATIONAL_SURCHARGE_CENTS } from "../order-pricing";
import type { Fact, Parent } from "./social-report";

export function studioFor(profile: unknown, occasion: unknown) {
  if (profile === "corporate") {
    if (occasion === "christmas-thank-you") return "christmas_thank_you";
    return occasion === null ? "group" : "unknown";
  }
  if (profile === "kids") return "kids_birthday";
  return profile === "wedding" ? "wedding" : "unknown";
}
export type Studio = ReturnType<typeof studioFor> | "single_personal";
export function orderStudio(p: Parent): Studio {
  return p.kind === "order" ? "single_personal" : studioFor(p.studioProfile, p.studioOccasion);
}

const natural = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
export function economics(p: Parent, f: Fact, refund: number, dispute: number, hadDispute = false) {
  const n = p.kind === "batch" ? p.quote?.count :
    !p.multiSend ? 1 : p.multiSend.version === 1 && p.multiSend.kind === "parent" ?
      p.purchaseMeasurement?.itemCount : undefined;
  const cards = natural(n) && n > 0 ? n : null;
  const surcharge = p.kind === "batch" ? p.quote?.mailingCents : p.quote?.internationalSurchargeCents;
  const abroad = p.internationalCount ?? (natural(surcharge) ? surcharge / INTERNATIONAL_SURCHARGE_CENTS : null);
  const fee = f.stripeFeeCents ?? p.reviewedFeeCents;
  const fees = natural(fee) && (p.reviewedFeeCents == null || p.reviewedFeeCents === fee) ? fee : null;
  const supplier = natural(p.allocatedCostCents) ? p.allocatedCostCents : null;
  const net = f.amountCents - refund - dispute;
  const domestic = abroad === 0 && (surcharge == null || surcharge === 0);
  const estimate = domestic && cards !== null && Number.isSafeInteger(cards * 488) &&
    supplier === null && p.allocationStatus === "missing" && refund === 0 && dispute === 0 && !hadDispute
    ? cards * 488 : null;
  return {
    estimated_fulfillment_cost_cents: estimate,
    estimated_contribution_cents: estimate === null || fees === null ? null : net - fees - estimate,
    fully_disputed: dispute > 0 && net === 0,
    cards_per_paid_order: cards,
    international_count: natural(abroad) && cards !== null && abroad <= cards ? abroad : null,
    fully_refunded: refund === f.amountCents,
    gross_cents: f.amountCents, refund_cents: refund, dispute_cents: dispute,
    revenue_cents: net, payment_fee_cents: fees, fulfillment_cost_cents: supplier,
    contribution_cents: fees === null || supplier === null ? null : net - fees - supplier,
  };
}
export function studioCounts(studio: Studio) {
  return {
    studio, project_starts: 0, checkout_starts: 0, paid_orders: 0,
    excluded_test_checkout_starts: 0, unresolved_orders: 0, dispute_exposure: 0,
    verified_contribution_orders: 0, estimated_only_contribution_orders: 0, unknown_contribution_orders: 0,
    batch_2plus: 0, batch_5plus: 0, batch_10plus: 0, unknown_card_count: 0,
    order_distribution: [] as (ReturnType<typeof economics> & {orders: number})[],
  };
}
export type StudioCounts = ReturnType<typeof studioCounts>;
export function breakdown(rows: StudioCounts[], studio: Studio) {
  let item = rows.find(x => x.studio === studio);
  if (!item) rows.push(item = studioCounts(studio));
  return item;
}
export function countSale(row: StudioCounts, p: Parent, f: Fact, refunds: number, disputes: number, hadDispute = false) {
  const item = economics(p, f, refunds, disputes, hadDispute);
  if (item.revenue_cents > 0) {
    if (item.contribution_cents !== null) row.verified_contribution_orders++;
    else if (item.estimated_contribution_cents !== null) row.estimated_only_contribution_orders++;
    else row.unknown_contribution_orders++;
    row.paid_orders++;
    const n = item.cards_per_paid_order;
    if (n === null) row.unknown_card_count++;
    else {
      if (n >= 2) row.batch_2plus++;
      if (n >= 5) row.batch_5plus++;
      if (n >= 10) row.batch_10plus++;
    }
  }
  // Return frequencies only, never order IDs, timestamps, or customer fields.
  const existing = row.order_distribution.find(r =>
    (Object.keys(item) as (keyof typeof item)[]).every(key => r[key] === item[key]));
  if (existing) existing.orders++;
  else row.order_distribution.push({...item, orders: 1});
}
