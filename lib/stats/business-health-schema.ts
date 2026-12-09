// Boundary shared by the HTTP and MCP serializers. Never copy unvalidated source fields.
type Check = (v: unknown) => boolean;
type Shape = Record<string, Check>;
const nullable = (check: Check): Check => v => v === null || check(v);
const oneOf = (...values: string[]): Check => v => typeof v === "string" && values.includes(v);
const integer: Check = v => Number.isSafeInteger(v);
const count: Check = v => integer(v) && Number(v) >= 0;
const iso: Check = v => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const day: Check = v => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && iso(v+"T00:00:00.000Z");
const fields = (names: string, check: Check): Shape => Object.fromEntries(names.split(" ").map(n => [n, check]));
function exact(shape: Shape): Check {
  const names = Object.keys(shape);
  return value => {
    if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype ||
        Object.keys(value).length !== names.length) return false;
    return names.every(key => Object.hasOwn(value, key) && shape[key]((value as Record<string, unknown>)[key]));
  };
}
const common = {
  ...fields("captured_orders paid_orders gross_cents refunded_orders refund_cents dispute_cents", count),
  net_sales_cents: integer, cards_purchased: nullable(count),
};
function mix(key: string, values: string[]): Check {
  const row = exact({ ...common, [key]: oneOf(...values) });
  return rows => Array.isArray(rows) && rows.length <= values.length && rows.every(row) &&
    new Set(rows.map(r => r[key])).size === rows.length;
}
const period = exact({
  since: day, until: day, in_progress: v => typeof v === "boolean", ...common,
  ...fields("excluded_test_orders excluded_free_orders excluded_friends_family_orders excluded_other_orders unresolved_orders", count),
  by_product: mix("product", ["single","multi_send","wedding","kids","group","unknown"]),
  by_purchase_channel: mix("purchase_channel", ["paid","organic_search","social_referral","email_other","direct_observed","unknown"]),
  ...fields("gross_aov_cents sessions checkout_starts converted_sessions conversion_bps payment_failed_events buyers returning_buyers returning_buyer_bps stripe_fees_cents supplier_cost_cents ad_spend_cents", nullable(count)),
  sessions_by_channel: v => v === null,
  ...fields("contribution_cents contribution_margin_bps", nullable(integer)),
});
const states = "rejected uncertain refund_pending missing_manifest authorized_hold awaiting_address scheduled overdue active";
const operations = exact({
  as_of: iso,
  obligations: nullable(exact(fields(states, exact({ parents: count, cards: nullable(count) })))),
  payment_verification_failed: nullable(count), oldest_actionable_age_seconds: nullable(count),
  refunds: nullable(exact(fields("reserved pending",count))),
  outbox: nullable(exact(fields("pending leased failed dead_letter",count))),
  incidents: nullable(exact(fields("error warning info critical unknown",count))),
  probe: exact({ status: oneOf("healthy","unknown"), checked_at: nullable(iso), last_success_at: nullable(iso) }),
});
const coverageItem = exact({
  scope: oneOf("all","ordinary_only","all_age"), status: oneOf("complete","partial","unavailable"),
  reason: nullable(oneOf("unresolved_orders","missing_count","count_mismatch","missing_cost","duplicate_cost","missing_spend","missing_identity","missing_history","privacy_unverified","unlinked","pre_cutover","missing_rollup","zero_denominator","missing_probe","stale","cap","missing_index","deadline","read_failed")),
  evidence_at: nullable(iso), reliable_since: nullable(iso), covered: nullable(count), required: nullable(count),
});
const periodCoverage = exact(fields("sales cards_purchased by_product by_purchase_channel gross_aov_cents sessions sessions_by_channel checkout_starts converted_sessions conversion_bps payment_failed_events buyers returning_buyers returning_buyer_bps stripe_fees_cents supplier_cost_cents contribution_cents contribution_margin_bps ad_spend_cents", coverageItem));
const attention = oneOf("unresolved_orders","missing_count","count_mismatch","dispute_exposure","rejected","uncertain","refund_pending","missing_manifest","overdue","payment_verification_failed","dead_letter","open_incidents","probe_unknown","operations_incomplete","previous_unavailable");
const report = exact({
  schema_version: v => v === 1, environment: oneOf("staging", "production"), timezone: oneOf("America/Chicago"),
  generated_at: iso, as_of: iso, current: period, previous: nullable(period), operations_now: operations,
  coverage: exact({ current: periodCoverage, previous: nullable(periodCoverage),
    operations_now: exact(fields("orders batches deliveries refunds obligations outbox incidents probe", coverageItem)) }),
  attention_codes: v => Array.isArray(v) && v.length <= 20 && v.every(attention) && new Set(v).size === v.length,
});
export function safeReport(value: unknown, since: string, until: string, environment: "staging" | "production" = "staging"): boolean {
  if (!report(value) || (value as {environment: unknown}).environment !== environment) return false;
  const data = value as {current:{since:string;until:string;in_progress:boolean};previous:unknown};
  return data.current.since === since && data.current.until === until &&
    (!data.current.in_progress || data.previous === null);
}
