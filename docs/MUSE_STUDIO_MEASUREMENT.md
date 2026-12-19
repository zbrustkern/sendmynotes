# SendMyNotes studio measurement · December 19, 2026

**Sprint 0047 · Staging review** — Use the [acceptance record](sprints/evidence/SPRINT-0047/REVIEW.md) and confirm the build at `/api/revision` before each run. Production and paid placements remain on hold.

## Reading the campaign

Use the existing authenticated GET endpoint. For the Christmas campaign the request is
`/api/stats/social?since=2026-12-18&until=2027-01-10`. Dates are inclusive Chicago dates, up to 31 days. Keep the existing credential private.

1. Filter `rows` to `bucket=campaign`, `utm_medium=organic_social`, `utm_campaign=winter_thanks`, `utm_content=g04_reel`. Keep `utm_source` and `landing_page` for comparisons. Each row covers one day. Checkout and purchase may happen on later days.
2. Read `sessions`, `project_starts`, `checkout_starts`, `paid_orders` and the existing dollar totals from the row. Open `by_studio` to split starts, checkouts and sales by the actual project or purchased product. Do not add parent and child totals together. Landing page and purchased studio can differ.
3. Studio values are `christmas_thank_you`, `group`, `kids_birthday`, `wedding`, `single_personal` and `unknown`. New batches store occasion explicitly. Historical Group and Christmas batches use the connected project when available. Missing evidence stays unknown.
4. Each studio provides cumulative `batch_2plus`, `batch_5plus`, `batch_10plus` and `unknown_card_count`. A twelve-card order adds one to all three thresholds. Only retained paid orders qualify. If card counts are missing, the threshold totals are lower bounds.
5. Each `order_distribution` entry describes `orders` purchases with identical financial details, including `cards_per_paid_order`, `international_count`, `fully_refunded`, `gross_cents`, `refund_cents`, `dispute_cents`, `revenue_cents`, `payment_fee_cents`, `fulfillment_cost_cents` and `contribution_cents`. Multiply each amount by its frequency before summing. Distribution amounts are USD cents per order. The legacy row fields ending in `_usd` remain dollars. No customer, recipient, project, transaction or order identifiers appear in the output.
6. Re-fetch the original purchase range after adjustments. Full refunds remain in the distribution with their flag and costs, and drop out of paid and batch counts. Partial refunds reduce revenue. Exclusion and unresolved counters remain at row level. Missing values are null. Check `coverage` before calling any day complete.
7. Organic credit follows the last eligible tagged touch within 30 days. A later outside campaign supersedes it. The separate `paid_attributed_orders` list covers verified purchases with identifiable paid attribution outside the organic rows. It is a limited comparison by studio across the requested range. It does not measure spend or every ad conversion. Never add it to organic results.

### Why checkout can be zero

Checkout starts when the server reserves the selection, before payment submission. Read `excluded_test_checkout_starts` for staging. One two-card $18 review reservation, reopened twice, should yield one test start and zero live starts, purchases and revenue. A lineage containing any test reservation counts only as test. The first reservation anchors its day and campaign. A later reservation after a new eligible campaign may earn different purchase credit. Do not sum parent rows and studio rows.

For a clean campaign check, use a fresh browser profile and start a new project. Add one recipient or a personal note, then reserve an unpaid test checkout. Expect one project start and one excluded test checkout start. Resuming a project adds no project start. Canceling and reserving the same checkout again under a second campaign adds no checkout start to either campaign. The new reservation can record the second touch for purchase attribution while the original campaign retains its one start. This explains the Dec 19 `qa_s47_muse` retests of a checkout first reserved under `qa_winter_thanks`. Neither retest included payment.

A project starts once, on the first persisted real recipient (manual, imported or transferred) or custom note. A sample-only edit qualifies only when converted into a real project with retained personal wording. Views, previews, blank drafts, unchanged starter text and retries do not qualify. Historical drafts created before this change have no reliable start event. Project starts are independent of later order classification. Keep earlier admin funnel metrics for project creation separate.

Project-start receipts are optional writes after a successful save. A crash or write failure can undercount. A collaborator can start a project without assigning their own campaign. A private continuation link does not carry campaign credit between devices. A mobile start followed by a laptop checkout can therefore have unknown purchase attribution. Blocked storage can also shorten the observable journey. Do not infer abandonment from that difference alone. Consent withdrawal and GPC suppress attribution.

## Economics

Contribution equals net revenue after refunds and disputes less verified processing fees and actual supplier allocation. Costs require independent evidence. A missing or conflicting fee, missing invoice or estimate-only allocation means contribution is unknown. Report how many orders have complete costs. A paid order does not establish a unique or first-time customer. Per-customer contribution requires a separate verified buyer cohort.

The founder confirmed the same $4.88 domestic fulfillment cost through card six and beyond. Only unadjusted, explicitly domestic orders with a known quantity and missing supplier allocation qualify for `estimated_fulfillment_cost_cents`. The optional 10% plan is excluded. The $7 rate is the customer price beyond card five. A verified allocation replaces the estimate. Conflicts and unknown destinations block estimates. A verified processing fee is required for `estimated_contribution_cents`. The historical $0.56 fee for one $9 card does not determine a batch fee.

| Synthetic domestic purchase | Fixture fee | Estimated fulfillment | Estimated contribution |
| --- | ---: | ---: | ---: |
| 5 cards at $45 | $1.61 | $24.40 | $18.99 |
| 12 cards at $94 | $3.03 | $58.56 | $32.41 |

For retained purchases, `verified_contribution_orders`, `estimated_only_contribution_orders` and `unknown_contribution_orders` sum to `paid_orders`. If there is no purchase, the distribution is empty. Fully refunded or fully disputed orders remain visible in financial detail and drop out of paid and batch counts when net reaches zero. A resolved win restores revenue on the original date. Re-fetch that date after a refund, dispute resolution, fee or invoice arrives.

## Payment checks

| All four studios | Captured total | Meta Pixel Purchase | Meta server Purchase | Google Ads conversion |
| --- | ---: | ---: | ---: | ---: |
| 5 domestic cards | $45 | USD 45 | USD 45 | USD 45 |
| 12 domestic cards | $94 | USD 94 | USD 94 | USD 94 |

The local checks exercised quote, reservation, mock Stripe settlement, then isolated live-shaped browser and server payloads. Test and staging payments suppress actual ad events. The browser observer in ReviewPanel runs after confirmed settlement, including payment-return reconciliation. Meta's server event runs from settlement after capture. Both use Purchase and the same batch ID. Google Ads uses that batch ID as transaction_id and the configured Ads conversion destination. GA4 purchase is separate. Early exits and blocked browser tags can leave Google unobserved. A matching payload does not prove provider acceptance, deduplication or ad credit.

The studios use Stripe Payment Element with automatic payment methods and a shared confirmation path. No standalone express button was found in the studio flow. No live Apple Pay, Link or other wallet was exercised. Confirm supported wallets and redirects on actual devices with held test payments. Check Meta Events Manager and the intended Google Ads purchase action independently before spending.

## Navigation and release

The five-start allowance is shared by the originating browser's studio device across a 24-hour window starting with the first qualifying save. Network throttling, deployment capacity, backup cookie capacity and AI limits are separate. The list has 12 browser backup slots per studio cookie. Group and Christmas share slots. Signed-in transfers use a separate account allowance. The chooser checks authorized sessions before displaying a resume link. Browser Back from an open checkout returns to the locked review without canceling payment.

Mobile WebKit and Chrome emulation passed for Christmas, Group, Kids and Wedding on localhost with mock projects and a simulated checkout lock. Check a fresh physical iPhone and both social in-app browsers after deployment. Keep Christmas traffic on its own five-card example once that check passes. Group remains unchanged.

Staging already has start coverage. For a future production release verify tagged receipts before setting `project_starts` in epoch milliseconds to `system_config/social_reporting` at the verified capture boundary without changing existing cutovers. Earlier days remain unmeasured. Verify the Stripe webhook receives `charge.updated` for delayed fee evidence. [Stripe's fee lookup guide](https://docs.stripe.com/expand/use-cases) explains when the balance transaction is available. Confirm invoice imports separately. Roll back the reader and writer together if necessary and preserve historical evidence.

The optional first-heard survey was proposed. No implementation, active ticket or release evidence was found. It remains unscheduled. Its future aggregate responses and coverage should stay separate from observed attribution in both reports.

## Evidence

- [Social endpoint and refund fixtures](../tests/social-report.test.ts)
- [Qualified starts, limits and checkout ownership](../tests/wedding-muse-start.test.ts)
- [Payment and conversion matrix](../tests/wedding-attribution-continuity.test.ts)
- [Redirect and script timing](../tests/wedding-attribution-timing.test.ts)
- [Stripe fee webhook and idempotency](../tests/muse-capture-fee.test.ts)
- [Local mobile browser scenarios](../tests/muse-studio-browser.cjs)
