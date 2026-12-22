# Sprint 0049 · Staging review

**Base 9027540 · Staging only · $0 authorized.** The production check in [READINESS.md](READINESS.md) describes the previous revision. Never put private invitation tokens or cookies in evidence.

## Address request

The old staging build generated a fictional Christmas invitation with a missing destination. Open the still-unused link in an isolated browser after rollout. Verify the fragment disappears, the form reloads within the same session, only a pending address changes, and the owner can accept it without changing the note. A replay of the original one-time invitation must fail. No messaging, checkout or fulfillment. Confirm that no marketing capture runs on recipient pages, including after URL cleanup.

## Attribution

The purchase snapshot now keeps only allowlisted source and medium categories and a click-type indicator for a non-organic tagged entry. No raw paid click IDs, content or campaign names are added to that snapshot. The server sanitizes it again and applies the existing classifier. Session entry, first observed touch, checkout lineage and the 30-day social window are independent. A new reservation can earn new purchase credit. Reopening a locked batch cannot rewrite it.

Review organic → paid Meta or Google within 15 minutes and after session rotation, paid → organic, paid → email, click-only entries, conflicts, retries, redaction, GPC, opt-out and test exclusions. Check both social and business health readers with real field masks. Paid results stay grouped by studio. Ambiguous evidence cannot support a channel profitability claim. Legacy snapshots retain fallback classification and cannot recover missing evidence.

[Address test](../../../../tests/wedding-christmas-address.test.ts) · [Attribution test](../../../../tests/social-paid-touch.test.ts) · [Social projection](../../../../tests/social-report.test.ts) · [Business health](../../../../tests/business-health-sales.test.ts)

## Still open outside staging

Google Ads reporting via the connector was limited to test accounts. Live studio provider receipt, deduplication and ad credit remain unverified. No platform events should be sent from this review. The g13 preview, commercial licenses for both AI elements and Zeke’s final posting decision are outstanding. [Organic scorecard](SCORECARD.md) dates are future checks.
