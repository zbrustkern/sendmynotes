import { classifyAttributionProperties } from "../attribution-classifier";
import type { ReportReconciliationEntry } from "../contracts/admin-measurement-report";
import type { SupplierCostAllocationRecord } from "../spend-and-cost-ledger";
import { resolveWeddingBatchStudio } from "../wedding/measurement";
import { captureExclusion, eventTime, reconcileAdjustments, testParent, type Fact, type Parent, type Range } from "./social-report";

export const products = ["single", "multi_send", "wedding", "kids", "group", "unknown"] as const;
export const channels = ["paid", "organic_search", "social_referral", "email_other", "direct_observed", "unknown"] as const;
type Product = typeof products[number];
type Channel = typeof channels[number];
export type SourceFailure = "cap" | "deadline" | "read_failed" | "missing_index";
type Reason = SourceFailure | "unresolved_orders" | "missing_count" | "count_mismatch" | "missing_cost" | "duplicate_cost" |
  "missing_spend" | "privacy_unverified" | "unlinked" | "pre_cutover" | "missing_rollup" | "zero_denominator" | null;
export type SalesParent = Parent & {
  settledAt?: number;
  studioProfile?: unknown;
  projectId?: string;
  project?: { profile?: unknown };
  quote?: { count?: number; totalCents?: number };
  multiSend?: { version?: number; kind?: string; manifestComplete?: boolean };
  deliveryCount?: number;
  purchaseMeasurement?: { itemCount?: number };
  review?: ReportReconciliationEntry;
  isRedacted?: boolean;
  attribution?: { attributionV2?: { firstObservedMissingReason?: string; currentSessionMissingReason?: string;
    currentSessionTouch?: Record<string, unknown> } };
};
export type SalesFact = Fact & { docId: string; stripeFeeCents?: number; recordedAt?: number; providerStatusObservedAt?: number };
export type Allocation = Pick<SupplierCostAllocationRecord, "orderId" | "invoiceId" | "currency" | "isEstimate" |
  "totalSupplierCostCents" | "allocatedAt" | "importedAt">;
export type SalesInputs = {
  parents: Map<string, SalesParent>;
  captures: SalesFact[];
  changes: SalesFact[];
  costs: Allocation[];
  costFailure?: SourceFailure;
  checkoutStarts: number | null;
  checkoutSince?: number;
  checkoutFailure?: SourceFailure | "pre_cutover";
  paymentFailures: number | null;
  paymentFailure?: SourceFailure;
  projectFailure?: SourceFailure;
  countFailure?: SourceFailure;
};
const natural = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const positive = (n: unknown): n is number => natural(n) && n > 0;
export function captureParent(f: Fact) {
  if (typeof f.orderId === "string" && f.orderId) return f.orderId;
  if (typeof f.operationId === "string" && f.operationId.startsWith("wb_")) return f.operationId;
}
function channel(p: SalesParent): Channel {
  const a = p.attribution;
  const v2 = a?.attributionV2;
  if (p.isRedacted || a?.optOut || a?.gpc ||
    [v2?.firstObservedMissingReason, v2?.currentSessionMissingReason].some(v => v === "consent_denied" || v === "gpc_restricted")) return "unknown";
  // The repository classifier spells the publishing medium "social".
  const normalize = (source: unknown, medium: unknown) =>
    (source === "instagram" || source === "facebook") && medium === "organic_social" ? "social" : medium;
  const t = v2?.currentSessionTouch;
  if (t) {
    if (typeof t.provenance !== "string" || !["utm","observed_no_referrer","external_referrer","click_id","legacy_adapter"].includes(t.provenance)) return "unknown";
    return classifyAttributionProperties({ attributionV2: { ...v2, currentSessionTouch: {
      ...t, medium: normalize(t.source, t.medium),
    } } }).group;
  }
  if (a?.utmSource || a?.utmMedium || a?.utmCampaign || v2) {
    return classifyAttributionProperties({ ...a, utmMedium: normalize(a.utmSource, a.utmMedium) }).group;
  }
  const social = p.socialAttribution as { state?: string; last?: { utmSource?: string; utmMedium?: string } } | undefined;
  if (social?.state === "tagged" && normalize(social.last?.utmSource, social.last?.utmMedium) === "social") {
    return classifyAttributionProperties({ utmSource: social.last?.utmSource, utmMedium: "social" }).group;
  }
  return classifyAttributionProperties(a).group;
}

function units(p: SalesParent): { product: Product; count: number | null; reason: Reason } {
  if (p.kind === "batch") {
    const studio = resolveWeddingBatchStudio(p, p.project);
    const count = p.quote?.count;
    return { product: studio === "corporate" ? "group" : studio, count: positive(count) ? count : null,
      reason: positive(count) ? null : "missing_count" };
  }
  if (!p.multiSend) return { product: "single", count: 1, reason: null };
  if (p.multiSend.version !== 1 || p.multiSend.kind !== "parent") return { product: "unknown", count: null, reason: "missing_count" };
  const count = p.purchaseMeasurement?.itemCount;
  if (!positive(count) || (p.multiSend.manifestComplete === true && !natural(p.deliveryCount))) {
    return { product: "multi_send", count: null, reason: "missing_count" };
  }
  if (p.multiSend.manifestComplete === true && count !== p.deliveryCount) return { product: "multi_send", count: null, reason: "count_mismatch" };
  return { product: "multi_send", count, reason: null };
}

function adjustments(p: SalesParent, f: SalesFact, changes: SalesFact[], cutoff: number) {
  const unique = new Map<string, SalesFact>();
  const losses = new Map<string, number>();
  let exposure = false;
  for (const c of changes) {
    if (!["refund", "dispute"].includes(c.factType) || !c.providerObjectId || typeof c.providerObjectId !== "string" ||
        (c.orderId && c.orderId !== p.id) || !positive(c.occurredAt) || c.occurredAt > cutoff ||
        (c.recordedAt ?? 0) > cutoff || (c.providerStatusObservedAt ?? 0) > cutoff) return null;
    const key = c.factType + ":" + c.providerObjectId;
    const previous = unique.get(key);
    if (previous && (previous.amountCents !== c.amountCents || previous.providerRefundStatus !== c.providerRefundStatus ||
      previous.currency !== c.currency || previous.livemode !== c.livemode || previous.provider !== c.provider ||
      previous.providerRelationshipStatus !== c.providerRelationshipStatus)) return null;
    unique.set(key, c);
    if (c.factType !== "dispute") continue;
    const review = p.review;
    const entries = review?.repeatBuyer?.disputeResolutions;
    if (entries != null && !Array.isArray(entries)) return null;
    const matches = entries?.filter(d => d?.disputeId === c.providerObjectId) ?? [];
    if (!matches.length) { exposure = true; continue; }
    const reviewedAt = Date.parse(review?.decidedAt ?? "");
    if (review?.paymentIntentId !== f.providerObjectId || !Number.isFinite(reviewedAt) || reviewedAt > cutoff) return null;
    const d = matches[0];
    if (matches.some(m => m.outcome !== d.outcome || m.netLossCents !== d.netLossCents || m.resolvedAt !== d.resolvedAt) ||
      !positive(d.resolvedAt) || d.resolvedAt < c.occurredAt || d.resolvedAt > reviewedAt ||
      !["won", "lost"].includes(d.outcome) || !natural(d.netLossCents) || d.netLossCents > c.amountCents ||
      (d.outcome === "won" && d.netLossCents !== 0)) return null;
    losses.set(c.providerObjectId, d.netLossCents);
  }
  const amounts = reconcileAdjustments(p, f, unique.values(), losses);
  return amounts && { ...amounts, exposure };
}

function money() {
  return { captured_orders: 0, paid_orders: 0, cards_purchased: 0 as number | null, gross_cents: 0,
    refunded_orders: 0, refund_cents: 0, dispute_cents: 0, net_sales_cents: 0 };
}
function add(row: ReturnType<typeof money>, gross: number, refund: number, dispute: number, cards: number | null) {
  if (cards !== null) row.cards_purchased = (row.cards_purchased ?? 0) + cards;
  else if (!row.captured_orders) row.cards_purchased = null;
  row.captured_orders++;
  row.paid_orders += Number(refund < gross);
  row.refunded_orders += Number(refund > 0);
  row.gross_cents += gross;
  row.refund_cents += refund;
  row.dispute_cents += dispute;
  row.net_sales_cents += gross - refund - dispute;
  if (Object.values(row).some(n => typeof n === "number" && !Number.isSafeInteger(n))) throw Error("cap");
}

export function allocated(rows: Allocation[], at: number): number | "duplicate_cost" | "missing_cost" {
  if (!rows.length) return "missing_cost";
  const first = rows[0];
  if (rows.some(c => c.invoiceId !== first.invoiceId || c.totalSupplierCostCents !== first.totalSupplierCostCents ||
      c.currency !== first.currency || c.isEstimate !== first.isEstimate)) return "duplicate_cost";
  if (rows.some(c => c.isEstimate !== false || typeof c.invoiceId !== "string" || !c.invoiceId.trim() ||
      !["usd","USD"].includes(c.currency) || !natural(c.totalSupplierCostCents) ||
      !positive(c.allocatedAt) || !positive(c.importedAt) || c.allocatedAt > at || c.importedAt > at)) return "missing_cost";
  return first.totalSupplierCostCents;
}

function group<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const existing = groups.get(k);
    if (existing) existing.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

export function businessPeriod(range: Range, asOf: Date, data: SalesInputs) {
  const cutoff = asOf.getTime();
  const inRange = (time?: number) => positive(time) && time >= range.start && time < Math.min(range.end, cutoff);
  const total = money();
  const by_product = products.map(product => ({ product, ...money() }));
  const by_purchase_channel = channels.map(purchase_channel => ({ purchase_channel, ...money() }));
  const exclusions = { excluded_test_orders: 0, excluded_free_orders: 0, excluded_friends_family_orders: 0,
    excluded_other_orders: 0, unresolved_orders: 0 };
  const attention = new Set<"unresolved_orders" | "dispute_exposure" | "missing_count" | "count_mismatch">();
  const invoices = group(data.costs, c => c.orderId);
  const changes = group(data.changes, c => c.paymentIntentId ?? "");
  const providerKey = (c: SalesFact) => typeof c.providerObjectId === "string" && c.providerObjectId ? c.providerObjectId : c.docId;
  const byProvider = group(data.captures, providerKey);
  const candidates = group(data.captures, c => captureParent(c) || "missing:" + providerKey(c));
  let fees = 0, supplier = 0, feesKnown = 0, costKnown = 0, bothKnown = 0, countKnown = 0;
  let costReason: Reason = data.costFailure ?? null;
  let cardReason: Reason = null;
  for (const [id, captures] of candidates) {
    const p = data.parents.get(id);
    const f = captures[0];
    const test = captures.some(c => c.livemode === false || c.commercialKind === "founder_test");
    if (test || (p && testParent(p))) { exclusions.excluded_test_orders++; continue; }
    // A positive admin balance remains an admin exclusion. Completed zero-dollar replacements are comps.
    const exclusion = captureExclusion(p, f, false);
    if (exclusion || !p) { exclusions[exclusion ?? "unresolved_orders"]++; continue; }
    if (captures.length !== 1 || byProvider.get(f.providerObjectId)?.length !== 1 ||
        typeof f.providerObjectId !== "string" || !/^pi_[A-Za-z0-9_-]{1,240}$/.test(f.providerObjectId) ||
        f.docId !== "fact_cap_" + f.providerObjectId || !inRange(eventTime(f)) || (f.recordedAt ?? 0) > cutoff ||
        (typeof f.operationId === "string" && f.operationId.startsWith("wb_") && f.operationId !== p.id) ||
        (f.paymentIntentId && f.paymentIntentId !== f.providerObjectId) ||
        (p.paymentMode && p.paymentMode !== "live") ||
        (p.kind === "batch" && p.quote?.totalCents != null && p.quote.totalCents !== f.amountCents)) {
      exclusions.unresolved_orders++; continue;
    }
    const adjusted = adjustments(p, f, changes.get(f.providerObjectId) ?? [], cutoff);
    if (!adjusted) { exclusions.unresolved_orders++; continue; }
    if (adjusted.exposure) attention.add("dispute_exposure");
    const item = units(p);
    if (item.count !== null) countKnown++;
    else {
      const reason = item.reason === "count_mismatch" ? "count_mismatch" : "missing_count";
      attention.add(reason);
      if (!cardReason || reason === "count_mismatch") cardReason = reason;
    }
    const source = channel(p);
    for (const row of [total, by_product.find(r => r.product === item.product)!, by_purchase_channel.find(r => r.purchase_channel === source)!]) {
      add(row, f.amountCents, adjusted.refunds, adjusted.disputes, item.count);
    }
    const reviewedFee = p.review?.paymentIntentId === f.providerObjectId ? p.review.repeatBuyer?.processorFeeCents : undefined;
    const fee = f.stripeFeeCents ?? reviewedFee;
    const validFee = natural(fee) && (reviewedFee == null || reviewedFee === fee);
    if (validFee) { fees += fee; feesKnown++; }
    const allocation = allocated(invoices.get(id) ?? [], cutoff);
    if (typeof allocation === "number") { supplier += allocation; costKnown++; if (validFee) bothKnown++; }
    else if (!costReason || allocation === "duplicate_cost") costReason = allocation;
  }
  for (const p of data.parents.values()) {
    if (candidates.has(p.id)) continue;
    const batch = p.kind === "batch";
    const complete = batch ? p.settledAt : p.completedAt;
    const zero = batch ? p.quote?.totalCents === 0 && (p.capturedCents ?? 0) === 0 :
      (p.finalAmountInCents ?? p.amountInCents) === 0;
    const comp = p.isComp || p.origin === "ADMIN_COMP" || p.paymentMethod === "STUDIO_COMP" || p.legacy === "comp";
    if (!zero && !comp) continue;
    if (!inRange(complete)) {
      if (!complete && inRange(p.createdAt) && ["held","completed","COMPLETED","MAILED","SHIPPED","DELIVERED","PAYMENT_RECEIVED"].includes(p.status ?? "")) {
        exclusions.unresolved_orders++;
      }
      continue;
    }
    if (["awaiting_payment","ready","preparing","issuing","PENDING","DRAFT"].includes(p.status ?? "")) continue;
    exclusions[testParent(p) ? "excluded_test_orders" : "excluded_free_orders"]++;
  }
  const n = total.captured_orders;
  const unresolved = exclusions.unresolved_orders;
  if (unresolved) attention.add("unresolved_orders");
  const partial = unresolved ? "unresolved_orders" : null;
  const aov = n ? Math.round(total.gross_cents / n) : null;
  const feeReason: Reason = feesKnown < n ? "missing_cost" : null;
  const missing = costReason ?? feeReason;
  const contribution = missing ? null : total.net_sales_cents - fees - supplier;
  const margin = contribution !== null && total.net_sales_cents > 0 ? Math.round(contribution * 10000 / total.net_sales_cents) : null;
  const period = { since: range.since, until: range.until, in_progress: range.end > cutoff, ...total, ...exclusions,
    gross_aov_cents: aov, by_product, by_purchase_channel, sessions: null, sessions_by_channel: null,
    checkout_starts: data.checkoutStarts, converted_sessions: null, conversion_bps: null, payment_failed_events: data.paymentFailures,
    buyers: null, returning_buyers: null, returning_buyer_bps: null,
    stripe_fees_cents: feeReason ? null : fees, supplier_cost_cents: costReason ? null : supplier,
    contribution_cents: contribution, contribution_margin_bps: margin, ad_spend_cents: null };
  function metric(reason: Reason, covered: number | null = null, required: number | null = null,
    scope: "all" | "ordinary_only" = "all", reliableSince?: number, partialRead = false) {
    return { scope, status: !reason ? "complete" : partialRead ? "partial" : "unavailable", reason,
      evidence_at: null, reliable_since: positive(reliableSince) ? new Date(reliableSince).toISOString() : null, covered, required } as const;
  }
  const dependent = (reason: Reason, covered: number = n) => metric(reason ?? partial, covered, n + unresolved, "all", undefined, !reason);
  const coverage = {
    sales: dependent(null),
    cards_purchased: metric(data.countFailure ?? cardReason ?? partial, countKnown, n + unresolved, "all", undefined, true),
    by_product: metric(data.projectFailure ?? partial, by_product.filter(r => r.product !== "unknown").reduce((s,r) => s+r.captured_orders,0),
      n + unresolved, "all", undefined, true),
    by_purchase_channel: metric(partial, n - by_purchase_channel.find(r => r.purchase_channel === "unknown")!.captured_orders, n + unresolved, "all", undefined, true),
    gross_aov_cents: dependent(n ? null : "zero_denominator"),
    sessions: metric("missing_rollup"), sessions_by_channel: metric("missing_rollup"),
    checkout_starts: metric(data.checkoutFailure ?? null, null, null, "all", data.checkoutSince),
    converted_sessions: metric("unlinked"), conversion_bps: metric("unlinked"),
    payment_failed_events: metric(data.paymentFailure ?? null, null, null, "ordinary_only"),
    buyers: metric("privacy_unverified"), returning_buyers: metric("privacy_unverified"), returning_buyer_bps: metric("privacy_unverified"),
    stripe_fees_cents: dependent(feeReason, feesKnown), supplier_cost_cents: dependent(costReason, costKnown),
    contribution_cents: dependent(missing, bothKnown),
    contribution_margin_bps: dependent(missing ?? (margin === null ? "zero_denominator" : null), bothKnown),
    ad_spend_cents: metric("missing_spend"),
  };
  return { period, coverage, attention_codes: [...attention].sort() };
}
