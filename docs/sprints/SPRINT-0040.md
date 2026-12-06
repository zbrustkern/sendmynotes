# Sprint 0040 — Repeat checkout recovery and paid-buyer history

**December 5, 2026.** Both patches shipped to staging and production. Patch 1 shipped independently. The paid-history reader switched after each environment reconciled. [Release verification](evidence/SPRINT-0040/REVIEW.md)

## Pyramid index

- **L0.** Give ordinary buyers a reliable path to another card and honor the price promised to the original browser.
- **L1.** Confirmation navigation, account-aware checkout recovery, and exact paid-history reads each have a dedicated implementation lane.
- **L2.** The [cleanup plan](../proposals/2026-12-05-second-card/cleanup-plan.md) records verified defects, file references, the acceptance matrix and rollback procedure.

## Implementation and release

1. Restore one stable restart action on safe paid confirmations in both the builder and the private tracker after redirect. Gate private sender prefill independently. Stop issuance retries on terminal results. Resolve the initial offer request before navigation with an approximately one-second ceiling. Preserve generic navigation after errors.
2. Recover issued baseline and discounted sessions on a fresh tab. Send the signed-in Firebase token on discovery, issuance and pricing. Rehydrate on account changes. Resume held payment intents at the accepted price. Clear draft resets card content while preserving browser eligibility. Explicit removal or regular-price choice applies to that draft, including refresh.
3. Run focused browser and payment regressions. Exercise held Stripe-test transactions on staging. Promote Patch 1 when verified. Record production serving revision and read-only route and pricing checks.
4. Record up to two distinct qualifying paid order IDs per private scoped identity. Enable the writer first. Keep one-grant claims, source checks and existing issued sessions intact. Preserve the distinction between a prior payment and eligibility for a new discount.
5. The observed order counts were 64 in production and 44 in staging. Use a bounded, repeatable dry-run, apply and compare. Include legacy casing, omitted contact, account IDs, overlapping captures, revisions and invalidated representatives. Verify counts without publishing customer identifiers. Switch staging first and production after reconciliation. Retain independent reader rollback.

## Acceptance

The [Patch 1 scenarios](../proposals/2026-12-05-second-card/cleanup-plan.md#patch-1-acceptance) cover ordinary, paid, suppressed and shared confirmations, account switches, fast clicks, fresh tabs, held intents, duplicate attempts, and consent. The [Patch 2 requirements](../proposals/2026-12-05-second-card/cleanup-plan.md#patch-2--replace-history-scans-with-paid-identity-lookups) require bounded exact reads, replay-safe captures, migration parity and reader rollback. Payment tests use held staging orders. Production verification uses aggregate data and read-only storefront checks.
