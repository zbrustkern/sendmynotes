export function fixtureReport(since = "2026-12-07", until = since) {
  const as_of = "2026-12-08T17:00:00.000Z";
  const record = (keys: string, value: unknown) => Object.fromEntries(keys.split(" ").map(k => [k, value]));
  const sales = { captured_orders: 2, paid_orders: 2, cards_purchased: 4, gross_cents: 3600,
    refunded_orders: 1, refund_cents: 900, dispute_cents: 0, net_sales_cents: 2700 };
  const current = { since, until, in_progress: false, ...sales, gross_aov_cents: 1800, excluded_test_orders: 0,
    excluded_free_orders: 0, excluded_friends_family_orders: 0, excluded_other_orders: 0, unresolved_orders: 0,
    by_product: [{product:"multi_send", ...sales}], by_purchase_channel: [{purchase_channel:"unknown", ...sales}],
    ...record("sessions sessions_by_channel checkout_starts converted_sessions conversion_bps payment_failed_events buyers returning_buyers returning_buyer_bps stripe_fees_cents supplier_cost_cents contribution_cents contribution_margin_bps ad_spend_cents",null) };
  const item = { scope: "all", status: "complete", reason: null, evidence_at: as_of, reliable_since: null, covered: 2, required: 2 };
  const metrics = record("sales cards_purchased by_product by_purchase_channel gross_aov_cents sessions sessions_by_channel checkout_starts converted_sessions conversion_bps payment_failed_events buyers returning_buyers returning_buyer_bps stripe_fees_cents supplier_cost_cents contribution_cents contribution_margin_bps ad_spend_cents",item);
  return { schema_version: 1, environment: "staging", timezone: "America/Chicago", generated_at: as_of, as_of,
    current, previous: null, operations_now: { as_of, obligations:null, payment_verification_failed:null,
      oldest_actionable_age_seconds:null, refunds:null, outbox:null, incidents:null,
      probe:{ status:"unknown",checked_at:null,last_success_at:null } },
    coverage:{ current:metrics, previous:null, operations_now:record("orders batches deliveries refunds obligations outbox incidents probe",{...item,scope:"all_age"}) },
    attention_codes:["probe_unknown","previous_unavailable"] };
}
