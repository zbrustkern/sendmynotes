# Sprint 0039 — A second paid card in the same session

**December 5, 2026 · Staging and production release.** The founder approved both phases for this sprint. Both environments start new eligible sessions in $2 offer mode unless the founder has saved an override. Admin can switch new eligible sessions to full price to observe a baseline.

## Pyramid index

- **L0.** Make it easy to send to a second person and offer $2 off one more domestic order during the two hours following the first payment.
- **L1.** Elevate a single invitation, preserve the sender's details, bind the offer to the original checkout browser, and count captured second orders.
- **L2.** [Experience](#experience) · [Eligibility and checkout](#eligibility-and-checkout) · [Measurement and controls](#measurement-and-controls) · [Acceptance](#acceptance).

## Experience

1. Give the first payment, recipient and receipt precedence. Place “Someone else on your mind?” and “Write another card” directly after confirmation. Preserve mailing/status information. Suppress the sales invitation for sympathy, outstanding address work, unpaid or failed orders. A shared receipt never grants private sender prefill or a discount.
2. The baseline shows the ordinary price. Offer mode shows $7 for one domestic card including mailing, $2 off the whole next domestic order, and a real two-hour expiry. Use a local expiration time. No countdown or email. Keep the same invitation, placement and restart action in both modes.
3. Restart into a fresh cover picker and a separate checkout. Carry editable sender name, full return address and checkout email within the original private session. Clear recipient(s), text, signatures, art, schedule, payment intent, and prior promotions. Explicit “Clear draft” still clears everything.
4. Apply the discount automatically once. Adding domestic recipients retains one $2 reduction on the order. Preserve existing quantity pricing and disclose the whole order total. If the price changes after expiry, a destination/quantity change or an explicit promo choice, show the resulting total before accepting payment.

## Eligibility and checkout

- Qualify synchronously from trusted paid-order state and server-side first-paid-order history for the normalized buyer identity. Require a positive full-price domestic personal source order. Exclude known founder, test/comp/friends-family, sensitive, deferred, refunded and uncertain sources. Staging permits isolated held Stripe-test coverage. A reviewed independent-buyer classification remains part of financial reporting; the confirmation flow can operate before that manual review.
- Bind the offer to the source order and a private, signed HttpOnly browser session. Typing an email or opening a shared receipt cannot unlock it. Measure the two hours from the original payment boundary. Refreshing, revisiting and switching the admin toggle do not extend an issued offer.
- Use staging's deployed promotion and checkout paths for single and multi-send. Preserve server calculation, no stacking, reservation/release, capture idempotency, and at-most-one use. A second purchase cannot start an offer chain. Receipt access succeeds when the offer service is unavailable.
- Keep transactional email, marketing permissions, and billable production verification outside this release.

## Measurement and controls

| Founder question | Evidence |
|---|---|
| Did people see the invitation and act? | Distinct issued source sessions, visible invitations and clicks, deduplicated across refresh and replay. |
| Did a second payment happen? | Same-session second paid parent orders linked at checkout, including multi-send as one parent. Keep full-price periods and $2 periods separate. Show denominators, actual captured totals, refunds or reversals where available, and distinguish staging test data. |
| Is the offer worth it? | One $9 domestic card left $3.56 before ads/overhead in the reviewed orders. A $7 card leaves an estimated $1.62 after $4.88 fulfillment and an estimated $0.50 fee. A multi-send needs its own observed costs. Per-order estimates and historical ad spend cannot prove incremental contribution. |
| How do I run it? | Admin selects full price or the $2 offer for newly issued sessions. Current promises keep their price and original expiry. Review raw counts by mode; before/after observations are directional and subject to traffic and seasonality. |

## Build sequence

1. **Full-price restart and measurement.** Elevate the invitation, isolate the reset, add exposure/click tracking and link the second captured payment.
2. **Two-hour $2 offer.** Ship browser-bound issuance, synchronous eligibility, single/multi-send pricing, reservation, expiry and the founder toggle in this release. The founder explicitly waived the proposed pause for phase-one click volume.
3. **Staging verification.** Exercise positive and excluded flows with fixtures; verify hosted revision, held payments, admin authorization and the staging deployment. After staging is healthy, promote the reviewed Sprint 0038 multi-card studios and Sprint 0039 together. Verify the production revision, public studio entry points and aggregate controls. Keep all payment tests in isolated fixtures or the Stripe test environment.

## Acceptance

- [x] Both modes present one invitation in the confirmation flow. Sympathy and incomplete address cases keep their service action.
- [x] A fresh card keeps the sender’s address and email and starts with a new note, recipient and artwork. Another browser with the receipt cannot inherit these details.
- [x] The next eligible single domestic checkout quotes $7; an eligible domestic multi-send retains $2 off its total. Conflicts, expiry, retry and concurrent checkout cannot discount a second order or charge a higher unaccepted amount.
- [x] Admin changes affect future sessions. Exposure/click retries count once, and only a trusted payment counts as a second sale. Test fixtures are identifiable as staging.
- [x] The staging branch, hosted revision, checks and any remaining verification limits are recorded in the release evidence.

Hosted and automated results are recorded in the [release verification](evidence/SPRINT-0039/REVIEW.md).

Design reference: [review mockup](../proposals/2026-12-05-second-card/mockup.html). [Canonical project brief](../CANONICAL_PROJECT_BRIEF.md) · [Canonical product specifications](../CANONICAL_PRODUCT_SPECS.md).
