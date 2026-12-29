# Handwrytten batch fulfillment decision

December 29, 2026 · Updated after independent review of production commit `7dff7da` · Planning only

## Decision now

Keep one supplier order per card via `singleStepOrder`. Prioritize reliable status updates and recovery. Defer basket implementation. Even when each item has an ID, losing the final basket response could leave every item in doubt. The December incident concerned payment timing. The status issues below are separate.

Design for the first paid order on the current supplier account. Assume no subscription, prepaid balance, negotiated rate or recurring purchase volume. The founder may choose a Personal plan during the pricing review if the particular order justifies it. Preserve the same submission and recovery guarantees if the founder takes no action, if a plan changes mid-queue, or if credits cover only part of the order. Never assume an upgrade changes processor behavior.

Keep the existing three-minute minimum between individual supplier submissions. A founder proof verified recovery of the two missing cards, with the reissues more than an hour apart. It did not test processor behavior at three-minute intervals, concurrent customers, or high volume. Keep large wedding campaigns on hold until the chosen path passes a controlled trial.

The normal five-minute worker can start about 12 cards an hour if each tick finds the shared slot available. At that cadence, the gap from the first submission to the last is 8 h 15 min for 100 cards and 20 h 45 min for 250. Initial wait, personal sends, failures and supplier production add time. These estimates describe our queue only.

## First large order

The [internal pricing review](https://github.com/zbrustkern/sendmynotes/blob/7dff7da09ef3970d18691e64066b4c43e2f0e5f5/docs/CLAIMS_AND_LARGE_ORDERS.md) starts at verified live payment for 11 or more cards in a single checkout. The founder has 24 elapsed hours to consider pricing. Preserve the original deadline and automatic release checks. A missed alert or no plan purchase must leave a safe submission path. Keep supplier basket creation and billable work out of the hold. Verify the separate large-order alert destination and delivery before relying on it.

At the current cadence, adding the hold gives about 32 h 15 min for 100 cards or 44 h 45 min for 250 from payment to the last submission, before other waits or supplier production. Check the actual preparation window before increasing volume. Test 10 and 11 cards on either side of the threshold, a 250-card release with a personal order waiting, a failed notification, and a refund during the hold.

The production configuration at this commit routes pricing alerts to `zeke@sendmynotes.com` through `LARGE_ORDER_ALERT_EMAIL`. The incident alert test to support covered a different path. Verify inbox delivery with a separately authorized synthetic pricing alert, without initiating fulfillment.

## Next sprint · status and recovery

Offline checks used synthetic records, mock Firestore and blocked external networking. These results demonstrate code behavior. They do not establish that Handwrytten has sent a particular event for a live order.

| Finding at `7dff7da` | Change and acceptance test |
| --- | --- |
| `app/api/webhooks/handwrytten/route.ts:120–133` accepts the personal multi-send path only. A synthetic authenticated studio mailed event returned HTTP 200 with a warning and left the card accepted. An existing test in `tests/wedding-fulfillment-review.test.tsx:90–101` expects no direct studio transition. | Keep the ownership check. Use a uniquely matched authenticated event to prioritize a supplier status lookup, then reuse one guarded transition for delivery, household and batch. Verify the returned ID and explicit mailing evidence. If direct webhook updates are proposed later, first establish the supplier event contract. Test duplicates, out-of-order events, conflicting IDs, refunds and preservation of personal order behavior. |
| `lib/wedding/dispatch.ts:1577–1618` selects 15 parents per status before filtering deliveries. With 15 already-mailed parents and a sixteenth containing an accepted card, three ordinary scans checked zero cards. Targeted sync found it. | Schedule checks for due accepted cards with stable pagination and a bounded catch-up scan for existing records. Retire mailed cards from routine checks. Test more than 15 active parents as well as historical ones. A parent flag alone cannot guarantee fairness. |
| Failed status reads do not advance the last-check timestamp. Three synthetic passes spent 45 calls on the same 15 failures. A newer candidate never ran. The status GET in `lib/handwrytten.ts:689` has no explicit timeout. | Bound each lookup and the whole pass. Record failed attempts separately from successful checks, apply backoff, and alert on overdue status. Verify a healthy sixteenth lookup gets through during persistent failures. Retry reads only. Never resubmit a card to refresh status. |

Keep payment, buyer receipts, refund checks, holds and the disabled live reissue switches unchanged. Test that a closed submission incident remains closed while mailing status advances independently. No raw supplier payloads or personal data in logs.

## Next checks before increasing throughput

- **Capacity.** The 180-second clock starts after response headers or request failure in `lib/handwrytten-pacing.ts`. With a two-second response and perfectly aligned one-minute ticks, the next eligible tick is minute four. That models 15 starts an hour, 16 h 36 min from first to last of 250, or 40 h 36 min with the hold. These are illustrations. Measure actual response times, scheduler jitter, missed slots and competing work. A shorter cooldown alone cannot make the current worker send every few seconds because it stops when the slot is busy.
- **Worker scope.** Model a lightweight wake-up for due submissions before increasing the frequency of the full reconciliation job. The latter also runs review, payment, refund and status checks. Compare reads, rate limits and queue age across personal, multi-send and studio orders. Exercise more than 16 candidates per status because `lib/wedding/dispatch.ts:828–856` limits parents before sorting by turn. Keep the payment guard on every submission. Consider preparing artwork during cooldown only after checking preparation side effects and holds.
- **Uncertain outcomes.** In `lib/handwrytten-wait.ts`, a claimed job leaves the queue before the supplier call. `lib/order-processor.ts` checks stale claims on re-entry. Verify scheduled detection across paid, comp and promo paths without relying on re-entry. Alert and reconcile stale claims without replay. Unify sanitized error handling for direct and queued sends. Test HTTP 429, lost responses and ambiguous payment errors. Prevent further affected submissions during a supplier outage while preserving read-only reconciliation.
- **Refunds and offers.** The batch-wide refund guard in `lib/wedding/reconciliation.ts` deliberately blocks sibling reissue. Keep it until allocation, dispute and concurrency tests prove an exception safe. Assess promotion economics against eligible lines and actual supplier costs before setting a floor. Saved plans already exclude stacking. The 250-card domestic illustration assumes $1,760 collected, $1,220 supplier cost and a modeled $51.34 processing fee, leaving $488.66 before other costs. A hypothetical 20% discount leaves $146.87 on $1,408 collected, about 10.4%. Neither example establishes an available offer or a contracted rate.

## What is known

Support attributed the failed rapid charges to the payment processor. The December 28 follow-up asks about consolidated billing, batch sizes, lookup of every recipient, isolation between customers, credits, pricing and recovery. No answer to that follow-up was visible on the morning of December 29.

The [single-order contract](https://www.handwrytten.com/api/single-step-order/) lists `client_metadata` and marks the returned order ID optional. A reference can help locate an order if the supplier exposes it. Its presence alone provides no duplicate protection. Verify lookup after a lost response using an opaque reference with no customer details.

The [add-order contract](https://www.handwrytten.com/api/add-order-to-basket/) allows individual and bulk items. A returned order ID is optional. A staged item does not establish acceptance for mailing. [Send Basket](https://www.handwrytten.com/api/send-basket/) submits the basket contents and applies credits before charging any remaining balance. The public contract leaves isolation and authorization count unresolved. [Order Details](https://www.handwrytten.com/api/order-details/) shows only the first five children and refers to a separate lookup for the complete set.

## When support replies

Ask for a redacted request, response, charge example and recovery lookup for each viable option. Record which answers are written guarantees, observed pilot results or still unknown.

The first email already covered prepaid postage and tax, isolation, batch size and partial failures. If unanswered, prioritize the following additional questions.

1. On our current account, what interval and daily volume do you support for 250 equal-value single orders? What are the write and read limits, and can a 429 occur after order creation or billing?
2. Can we find an order using only its metadata after losing the response? Is there a separate idempotency key, how long does it last, and which statuses explicitly confirm mailing?
3. Is invoicing or a deposit available without a subscription or minimum? Can you guarantee no per-order card authorization and reject an insufficient balance without card fallback, including overages and international postage?

| Supplier evidence | Decision |
| --- | --- |
| Current account supports reliable individual submissions at an acceptable rate | Keep the existing method. Test documented limits under a capped trial before changing pacing. |
| Optional invoicing or fully funded individual orders avoid all card authorizations | Compare terms and test with the same single-order flow. Verify balance exhaustion, residual charges and API limits. A balance check alone cannot prevent concurrent spending. |
| Individual orders cannot meet demand and an isolated basket can bill once and identify each order after a timeout | Consider a small bounded pilot only after verifying exact contents, abandoned item cleanup, safe recovery, rate limits and capacity. Do not start with 250 items. |
| Only a bulk item qualifies for one charge | Require a working all-children lookup, pagination beyond five, stable per-card correlation including repeated addresses, and separate mailing to recipients. Validate sender, font, exact note, artwork and envelope fields. |
| Isolation, billing or recovery cannot be demonstrated | Keep baskets off. Use paced individual submissions on the current account. Consider credits separately only when an actual order justifies them. Verify tax, postage, residual card charges, low-balance behavior, rate limits, minimum buy, expiry and refunds. Keep pacing unless the supplier verifies a safe alternative. |
| Neither path passes | Keep paced individual sends, measure oldest unsent card and ETA under competing demand, and evaluate another supplier against the same proof set before promoting high volume. |

## Contingency only · basket implementation and failure handling

1. Keep one existing buyer payment, one receipt and an immutable list of approved cards. Choose the supplier method once for each new batch behind an off-by-default production flag. Keep existing paid and in-flight jobs on their original path.
2. Before adding items, claim exclusive ownership of an isolated basket and verify it is empty. A local lock cannot protect against other tools using the same supplier account. Reject unexpected contents. Never clear a shared basket.
3. Persist a unique per-card reference and the returned supplier item ID. Validate the exact set and quoted cost before sending. An item count alone cannot detect a substituted card. Recheck payment, cancellation, refund and pause state immediately before submission.
4. Record the one-time submission attempt before network I/O. On a timeout, crash, partial result or unknown ID, freeze affected items, alert support and reconcile using the supplier's authoritative lookup. Never replay the basket or automatically send its contents individually. Retain confirmed successes. Require proof of no pending work or charge before a separate recovery.
5. Reuse delivery records, incident review, receipt wording and Operations Health. Distinguish staged, accepted and mailed. Disable new baskets on any mismatch while continuing to reconcile existing attempts.

## Verification before expansion

- Offline fixtures for 1, 3, 6, 10, 11, 100 and 250 cards. Include two simultaneous buyers, two notes at the same address, page boundaries, stale basket contents, insufficient credit, one rejection, crash after submit, lost response and refund during dispatch.
- In an isolated supplier test account verify the approved method and child lookup. Keep production credentials and real customer data out. [Handwrytten test mode](https://www.handwrytten.com/api/) can authorize payments, so it cannot establish final settlement.
- With separate approval and a cost ceiling, test six equal-price domestic cards on the selected path. At the observed rate that would cost $29.28 from the supplier. For individual orders verify six expected supplier orders and charges or agreed debits. For a consolidated path verify the promised settlement and all six mappings. Use one buyer payment and receipt. Record actual intervals, stop the trial on the first ambiguous outcome and confirm later mailing updates and physical samples. A five-minute run cannot validate a three-minute interval.
- A small trial validates only the observed load. Before promoting 250 cards, require supplier-supported capacity, measured queue and preparation headroom under competition, and reliable recovery at the offered size. No changes to checkout limits or campaign schedules are included here.
- Continue only after every card reconciles. Record time to acceptance, effective cost per card, manual interventions, duplicates and impact on personal sends. Increase volume gradually within confirmed limits.
