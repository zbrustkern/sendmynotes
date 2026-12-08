# Sprint 0042 — SendMyNotes business health for ChatGPT Dot

**Review draft 2 · December 8, 2026 · Codex only · Pending independent re-review**

**Decision requested** — Review the revised plan against Antigravity’s seven findings. The founder has approved direct access, the MCP/OAuth fallback, staged metrics, privacy-filtered email matching, verified-only sales totals and configurable briefings. This is a planning document. Implementation, account connection, credentials, scheduling and deployment await separate approval.

**Review baseline** — `zbrustkern/sendmynotes` production release `d7af3fd` plus verification docs `f68fa11`. The Markdown stands alone. Use repository-relative paths below to check the evidence. Compare with current main before implementation.

## Pyramid index

- **L0** — Give the founder a private, on-demand report answering “What sold, what did we keep, what needs attention, and how reliable is the data?”
- **L1**
  - Phase 0 gates all report work on a witnessed interactive and scheduled Dot connection. Both direct HTTPS and an authenticated remote MCP adapter are in scope.
  - V1 requires verified sales, exclusions, product and purchase-channel mix, original cards purchased, and current operations across all ages. Unresolved purchases stay visible alongside verified totals.
  - Define optional measures now. Enable each when its sources support it, with explicit scope, coverage and reasons for gaps.
  - Deliver one configurable daily briefing with a Monday review. Keep issues inside briefings and preserve Muse’s separate access.
- **L2** — [Briefings](#briefings) · [Connection proof](#connection-proof) · [Metric definitions](#metric-definitions) · [Operations now](#operations-now) · [Report contract](#report-contract) · [Delivery plan](#delivery-plan) · [Independent validation](#independent-validation) · [Review handoff](#review-handoff)

## Overview

Muse answers which organic posts led to visits and sales. Dot should answer how the whole business is doing, even when a buyer came through search, a direct visit, a referral or an unknown source. The founder should be able to ask a follow-up such as “Did we sell more cards because more people bought, or because one group order was larger?” If buyer coverage is missing, Dot can still compare purchases and cards and explain the gap.

Sprint 0041 shipped `GET /api/stats/social` and a dedicated bearer verifier. The repository establishes the SendMyNotes HTTP endpoint. Muse’s client implementation and portability remain unverified. Its organic landing receipts count tagged visits per link. Summing them would miss other traffic and could count a session more than once. The December 8, 2026 3:03 p.m. Chicago social cutover applies only to those measures. Establish coverage independently for each business metric.

Read `AGENTS.md`, `docs/CANONICAL_PROJECT_BRIEF.md`, `docs/CANONICAL_PRODUCT_SPECS.md` and `docs/sprints/evidence/SPRINT-0041/{REVIEW,OPERATIONS}.md`. Sprints 0039–0040 introduced same-session second purchases and paid history. Six independent purchases confirmed on November 9 are a historical observation. They establish neither unique buyers nor a conversion baseline.

## Briefings

**Founder decisions** — Dot can fetch the report at will, independently of any schedule. Start with one private briefing at **8 a.m. America/Chicago every day**. Monday combines the daily and weekly views in one message. Keep all alerts inside the briefing. An on-demand question can surface current issues immediately. Leave existing SendMyNotes operational notifications outside this integration.

**On demand** — Support questions such as “How are we doing today?”, “What changed last week?” and “Is anything stuck right now?” Fetch fresh data when asked, show the Chicago cutoff, and distinguish open work now from sales in the requested window. Access continues when the schedule is paused. A test schedule is disposable. The regular schedule is adjustable, has no campaign end date and starts only after release approval.

**Delivery rules** — Configure the cadence, local time, weekly branch day and trend floor in the briefing instructions or scheduler. Default to 08:00 Chicago daily. Dot owns retry deduplication by founder, environment and local briefing date. Verify this behavior in the actual client. The stateless report has no delivery ledger and cannot guarantee exactly-once messages. If retries duplicate a briefing, record the gap and resolve the client configuration or scope a separate delivery-state mechanism before sign-off. Manual reads never consume a scheduled briefing. A failed read yields “Report unavailable” with the last verified time if known. Never reuse an old result as current.

**Daily format** — Use yesterday’s completed Chicago date for both parameters. Lead with actionable issues, then independent purchases, cards, gross and net sales, refunds, available contribution and material gaps. Translate fixed codes into founder-facing language in Dot. Direct the founder to the appropriate authenticated admin section for action. Dot has no operational controls.

**Monday format** — Make two reads, yesterday (Sunday) and the last completed Monday–Sunday. Compare the latter with its returned prior week. Combine both in one message. Use the freshest operations snapshot once, never sum overlapping periods, and label a failed branch separately. Give absolute changes, product and channel mix, available repeat and cost evidence, and up to three supported priorities. The default percentage-trend floor is 20 paid orders in **each** window, configurable by the founder. Suppress relative changes for zero baselines, incompatible scopes, incomplete periods or insufficient volume. Always label verified-only figures. This editorial threshold does not establish significance.

**Example using invented figures** — “One paid card needs a fulfillment review. Yesterday, two purchases covered four cards. Gross sales were $36 and a $9 refund brought net sales to $27. The group order accounted for three cards. Supplier costs are incomplete, so contribution is unknown.”

## Connection proof

**Phase 0 is a hard go/no-go checkpoint.** Before Phase 1 or report implementation, test a minimal private staging stub in the founder’s actual Dot account. It returns synthetic aggregates and an atomically increasing integer nonce per request. The nonce and its counter exist only in the disposable test stub. Check workspace permissions, unattended execution, delivery controls and revocation. OpenAI describes supported apps and recurring tasks separately from custom server access. Account compatibility requires direct evidence. [Dot guide](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) · [Custom MCP connections](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

| Path | When to use it | Required staging proof |
|---|---|---|
| A · Direct HTTPS | Dot can securely attach a static bearer to a fixed GET during manual and unattended reads. | Dedicated credential in a protected client store, sent only in the Authorization header over HTTPS. Validate its digest in constant time. Reject redirects, credentials in URLs and access outside this route. |
| B · Remote MCP with OAuth 2.1 | Use when A is unsupported or cannot satisfy security or scheduling requirements. This work is included in 0042. | Provide a thin Streamable HTTP adapter at `POST /mcp`, with SSE responses or a compatibility transport only if required by the client. Expose one read-only tool, `get_business_health(since, until)`. Permit required protocol initialization and discovery only. Validate dates and call a fixed backend with server-held authorization. Prevent arbitrary URLs, extra tools and user-controlled headers. |

**Path B authorization** — Publish `/.well-known/oauth-protected-resource` and authorization-server or OIDC discovery metadata. Use authorization code with PKCE S256, exact redirect URIs and a client registration approach supported by the verified host (CIMD, DCR or preregistration). Check issuer, signature, audience, expiry, founder subject, environment and the sole `business_health.read` scope on every call. Demonstrate secure unattended renewal and revocation of access and refresh grants. Keep the internal bearer private to the adapter. Reject token passthrough, wrong audiences and other accounts. Separate OAuth protocol responses from the strict report payload. [OpenAI authentication guide](https://developers.openai.com/plugins/build/auth)

**Go checklist for the selected path**

1. Witness an interactive read and two unattended runs at least five minutes apart. Log sanitized times and strictly increasing nonces. Confirm private delivery, fresh reads and correct retry handling.
2. Pause the test schedule, make a successful manual read, then revoke the credential or grant. Verify “Report unavailable” on the next read, including a refresh attempt for Path B. Test restoration with a replacement grant and continued rejection of the old one.
3. Confirm zero secret material in prompts, URLs, transcripts, evidence and logs, and zero unsolicited notifications between briefings. Configure the client to restrict updates to the agreed briefings. Test a second account and scope isolation. Remove the disposable test schedule and credentials.
4. Record the path, client capabilities, redacted proof, gaps and revised effort. If A fails, proceed to B. If neither works, stop before Phase 1 and report the blocker. A push-only summary, curl check or successful ordinary ChatGPT connection cannot satisfy the Dot requirement.

## Metric definitions

### Core sales and exclusions

- Join verified live USD Stripe captures in `financial_facts` to exact parents in `orders` and `weddingBatches`, including parents outside the reporting window. Prefer `providerCaptureEventAt`, then documented `occurredAt`. Validate canonical capture ID, amount, currency, environment and parent linkage. Count one purchase per parent, including multi-send and studio batches. Two independently captured purchases remain two even in one session.
- Reuse pure classification and adjustment logic from `lib/stats/social-report.ts` before the social filter. Keep the business reader independent of Muse flags and social coverage. Deduplicate provider facts, parent reads and unresolved cases. Route malformed capture document IDs, ambiguous parents, conflicting payments and unsupported adjustments to reconciliation in the business adapter. Never let one bad capture throw a report-wide 503. Count one unresolved case per distinct affected parent or distinct unmatched capture when no parent is known. Never export internal keys.
- **Verified-only rule** — If `unresolved_orders > 0`, exclude uncertain cases from verified sales, preserve every verified total (including an observed zero), set sales and dependent coverage to `partial`, emit `unresolved_orders` in `attention_codes` and show “Verified purchases only — N need reconciliation” in Dot. Suppress misleading trend claims. Null is reserved for unavailable inputs, unreadable or overflowed sources and undefined denominators. Never treat a truncated source as a successful verified subset.
- Apply one exclusion per parent in order of priority — test/sample/founder, free/comp, Friends & Family, other admin-origin, unresolved. Preserve `lib/stats/family-policy.ts` decision-time ordering, explicit undo and admin tie priority for both parent types. Exclude replacements represented by `isComp` or `origin === "ADMIN_COMP"`. The baseline has no separate `isResend` flag. Include completed zero-dollar ordinary **and studio** parents once, even without a Stripe capture. Use immutable completion evidence (`completedAt` or verified studio `settledAt` and finalized zero quote/comp evidence). Missing settlement evidence is a gap. Never count a draft, pending intent or an initialized zero balance as a free purchase.
- `captured_orders` includes eligible fully refunded purchases. `paid_orders` excludes fully refunded parents. Sum successful linked refund amounts once per provider refund, count distinct refunded parents, and restate the original capture period even for late adjustments. Pending refunds remain operational issues. Net sales = gross captures − successful refunds − linked dispute exposure. Keep all calculations in integer USD cents. Gross AOV = gross / captured orders, rounded half up once.
- Raw disputes in `lib/financial-ledger.ts` lack an outcome. Deduct linked exposure once. Where a reviewed, matching `repeatBuyer.disputeResolutions` entry exists, reconcile the exact dispute and its verified net loss, releasing won exposure. Never infer a win from silence or count both exposure and loss. Flag inconsistent or overlapping deductions for reconciliation. Preserve Muse’s convention that a fully disputed $9 purchase still has one paid order and $0 net while unresolved exposure is $9. Explain the exposure in Dot. Document any difference from Muse due to verified resolutions.

### Core product, card and channel breakdowns

Add narrow projections in `lib/stats/business-health-source.ts` for `multiSend.version`, `multiSend.kind`, `multiSend.manifestComplete`, `purchaseMeasurement.itemCount`, `studioProfile`, `projectId`, `quote.count` and the required settlement, attribution and eligibility fields. Never select the full parent, quote, multi-send object or `multiSend.recipients`.

| Measure | Rule |
|---|---|
| Product mix | Use `single`, `multi_send`, `wedding`, `kids`, `group`, `unknown`. Map studio `corporate` to group. For missing `studioProfile`, batch bounded reads of `weddingProjects` with `fieldMask: ["profile"]`. Use `resolveWeddingBatchStudio` in `lib/wedding/measurement.ts`. An existing legacy project with no profile maps to wedding. A missing project stays unknown. |
| Cards purchased | Original units on eligible captures, before refunds. Single = 1. Studio = validated `quote.count`. Multi-send = positive integer `purchaseMeasurement.itemCount` from `lib/purchase-measurement.ts`. When `manifestComplete === true`, cross-check with a bounded parent `deliveries.count()` aggregation. There is no `multiSend.quote.count`. Missing count or mismatch makes card coverage partial. Report only verified units, null when none can be established, and preserve the purchase amount. |
| Purchase-channel mix | Classify each purchase once from its permitted frozen attribution using the repository classifier. Use `paid`, `organic_search`, `social_referral`, `email_other`, `direct_observed`, `unknown`. Missing, restricted or ambiguous evidence goes to unknown. Each product and channel breakdown independently reconciles to verified sales. Do not infer a channel from a buyer’s later activity. |

### Optional measures and coverage

Keep every field in the v1 response. A module can become available independently. Use `scope: "all"` or `"ordinary_only"` per measure and window. A narrower result must carry its label into Dot. For an unsupported all-product measure use null, `status: "unavailable"` and a fixed reason. Never substitute a narrower denominator silently.

| Module | Evidence, calculation and fallback |
|---|---|
| Traffic | Deduplicate eligible sessions across `telemetry_events` and `telemetry_events_v2` using a verified identity and one entry channel. Remove bot, founder, test and privacy-restricted activity. Use complete bounded daily rollups or proven bounded reads. Avoid scanning 62 days of raw events on every request. Without coverage use `missing_rollup` or `cap`. Social receipts cannot represent sitewide traffic. |
| Checkout | Count distinct eligible first starts by `checkoutLineageId` and `checkoutStartedAt`, excluding retries, test and admin activity. These fields depend on `SOCIAL_CAPTURE_ENABLED` after the December 8 cutover. Confirm path-specific dates and gaps. Mark earlier windows `pre_cutover`. Navigation events cannot repair them. |
| Conversion | The denominator is all eligible sessions starting in the window. Count each once in the numerator if it includes a linked independent paid purchase by window close. Require complete deduplication and linkage. Studio `sessionId` is an auth token hash in `lib/wedding/server.ts`. Never join it to analytics. A browser `wedding_purchase_completed` event misses webhook-only or blocked-JS cases. Return `unlinked` for all-product conversion or give a verified ordinary-only rate. Zero denominator gives null. |
| Payment signals | Count observed browser `payment_failed` events from `components/CheckoutStep.tsx` and `components/v3/Step4ReviewAndPayment.tsx` as `ordinary_only`. Report no studio failure rate without evidence. An isolated browser error cannot establish an outage. |
| Repeat buyers | Count distinct eligible buyers with paid purchases in the window and the subset with a qualifying purchase **before** it. Divide the latter by the former only with complete history for the declared scope. Two purchases within the window alone do not establish a returning buyer. Apply the identity policy below. |
| Economics | Contribution = net sales − recorded Stripe fees − actual allocated supplier costs for the same cohort, including incurred costs on refunded sales. Margin requires positive net sales. Publish actual covered/required counts. Treat dated, corrected ad spend separately with evidence for every day, including zero-spend days. Missing spend suppresses spend, independent of pre-ad contribution. Never label contribution profit. |

**Identity policy approved for Dot** — Build an isolated server-side HMAC-SHA-256 adapter over normalized buyer email with a private, environment-specific key. A per-order `repeatBuyer.identityUseApproved` manifest is unnecessary for this adapter. Preserve existing admin policy elsewhere. Minimize the privileged identity projection and keep matching in memory. Exclude `isRedacted`, GPC, opt-out and denied consent before matching. Honor `account_privacy_requests` deletions against prior and current orders, including deletions after capture. Remove affected identities from both sides of the comparison. Fail closed on unreadable deletion evidence or uncertain permissions. Never return, log or cache raw emails, hashes or identity links.

Ordinary matching uses `customerEmail` and verified account linkage. Studio `buyerEmail` is optional and `actorId` is not an owner UID. Require verified actor-to-account deletion linkage before including studios. Otherwise label ordinary-only coverage and record the studio gap. The truncated `second_card_paid_history` index holds at most two order IDs per identity and cannot guarantee post-capture deletion handling. Use bounded eligible history with current family decisions instead. Unverified history yields `missing_history`.

**Actual costs** — Baseline production capture writers do not populate actual `stripeFeeCents` and `supplierCostCents` on financial facts. Expect `contribution_cents: null` with `missing_cost` until fees and invoices exist. Avoid the estimating finance summary and the full-collection, last-write-wins behavior of `querySupplierCostsForOrders()`. Read `supplier_cost_allocations.where("orderId", "in", chunk30)` for at most 30 distinct parents per chunk. Reject estimates and invalid currency. Deduplicate identical allocations by parent and invoice ID. Conflicting duplicates or multiple distinct invoices produce `duplicate_cost` unless a verified rule establishes additive, nonoverlapping charges. Never extrapolate the single-card example to discounted, international or batch orders.

## Operations now

Read the current backlog independently of the sales date range. Include older real obligations, gifts and complimentary sends. Ignore simulations and test holds. Use server-only projected queries, page deterministically with a cap plus one sentinel per source and a shared deadline. Resolve exact parents for child hits even when their parents were absent from the open queries. Deduplicate internally by parent path and delivery path. Do not export paths.

| Source | Required query or union of queries |
|---|---|
| `orders` | `where("status","in",["PAYMENT_RECEIVED","AWAITING_RECIPIENT_ADDRESS","DISPATCHING","DISPATCH_UNCERTAIN","PROCESSING_HANDWRYTTEN","QUEUED_FOR_FULFILLMENT","PAYMENT_VERIFICATION_FAILED","FAILED"])` plus `where("fulfillmentStatus","in",["MULTI_SEND_HELD","MULTI_SEND_PREPARATION_UNCERTAIN","MULTI_SEND_READY","MULTI_SEND_CHECKING","MULTI_SEND_PARTIAL"])`. Distinguish payment verification from paid obligations. Completed multi-send parents can remain queued. Evaluate their children independently. |
| `weddingBatches` | `where("dispatchStatus","in",["awaiting_release","queued","dispatching","paused","checking","partial","held"])` plus `where("status","==","reconciliation")` and `where("dueAt",">",0)` for due or scheduled work awaiting dispatch state. Verify held/legacy coverage, including missing dispatch fields, with a bounded `where("status","==","held")` fallback. Discard completed obligations after joining delivery evidence. |
| `collectionGroup("deliveries")` | `where("state","in",["PENDING","DISPATCHING","DISPATCH_UNCERTAIN","REJECTED","REFUND_PENDING","held","pending","dispatching","retry","quarantined","rejected"])`. Restrict accepted paths to direct children of `orders` and `weddingBatches`. Query independently of parent status. `lib/multi-send/orders.ts` can assign `MULTI_SEND_COMPLETE` when a child is `REJECTED`. |
| `weddingRefunds` | `where("status","in",["reserved","pending"])`. Reconcile by batch and child against `lib/wedding/refunds.ts`. Deduplicate against child refund state. A pending refund does not reduce sales. |
| `transactional_outbox` | `where("status","in",["pending","leased","failed","dead_letter"])` **before** applying the bound. Count dead letters separately. Never load the completed history to filter it in memory. |
| `system_incidents` | `where("resolved","==",false)`. Project severity only and count by enum. |
| `reliability_checks/synthetic` | Read one document. The audited baseline has no writer. Missing or stale evidence gives `probe.status: "unknown"`. Require valid check ordering, last success within five minutes, complete coverage and zero errors to report healthy. An empty queue proves no such thing. |

**Index deliverable** — In Phase 2 add an ascending single-field `COLLECTION_GROUP` override on `deliveries.state` to `firestore.indexes.json`, preserving existing collection indexes and the `supplierOrderId` override. Add composites required by the final filters and pagination. Deploy indexes to staging and prove readiness with the actual query shapes. Repeat before enabling production. Missing indexes or overflow must surface as gaps, never an empty backlog.

**Counting** — Count distinct affected parents and cards separately. Assign each obligation one primary state in descending priority — rejected or failed, uncertain or quarantined, refund pending, missing manifest, authorized hold, awaiting address, scheduled, overdue, active. Keep independent refund-job counts. Missing manifests require review. Check release eligibility, due time and retry rules before labeling work overdue. Show oldest actionable age. Supplier acceptance and mailing never establish confirmed receipt. Do not infer a backlog delta from two sales windows.

## Report contract

Path A uses the following fixed backend request. Path B calls the same read service through the authenticated adapter. Keep the HTTP route’s GET-only restrictions separate from MCP transport methods.

```http
GET /api/stats/business-health?since=2026-12-07&until=2026-12-13
Authorization: Bearer <dedicated-dot-credential>
```

Accept exactly one of each strict ISO date, inclusive in `America/Chicago`, for 1–31 calendar days. Use the next local midnight as the exclusive end. Allow today as the end date for on-demand reads. Clip to the verified read time, return `in_progress: true` inside the current window and suppress period comparisons until it closes. Reject future, impossible, reversed, duplicate and extra parameters. Build the adjacent prior period of equal calendar length server-side using the same evidence cutoff. For an in-progress window return `previous: null`. Read current operations once. Weekly amounts may change after late refunds. Parameterize shared date parsing with `parseRange(params, { allowFuture })`. Preserve Muse’s future-date support and explicitly reject future dates for Business Health. Freeze the reference clock in regression tests.

### Forward-compatible schema

Define typed, fixed keys from day one. Return only `schema_version` (integer), `environment`, `timezone`, `generated_at`, `as_of`, `current`, `previous`, `operations_now`, `coverage` and `attention_codes`. Use integer cents and basis points. Compute deltas from unrounded inputs. Each period contains the following groups.

| Group | Required fields |
|---|---|
| Window and sales | `since`, `until`, `in_progress`, `captured_orders`, `paid_orders`, `cards_purchased`, `gross_cents`, `refunded_orders`, `refund_cents`, `dispute_cents`, `net_sales_cents`, `gross_aov_cents` |
| Exclusions and mix | `excluded_test_orders`, `excluded_free_orders`, `excluded_friends_family_orders`, `excluded_other_orders`, `unresolved_orders`, `by_product`, `by_purchase_channel`. Each breakdown row has one enum dimension plus captured orders, paid orders, cards, gross, refunds, disputes and net sales. |
| Funnel and retention | `sessions`, `sessions_by_channel`, `checkout_starts`, `converted_sessions`, `conversion_bps`, `payment_failed_events`, `buyers`, `returning_buyers`, `returning_buyer_bps` |
| Economics | `stripe_fees_cents`, `supplier_cost_cents`, `contribution_cents`, `contribution_margin_bps`, `ad_spend_cents` |

`operations_now` contains `as_of`, affected parent/card counts by obligation state, oldest actionable age in seconds, reserved/pending refund counts, outbox counts by status, open incidents by severity and probe status/check times. Return this snapshot once per response.

For each period, source and dependent measure, include `scope`, `status` (complete, partial, unavailable), `reason`, evidence timestamp, reliable start and covered/required counts when known. Distinguish read time from source freshness. Use a closed reason set including `unresolved_orders`, `missing_count`, `count_mismatch`, `missing_cost`, `duplicate_cost`, `missing_spend`, `missing_identity`, `missing_history`, `privacy_unverified`, `unlinked`, `pre_cutover`, `missing_rollup`, `zero_denominator`, `missing_probe`, `stale`, `cap`, `missing_index`, `deadline` and `read_failed`. A complete metric may have a null reason. Unknown probe status and unavailable optional data cannot justify an all-clear message.

### Privacy, authentication and resource bounds

- Serialize from scratch with a recursive allowlist and validate **both keys and values**. Zero free-text strings in report JSON or application errors. Permit only finite numbers, nulls, booleans, validated ISO dates/timestamps, `America/Chicago`, `production` or `staging`, and closed enums for dimensions, scopes, states, severity, reasons, codes and errors. Reject unknown keys or values. Never forward `fulfillmentError`, `deliveries.error`, incident `summary` or `technicalDetails`, raw UTMs, IDs, hashes, addresses, note text, emails, session data, secrets or `error.message`. Use fixed safe log events and numeric counters. Dot renders prose outside the API.
- Use separate production and staging credentials, default-off flags, independent revocation and a kill switch. Authenticate before reading report data. Enforce private, no-store caching on every response. Return 401 for invalid credentials, 405 for unsupported report methods including HEAD and OPTIONS, 400 for bad authenticated queries, 429 for throttling and generic 503 for unsafe runtime, disabled access, serialization failure or an unusable core report. Return 200 with explicit gaps for isolated failures. Null unavailable or overflowed measures and their dependents. Never drop all verified sales because one parent is unresolved.
- App Hosting allows ten instances. After authentication permit **one bounded operational Firestore rate-limit transaction** per request, shared across instances by environment and consumer scope `dot_business_health`. Retain at most 20 accepted timestamps in a rolling 60-second window, prune logically on each request and configure TTL cleanup on the limiter record. Use trusted server time. Deny request 21 before report reads, fail closed if the limiter is unavailable, and avoid charging both adapter and backend for one call. Never key on `x-fah-client-ip`. No business writes or delivery ledger on GET. Test isolation from Muse and admin routes.
- Use consistent snapshots where supported, projected reads, bounded joins, hard deadlines and overflow detection. Measure index coverage, latency, reads and cost over the maximum combined 62 days. Record source caps in evidence. Avoid the full order census and admin diagnostics in `lib/admin-measurement-source.ts` (2,000 ordinary orders, 500 telemetry events, 100 legacy reconciliation entries). Test Muse parity before and after extracting shared logic.

**Synthetic sales excerpt** for the daily example, with USD cents. Other response sections are omitted here.

```json
{
  "captured_orders": 2,
  "paid_orders": 2,
  "cards_purchased": 4,
  "gross_cents": 3600,
  "refunded_orders": 1,
  "refund_cents": 900,
  "dispute_cents": 0,
  "net_sales_cents": 2700,
  "gross_aov_cents": 1800,
  "contribution_cents": null
}
```

## Delivery plan

**V1 release scope** — A proven direct Dot connection, verified sales and exclusions, product and purchase-channel mix, card counts, all-age operations, strict schema, privacy, shared throttling, revocation and briefing behavior. The full schema ships in v1. Enable email-HMAC repeat buyers if privacy and history tests pass, otherwise stage the module with explicit coverage.

| Phase | Work and files | Required exit | Engineering hours |
|---|---|---|---|
| 0 · Transport gate | Prove A or B against the disposable staging stub. Record account permissions, registration or secret handling, nonce evidence, revocation and schedule behavior. | Written go/no-go before Phase 1. Select one transport. | A 2–4 or B 8–16 |
| 1 · All-channel money and mix | Add typed contract and `lib/stats/business-health-{source,report}.ts`. Extract pure helpers from `lib/stats/social-{source,report}.ts` with explicit range and malformed-capture policies. Reuse `family-policy.ts`, verify `lib/financial-ledger.ts` linkage and card counts. | Independent reconciliation, exclusions, product/channel sums, partial totals and unchanged Muse behavior. | 4–6 |
| 2 · Operations and indexes | Implement projected reads using the status definitions in `lib/multi-send/orders.ts`, `lib/wedding/{dispatch,refunds}.ts` and `app/api/admin/reliability/route.ts`. Update `firestore.indexes.json`, verify group indexes, paging, caps and queue filtering. Never invoke workers. | All-age fixtures pass on staging with deployed indexes, including a completed parent with a rejected child. | 3–5 |
| 3 · Secure report and client | Add `app/api/stats/business-health/route.ts`, handler, strict serializer, consumer limiter, TTL, flags, runtime bindings and briefing configuration. Connect the proven A client or harden and integrate B’s MCP adapter and OAuth lifecycle. | Scope isolation, leak tests, rate limits and actual authenticated Dot report reads. | A 3–5 or B 6–10 |
| 4 · Validate and hand off | Add focused `tests/business-health-*.test.ts` and sanitized evidence under `docs/sprints/evidence/SPRINT-0042/`. Test scheduled messages, rollback, deployment controls and founder-readable gaps. | Independent validation and founder release decision. | 3–5 |

**Revised planning estimate** — Path A totals **15–25 hours**. Path B totals **24–42 hours**, including its Phase 0 proof and production-ready integration. The earlier 10–16 hours assumed an already working connection. If A takes a full trial before switching to B, add 2–4 hours for that trial. These estimates assume a usable authorization provider for B and exclude account provisioning, index builds, unattended waiting time and founder review. Reforecast at the gate if a new identity service is needed. Preserve direct access as the target.

**Incremental work** — Budget 3–6 additional hours for the optional HMAC adapter if privacy-safe linkage and complete history exist. Estimate new 62-day session rollups, studio telemetry linkage, Stripe and Handwrytten cost ingestion, spend verification, history repair and a synthetic probe writer separately after source discovery. Each module must pass its own fixtures before its coverage can change. Do not require those pipelines for core sign-off.

## Independent validation

Use hand-calculated fixtures and synthetic data or isolated staging. Mock external payments, messaging and physical dispatch. Only the private Dot staging briefings are intentional test deliveries. Never run fulfillment scripts as audit checks. Exercise the following cases at the adapter, report and HTTP boundaries as appropriate.

### Accounting and parity

| Test | Expected result |
|---|---|
| Same buyer, one $9 single and one $27 three-card group capture, one successful $9 child refund replayed twice | Match the JSON excerpt. One buyer only if linkage is permitted and complete. One converted session if both purchases belong to the same eligible session. |
| Add the other two $9 child refunds after period close | Original period retains $36 gross, four original cards, one refunded parent, $27 refunded, one paid purchase and $9 net. A separate linked $2 dispute on the single gives $7 net. Duplicate webhooks change nothing. |
| Mark that fully refunded group Friends & Family, then undo over an older manifest | Mark leaves $9 gross, zero customer refunds, $2 disputed, $7 net and one family exclusion. Undo restores prior rows. Exercise ordinary orders, ties and later manifest decisions as well. |
| One independent $9 domestic single with verified $4.88 supplier and $0.56 processor costs | $3.56 contribution before ads and operations, 3,956 basis points. Removing either actual cost yields null contribution. A discounted $7 second purchase cannot inherit those fees. |
| One verified $9 capture plus an unmatched capture, repeated with a malformed capture document ID | HTTP 200, `gross_cents: 900`, `net_sales_cents: 900`, `paid_orders: 1`, `unresolved_orders: 1`, partial sales coverage, attention code and verified-only banner. No double count or global failure. |
| Fully disputed $9 capture, then a reviewed win with zero net loss | One paid order in both reads. Exposure falls from $9 to $0 and net rises from $0 to $9. Replaying the resolution changes nothing. |
| Completed free ordinary and studio parents plus an abandoned zero quote, test, sample and admin replacement | Count the two completed free parents once each. Exclude the abandoned quote. Verify separate test, admin and comp classifications without adding paid sales. |
| Multi-send with canary recipient data, `purchaseMeasurement.itemCount: 3`, complete manifest and three deliveries | Three cards, one purchase. Inspect every Firestore select and field mask for accidental recipient or whole-object projection. Repeat with absent item count and mismatched delivery count. Card coverage becomes partial while the amount remains verified. |
| Legacy batch missing `studioProfile` plus existing unprofiled project | Bounded profile-only read gives wedding. Missing project gives unknown. Exercise all five products, unknowns and all channels. Both breakdowns tie to verified totals. |
| Freeze time at December 8, 2026. Request February 1–7, 2027 on both routes | Muse returns 200 and Business Health returns 400. Verify today’s cutoff, 31/32-day boundary, year rollover, zero denominators, Chicago March 8 and November 1, 2026 (23/25 hours) and contiguous prior periods. |

### Operational and optional evidence

| Test | Expected result |
|---|---|
| Query yesterday only. Seed a 45-day-old synthetic live-mode multi-send marked `MULTI_SEND_COMPLETE` with one `REJECTED` child, a 45-day-old pending `weddingRefunds` entry, 2,050 completed outbox documents and one dead letter. | One affected rejected parent and one rejected card, one pending studio refund and one dead letter. Completed history does not exhaust the bound. Confirm the collection-group query uses the deployed index. |
| Add an authorized hold, future schedule, stale or absent probe and missing manifest | Holds and future work stay distinct from overdue failures. Manifest exception visible. Probe unknown. No between-briefing notifications. |
| Two qualifying ordinary purchases for the same email, one before and one inside the window, no manual repeat-buyer manifest | One returning buyer when enabled. Repeat with a deletion request and separately with GPC on the earlier record. The restricted evidence cannot produce a returning buyer. Check redaction, opt-out, consent denial, incomplete deletion reads and missing studio identity. No emails or hashes escape. |
| Two eligible sessions, two purchases in one session, plus bot and founder traffic | With complete linkage, one converted session out of two gives 5,000 bps. A webhook-settled studio purchase with no browser event keeps verified sales and produces null all-product conversion with `unlinked` or a labeled ordinary-only result. Verify `pre_cutover`, missing rollups and ordinary-only payment failure signals. |
| Duplicate actual allocations, missing fees and incomplete spend | Deduplicate identical invoice replays. Conflicting or unverified multiple invoices give `duplicate_cost`. Missing fees give null contribution and `missing_cost`. Check 30/31-parent chunking and no silent overwrite. Missing spend leaves verified sales intact. |

### Security and briefing behavior

- [ ] Issue 21 authenticated requests inside 60 seconds across two simulated instances using one Firestore store and varying `x-fah-client-ip`. First 20 succeed, request 21 returns 429 with `Cache-Control: private, no-store`. Check concurrency, expiration and limiter failure. Assert zero writes to business collections and a bounded consumer record only.
- [ ] Inject canary PII and IDs into `fulfillmentError`, `deliveries.error`, `system_incidents.summary`, `technicalDetails`, `attribution.utmCampaign`, `multiSend.recipients` and a forced Firestore exception. Scan 200 and 503 bodies, headers, adapter output and logs for zero canary substrings. Validate recursive keys and enum values. Reject an unexpected field and arbitrary text in a permitted field.
- [ ] Verify authentication before source reads, missing/incorrect/rotated credentials, OAuth scope and audience where applicable, cross-access to Muse/admin, methods, duplicate and extra parameters, mock/wrong project, deadline, exact cap and one extra record. Verify optional source degradation versus unusable core failure.
- [ ] Repeat Phase 0 against the integrated report using changed synthetic aggregates instead of stub nonces. Test today while paused, single delivery on a retried run, two Monday reads combined privately, independent failure of one branch, changed schedule and trend floor, both DST transitions, revocation, recovery and no separate alerts.

### Definition of done and release

- [ ] Record the Phase 0 go decision and all required evidence. Validate TypeScript, build, focused tests and social, family, measurement, repeat-buyer, studio and refund regressions. Confirm unchanged checkout, billing, fulfillment and Muse behavior.
- [ ] Reconcile populated staged sales, exclusions, cards, both mixes and operations to independent evidence. Explain differences by scope, timing or unresolved status. Show complete and partial examples. Core data must work on supported fixtures.
- [ ] Verify stable schema and honest unavailable outcomes. Unknown probe, unimported costs/spend, unlinked studio conversion, absent rollups and staged repeat coverage are acceptable in v1 with nulls or the documented scoped results, fixed reasons and clear briefing language. Optional gaps cannot hide failures of core reads.
- [ ] Obtain founder sign-off after staging. Verify index readiness, deploy disabled, provision the chosen production authorization securely, confirm the serving revision and reconcile through read-only business checks. Enable agreed schedules after validation. Record first witnessed private delivery and real source coverage.
- [ ] On leakage, financial mismatch or misleading briefings, pause scheduling, disable only the Dot reader and revoke its dedicated access. Verify rejection across serving revisions and confirm Muse still works. Preserve underlying records and document any gap before re-enabling.

## Review handoff

**For the independent Antigravity reviewer** — Review draft 2 against the audited baseline without editing code, accessing secrets or running fulfillment. Return **approve**, **revise** or **blocked**. For each remaining issue give a repository reference, severity, smallest correction and reproducible acceptance test.

1. Check all seven prior findings against the transport gate, all-age queries, source projections, accounting parity, shared limiter, strict serialization and staged delivery plan. Distinguish proposed verification from observed results.
2. Recompute the fixtures and estimates. Look for double counting, disappearing older work, unsupported identity matches, partial totals presented as complete, or missing data rendered as zero.
3. Identify any remaining implementation dependencies, especially OAuth registration and renewal, private scheduling, index readiness and privacy deletion linkage. Keep the founder’s confirmed decisions as the baseline for review.
