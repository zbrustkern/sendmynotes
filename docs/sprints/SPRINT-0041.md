# Sprint 0041 — Organic social attribution and read-only reporting for Muse

**Revision 3 · December 8, 2026 · Codex-only planning handoff · Base `origin/main` at `99a2830`**

Supersedes the December 7 review draft. The founder approved ongoing multi-campaign access, automatic slug validation, a reversible Friends & Family control in admin, and net revenue after refunds and disputes. The first experiment supplies the acceptance window. The endpoint continues afterward.

**Status** — Approved for implementation and staging only. No implementation, key, deployment or production validation is represented here. For independent review, check the source references, work through the fixture and return blockers with file and line evidence. For execution, use a clean branch from fetched main, verify any changes since the baseline, and preserve the dirty `codex/multi-send-staging-20261109` checkout. Do not run fulfillment scripts as audit checks. Production release is a separate decision.

## Pyramid index

- **L0** — Let Muse measure which Instagram and Facebook links brought measured visits and independent paid purchases without receiving customer records.
- **L1** — Reuse first-party capture, preserve both touches on every purchase path, reconcile payment evidence and expose one restricted aggregate report.
- **L2** — [Baseline](#baseline) · [Counting rules](#counting-rules) · [API contract](#api-contract) · [Implementation plan](#implementation-plan) · [Independent validation](#independent-validation) · [Release and rollback](#release-and-rollback)

## Overview

The experiment runs **December 7, 2026 through January 5, 2027 inclusive**, in `America/Chicago`. The sender needs a trustworthy answer to “Which post brought people here, how many started checkout, and what did they pay after refunds?” A link with visits and no purchases must still appear.

Example public link:

```text
https://sendmynotes.com/?utm_source=instagram&utm_medium=organic_social&utm_campaign=first_30_days&utm_content=bio
```

| Dimension | Reporting scope |
|---|---|
| Source and medium | Explicit `instagram` or `facebook` with `organic_social` |
| Campaign and post | Any valid `utm_campaign` and `utm_content` slug. New series and posts need no deployment. |
| Initial public routes | `/`, `/thank-you`, `/thank-you/wedding`, `/thank-you/kids-birthday`, `/send/group` |
| Example post slugs | `bio`, `w1_intro_sun`, `w1_open_reel`, `personal_intro` |

No new analytics vendor, advertising changes, cross-device identity matching, Muse writes or changes to payment amounts, dispatch or fulfillment. Preserve the existing 90-day attribution and V2 behavior. Limit payment-adjacent changes to measurement, timestamps and accurate ledger evidence.

## Baseline

Review `zbrustkern/sendmynotes` at current main. The audit matched main `99a2830` to documented production application code `c2b03a7` from Sprint 0040. The original draft was in an older checkout with local changes. Verify the target revision before treating a missing file as a missing feature. Read `AGENTS.md`, `docs/CANONICAL_PROJECT_BRIEF.md`, `docs/CANONICAL_PRODUCT_SPECS.md` and `docs/sprints/evidence/SPRINT-0040/REVIEW.md`. Sprints 0038–0040 cover studios, second-card offers and resumed payments.

The following are code findings, not production conversion measurements. Recheck them against any later release.

| Area | Evidence and gap |
|---|---|
| Entry | `app/layout.tsx` mounts `components/AttributionTracker.tsx`. The flat record captures all four UTMs and path, overwrites campaign data and can last 90 days. It also synthesizes source/medium for some untagged traffic. A nonempty source alone cannot prove a tagged visit. |
| Touches | `lib/attribution-capture.ts`, `lib/attribution-contract.ts` and `lib/attribution-classifier.ts` distinguish first observed and current session. The classification output omits content, and generic channel rules do not explicitly recognize `organic_social`. Match explicit tags for this report, including when Meta adds a click ID. |
| Ordinary checkout | `app/api/checkout/create-intent/route.ts` and `lib/order-attribution.ts` accept the flat tags and path for single and ordinary multi-send orders. `components/v3/Step4ReviewAndPayment.tsx` confirms the existing payment for express methods. Apple Pay end-to-end remains unverified. |
| Studio checkout | `components/wedding/WeddingLink.tsx` forwards query tags internally. `readWeddingAttributionPayload` in `lib/wedding/attribution-client.ts` omits content and landing page. The shared batch sanitizer in `lib/wedding/checkout.ts` permits content but drops the path. Wedding, kids and group all need the fix. |
| Sessions | `lib/journey-identity.ts` rotates after 30 minutes of inactivity. `lib/telemetry.ts` and `app/api/telemetry/route.ts` have multiple event formats. Studio events omit content. Existing events do not establish complete per-link coverage across all five pages. |
| Money | Inspect `lib/financial-ledger.ts`, `app/api/webhooks/stripe/route.ts`, `lib/admin-measurement-report.ts`, `lib/admin-measurement-reconciliation.ts` and `lib/wedding/measurement-report.ts`. Capture, refund, test and classification evidence exists. Friends/family needs explicit review, including batch coverage. No dedicated Muse route was found. |

## Use cases

1. Someone opens an Instagram bio link, browses the thank-you hub and buys a wedding batch. Credit the original link and landing page once, regardless of envelope count.
2. A Facebook post brings the person back later. Preserve the first touch and credit a new purchase to the last eligible tagged arrival across channels. A direct return does not erase it.
3. A customer opens express checkout, retries, then returns from a wallet redirect. Report one logical start and one verified purchase. A separately paid second card is another purchase.
4. The founder marks or unmarks a single order or studio batch in /admin. Muse repeats a previous date range after a refund or founder classification. The original purchase day reflects the correction.

## Counting rules

### Capture and visits

- Validate on both client and server. Require explicit source and medium. For campaign and post accept one lowercase slug matching `^[a-z0-9][a-z0-9_-]{0,47}$`. Reject URLs, email-like input, duplicate values, seven or more consecutive digits and phone-like numeric groups separated by hyphens or underscores. Collapse missing or rejected campaign/post labels to reserved `other`. Never reflect rejected input or consult a manual registry. An unrelated source or medium remains outside scope.
- Validate the pathname against known public routes, including `/`, `/new`, `/send`, `/thank-you` and known public children of the latter two. Use a route map or fixed templates for dynamic paths, including no-UTM landings. Never trust arbitrary suffixes. Strip queries and fragments. Private, unknown or identifier-bearing paths become null. Suppress collection on private entries.
- Slug syntax cannot identify every personal name. Use only impersonal campaign codes in published links, reject obvious personal data, and test adversarial examples. If absolute guarantees for arbitrary human-readable labels are required, resolve the residual risk before release.

- Reuse first-party localStorage with an in-memory fallback where allowed. Keep a separate versioned pair of explicit campaign snapshots so existing 90-day advertising behavior remains intact. Each in-scope snapshot contains the four normalized tags, a safe public pathname and observation time. Never store a raw URL in the new record.
- First touch is the earliest tagged entry in a fixed 30-day window. Last touch is the latest tagged entry, expiring 30 days after its own observation. Updating last never extends first. Expire each independently. When first expires, promote a still-valid last if available, retaining its original timestamp. Do not claim a complete rolling history from two slots.
- A later non-experiment campaign supersedes social credit. Use a safe other-campaign marker for out-of-scope data. Preserve an explicit untagged state separately from unknown or restricted evidence. Never infer an experiment post from a referrer, generic channel, click ID or synthetic direct label.
- Count one observed landing per journey session × source × medium × campaign × content × original path. A different external tagged link can count in the same session. Summing rows measures link visits, not unique people. Ignore reloads, internal tag forwarding, prefetches, payment returns and retries. A direct return can convert without creating a new social visit.
- Emit after capture at the shared public entry point. Use the existing session identifier internally and an idempotent server write keyed by session and normalized link, independent of calendar day. Assign the first accepted server time. Exclude known bots, previews, tests and founders from session counts. Respect consent, opt-out, GPC and private routes. Purge restricted campaign data and prevent stale project fallback from reviving it. Never block checkout on analytics.
- Treat visits as observed site sessions. Blocked scripts, browser changes and in-app browser isolation can reduce coverage. Do not promise equality with Meta clicks or deterministic cross-device attribution.

### Checkout and financial facts

| Field | Proposed rule |
|---|---|
| `checkout_starts` | First successful server creation of a logical checkout or studio reservation. Deduplicate retries, replacements and resumed intents using the lineage introduced in Phase 3. Exclude known test, sample and founder activity. Count genuine abandoned starts. Retain customer-initiated starts for later free or friends/family purchases. Admin-created comps have no public start. Reclassification never rewrites the visit or start. |
| `paid_orders` | One verified live, independent USD parent purchase with positive captured value that has not been fully refunded. Count each paid batch once. Include discounted purchases at actual capture value. Exclude pending, failed, duplicate and fully refunded purchases. |
| `revenue_usd` | Eligible gross cents less successful refunds and linked chargebacks, divided by 100 at serialization. Report gross before both deductions, including captures later fully refunded. Before processing, mailing and other costs. |
| `refunds`, `refund_usd` | Count distinct eligible parent purchases with successful refunds and sum their refunded amounts. Include fully refunded purchases here even when paid count falls to zero. Deduplicate by provider refund internally. Ignore pending and failed refunds. |
| `excluded_test_orders`, `excluded_free_orders` | Completed test/mock/founder/sample orders and completed zero-dollar promotional or comp orders respectively. Do not count unpaid drafts. |
| `excluded_friends_family_orders`, `excluded_other_orders`, `unresolved_orders` | Reviewed friends/family, other excluded commercial activity such as admin-origin purchases, and ambiguous completed purchases awaiting reconciliation. These contribute no revenue. |

For a later friends/family mark, remove gross, net, refunds and disputes for that parent, then recompute its original day. Undo clears the family exclusion and recalculates using current evidence.

Apply mutually exclusive precedence to completed orders — test, free/comp, friends/family, other excluded, unresolved, then eligible. Require trustworthy evidence of independent status under the reviewed policy. Do not infer relationships from names, email or price. Flag conflicting evidence, unmatched refunds and over-refunds for review. Preserve existing financial records.

Use the actual event day for the visit, start and capture respectively. Assign exclusions to completion day. Recompute successful refunds, disputes and later classifications against the original purchase day even when received after the requested range. Muse should re-read the full experiment for final reporting. A January 6 capture falls outside this query even if the visit was January 5. It appears in a subsequent January query. Same-day ratios are not cohort conversion rates.

## API contract

**Planned endpoint.** No endpoint or credential is provisioned by this plan.

```http
GET /api/stats/social?since=2026-12-07&until=2027-01-05
Authorization: Bearer <read-only-key>
```

Use HTTPS on `sendmynotes.com`. Require exactly one valid `since` and `until`, inclusive ISO calendar dates, at most 31 days per request. No campaign end date or automatic key expiry. Default to all organic Instagram/Facebook campaigns. For this version omit the optional campaign filter. Reject extra query parameters. Convert Chicago local midnight through the next midnight after `until` to a half-open UTC interval. The first test spans `[2026-12-07T06:00:00Z, 2027-01-06T06:00:00Z)`.

Group and sort by day, bucket rank (`campaign`, `no_utm`, `unknown`), source, campaign, content, landing page. Use ascending lexical order with nulls last. Facebook precedes Instagram. Include rows with activity at only one stage. For both order-only buckets set all three UTM labels, sessions and checkout starts to null. Keep the safe path if known. Confirmed absence is `no_utm`, missing or restricted evidence is `unknown`. Never mix unrelated known campaigns into these buckets.

Illustrative response for an isolated run of the Instagram bio fixture row after its refunds. The full fixture below would return four rows.

```json
{
  "since": "2026-12-08",
  "until": "2026-12-08",
  "timezone": "America/Chicago",
  "medium": "organic_social",
  "attribution_model": "last_tagged_touch_30d",
  "coverage": {
    "sessions": {"status": "complete", "reliable_since": "2026-12-08T06:00:00Z", "gaps": []},
    "checkout_starts": {"status": "complete", "reliable_since": "2026-12-08T06:00:00Z", "gaps": []},
    "orders": {"status": "complete", "reliable_since": "2026-12-08T06:00:00Z", "gaps": []}
  },
  "rows": [
    {
      "day": "2026-12-08",
      "bucket": "campaign",
      "utm_source": "instagram",
      "utm_campaign": "first_30_days",
      "utm_content": "bio",
      "landing_page": "/",
      "sessions": 2,
      "checkout_starts": 1,
      "paid_orders": 1,
      "gross_revenue_usd": 9,
      "dispute_usd": 0,
      "revenue_usd": 7,
      "refunds": 1,
      "refund_usd": 2,
      "excluded_test_orders": 0,
      "excluded_free_orders": 0,
      "excluded_friends_family_orders": 0,
      "excluded_other_orders": 0,
      "unresolved_orders": 0
    }
  ]
}
```

- The sample uses fictional coverage times. Each metric group has `status` (complete, partial or unavailable), `reliable_since` (UTC timestamp or null), and `gaps` (half-open UTC intervals with `start`, `end` and a fixed reason code). Orders covers all purchase, exclusion and money fields. Record the actual cutovers independently. The first experiment began before instrumentation, so flag incomplete days, including pre-lineage starts. Do not invent zeros. Use null where a metric cannot be measured, label partial supported observations, and return an empty array for complete inactivity. Backfill only from verifiable evidence.
- `gross_revenue_usd` includes eligible fully refunded purchases. `revenue_usd` already deducts `refund_usd` and `dispute_usd`. Never subtract twice. Apply a linked `charge.dispute.created` once per dispute ID on capture day. Keep dispute amounts separate from refund counts. Proposed interpretation — a dispute alone affects revenue only. Reconcile reversals from verified evidence. Do not invent a final outcome from a creation event. Flag overlaps, unmatched evidence or deductions above capture for reconciliation instead of silently double counting.

- Accept a single high-entropy application bearer token, scoped only to this GET. Store its digest in Secret Manager without an experiment expiry, compare in constant time, fail closed when disabled or unconfigured, and verify rotation and revocation. No admin, database, Stripe or generic API access. Deliver the key only through the founder's secure handoff, never in chat, a URL, browser bundle, repository, logs or test receipts.
- Authenticate before reading data. Reject missing, malformed or revoked credentials with 401, invalid parameters with 400, non-GET requests with 405, excessive requests with 429 and unavailable or truncated financial reads with 503. Use generic errors and `Cache-Control: private, no-store` throughout. Disable automatic HEAD access. No permissive CORS. Apply rate limits outside the reporting data store.
- No names, emails, addresses, note text, order or session IDs, payment references, raw URLs, referrers or per-person records in any output or diagnostic. Never serialize an admin report directly. The GET must perform no business writes or provider calls.

## Implementation plan

Source anchors below refer to `99a2830`. Read them again if the implementation base moves.

### 1. Establish the measurement contract · 2–3 hours

Define the typed report, synthetic fixtures and separate coverage cutovers. Trace the financial parent for ordinary and studio flows. Confirm per-field indexing in the target environment. The checked-in `firestore.indexes.json` contains some order composites involving dates and other fields, but no dedicated range index set for this report. Prove each planned query, including late corrections. Set hard limits for rows, fan-out and elapsed time. Fail incomplete financial reads explicitly.

### 2. Capture genuine entries · 3–4 hours

- Use `app/layout.tsx:155` and `components/AttributionTracker.tsx` to cover the hub as well as the four other destinations. Gate the new record and event on `currentAttributionConsent()` and genuine document entry before reading stored evidence. Exclude reloads and internal forwarding from `components/wedding/WeddingLink.tsx:17–20`, private transfer links, `return=payment`, `redirect_status` and `payment_intent_client_secret`. Check server GPC independently.
- Write a minimal receipt via a validated first-party ingestion route into server-only `social_landing_sessions`. Use SHA-256 of a canonical tuple of session ID and normalized link, atomic create-once and indexed server `receivedAt`. Never persist the raw session ID in this receipt. Avoid scanning general telemetry, studio event stripping and shared diagnostics writes. Protect ingestion against replay, malformed bodies and abuse. Receipt failures must leave checkout usable.

### 3. Freeze parent attribution and deduplicate starts · 4–5 hours

- `components/ExperienceRouter.tsx:61` mounts `app/preview/entry/client.tsx`. Preserve its draft binding, replacement proof and session at lines 1862, 1891 and 1923. Forward journey `sessionId` in `components/VendingMachineBuilder.tsx:494–514` and `components/v3/TargetPurchaseExperience.tsx:362–395`. Add validated replacement proof to the latter when applicable.
- At `app/api/checkout/create-intent/route.ts:393–404` and `lib/checkout-resume.ts`, persist a server-hashed, owner-scoped `checkoutLineageId` derived from the checkout draft key or inherited through verified `replaces`. Preserve it and the original start timestamp through an intent resume or order replacement. Reuse `multiSend.checkoutId` for ordinary multi-send. Do not dedupe separately paid second cards. Record a start once per logical lineage even across the date boundary.
- Extend `lib/wedding/attribution-client.ts:107–108`, `lib/wedding/project.ts` and `lib/wedding/checkout.ts:230–278,534–536` for content, safe path and both snapshots. Never revive stale project attribution when current evidence is absent or restricted. Cover `components/wedding/TransferToWedding.tsx` and `lib/wedding/transfer.ts`. Preserve the owner's valid acquisition across safe internal navigation without trusting a collaborator's tags.
- A studio reservation creates a fresh batch at `lib/wedding/checkout.ts:456`. Persist a server-issued reservation lineage across cancellation, expiry and re-reservation of that same checkout. Rotate on a new purchase. One project can have several purchases, so project ID alone is invalid. Never change payment idempotency to achieve analytics deduplication.

### 4. Reconcile money and classifications · 4–5 hours

- Fix `lib/wedding/refunds.ts:194–207`. The PaymentIntent resolver at `lib/financial-ledger.ts:528–533` discards charge IDs. Use `typeof refund.charge === "string" ? refund.charge : refund.charge?.id` and `occurredAt: refund.created * 1000`. Verify both webhook orders against immutable relationship checks at ledger lines 236–245 and webhook lines 315–390. Preserve strict conflict detection. Flag legacy mismatches for explicit reconciliation.
- Resolve studio adjustments by `paymentIntentId` → `fact_cap_${paymentIntentId}` → `operationId` (batch ID at `lib/wedding/checkout.ts:1025`). Never depend on studio refund `orderId`. Read captures in range and fetch later corrections using single-field payment-intent `in` queries in groups of at most 30. Filter refund and dispute facts in memory, check mode, currency and provider identity, and deduplicate. Include webhook dispute handling at `app/api/webhooks/stripe/route.ts:398–420`.
- Set immutable `completedAt` once on successful free/comp completion through `app/api/checkout/complete-free-order/route.ts` and `app/api/admin/comp/orders/route.ts` or their actual completion helper. Pre-cutover only, use `completedAt ?? createdAt` for known completed exclusions with partial coverage. Never use mutable update time.
- Add a visible **Mark Friends & Family** and **Undo** action in `/admin` for `orders` and `weddingBatches` (`wb_*`). A separate mutation route must use `verifyAdminAuth`, validate target and environment, prevent stale overwrites and atomically audit actor, time, target, before/after and revision. A newer admin decision overrides a legacy admin_measurement_reconciliation manifest. An explicit undo is a persisted decision that clears the earlier friends_family exclusion, including legacy marks, without losing independent test, comp or unresolved safeguards. Use server timestamps with admin winning ties. Test mark, undo and replay against older manifests without changing the legacy report contract. Keep the latest classification keyed by typed parent and audit history separate. Preserve existing reviewed decisions and `lib/admin-measurement-report.ts` behavior. Do not flood the capped reader in `lib/admin-measurement-source.ts:11` (`RECONCILIATION_CAP = 100`). Test 101 decisions. Muse cannot invoke this route.

### 5. Serve the read-only report · 3–4 hours

Add a bounded reader under `lib/stats/` and `app/api/stats/social/route.ts`. Use a per-instance in-memory sliding window following `lib/rate-limiter.ts`. Document that limits reset on instance recycling and are not global. No Firestore writes on GET. Explicitly export HEAD and OPTIONS handlers returning 405 and private no-store headers. Validate the response against a closed schema. Separate capture and report switches.

### 6. Verify and stage · 2–3 hours

Run the validation matrix, existing regressions and isolated held staging checks. Record sanitized results in `docs/sprints/evidence/SPRINT-0041/`. Document uncovered paths, cutover timestamps and independent totals before any release decision.

## Independent validation

### Worked fixture

Use synthetic inputs only. All events below occur December 8 Chicago time unless specified. Each genuine purchase has a distinct start unless described as a retry. All listed paid purchases are independently verified except the explicitly excluded examples.

| Input | Sessions | Starts | Paid | Revenue USD | Refund count / USD |
|---|---:|---:|---:|---:|---:|
| Facebook `personal_intro` on `/thank-you`. Internal wedding navigation, three domestic cards at $9 each, three $9 refund facts, webhook replay | 1 | 1 | 0 | 0 | 1 / 27 |
| Facebook `w1_intro_sun` on `/thank-you/kids-birthday`. One abandoned reservation | 1 | 1 | 0 | 0 | 0 / 0 |
| Instagram `bio` on `/`. Two sessions, one reload, same-intent resume then verified replacement, one $9 capture, two $1 refunds on January 7 and one duplicate webhook | 2 | 1 | 1 | 7 | 1 / 2 |
| Instagram `w1_open_reel` on `/send/group`. One visit without checkout | 1 | 0 | 0 | 0 | 0 / 0 |
| **Campaign total after reconciliation** | **5** | **3** | **1** | **7** | **2 / 29** |

All four rows use `first_30_days`. Gross is $36, successful refunds are $29 across two parents, disputes are $0 and net is $7. The studio fixture uses the first band of `lib/wedding-pricing.ts:4–9`.

Run the following independently of the table so its totals stay reproducible.

- [ ] A new February series with the same post slug appears separately without deployment or key renewal. Test 31 versus 32 days, Chicago daylight-saving changes, invalid tags, no raw path leakage and deterministic bucket sorting.
- [ ] An eligible $9 payment with a replayed $4 dispute has $9 gross, $4 disputed, $5 net and zero refunds. Verify handling of unmatched disputes and excessive combined deductions.
- [ ] Mark the refunded studio parent friends/family. Gross becomes $9 and refunds become one parent and $2. Net stays $7. Undo restores the table. Exercise ordinary orders too. Reject non-admin and Muse writes, stale edits and cross-environment targets.
- [ ] A customer-initiated free checkout and a later friends/family checkout retain their starts. An untagged `ADMIN_COMP` with confirmed absent tags enters `no_utm`. Missing evidence enters `unknown`. Both buckets have null sessions and starts. Verify immutable completion on retries.
- [ ] Cancel and re-reserve a studio batch, then buy another batch in the same project. Expect two logical starts. Test same-PI resume and single-order replacement independently. Report partial pre-cutover lineage coverage.
- [ ] A direct purchase with confirmed absent tags contributes one paid order and $9 to `no_utm`. A legacy order with missing evidence goes to `unknown`. A tagged paid-search order appears in neither.
- [ ] A completed test that is also free, a separate free promo, one reviewed family purchase, one admin purchase and one unresolved capture produce exactly one in each exclusion or unresolved field, zero paid and zero revenue.
- [ ] Instagram A → Facebook B → direct → checkout preserves A and B, credits only B and does not refresh expiry on direct. Repeat with an intervening paid-search tag, a same-session change of post, an expired touch, a second tab, blocked storage, opt-out and GPC.
- [ ] Verify all ten source/path combinations, including direct wedding entry. Check forwarded UTMs, a Meta click ID, refresh, SPA transitions, 30-minute inactivity, midnight rollover, stale project data, and payment return URLs.
- [ ] Exercise ordinary single, ordinary multi-send, each studio, offered second card, resume, manual card, Link and express confirmation using mocks or held staging. Record physical Safari Apple Pay separately as verified, failed or untested. A mock or wallet button is insufficient evidence of a live wallet payment.
- [ ] Replay captures, pending/failed refunds, two partial refunds, a late full refund, duplicate callbacks and revised friends/family classifications. Compare against independent parent-level financial totals and two repeated GETs.
- [ ] Include exactly the first UTC boundary and exclude exactly the final boundary. Reject invalid dates, reversed dates, duplicate query parameters, excess ranges, arbitrary filters, wrong methods and invalid credentials. Verify revocation, secret redaction, no caching and no writes.
- [ ] Inject synthetic email-like strings, names, opaque IDs, private paths and encoded query fragments into all input dimensions. Check the complete success and error payloads against an allowlist. Verify that a truncated read cannot produce a plausible complete report.
- [ ] Run existing attribution, consent, checkout-resume, wedding checkout, studio measurement, refund and admin reconciliation suites alongside new tests. Inspect current package scripts before running anything. Never invoke fulfillment as an audit check.

## Release and rollback

After separate approval, stage capture first, record its effective timestamp, then enable the reader after reconciliation. Production checks are read-only. Verify the serving revision, unauthorized rejection, authorized aggregates, coverage boundary and independent totals. Provide the live URL only after verification. The founder transfers the key to Muse through its secure form.

Revoke the key or disable the reader immediately if the report leaks data or diverges from financial evidence. Disable new capture independently if it affects checkout. Preserve existing orders, financial facts and advertising attribution. Record any measurement gap and rerun reconciliation before restoring access.

## Estimate and completion

**18–24 engineering hours** across the six phases, including admin controls, checkout lineage, refund replay repair, ongoing campaign support and staging. Re-estimate if historical repair, additional indexes or dispute lifecycle reconciliation needs separate work. Physical Apple Pay verification depends on device access.

Completion requires reconciled totals, verified admin reversal and key revocation, privacy and regression tests, documented coverage gaps, and explicit disclosure of unverified wallet paths. The founder receives only the verified live URL in chat. The key goes through the secure form.
