# Release notes

Dates use America/Chicago. The [December status](PROJECT_STATUS_2026-12-11.md) holds current operating decisions and open questions. The [sprint ledger](sprints/ledger.json) points to detailed acceptance evidence.

| Date | Availability and change | Evidence |
| --- | --- | --- |
| December 19 production release | Studio saves and transfer recovery, Christmas landing and sample navigation, authorized checkout recovery, separate test starts, dispute handling and verified versus estimated contribution. Includes proof recovery, payer-only cancellation checks and in-place payment status retries. Paid placements remain off. | [Sprint 0047 checks](sprints/evidence/SPRINT-0047/REVIEW.md) · [Muse measurement guide](MUSE_STUDIO_MEASUREMENT.md) |
| December 18 guest artwork | Guests can generate or edit up to three covers per studio project in a rolling 24 hours. Signing in keeps the existing allowance. AI note drafting and list mapping still require a verified account. Device, network and spending limits remain in effect. Set `WEDDING_AI_VERIFIED_ONLY=image` to restrict artwork to verified accounts. | [Guest artwork checks](../tests/studio-ai-browser.cjs) · [Allowance and access tests](../tests/wedding-ai.test.ts) |
| December 18 initial release | Guests could draft cover ideas, choose note tone and prepare list excerpts before signing in across Christmas, Group, Wedding and Kids. Sharing moved to an explicit action. The project allowance now shows when the relevant requests replenish. | [Mobile WebKit checks](../tests/studio-ai-browser.cjs) · [Service tests](../tests/wedding-ai.test.ts) |
| December 15 staging candidate | Explicit studio recipient selection and draft recovery, safer imports, note and household checks, mobile proof and payment changes. Studio pricing now starts at $9 each for five cards then $7 each through 250. Preserve previous checkouts and the outside-back imprint. | [Pricing and acceptance tests](../tests/wedding-checkout.test.ts) · [Session recovery](../tests/wedding-marketing-readiness.test.ts) |
| Pending | Revised voluntary card claims and cancellations for new orders. Verified live purchases of 11+ cards get a 24-hour preparation delay and founder alert across the studios and personal multi-send. | [Policy sources, operations and rollback](CLAIMS_AND_LARGE_ORDERS.md) |
| December 11 | Public agent instructions and the card builder now keep personal fields out of onward links. Application revision `ef5d6c5` served 100% in production after staging acceptance. | [Verification, ingress logging limit and rollback](evidence/card-link-privacy-2026-12-11.md) |
| December 11 | Public shorthand paths for occasions and card studios, plus sitemap entries for the studio hub and the three studios. Source `680c539`. | [Redirect and sitemap change](https://github.com/zbrustkern/sendmynotes/commit/680c5397dcc0a5b23be0172239113ddc65a0c3ae) |
| December 8 | Founder-only Dot reads enabled in production at `14b0ff6` after the dark deployment. Production scheduling remains paused. | [Serving revision and first read](sprints/evidence/SPRINT-0042/PRODUCTION.md) · [Suspension procedure](sprints/evidence/SPRINT-0042/HARDENING.md) |
| December 8 | Organic attribution and private read-only reporting reached production at `d7af3fd`. Reliable coverage starts at 3:03:35 p.m. Chicago. | [Acceptance](sprints/evidence/SPRINT-0041/REVIEW.md) · [Rollback](sprints/evidence/SPRINT-0041/OPERATIONS.md) |
| December 5 | The three studios and the private two-hour second-card offer shipped at `313361b`. Recovery and indexed paid history followed at `c31013d` and `c2b03a7`. The saved-art browser case remained open. | [Studio and offer rollout](sprints/evidence/SPRINT-0039/REVIEW.md) · [Recovery acceptance](sprints/evidence/SPRINT-0040/REVIEW.md) |
| November 30–December 3 | General, wedding and kids’ birthday studios gained portrait/landscape proofs, list pricing and project recovery. December 5 hosted checks establish production availability for all three. | [Studio delivery record](proposals/2026-11-30-group-sender/EXECUTION.md) · [Production checks](sprints/evidence/SPRINT-0039/REVIEW.md) |
| November 19 onward | Promotion controls and private order tracking were tested on staging, then incorporated into the production lineage. The staging receipts give their tested scope. | [Promotions](sprints/evidence/SPRINT-0033/REVIEW.md) · [Private tracking](sprints/evidence/SPRINT-0034/REVIEW.md) |
| November 18 | Production release combined checkout retry handling, custom cover gallery, private repeat-buyer reporting and envelope-name fixes. | [Release receipt](sprints/evidence/SPRINT-0032/RELEASE.json) |
| November 9 | Production attribution and holiday catalog confirmed. Account and follow-up controls were deployed with delivery disabled. | [Dated status](PROJECT_STATUS_2026-11-09.md) |

## Staging candidate · December 14

Combined revision `f12a62b` serves staging only. [Verification and physical-device matrix](sprints/evidence/SPRINT-0044/REVIEW.md).

| Scope | Staging change | Verification |
|---|---|---|
| Studio samples and pricing | Personal examples and occasion-specific estimates, plus a five-card Christmas entry using the Group checkout. Existing unit prices and personal builder flags are unchanged. | [Sprint 0043 local checks](sprints/evidence/SPRINT-0043/REVIEW.md) |
| Privacy and attribution | Remove attribution from owner and editor responses. Preserve eligible click IDs and retry individual browser events after safe payment returns. | [Checkout and ad verification pending](sprints/evidence/SPRINT-0043/REVIEW.md#remaining-acceptance) |
| Share and upload | Wedding and Christmas link previews reflect the correct images. HEIC retry preserves supported iPhone conversions. | [Hosted HTML and local picker tests](sprints/evidence/SPRINT-0044/REVIEW.md) |
| Wedding support | Use the general support contact and remove unverified rate-lock advertising. No promotion setting changes. | [Production readiness inspection](sprints/evidence/SPRINT-0043/REVIEW.md#production-readiness--read-only-inspection) |

## Maintaining this record

1. The change author drafts one row for each material product, privacy, pricing, reporting or operational change. Describe who experiences it, the affected default, and any canonical section that needs editing.
2. At staging acceptance, the verifier records the environment, tested paths, outcome and remaining limits in the existing sprint or release evidence. Record the ledger stage when the change belongs to a sprint.
3. At promotion or a later flag change, the operator records the Chicago date, actual serving revision and traffic, activation state, read-only verification and rollback reference. Distinguish dark deployment from activation. Keep customer details, tokens and private links out of release records.
4. Land the entry, applicable canonical updates and evidence on the shared branch. Confirm the links work there and unresolved items have an owner and next checkpoint. A rollback adds a dated correction. Refresh the dated status when the operating picture changes.

## Regression checks for a change

Run `npm ci`, `npx tsc --noEmit` and `npm run test:ci` in a clean checkout. The pull-request workflow runs the default suites, account and wedding runners, second-card recovery, Dot, social reporting, checkout and free-order safety with temporary data, mock payments and a network guard. A failed suite stops the command. Earlier font-size and root-child assertions now exercise the shared handwriting preview and studio entry among its siblings.

Engineering runs browser acceptance for affected flows, including saved-art recovery, in staging. The group proof suite needs its reference fonts (`npm run test:group-proofs`). Record hosted results with the release. Physical wallet acceptance still needs an appropriate device.
