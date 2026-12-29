# Studio fulfillment incident runbook

Covers Wedding, Kids, Group and seasonal studio batches. The founder owns supplier escalation and decides any remedy per envelope.

## Supplier spacing and waiting orders

Handwrytten support recommended two to three minutes between submissions after a processor duplicate check. SendMyNotes reserves one Firestore slot per environment for all card orders. The first eligible order can go immediately. The next waits at least 180 seconds after the response headers or request failure. A crashed worker leaves a five-minute reservation. Never clear the clock to speed up a batch. Other integrations or direct orders on the same supplier account do not share this clock.

- Studio and legacy batch workers keep unsent children pending. A wait does not consume an attempt. Artwork preparation and status reads can continue.
- Personal paid, promotional and zero-balance Admin cards can enter `SUPPLIER_WAIT`. Only locally blocked submissions get an entry in `handwryttenPending`. The normal wedding reconciliation job checks the oldest entry. An expiring studio reissue gets priority at the next scheduled opening. All send paths share the same three-minute minimum. Staging, supplier test mode and review-only sweeps cannot drain this queue. Manual Admin retries during cooldown return HTTP 429 and require another operator action.
- Investigate a stalled queue by checking the scheduler, pause controls, supplier configuration and `system_config/handwrytten_submission.nextAt` read-only. A changed payload, missing authority or conflicting financial evidence requires review. Never replay checkout or insert a queue record to recover a card. Reconcile ambiguous outcomes separately.
- Before a live rollout, keep old instances from submitting during cutover and allow a full cooldown after the last prior submission. Check scheduler cadence and any concurrent sends outside this application. A five-minute job can typically start about 12 cards per hour without contention. A three-minute minimum permits at most 20 per hour over time. These are capacity estimates. Leave orders on hold if the delay would miss the requested send date.
- Before reverting to a build without pacing, pause sends, reconcile waiting and in-flight cards and retain job records. Older workers cannot service the new queue.

## First large order and supplier holds

Follow the [first-order checklist](sprints/evidence/SPRINT-0052/FIRST-ORDER.md). Admin shows the paid pricing deadline, provider notification status, oldest due pending card and last acceptance or mailing update. A pricing alert has a separate destination from incident alerts. Verify the deadline manually. Domestic contribution flags use observed supplier costs and estimated processing fees. They never change a paid order.

A systemic submission response (401, 402, 403, 429 or a recognized billing or access error) triggers the shared Fulfillment pause. The studio worker also has a separate studio dispatch control. Check both before and after any authorized resume. A 429 can extend the shared clock through Retry-After. Keep ambiguous attempts blocked even after restoring service. Verify account access, limits, billing and pending requests with the supplier. Keep other operator holds in place. Check the shared control audit for supplier-transport and the incident queue if a pause could not be written.

The full scheduler sweeps personal claims older than five minutes. It moves uncertain claims to review without restoring consumed queue records. Match the claim and the supplier evidence. A mismatched late ID is kept privately in personalLateResults by attempt. An operator must reconcile it. Review-only sweeps cannot drain that queue or submit mail.

## Mailing visibility

Authenticated studio events only request a lookup. Explicit mailed, sent or shipped status from a verified supplier read is required for a new mailing transition. Generic completion does not establish mailing. **Check mailing** runs a bounded lookup on one batch. **Sync Statuses** runs the due scan. Neither sends a new order. Do not use either on real supplier data as a test.

An incomplete coverage message can mean no recent full worker run, legacy discovery in progress or a failed scan. Staging may run only the review job. Check studioStatusControl/discovery and studioStatusControl/polling separately from the incident sweep. Targeted lookups cannot clear global coverage. An accepted card missing a successful read for an hour needs a status check. A lookup error alone is never evidence that the card is missing. Ownership or financial conflicts stay in review. Reconcile against the supplier and escalate to engineering for an audited correction.

The status queue uses automatic single-field indexes plus the existing supplier ID collection-group index. For rollback, suspend affected writers under authorized controls, let current claims settle, check late results and wait through the full shared cooldown. Restore a compatible reader and preserve queue rows, cursors, evidence, payment deadlines and manual holds. Older code does not understand status conflicts or stale personal claim alerts. Maintain manual monitoring and keep unresolved orders held until the compatible worker and safety checks are restored.

## When a response is missing

1. Open **Admin → Wedding Batches → Studio fulfillment review**. Check the last full scan and refresh if stale. The review queue includes older batches. It can show a failure even if the latest 40 batches look healthy. Check both the incident and its separate notification status. A suppressed staging alert is expected.
2. Record the batch reference, card ordinal, attempt, state and time privately. Never paste names, addresses, receipt links, raw responses or screenshots of customer data into tickets or alerts. A prepared cover or completed manifest does not establish supplier acceptance.
3. Keep `quarantined` cards blocked. `dispatching` means the call may still be in flight. An expired lease triggers review even under pause. Missing dashboard entries, a timeout and an ambiguous billing response cannot prove absence. A legacy case may have no diagnostic.
4. Ask the supplier for the outcome of each attempt, including any order ID, pending work and charge. Preserve their reply privately. If an ID appears late or a refund conflicts with acceptance, escalate without changing the frozen proof. An accepted order may be upcoming. Only explicit mailing status supports a mailed label. Neither status proves delivery.
5. Manual supplier ID attachment is unavailable. The optional single-card reissue control is off by default. Never use batch release, a dispatch pass or global resume to test an uncertain outcome. Retry applies to rejected cards only. Confirm rejection and address the cause before considering it. Keep accepted or mailed cards out of remedies for missing siblings.
6. Acknowledging an alert does not clear the queue. It reconciles against the actual delivery records. A failed notification can retry independently. If delivery is unconfigured, inspect Admin directly and check the operator alert setting.

## Single-card reissue review

**Staging practice** is in Admin → Wedding Batches → Studio fulfillment review → Preview the three-card example. Use synthetic data only. Card 1 is accepted. Cards 2 and 3 have separate practice actions. Check that evidence, preview, billable confirmation, simulation and reset work independently. These actions run in browser memory. The server rejects staging reissue requests. This does not establish a live supplier outcome.

**Private production procedure after separate activation and founder approval**

1. Match the paid batch, envelope ordinal and attempt against the supplier response. Require affirmative confirmation of no order, no pending work and no charge for that attempt. Keep the original reply private. Use an opaque internal reference for each attempt and keep its mapping in the private case file. The application records a hash and the approving operator. It cannot independently verify a support reply.
2. Review the original paid proof. This feature cannot change the note, artwork, sender or recipient. A supplier ID, late acceptance, hold or conflicting financial evidence requires reconciliation first. A reserved or completed refund anywhere in the batch blocks reissues for every sibling. Resolve the mail plan before mixing refunds with reissues. There is no bulk reissue.
3. Choose one card, attest to the evidence and preview. The preview lasts five minutes. Confirm the potential supplier charge separately. Approval keeps the card quarantined and creates one grant for up to 30 minutes. Refresh after any connection error. Cancel before claim if needed. After claim, even a pause cannot withdraw a supplier request.
4. Only normal scheduled reconciliation can claim a grant. It checks the frozen card, project, paid line, original capture, financial adjustments, dispatch controls, authorization and current attempt. The worker consumes the grant before a supplier call. No new checkout, customer charge, refund, receipt or purchase event is part of reissue. Review the accepted ID and supplier charge before approving another envelope. Acceptance alone does not establish mailing.
5. Look up the private history via the approval key in `studioReissueHistory`. An expired or invalidated grant requires fresh review. If another send wins the slot after preflight, the history records `paced_without_submission` and the card stays blocked. Only that verified local refusal permits a new preview and approval with the same evidence. A canceled, expired, invalidated or consumed approval cannot be replayed. If the worker stops after claiming, reconcile the expired lease and every supplier attempt before doing anything else. An unknown response never authorizes another attempt. A new failure or conflict on an open incident triggers a fresh operator notification. A late supplier ID stays reserved for investigation. A card can be accepted or mailed while its batch remains under review. Preserve conflicts and evidence.

**Activation and rollback.** Both the server flag `STUDIO_REISSUE_ENABLED=true` and an enabled private `operational_controls/studio_reissue` document for the exact serving `K_REVISION` are required. Neither is enabled by this change. Limit activation to the reviewed live revision. Switch the document off first during rollback. Its Firestore update time binds every preview and grant, so toggling it back on cannot revive old approvals. Check in-flight work separately. Keep monitoring and status synchronization active. The worker rejects stale queued records as it encounters them. If disabled entirely, queued records can remain visible in storage until a later check. Never edit a quarantine into pending.

## Controls and refunds

**Pause Dispatch is global across studios.** Use it for a systemic failure. It cannot undo a submission already in flight. Turning checkout off stops new purchases. Manual release affects queue eligibility and does not cancel active work. Before resuming, review every affected batch, unresolved financial facts and existing holds.

A refund changes money, never the supplier's mailing decision. For an authorized refund, check the original line and Stripe evidence, confirm the card twice, and reconcile the existing idempotent request if the outcome is unclear. Block reservation for dispatching, quarantined and conflicting records. Reserved, pending and failed requests are distinct from succeeded refunds. Preserve any existing accepted or mailed state.

## Monitoring and rollback

The scheduler checks dirty signals, open reviews and a page of historical batches before its normal work. The scheduler-authenticated `?reviewOnly=1` mode runs just the review pass. It may quarantine an expired lease and record or notify an incident. It cannot call the payment, receipt, preparation or dispatch workers. Never run the normal reconciliation or fulfillment scripts as an audit. Direct browser database access is denied.

If monitoring fails or duplicates alerts, stop promotion. Restore the last approved compatible build, retain review records and check affected envelopes manually. Verify holds, no new dispatch and the prior environment flags. Never delete evidence to reset alert delivery.

## Production Cron Authentication Map

| Job | Endpoint | Auth Mechanism |
| :--- | :--- | :--- |
| Wedding payment/dispatch reconciler | `POST /api/cron/wedding-reconcile` | OIDC (`wedding-reconciler@sendmynotes-2a417.iam.gserviceaccount.com`) |
| Wedding draft & artwork cleanup | `POST /api/cron/wedding-cleanup` | Shared header/bearer secret (`UPLOAD_CLEANUP_SECRET`) |
| Shared upload + wedding daily cleanup | `POST /api/cron/upload-cleanup` | Shared header/bearer secret (`UPLOAD_CLEANUP_SECRET`) |
