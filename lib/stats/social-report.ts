import { breakdown, countSale, orderStudio, studioFor, type StudioCounts } from "./social-economics";
import { classifyAttributionEvidence, classifyAttributionProperties } from "../attribution-classifier";
import {
  safeSocialPath,
  safeSocialSlug,
  sanitizeSocialAttribution,
  type SocialTouch,
} from "./social-touch";

export const timezone = "America/Chicago";
const dayFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const hourFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: timezone,
  hour: "2-digit",
  hourCycle: "h23",
});
const DAY = 86400000;
function midnight(utcDate: number) {
  // 06:00 UTC is Chicago midnight or 01:00, before either DST transition.
  const probe = utcDate + 6 * 3600000;
  return probe - Number(hourFormat.format(probe)) * 3600000;
}
export function parseRange(params: URLSearchParams, {
  allowFuture = true, now = Date.now(),
}: { allowFuture?: boolean; now?: number } = {}) {
  const dates = ["since", "until"].map((k) => params.get(k) || "");
  if (
    [...params].length !== 2 ||
    dates.some(
      (d) =>
        !/^\d{4}-\d\d-\d\d$/.test(d) ||
        !Number.isFinite(Date.parse(d)) ||
        new Date(d).toISOString().slice(0, 10) !== d,
    )
  )
    return null;
  const [a, b] = dates.map((d) => Date.parse(d));
  if (b < a || b - a >= 31 * DAY || (!allowFuture && dates[1] > dayFormat.format(now))) return null;
  return {
    since: dates[0],
    until: dates[1],
    start: midnight(a),
    end: midnight(b + DAY),
  };
}
export type Range = NonNullable<ReturnType<typeof parseRange>>;
export type Metric = "project_starts" | "sessions" | "checkout_starts" | "orders";
export type Cutovers = Partial<Record<Metric, number>>;
export interface Parent {
  id: string;
  kind: "order" | "batch";
  createdAt: number;
  completedAt?: number;
  checkoutStartedAt?: number;
  checkoutLineageId?: string;
  socialAttribution?: unknown;
  attribution?: Partial<Omit<SocialTouch, "utmSource" | "utmMedium">> & {
    utmSource?: string;
    utmMedium?: string;
    capturedAt?: number;
    attributionV2?: { firstObservedMissingReason?: string; currentSessionMissingReason?: string; consentState?: string };
    optOut?: boolean;
    gpc?: boolean;
  };
  paymentMode?: string;
  isTest?: boolean;
  sampleBatch?: boolean;
  isFounderTest?: boolean;
  founderTest?: boolean;
  isComp?: boolean;
  paymentMethod?: string;
  origin?: string;
  status?: string;
  amountInCents?: number;
  finalAmountInCents?: number;
  stripePaymentId?: string;
  paymentIntentId?: string;
  capturedCents?: number;
  commercialKind?: string;
  studioProfile?: unknown;
  studioOccasion?: unknown;
  internationalCount?: number;
  projectId?: string;
  quote?: { count?: number; mailingCents?: number; internationalSurchargeCents?: number; totalCents?: number };
  multiSend?: { version?: number; kind?: string };
  allocationStatus?: "verified" | "missing" | "conflict";
  isRedacted?: boolean;
  review?: import("../contracts/admin-measurement-report").ReportReconciliationEntry;
  allocatedCostCents?: number;
  reviewedFeeCents?: number;
  purchaseMeasurement?: { itemCount?: number; reason?: string; refundStatus?: string };
  refundedAmountInCents?: number;
  refundedCents?: number;
  refundStatus?: string;
  disputeStatus?: string;
  reviewedRefundStatus?: string;
  reviewedDispute?: boolean;
  family?: boolean;
  legacy?: string;
}
export interface Fact {
  recordedAt?: number;
  providerStatusObservedAt?: number;
  stripeFeeCents?: number | null;
  factType: string;
  provider: string;
  providerObjectId: string;
  paymentIntentId?: string;
  operationId?: string;
  orderId?: string;
  commercialKind: string;
  amountCents: number;
  currency: string;
  livemode: boolean;
  occurredAt: number;
  providerCaptureEventAt?: number;
  providerRefundStatus?: string;
  providerRelationshipStatus?: string;
}
export type Landing = SocialTouch & { receivedAt: number };
export interface ProjectStart {
  startedAt: number;
  profile: unknown;
  occasion: unknown;
  socialAttribution: unknown;
}
export interface Evidence {
  invalidCaptures?: number[];
  asOf?: number;
  projects?: ProjectStart[];
  parents: Parent[];
  landings: Landing[];
  facts: Fact[];
  cutovers: Cutovers;
}
export const eventTime = (f: Fact) => f.providerCaptureEventAt ?? f.occurredAt;
export const parentId = (f: Fact) =>
  f.orderId || (f.operationId?.startsWith("wb_") ? f.operationId : undefined);
const iso = (ms: number) => new Date(ms).toISOString();
function coverage(range: Range, at?: number) {
  const start = at && Number.isSafeInteger(at) && at > 0 ? at : null;
  const end = Math.min(start ?? range.end, range.end);
  return {
    status:
      end <= range.start
        ? "complete"
        : end >= range.end
          ? "unavailable"
          : "partial",
    reliable_since: start ? iso(start) : null,
    gaps:
      end <= range.start
        ? []
        : [{ start: iso(range.start), end: iso(end), reason: "pre_cutover" }],
  };
}
function restricted(p: Parent) {
  const a = p.attribution, v = a?.attributionV2;
  return p.isRedacted || a?.gpc || a?.optOut || (p.socialAttribution as {restricted?:boolean} | undefined)?.restricted ||
    [v?.firstObservedMissingReason, v?.currentSessionMissingReason, v?.consentState]
      .some(reason => reason === "consent_denied" || reason === "denied" || reason === "gpc_restricted");
}

// V2 deliberately describes session entry. Purchase credit follows the last
// qualifying campaign at reservation, even if the session ID did not change.
// Old "other" snapshots have no evidence to override their original classifier.
export function purchaseTouchGroup(p: Parent) {
  if (restricted(p)) return "unknown";
  const snapshot = sanitizeSocialAttribution(p.socialAttribution, Math.max(p.createdAt, p.checkoutStartedAt ?? 0));
  if (snapshot.state === "tagged") return "social_referral";
  const entry = snapshot.last?.external;
  if (!entry) return undefined;
  if (entry.click === "conflict") return "unknown";
  return classifyAttributionEvidence({
    entryObservation: "complete", source: entry.source, medium: entry.medium,
    hasGoogleClickId: entry.click === "google", hasMetaClickId: entry.click === "meta",
    hasEmailClickId: entry.click === "email",
  }).group;
}

function dimension(p: Parent) {
  const old = p.attribution;
  if (restricted(p)) return { state: "unknown" as const };
  if (p.socialAttribution != null)
    return sanitizeSocialAttribution(
      p.socialAttribution,
      Math.max(p.createdAt ?? 0, p.checkoutStartedAt ?? 0),
    );
  if (p.origin === "ADMIN_COMP") return { state: "no_utm" as const };
  if (
    old?.utmMedium === "organic_social" &&
    old.utmSource &&
    !["instagram", "facebook"].includes(old.utmSource)
  )
    return { state: "other" as const };
  // Only reconstruct an explicit, timestamped legacy tag. Generic channel labels are insufficient.
  if (
    old?.utmMedium === "organic_social" &&
    old.capturedAt &&
    old.utmCampaign &&
    old.utmContent
  )
    return sanitizeSocialAttribution(
      { state: "tagged", last: { ...old, observedAt: old.capturedAt } },
      p.createdAt,
    );
  if (
    old?.utmCampaign &&
    old.utmCampaign !== "(direct/organic)" &&
    old.utmMedium !== "organic_social"
  )
    return { state: "other" as const };
  if (classifyAttributionProperties(old).group === "paid") return { state: "other" as const };
  return { state: "unknown" as const };
}
export function testParent(p: Parent) {
  return (
    p.isTest ||
    p.sampleBatch ||
    p.isFounderTest ||
    p.founderTest ||
    p.paymentMode === "stripe_test" ||
    p.paymentMode === "local_mock" ||
    p.legacy === "founder_test" ||
    p.commercialKind === "founder_test" ||
    p.purchaseMeasurement?.reason === "test_payment"
  );
}
// Shared accounting rules run before any report-specific attribution filtering.
export function captureExclusion(p: Parent | undefined, f: Fact, ambiguous: boolean) {
  if (
    f.livemode === false ||
    f.commercialKind === "founder_test" ||
    (p && testParent(p))
  ) {
    return "excluded_test_orders" as const;
  }
  if (!p || ambiguous) {
    return "unresolved_orders" as const;
  }
  if (
    p.isComp ||
    p.legacy === "comp" ||
    ["studio_comp", "free_promo"].includes(f.commercialKind)
  ) {
    return "excluded_free_orders" as const;
  }
  if (p.family) {
    return "excluded_friends_family_orders" as const;
  }
  if (
    p.origin === "ADMIN_COMP" ||
    p.legacy === "admin_origin" ||
    f.commercialKind === "admin_comp_balance"
  ) {
    return "excluded_other_orders" as const;
  }
  const batch = p.kind === "batch";
  const expected = batch
    ? p.capturedCents
    : (p.finalAmountInCents ?? p.amountInCents);
  if (
    p.legacy === "unresolved" ||
    !["paid_customer", "discounted_paid"].includes(f.commercialKind) ||
    f.livemode !== true ||
    f.provider !== "stripe" ||
    f.currency !== "usd" ||
    !Number.isSafeInteger(f.amountCents) ||
    f.amountCents <= 0 ||
    expected !== f.amountCents ||
    (batch && p.quote?.totalCents != null && p.quote.totalCents !== f.amountCents) ||
    (batch ? p.paymentIntentId : p.stripePaymentId) !== f.providerObjectId ||
    (batch && p.founderTest !== false && p.legacy !== "independent_customer")
  ) {
    return "unresolved_orders" as const;
  }
  return null;
}

export function reconcileAdjustments(p: Parent, f: Fact, corrections: Iterable<Fact>, resolvedLosses?: Map<string, number>) {
  let sawDispute = false;
  let refunds = 0,
    disputes = 0,
    bad = false;
  for (const c of corrections) {
    if (
      c.provider !== "stripe" ||
      c.currency !== f.currency ||
      c.livemode !== f.livemode ||
      c.providerRelationshipStatus !== "linked" ||
      !Number.isSafeInteger(c.amountCents) ||
      c.amountCents <= 0
    ) {
      bad = true;
      break;
    }
    if (c.factType === "dispute") {
      sawDispute = true;
      disputes += resolvedLosses?.get(c.providerObjectId) ?? c.amountCents;
    }
    else if (c.providerRefundStatus === "succeeded") refunds += c.amountCents;
    else if (
      !["pending", "failed", "canceled", "requires_action"].includes(
        c.providerRefundStatus || "",
      )
    )
      bad = true;
  }
  // A linked adjustment may lag its independent evidence. Never overstate a sale while they disagree.
  const signals = [
    p.refundStatus,
    p.purchaseMeasurement?.refundStatus,
    p.reviewedRefundStatus,
  ];
  const full =
    p.purchaseMeasurement?.reason === "known_refund" ||
    signals.some((x) => x === "full" || x === "fully_refunded");
  const partial = signals.some(
    (x) => x === "partial" || x === "partially_refunded",
  );
  if (
    bad ||
    refunds + disputes > f.amountCents ||
    (full && refunds !== f.amountCents) ||
    (partial && !refunds) ||
    Math.max(p.refundedAmountInCents ?? 0, p.refundedCents ?? 0) > refunds ||
    ((p.disputeStatus === "disputed" || p.reviewedDispute) && !sawDispute)
  ) {
    return null;
  }
  return { refunds, disputes };
}

export function adjustments(p: Parent, f: Fact, changes: Fact[], cutoff: number) {
  const unique = new Map<string, Fact>();
  const losses = new Map<string, number>();
  const natural = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  const positive = (v: unknown): v is number => natural(v) && v > 0;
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
  return amounts && { ...amounts, exposure, hadDispute: exposure || losses.size > 0 };
}

function base(
  day: string,
  bucket: "no_utm" | "unknown" | "campaign",
  touch?: SocialTouch,
  path?: string | null,
) {
  return {
    day,
    bucket,
    utm_source: touch?.utmSource ?? null,
    utm_campaign: touch ? safeSocialSlug(touch.utmCampaign) : null,
    utm_content: touch ? safeSocialSlug(touch.utmContent) : null,
    landing_page: safeSocialPath(touch?.landingPath ?? path),
    sessions: 0,
    project_starts: 0,
    by_studio: [] as StudioCounts[],
    checkout_starts: 0,
    excluded_test_checkout_starts: 0,
    paid_orders: 0,
    gross_revenue_usd: 0,
    refund_usd: 0,
    dispute_usd: 0,
    revenue_usd: 0,
    refunds: 0,
    excluded_test_orders: 0,
    excluded_free_orders: 0,
    excluded_friends_family_orders: 0,
    excluded_other_orders: 0,
    unresolved_orders: 0,
  };
}
type Row = ReturnType<typeof base>;
const dims = [
  "day",
  "bucket",
  "utm_source",
  "utm_campaign",
  "utm_content",
  "landing_page",
] as const;
function compare(a: Row, b: Row) {
  for (const k of dims) {
    const x = a[k],
      y = b[k];
    if (x !== y) return x === null ? 1 : y === null ? -1 : x < y ? -1 : 1;
  }
  return 0;
}
function publicSales(s: StudioCounts, complete: boolean) {
  const count = (n: number) => n || complete ? n : null;
  return {
    studio: s.studio,
    paid_orders: count(s.paid_orders),
    batch_2plus: count(s.batch_2plus),
    batch_5plus: count(s.batch_5plus),
    batch_10plus: count(s.batch_10plus),
    unknown_card_count: count(s.unknown_card_count),
    verified_contribution_orders: count(s.verified_contribution_orders),
    estimated_only_contribution_orders: count(s.estimated_only_contribution_orders),
    unknown_contribution_orders: count(s.unknown_contribution_orders),
    unresolved_orders: count(s.unresolved_orders),
    dispute_exposure: count(s.dispute_exposure),
    order_distribution: s.order_distribution.sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  };
}

export function socialReport(
  range: Range,
  { parents, landings, facts, cutovers, projects = [], invalidCaptures = [], asOf = Date.now() }: Evidence,
) {
  const rows = new Map<string, Row>();
  const inRange = (ms: number) => ms >= range.start && ms < range.end;
  function get(r: Row) {
    const key = JSON.stringify(dims.map((k) => r[k]));
    const prior = rows.get(key);
    if (prior) return prior;
    rows.set(key, r);
    return r;
  }
  function rowFor(p: Parent, ms: number) {
    const a = dimension(p);
    if (a.state === "other") return;
    return get(
      base(
        dayFormat.format(ms),
        a.state === "tagged" ? "campaign" : a.state,
        a.last,
        a.landingPath,
      ),
    );
  }
  for (const l of landings) {
    if (
      !inRange(l.receivedAt) ||
      l.utmMedium !== "organic_social" ||
      !["instagram", "facebook"].includes(l.utmSource)
    )
      continue;
    get(base(dayFormat.format(l.receivedAt), "campaign", l)).sessions++;
  }
  const paidAttribution: StudioCounts[] = [];
  for (const project of projects) {
    if (!inRange(project.startedAt)) continue;
    const touch = sanitizeSocialAttribution(project.socialAttribution, project.startedAt);
    if (touch.state !== "tagged" || !touch.last) continue;
    const row = get(base(dayFormat.format(project.startedAt), "campaign", touch.last));
    row.project_starts++;
    breakdown(row.by_studio, studioFor(project.profile, project.occasion)).project_starts++;
  }
  for (const t of invalidCaptures) {
    if (inRange(t)) {
      const row=get(base(dayFormat.format(t),"unknown"));
      row.unresolved_orders++;
      breakdown(row.by_studio,"unknown").unresolved_orders++;
    }
  }
  const starts = new Map<string, Parent[]>();
  const byParent = new Map(parents.map((p) => [p.id, p]));
  const corrections = new Map<string, Fact[]>();
  const captures = new Map<string, Fact>();
  const ambiguous = new Set<string>();
  for (const f of facts) {
    if (f.factType === "capture" && inRange(eventTime(f))) {
      const id = parentId(f) || "missing:" + f.providerObjectId;
      if (
        captures.has(id) &&
        captures.get(id)?.providerObjectId !== f.providerObjectId
      )
        ambiguous.add(id);
      captures.set(id, f);
    } else if (
      f.paymentIntentId &&
      ["refund", "dispute"].includes(f.factType)
    ) {
      const group = corrections.get(f.paymentIntentId) ?? [];
      group.push(f);
      corrections.set(f.paymentIntentId, group);
    }
  }
  for (const p of parents) {
    if (!p.checkoutLineageId || !p.checkoutStartedAt || p.origin === "ADMIN_COMP") continue;
    const group = starts.get(p.checkoutLineageId) ?? [];
    group.push(p);
    starts.set(p.checkoutLineageId, group);
  }
  for (const group of starts.values()) {
    // A subsequent replacement may carry a different campaign. It cannot move the start.
    const p = group.sort((a,b) => a.checkoutStartedAt! - b.checkoutStartedAt! ||
      a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0];
    const t = p.checkoutStartedAt!;
    if (!inRange(t) || group.some(restricted)) continue;
    const a = dimension(p);
    if (a.state !== "tagged" || !a.last || a.last.observedAt > t + 300000) continue;
    const row = get(base(dayFormat.format(t), "campaign", a.last));
    const metric = group.some(testParent) ? "excluded_test_checkout_starts" : "checkout_starts";
    row[metric]++;
    breakdown(row.by_studio, orderStudio(p))[metric]++;
  }
  for (const p of parents) {
    const completed = p.completedAt ?? p.createdAt;
    if (
      p.kind !== "order" ||
      !inRange(completed) ||
      captures.has(p.id) ||
      (p.finalAmountInCents ?? p.amountInCents) !== 0 ||
      !["STUDIO_COMP", "PROMO_CODE"].includes(p.paymentMethod || "") ||
      (!p.completedAt &&
        ![
          "PAYMENT_RECEIVED",
          "QUEUED_FOR_FULFILLMENT",
          "AWAITING_RECIPIENT_ADDRESS",
          "PROCESSING_HANDWRYTTEN",
          "MAILED",
          "SHIPPED",
          "DELIVERED",
          "COMPLETED",
        ].includes(p.status || ""))
    )
      continue;
    const row = rowFor(p, completed);
    if (row) row[testParent(p) ? "excluded_test_orders" : "excluded_free_orders"]++;
  }
  for (const [id, f] of captures) {
    const p = byParent.get(id);
    const row = p
      ? rowFor(p, eventTime(f))
      : get(base(dayFormat.format(eventTime(f)), "unknown"));
    if (!row) {
      // An explicit paid touch superseded organic credit. Never infer payment from fbclid.
      if (p && (purchaseTouchGroup(p) ?? classifyAttributionProperties(p.attribution).group) === "paid") {
        const excluded = captureExclusion(p, f, ambiguous.has(id));
        if (excluded && excluded !== "unresolved_orders") continue;
        const studio = breakdown(paidAttribution, orderStudio(p));
        const adjusted = !excluded && adjustments(p, f, corrections.get(f.providerObjectId) ?? [], asOf);
        if (!adjusted) studio.unresolved_orders++;
        else {
          countSale(studio,p,f,adjusted.refunds,adjusted.disputes,adjusted.hadDispute);
          if (adjusted.exposure) studio.dispute_exposure++;
        }
      }
      continue;
    }
    const exclusion = captureExclusion(p, f, ambiguous.has(id));
    if (exclusion || !p) {
      row[exclusion ?? "unresolved_orders"]++;
      if ((exclusion ?? "unresolved_orders") === "unresolved_orders")
        breakdown(row.by_studio, p ? orderStudio(p) : "unknown").unresolved_orders++;
      continue;
    }
    const studio = breakdown(row.by_studio, orderStudio(p));
    const totals = adjustments(p, f, corrections.get(f.providerObjectId) ?? [], asOf);
    if (!totals) {
      row.unresolved_orders++;
      studio.unresolved_orders++;
      continue;
    }
    const { refunds, disputes } = totals;
    if (totals.exposure) studio.dispute_exposure++;
    countSale(studio, p, f, refunds, disputes, totals.hadDispute);
    if (refunds) row.refunds++;
    if (refunds + disputes < f.amountCents) row.paid_orders++;
    row.gross_revenue_usd += f.amountCents;
    row.refund_usd += refunds;
    row.dispute_usd += disputes;
    row.revenue_usd += f.amountCents - refunds - disputes;
  }
  const { since, until } = range;
  return {
    since,
    until,
    timezone,
    medium: "organic_social",
    attribution_model: "last_tagged_touch_30d",
    paid_attributed_orders: paidAttribution.sort((a,b) => a.studio.localeCompare(b.studio))
      .map(s => publicSales(s, coverage(range, cutovers.orders).status === "complete")),
    coverage: {
      project_starts: coverage(range, cutovers.project_starts),
      sessions: coverage(range, cutovers.sessions),
      checkout_starts: coverage(range, cutovers.checkout_starts),
      orders: coverage(range, cutovers.orders),
    },
    rows: [...rows.values()].sort(compare).map((r) => {
      const known = (m: Metric) =>
        !!cutovers[m] &&
        Number.isSafeInteger(cutovers[m]) &&
        cutovers[m] > 0 &&
        cutovers[m] <= midnight(Date.parse(r.day));
      const publicCount = (n: number, m: Metric) => (n || known(m) ? n : null);
      const {
        day,
        bucket,
        utm_source,
        utm_campaign,
        utm_content,
        landing_page,
        sessions,
        checkout_starts,
        project_starts, by_studio, excluded_test_checkout_starts,
        ...counts
      } = r;
      return {
        day,
        bucket,
        utm_source,
        utm_campaign,
        utm_content,
        landing_page,
        utm_medium: bucket === "campaign" ? "organic_social" : null,
        project_starts: bucket === "campaign" ? publicCount(project_starts, "project_starts") : null,
        by_studio: by_studio.sort((a,b) => a.studio.localeCompare(b.studio)).map(s => ({
          ...publicSales(s,known("orders")),
          project_starts: bucket === "campaign" && s.studio !== "single_personal" ? publicCount(s.project_starts, "project_starts") : null,
          checkout_starts: bucket === "campaign" ? publicCount(s.checkout_starts, "checkout_starts") : null,
          excluded_test_checkout_starts: bucket === "campaign" ? publicCount(s.excluded_test_checkout_starts, "checkout_starts") : null,
        })),
        excluded_test_checkout_starts: bucket === "campaign" ? publicCount(excluded_test_checkout_starts, "checkout_starts") : null,
        sessions:
          bucket === "campaign" ? publicCount(sessions, "sessions") : null,
        checkout_starts:
          bucket === "campaign"
            ? publicCount(checkout_starts, "checkout_starts")
            : null,
        ...Object.fromEntries(
          Object.entries(counts).map(([k, n]) => [
            k,
            publicCount(k.endsWith("_usd") ? n / 100 : n, "orders"),
          ]),
        ),
      };
    }),
  };
}
