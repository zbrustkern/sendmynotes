# Sprint 0041 verification

**December 8, 2026 · Founder approved production after staging verification**

Implementation `0fe909cc3b7b6953a7b2576c7fbedf31ddf798b6` served 100% of staging traffic on `sendmynotes-staging-build-2026-12-08-001`. Verified staging coverage began at `2026-12-08T18:32:29.083Z` (12:32 p.m. Chicago). The production baseline was `99a2830`.

Staging build `sendmynotes-staging-build-2026-12-08-002` served revision `a78677c` at 100%. Rechecked authorization, dates, cache controls, response consistency and the four held test purchases. The December 4–6 historical report excluded nine test purchases, returned null for unmeasured visits and checkout starts, and omitted quote details. Local regression tests covered legacy sample detection inside and outside the checkout window.

[Operator notes and rollback](OPERATIONS.md) · [Sprint plan](../../SPRINT-0041.md)

## Production verification

Production revision `sendmynotes-build-2026-12-08-001` served commit `d7af3fd93b3340511ff95055c1ef6e503f35f79c` on 100% of traffic. Each of the five public pages returned 200. Mobile-width Chromium loaded production HTML and scripts and verified first and last touches across the five paths with synthetic query strings and telemetry intercepted locally.

The disabled reader returned 503 with valid credentials. After confirming capture flags, release configuration set the three reliable coverage boundaries to `2026-12-08T21:03:35.888Z` (3:03:35 p.m. Chicago on December 8). The December 7–January 5 window has partial coverage. Treat the earlier gap as unmeasured.

The [production report](https://sendmynotes.com/api/stats/social?since=2026-12-07&until=2027-01-05) returned 200 with the production bearer. Missing and invalid credentials returned 401. HEAD and OPTIONS returned 405. A duplicate date returned 400. The February 2027 query returned 200. Responses used private, no-store caching. At release the experiment query returned an empty row set, consistent with independent reads of landing receipts, tagged checkout starts, free completions and financial facts. Populated row checks used staging and synthetic fixtures.

## Staging observations

The staging-only API is `https://sendmynotes-staging--sendmynotes-staging.us-central1.hosted.app/api/stats/social?since=2026-12-07&until=2027-01-05`. The staging credential is separate from the Muse production credential. Do not use staging counts as experiment results.

| Check | Observed |
|---|---|
| Authorization | Missing and invalid credentials returned 401. The staging report bearer was rejected by the family mutation API with 403. |
| Methods and dates | HEAD, OPTIONS and POST returned 405. Duplicate dates and a range longer than 31 days returned 400. February 2027 returned 200. All checked responses were private and no-store. |
| Read consistency | Identical authorized reads before fixtures. The requested experiment interval correctly reported partial coverage. |
| Browser landings | Synthetic mobile-width Chromium on both sources and all five destinations. Ten distinct link rows, ten sessions. Reloading the first page for each source emitted no extra receipt. Browser storage retained the first path and updated the last. |
| Ordinary purchase | One synthetic $9 USD Stripe-test capture, held without mailing or receipt email. The customer response omitted private measurement fields. |
| Group, wedding and kids | One two-recipient $18 USD Stripe-test capture in each studio. All six studio cards remained held awaiting manual release. No buyer email was supplied. |
| Reconciliation | Read only the measurement and hold fields for those four synthetic parents. All four retained first and last source, campaign, post and landing path, with four distinct checkout lineages. The same rows in the report showed four excluded test purchases and no credited purchases or revenue. |

## Hosted admin follow-up

Using the existing signed-in session on `staging.sendmynotes.com/admin`, opened Journey for the held December 8 ordinary test order and Inspect Cards for a held two-card Stripe test batch. For each, clicked Mark Friends & Family, refreshed and reopened to verify persistence, clicked Undo, then refreshed and reopened again to verify restoration. Both ended unmarked. The report still excluded all four test purchases and credited no paid orders or revenue. No dispatch, retry or release was triggered.

## Local evidence

TypeScript, Next.js build and whitespace checks passed. The consolidated matrix covered 24 focused suites. Multi-send required a rerun with `ALLOW_LOCAL_MOCK_PAYMENTS=true`. It passed with the mock adapter. Tests used local data or injected adapters.

- Measurement — social-report, social-family, social-capture, attribution-classifier, attribution-capture, order-attribution-v2, attribution-tracker-consent, attribution-checkout-route, journey-identity-fallback.
- Purchase flows — checkout-resume, multi-send-checkout-route, wedding-checkout, wedding-transfer, wedding-scale-rate-limit, wedding-attribution-ux, wedding-studio-measurement.
- Financial evidence — free-comp-completion-evidence, studio-refund-evidence, wedding-provider-refund-receipt, free-order-safety, admin-comp-adversarial.
- Admin compatibility — admin-measurement-report, admin-measurement-reconciliation-store, admin-measurement-source.

The synthetic paid fixture returned 5 visits, 3 starts, 1 remaining paid purchase, $36 gross, 2 refunded parents, $29 refunds and $7 net. Marking the refunded studio parent Friends & Family left $9 gross, 1 refunded parent, $2 refunds and $7 net. Additional checks covered disputed money, missing adjustment evidence, partial cutover days, both daylight-saving transitions, a future series, retry deduplication, credential revocation, 101 admin decisions and precedence over a replayed older manifest.

## Limits

- No physical Apple Pay, Link or express wallet transaction was performed. The hosted tests used Stripe's test card. A mobile viewport does not establish Meta in-app or Safari wallet behavior.
- Paid, refund and dispute arithmetic comes from synthetic fixtures. Test-mode purchases cannot establish real conversion performance. Missing historical post tags and landing receipts remain unrecoverable. Partial-day zeros are intentionally null.
- Use impersonal post codes. Free-form slug syntax cannot detect every personal name.
