# Sprint 0051 — Find and resolve missing studio envelopes without sending duplicates

**In progress · Staging review only · December 28, 2026 · Base `0b6ad05` · 5–7 engineering days for the core build and proof, excluding supplier turnaround and release approval**

**Recommendation.** Start with the two to three days of diagnostics and visibility in A. Make that independently reviewable. Develop B against fakes only. If the timebox tightens, defer reissue controls first. Never shorten the duplicate or refund tests.

[Acceptance worksheet](evidence/SPRINT-0051/REVIEW.md) · [Intent](drafts/SPRINT-0051-INTENT.md) · [Review decisions](drafts/SPRINT-0051-MERGE-NOTES.md)

## Pyramid index

**L0** — Every paid studio envelope with an uncertain outcome becomes visible to an operator and stays blocked until evidence justifies a specific action.

**L1**
- Preserve the supplier evidence we can safely keep. Detect existing unresolved envelopes as well as new ones.
- Count live founder mail as an operational responsibility while excluding founder payments from commercial demand.
- Keep recovery private, per envelope, auditable and disabled by default. A missing acknowledgement never authorizes a resend.
- Demonstrate the incident and recovery with offline fixtures before staging. Decide on production separately.

**L2** — [Boundary](#overview), [operator decisions](#use-cases), [safety rules](#architecture), [tasks](#implementation-plan), [acceptance](#definition-of-done), [release](#risks-and-mitigations).

## Overview

The December 28 paid founder batch had three prepared cards, one accepted supplier order and two unconfirmed submissions. Each was attempted once. The supplier dashboard listed one upcoming card. The other two are quarantined and support has been contacted. Acceptance is distinct from mailing. Same-address filtering, validation and request timing are hypotheses. Do not infer a historical HTTP code or retry eligibility.

**Operating rule for the open incident.** The founder owns supplier escalation. Keep the accepted envelope out of every remedy. Leave the two uncertain envelopes blocked independently. The existing runbook overstates the available controls. Do not use global pause/resume, a full-batch run or a rejected-card retry to determine what happened. Preserve the reply privately and record the outcome for each envelope separately. Do not attach the support email or its contents to general logs.

Scope covers the shared Wedding, Kids, Group and Christmas studio worker. Preserve storefront, legacy multi-send, checkout, charges, pricing, claims, consent and marketing behavior. The separate campaign sprint 0050 is unnecessary for this work. The founder authorized implementation and staging review. No production deployment, paid runs, live provider tests, dispatch scripts, customer contact or changes to the actual incident.

## December 28 review decisions

- Release A includes safe preparation diagnostics for logo upload and card creation, blocked preparation visibility, escalation for expired claims even under global pause, and a retry that cannot change a hold or write on zero matches. A review sweep must be independent of the dispatch queue.
- Operations uses the existing paid parent projection with live mode, positive captured cents and valid settlement time for founder studio work. Do not join financial facts into this bounded report. Retain the worker’s stricter capture fact check. Test refund jobs without a copied founder field.
- Guard refund reservations, worker claims and legacy webhook ownership. Keep recovery decisions disabled. Distinguish accepted and mailed on the tracker. Never infer mailing from parent completion alone.
- The December 28 authorized details read showed a nested card, recipient block, message, test mode and order status on one accepted order. No guaranteed top-level card_id or universal matching contract was established. Require a unique, verified match before enabling attachment. Do not repeat a live lookup for tests.

## Use cases

| Evidence for one envelope | Operator action | Required result |
| --- | --- | --- |
| No reply, timeout, absent from dashboard, conflicting evidence, or missing frozen proof | Inspect and escalate | Remains blocked. No new provider call to submit, no mail claim. |
| Supplier confirms creation and returns a matching unique order ID | Confirm existing acceptance | Attach to that envelope and resume read-only status checks. Zero supplier submissions. |
| Supplier explicitly confirms no order, pending submission or charge for every attempt, and the cause is addressed | Record absence, then separately authorize one new attempt **or** select the existing card refund process | No automatic release. Same frozen payload and paid line only. No charge to the buyer. |
| Changed address or message required, ambiguous refund, content mismatch, reused supplier ID, insufficient evidence or conflicting late success | Escalate | Keep the block and preserve facts. No in-place paid proof edits. |

## Architecture

Use the current batch, paid card, delivery and financial facts as authoritative records. The batch's `completedCount` measures manifest preparation. Derive supplier progress from each delivery. Keep the existing dispatch states and version checks. Use a separate, private record of resolution evidence and audit transitions. Preserve the actual physical state even if a later refund changes the money state.

- Require authenticated same-origin admin POST, explicit single batch and household, expected state version and fence, bounded evidence category, opaque support reference, reviewed timestamp, server-derived actor, action and idempotency key. Require a second explicit confirmation for any action able to mail or refund. No list-wide recovery. Exact repeats return the prior result, altered repeats or stale versions return a conflict with no mutation.
- Before writing, validate stored capture against the immutable line, project, content hash, prepared card, environment and authoritative provider evidence. Match supplier ID to account, mode and frozen card using supported read-only details in memory plus case evidence. Reject missing, incompatible or ambiguous details. Enforce one-owner ID binding across normal acceptance and manual attachment, checking existing studio, legacy and single-order links. Block recovery on missing index or ambiguous ownership. Do not rely on a first-match query.
- Check permission, payment and refund facts, pause state, dispatch mode, holds, current attempt, lease and sibling independence transactionally. Recheck all send conditions at worker claim. Perform external calls outside retryable transactions. Prevent refund reservation from racing an active send. Preserve an in-flight supplier result even if external refund facts appear afterward and escalate the conflict. A failed or reserved refund is not proof of a completed refund.
- Manual recovery never posts directly to the supplier. A separately approved reissue uses a one-use authorization checked and consumed exclusively by the normal worker. Keep the delivery quarantined until claimed. Increment the fence and attempt count, never reset history. On uncertainty, expiration or worker death require new evidence and approval. Late accepted responses after fence loss create a conflict record and block further attempts. Do not promise exactly-once external delivery.

## Implementation plan

### A. Diagnose and expose failures · 2–3 days · can start before the supplier replies

1. Build a synthetic fixture for the December incident, including a mixed batch, a preexisting quarantine without diagnostics and a normal commercial control. Assert zero real network activity. Map current behavior before changing it.
2. In `lib/handwrytten.ts` and `lib/wedding/dispatch.ts`, carry a versioned allowlist through every branch, including transport exceptions, JSON errors, missing IDs, systemic pauses, expired leases and snapshot failure. Record stage, status code if received, safe reason enum, attempt number, duration, UTC timestamps, opaque local correlation token and any independently verified safe provider request ID. No raw body, headers, exception message, destination, content, private link or payment data. Keep historical unknowns explicitly unknown. Preserve 401/403 safeguards and the 402 ambiguous pause. Do not classify arbitrary text, HTTP 429 or server errors as safe retries.
3. In the same transaction that quarantines, record a durable operator incident task. Bounded, cursor-based reconciliation via `app/api/cron/wedding-reconcile/route.ts` also finds existing quarantine and expired leases independent of dispatch eligibility, including `checking` and paused parents. A review sweep cannot prepare artwork, release a hold or submit. Deduplicate by delivery and attempt version, group at batch level and expose count and age in Admin. Use `lib/incident-logger.ts` operator category and fake alert sink for tests. Keep alert failure visible and retry notification separately. Preserve global systemic alerts. Exercise more than 100 affected cards because incident grouping retains only a bounded key history.
4. In `lib/stats/business-health-operations.ts`, separate live physical studio eligibility from commercial suppression in parent counting, full manifest expansion and refund-job filtering. Include verified captured live founder work. Continue excluding simulated, staging, preview and review-only work. Preserve caps, coverage gaps, status-only child fallback, age and unique parent counts. Keep the existing aggregate response compatible. Label founder work privately in Admin. Do not alter sales or ad attribution. Compare health to `components/admin/WeddingBatchesPanel.tsx`, including unresolved rows older than the latest 40 batches.
5. Correct `docs/WEDDING_INCIDENT_RUNBOOK.md`. Today the pause control is global, the retry handler is for rejected cards and there is no implemented attachment action. Identify the difference between preparation, acceptance, mailing, and delivery. Keep customer tracking factual without provider diagnostics.

**A review gate.** The operator can find the existing-style incident from Admin, see both affected cards and their age, understand what evidence is missing, and see the recommended next action with zero additional submissions. Verify visibility on the first completed sweep. Show a stale or incomplete check explicitly. Alert once per open batch episode, with each affected envelope counted once even after a crash. Keep notification delivery state separate from incident creation. Do not close an incident on acknowledgement alone. Test an incident with 250 envelopes, an older parent beyond the default Admin page, and a recurrent problem after resolution. No production recovery controls ship in A.

### B. Evidence and recovery · 2–3 days · implement with mocks, keep writes off

1. Add `lib/wedding/reconciliation.ts` and explicit preview and commit actions under `app/api/admin/wedding/batches/route.ts` and `WeddingBatchesPanel.tsx`. Return private, no-store data. Deny direct client access to private audit records. Show a before/after preview for one envelope and never preselect a billable action. Add legacy-ID checks and a transactional uniqueness reservation. Log old/new state, action, version and private evidence reference without free-form messages.
2. Share the guarded acceptance update across normal and reconciled acknowledgements. Update delivery, household, incident state and batch derivation consistently. A stale worker or status-sync writer must not overwrite a newer parent decision. Preserve pricing review above ten cards, manual-release and destination holds. Keep accepted envelopes eligible for normal status synchronization. Verify actual webhook applicability before depending on it.
3. Use a separate bounded worker query for approved reissues, because the dispatch pass currently skips `checking` parents. Force the original evidence/version checks on claim. Sweep expired claims into review. Protect `lib/wedding/refunds.ts` reservation and completion, cross-check dashboard refund facts, and retain existing frozen-line refund processing and idempotency. Do not treat `retry_rejected`, global resume or batch release as a recovery mechanism.

4. Separate money and mail in the worker. The current claim path treats any truthy card refund status as refunded. Preserve a block on reserved, pending and failed refunds without presenting any as successful. Exercise authorization followed by a refund before claim, a claim followed by a refund request, and an external refund after acceptance. Store late evidence and require review. Guard parent summaries against stale recomputation in both dispatch and status sync. Test status sync for a newly attached ID even when the parent has aged past the routine page limit.

**B review gate.** Split attachment from reissue. Allow an evidence-only build first. Never authorize automatic resends from a dashboard omission or elapsed time. If a unique binding, transactional guard or verified negative answer cannot be demonstrated, keep the affected action unavailable. Each new attempt needs a fresh single-use authorization bound to the exact unchanged paid card, current attempt and evidence. Log expiry and cancellation. A flag rollback invalidates unconsumed grants before any re-enable.

### C. Prove and rehearse · 1 day

Use existing offline CI isolation and mocked dependencies for transport, clock, database, alerts, Stripe and storage. Add emulator concurrency checks with synthetic records where mocks cannot reproduce Firestore conflicts. Type-check, run relevant suites and register new cases in the CI manifest. Rehearse Admin and tracker using synthetic staging data with provider egress blocked, review-only mode and manual dispatch. No production credentials or real addresses. Save sanitized evidence with the release candidate using the [worksheet](evidence/SPRINT-0051/REVIEW.md). Include fixture version, build, environment, observed counts, alert delivery, access checks, rollback result and reviewer. The release owner verifies A separately from B. The founder decides each production activation and any real card remedy.

## Files summary

- Extend `tests/handwrytten-batch-transport.test.ts`, `tests/wedding-dispatch.test.ts`, `tests/business-health-operations.test.ts`, `tests/business-health-sales.test.ts`, `tests/wedding-provider-refund-receipt.test.ts` and `tests/wedding-receipt.test.ts`. Add focused reconciliation and admin permission tests.
- Review `lib/wedding/receipt-status.ts`, `lib/wedding/receipt.ts`, `lib/wedding/checkout.ts`, `app/api/admin/wedding/refund/route.ts`, `firestore.rules`, `firestore.indexes.json`, `scripts/test-ci.mjs` and release notes. Keep diagnostic keys server-only.

## Definition of done

- [ ] A fixture with one accepted and two unknown shows one uncertain parent, two uncertain cards, one grouped operator incident with two affected envelopes, zero commercial orders and one excluded founder payment. Repeated passes, reboot and an alert-sink failure produce no duplicate submissions. Existing uncertain cards surface on the first complete sweep. Failed reads show incomplete coverage.
- [ ] Simulated success, denial, billing ambiguity, malformed reply, missing ID, timeout and expired lease all preserve intended behavior. Assert original secrets, arbitrary response strings, addresses and names cannot appear in diagnostics, incident emails or customer output.
- [ ] Confirmed acceptance produces no submit. Confirmed absence alone produces no submit. One explicit retry produces at most one additional fake submit for the target only. A second unknown requires fresh review. Unresolved siblings stay blocked. Counts, tracker and audit converge.
- [ ] Race double-clicks, parallel operators, stale claims, duplicate supplier bindings, crash after submit, late success, pause, refund reservation, pending, failed and settled refunds. No stale overwrite or second payment. No refund treated as cancellation of mail. Wrong role, cross-origin, held, tampered and wrong-environment requests fail closed.
- [ ] Existing control orders, large orders, receipt access, non-studio sales, founder exclusions, legacy fields and mixed test/live reporting retain their contracts. Technical completion and live incident resolution are separate sign-offs.

## Risks and mitigations

For A, roll back the reader and notifier independently if data is stale, counts diverge or alerts multiply. Keep the unresolved queue and attempt history. Record a manual Admin check until monitoring recovers. Stop the rollout for any leaked personal data, duplicate submission, changed checkout charge, bypassed hold or founder sale counted as demand.

Ship A independently after staging and separate approval. For B, use separate default-off server controls for attaching evidence and authorizing reissues. Start with read-only previews. Enable writes only after review of supplier evidence and staging races. For rollback, switch recovery off. Both API mutations and worker claims must then reject new recovery work. Keep all authorization checks, normal status synchronization and monitoring active. Preserve blocked rows, historical facts and leases. Inspect in-flight attempts before any rollback. Roll back only to a reader that cannot mail quarantined rows or consume pending authorizations. Never purge evidence or retry an entire batch.

## Dependencies

Supplier clarification is required to resolve each real envelope, document error semantics and approve any request-spacing or formatting change. Admin roles, scheduler access, verified indexes and alert routing must work before operator activation. If provider matching or proof of absence remains inadequate, release diagnostics only.

## Open questions

What evidence can Handwrytten supply per attempt, and does it support a stable customer-supplied correlation reference? What address or timing rules actually applied? Those answers affect any future release or live remedy. The founder must authorize any eventual reissue or refund per envelope.
