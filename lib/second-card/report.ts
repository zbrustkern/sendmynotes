export type PilotMode = "offer" | "baseline";
export type PilotScope = "live" | "staging_test";

export interface PilotSession {
  id: string; mode: PilotMode; scope: PilotScope;
  viewedAt?: number; clickedAt?: number;
}

export interface PilotParent {
  id: string; secondCardSourceOrderId: string; secondCardMode: PilotMode;
  stripePaymentId?: string; amountInCents?: number; isRedacted?: boolean;
  isFounderTest?: boolean; isComp?: boolean; refundedAmountInCents?: number;
  refundStatus?: string; disputeStatus?: string;
}
export interface PilotFact {
  orderId: string; provider: string; factType: string; providerObjectId: string;
  currency: string; amountCents: number; livemode: boolean;
  commercialKind?: string; providerRefundStatus?: string; paymentIntentId?: string;
}

export interface PilotReview {
  orderId: string; classification: string; paymentIntentId?: string; amountInCents?: number; currency?: string;
  liveMode?: boolean; refundStatus?: string; refundedAmountInCents?: number; disputeStatus?: string;
}
const excludedReviews = new Set(["founder_test", "friends_family", "admin_origin", "comp"]);
const empty = () => ({ reviewedIndependent: 0, issued: 0, viewed: 0, clicked: 0, repeatSessions: 0, paidOrders: 0, capturedCents: 0, refundedCents: 0, unresolvedAdjustments: 0 });

export function summarizePilot(sessions: PilotSession[], orders: PilotParent[], facts: PilotFact[], scope: PilotScope, reviews: PilotReview[] = []) {
  const rows = { baseline: empty(), offer: empty() };
  const eligible = new Map<string, PilotSession>();
  const repeated = new Set<string>();
  const byId = new Map(reviews.map(r => [r.orderId, r]));
  for (const session of sessions) {
    if (session.scope !== scope || !["baseline", "offer"].includes(session.mode) || eligible.has(session.id)) continue;
    if (scope === "live" && excludedReviews.has(byId.get(session.id)?.classification || "")) continue;
    eligible.set(session.id, session);
    const row = rows[session.mode];
    row.issued++;
    if (session.viewedAt) row.viewed++;
    if (session.clickedAt) row.clicked++;
  }
  const byOrder = new Map<string, PilotFact[]>();
  for (const fact of facts) {
    if (fact.provider !== "stripe" || fact.currency?.toLowerCase() !== "usd" || fact.livemode !== (scope === "live")) continue;
    const group = byOrder.get(fact.orderId) ?? [];
    group.push(fact);
    byOrder.set(fact.orderId, group);
  }
  for (const order of orders) {
    const session = eligible.get(order.secondCardSourceOrderId);
    if (!session || session.mode !== order.secondCardMode || session.id === order.id ||
        order.isRedacted || order.isComp || (scope === "live" && order.isFounderTest)) continue;
    const review = byId.get(order.id);
    if (scope === "live" && excludedReviews.has(review?.classification || "")) continue;
    const group = byOrder.get(order.id) ?? [];
    const capture = group.find(f => f.factType === "capture" && f.providerObjectId === order.stripePaymentId &&
      f.amountCents > 0 && f.amountCents === order.amountInCents &&
      (scope !== "live" || ["paid_customer", "discounted_paid"].includes(f.commercialKind || "")));
    if (!capture) continue;
    const row = rows[session.mode];
    if (scope === "live" && review?.classification === "independent_customer" && review.liveMode === true &&
        review.paymentIntentId === order.stripePaymentId && review.amountInCents === capture.amountCents && review.currency?.toLowerCase() === "usd") row.reviewedIndependent++;
    row.paidOrders++;
    row.capturedCents += capture.amountCents;
    if (!repeated.has(session.id)) { row.repeatSessions++; repeated.add(session.id); }
    const refunds = new Map<string, number>();
    let uncertain = Boolean(order.disputeStatus && !["none", "won"].includes(order.disputeStatus));
    for (const f of group) {
      if (f.factType === "dispute") uncertain = true;
      if (f.factType !== "refund" || (f.paymentIntentId && f.paymentIntentId !== order.stripePaymentId)) continue;
      if (f.providerRefundStatus === "succeeded") refunds.set(f.providerObjectId, f.amountCents);
      else if (!["failed", "canceled"].includes(f.providerRefundStatus || "")) uncertain = true;
    }
    const refunded = [...refunds.values()].reduce((a,b) => a+b, 0);
    row.refundedCents += refunded;
    if (review?.disputeStatus === "disputed" || (review?.refundedAmountInCents || 0) > refunded ||
        (review?.refundStatus === "full" && refunded !== capture.amountCents)) uncertain = true;
    if (refunded > capture.amountCents || (order.refundedAmountInCents || 0) > refunded ||
        (["full", "fully_refunded"].includes(order.refundStatus || "") && refunded !== capture.amountCents)) uncertain = true;
    if (uncertain) row.unresolvedAdjustments++;
  }
  return rows;
}
export type PilotReport = ReturnType<typeof summarizePilot>;
