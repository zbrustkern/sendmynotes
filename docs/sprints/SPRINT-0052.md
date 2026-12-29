# Sprint 0052 — Reliable fulfillment for the first large order

**Staging candidate · December 29, 2026 · Production base `7dff7da` · Estimated 6–8 engineering days · First review after 2–3 days**

[First-order checklist](evidence/SPRINT-0052/FIRST-ORDER.md) · [Acceptance worksheet](evidence/SPRINT-0052/REVIEW.md) · [Architecture decision](../proposals/2026-12-29-handwrytten-batch-decision.md) · [Review notes](drafts/SPRINT-0052-MERGE-NOTES.md)

## Pyramid index

**L0** — Keep today’s per-card supplier integration. Make it possible to identify and safely resolve any card that stops progressing.

**L1**
- Give each accepted envelope a fair chance to receive a mailing update, even after missed events and repeated errors.
- Find interrupted personal sends without replaying a potentially billable request.
- Rehearse the first large order, including the pricing hold, competing traffic, refunds and failed alerts.
- Keep the paid-basket design open until Handwrytten clarifies billing and recovery.

**L2** — [Current readiness](#overview) · [Work packages](#implementation-plan) · [Basket decision](#paid-basket-decision) · [Release criteria](#definition-of-done)

## Overview

A paid studio checkout can contain up to 250 cards. At the December 29 check, checkout and automatic dispatch were enabled. The studio and multi-send jobs reported successful five-minute runs. Both reissue controls were off. The founder test established three distinct supplier acceptances after two supervised recoveries spaced over an hour apart. Sustained charging, mailing and on-time delivery at volume remain unproven.

**Operating decision.** Monitor the first large order individually. Avoid promising a fixed arrival date or promoting 250-card capacity until there is evidence for that volume. Normal processing can proceed without buying a plan. The existing 24-hour hold starts at verified live payment for 11 or more cards in one checkout. Never restart that clock. Preserve customer-facing timing, quote, pricing, payment, refund and receipt behavior.

## Use cases

1. A wedding sender pays for 100 cards. The operator sees the deadline, whether the pricing alert went out, the oldest eligible card, progress and the next action if progress stops.
2. A supplier event arrives twice, arrives before the order ID is recorded or never arrives. The same card eventually reflects verified mailing evidence. No second order or receipt is created.
3. A queued personal order loses its worker after a claim. The operator can distinguish uncertain submission from a local wait and investigate without resending.
4. Two paid batches and a personal sender share the supplier. Work remains visible and no customer can silently monopolize all future checks.

## Architecture

Keep each frozen delivery as the record of authority. Treat buyer payment, supplier submission, mailing evidence and refunds as separate facts. Preserve the existing incident and reissue machinery. An all-accepted batch can be complete for submission while still awaiting mailing updates.

Use one shared function for authenticated webhook hints, periodic status reads and targeted Admin sync. Only the lookup result may advance a studio delivery. Read supplier data outside Firestore transactions. On write, recheck the expected batch, project, household, active supplier ID, state and version. Preserve newer changes, refund flags, late evidence, holds and existing mailing timestamps. An explicit verified mailing event advances the matching delivery and household once. Recompute the parent and retain any unresolved conflict. No tracking or delivery claims from generic completion text.

Make status work durable and cheap. Prefer indexed due timestamps on studio deliveries with a stable document-path tie-breaker. Select only eligible due rows, claim bounded read work, and advance the next check on both success and failure. Use a short read lease or equivalent versioned claim so overlapping scans cannot lose or endlessly duplicate a check. Backfill legacy accepted rows with a checkpointed, restartable scan. Reconcile missing work periodically. Exclude mailed rows from the hot path. A missing index or incomplete scan is visible as degraded coverage. Never infer a clean queue from a failed read.

## Implementation plan

### A · Restore mailing visibility · 2–3 days

1. **A1 — Reproduce first.** Capture the HTTP 200 warning for a uniquely owned studio delivery, the omitted sixteenth batch and the 15 failing requests that repeatedly occupy every slot. Add positive controls for legacy single and personal multi-send orders. Register tests in offline CI.
2. **A2 — Bound status reads.** Add an abortable request in `lib/handwrytten.ts`. Start with a 5-second request cap and 20-second total polling budget, clamped to time remaining. Include body parsing. Stop starting requests after budget exhaustion. Use separate last-attempt and last-success times, capped backoff with jitter and a visible stale state. Never convert a failed GET into a submission retry.
3. **A3 — Rotate work fairly.** Replace the first-15-parent scan in `syncWeddingDeliveryStatuses` with the due read path above. Cover every acceptance path, including an existing recovered order. Add indexes before use and test cursor restart, equal timestamps, residual legacy records and historical counts. Keep targeted Admin sync usable during rollout.
4. **A4 — Route events safely.** Preserve authentication and ambiguous-owner rejection. Recognize studio paths separately from personal multi-send. Deduplicate authenticated hints and expedite the matching lookup. Unknown owners cannot mutate a delivery. Missing events recover by polling. Validate supplier status vocabulary before broadening any transition. Keep receipt and Operations Health consistent.

**Review A independently.** The operator can distinguish an accepted card waiting on the supplier from a stalled lookup. A failed lookup cannot imply a missing submission. Show zero submit, charge, receipt and refund side effects from all status fixtures.

### B · Protect personal orders and shared capacity · 2 days

1. **B1 — Recover claims.** Audit the direct paid, comp, promo and queued personal paths. Preserve the existing stale check on payment re-entry. Add bounded detection independent of re-entry for stale `DISPATCHING` claims after queue removal. Verify attempt identity before changing state. Escalate once for reconciliation. A late matching acceptance is recorded safely, a conflicting ID stays visible, and neither creates an automatic retry.
2. **B2 — Classify failures.** Share sanitized outcome handling across direct and prepared orders. Preserve exact payload and receipt ownership. Treat a response without reliable non-creation evidence as uncertain, including 429, malformed success, network loss and ambiguous billing. Respect supplier backoff. Stop further affected writes on a systemic failure, retain pending siblings and continue status reads. Document which existing pause affects which path. Never log raw provider responses.
3. **B3 — Prove progress under contention.** Check the 16-parent discovery window before turn sorting. Page beyond an ineligible first window. Test two studio batches, personal work and legacy multi-send with the same transactional supplier clock. Preserve time-limited reissue priority when enabled in fixtures. Detect repeated slot loss and surface the oldest eligible wait. Permit artwork preparation during cooldown only where proven safe, idempotent and non-billable. Otherwise defer it.
4. **B4 — Measure alternatives offline.** Compare five-minute ticks, one-minute ticks and a lightweight wake-up at the next eligible moment. Include response latency, missed ticks, two workers and personal arrivals. Report calls, reads, oldest wait, per-order completion and the time from payment to last acceptance. Keep the live schedule and 180-second minimum unchanged.

### C · Rehearse a real order and review safeguards · 2–3 days

1. **C1 — Hold and alerts.** Add private Admin visibility for the original release deadline, alert acceptance or failure, counts by state and last successful change. Verify 10 versus 11 cards, event replay, missed email, weekends, late manifest completion, a payment exception and refund during hold. Rehearse with a fake clock and a fake alert sink. A live inbox check requires separate approval and no real order.
2. **C2 — Money and mail.** Test a refund on one card and an uncertain sibling, including external unallocated adjustments, disputes, pending refunds and late acceptances. Explain the current batch-wide block in Admin. Keep it in place. Draft conditions for any future narrowing only when each adjustment maps exactly to a paid line. Model contribution at 1, 10, 11, 25, 100 and 250 with current, legacy and discounted quotes. Flag below-cost scenarios for operator review. Do not change customer eligibility, honor previously quoted offers and flag unknown international costs.
3. **C3 — Exercise, document and review.** Run the [worksheet](evidence/SPRINT-0052/REVIEW.md), update the operator runbook and record redacted evidence. Rehearse rollout and rollback with a stale worker, an in-flight batch and a partially backfilled index. Present a staging candidate for review only when execution is authorized.

**Ownership and order.** Engineering owns fixtures, worker changes and evidence. A1 precedes A2–A4. B1–B2 can proceed independently after shared status invariants are fixed. Finish B3 and C1 before the combined rehearsal. Zeke owns supplier decisions, pricing and live approvals. If time runs short, deliver A first. Keep B and C open with explicit evidence gaps.

## Paid basket decision

**One active basket is a plausible design at current volume.** Store all drafts in SendMyNotes. Two people can pay concurrently. A payment places a frozen batch in our own queue. Only after release and payment checks does one worker atomically claim the supplier account for a single eligible batch. Other paid orders wait locally. No customer holds a supplier basket while writing or paying.

- **Happy path.** Verify empty or exactly owned remote contents. If supported, add one bulk item with all personalized recipients. Otherwise stage individual items. Compare exact references, destinations, approved content and price. Recheck refunds, pause and eligibility, record the attempt, then send once. Preserve the shared billing cooldown across other charge-producing paths.
- **Interruption.** A failed add may have succeeded. An expired worker lease cannot by itself release the basket. Prevent a stale worker from adding to the next batch. If the send response is lost, freeze further basket use, reconcile every item and the supplier debit, and keep confirmed successes out of any remedy. Never clear an unidentified basket or replay an unknown payment. The next buyer waits until the account is proven safe.
- **Decision gate.** Ask whether one self-contained, idempotent request can bypass a mutable basket entirely. Otherwise confirm isolation from dashboard edits and other integrations, exact content lookup, safe cleanup, maximum batch size, billing authorization count, lookup after a lost response, repeated addresses and all child IDs beyond five. Check individual mail delivery and custom artwork parity. Ask separately about pay-as-you-go submission limits and optional all-in invoicing. No supplier plan is a prerequisite.

Defer implementation while awaiting Handwrytten. If the answers support a basket, compare a small, bounded batch against paced singles in isolation before considering a live trial. A single basket can serialize many buyers. The maximum number of items it holds and how it recovers after a timeout are different issues.

## Files summary

| Surface | Primary files at the planning base |
| --- | --- |
| Status and ownership | `app/api/webhooks/handwrytten/route.ts`, `lib/handwrytten.ts`, `lib/wedding/dispatch.ts`, `app/api/cron/wedding-reconcile/route.ts`, `app/api/admin/wedding/batches/route.ts`, `firestore.indexes.json`, `firestore.rules` |
| Personal and shared queue | `lib/handwrytten-wait.ts`, `lib/handwrytten-pacing.ts`, `lib/order-processor.ts`, `lib/multi-send/orders.ts`, `lib/incident-logger.ts` |
| Operator, alerts and financial checks | `lib/large-order-worker.ts`, `lib/wedding/review.ts`, `lib/wedding/reconciliation.ts`, `lib/wedding/refunds.ts`, `lib/wedding/promotion.ts`, `lib/wedding/receipt.ts`, `lib/stats/business-health-operations.ts`, `components/admin/StudioReviewQueue.tsx` |
| Verification | `tests/`, `scripts/test-ci.mjs`, `scripts/wedding/test.mjs`, [incident runbook](../WEDDING_INCIDENT_RUNBOOK.md), [large orders](../CLAIMS_AND_LARGE_ORDERS.md) |

## Definition of done

- [ ] Each applicable [acceptance case](evidence/SPRINT-0052/REVIEW.md) has reproducible evidence, including network-denied tests and emulator concurrency cases. Record unrun external checks separately.
- [ ] No duplicate submissions or buyer side effects. A status-only workflow cannot create mail. Normal checkout still produces one buyer capture and one receipt.
- [ ] A healthy candidate progresses behind failures and previously invisible batches. Historical mailed parents leave the routine scan. A stale claim alerts once and stays protected from replay.
- [ ] Private Admin distinguishes held, eligible, submitted, uncertain, accepted and mailed. No buyer information appears in exported evidence. Existing studio and personal workflows pass.
- [ ] Review the first-order checklist, pricing exceptions, costs, rollout, rollback and unresolved supplier questions. No campaign or volume certification follows automatically.

## Risks and mitigations

Roll out additive schema and indexes before enabling readers. Compare old and new candidate discovery without duplicate supplier calls. Keep old jobs readable through migration. Roll back a faulty reader or hint path independently. Retain attempt history, original deadlines, cooldown, pending work and alert evidence. Use targeted read-only status review while monitoring is degraded. Stop rollout for inconsistent ownership, unexplained state regression, evidence loss, disclosure or unexpected sends. Under a live incident use the existing authorized controls and runbook.

## Dependencies

No supplier answer is needed for offline fixes. Hosted review requires synthetic fixtures, authenticated Admin access and ready indexes. Keep staging review-only and outbound calls isolated. No production migration, billing, plan purchase, changes to live clocks, reissue enablement, supplier calls or marketing spend in this planning task.

## Open questions

Which supplier statuses explicitly confirm mailing? Can we recover a request by reference alone? What are the safe sustained authorization limits? Can a paid basket be submitted and reconciled as one isolated operation? Which pricing floor should apply to future offers? Keep defaults until evidence and approval justify changes.
