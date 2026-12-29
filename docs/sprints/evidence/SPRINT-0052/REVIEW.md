# Sprint 0052 · acceptance worksheet

[Plan](../../SPRINT-0052.md) · [Operator checklist](FIRST-ORDER.md) · [Planning notes](../../drafts/SPRINT-0052-MERGE-NOTES.md)

**Planning baseline only** · December 29, 2026 · 7dff7da

- **PASS, existing tests only.** Mock storage and blocked outbound networking. Suites were tests/large-order.test.tsx, tests/wedding-dispatch.test.ts, tests/wedding-fulfillment-review.test.tsx and tests/handwrytten-pacing.test.ts.
- **Reproduced offline.** A synthetic studio mailing event got HTTP 200 with a parent warning and left the delivery unchanged. With 15 already-mailed completed parents first, three ordinary passes made zero lookups for the next accepted batch. Targeting that batch made one. In a separate failure fixture the same 15 failing lookups consumed all 45 attempts over three passes.
- **Read-only operational snapshot.** Both five-minute jobs reported successful runs and no studio submission was flagged uncertain or overdue at the check. This does not establish supplier capacity, inbox receipt or complete mailing coverage.

## Required evidence for execution

The table defines the required cases. See execution results below for scope and outstanding checks. Use fake time, synthetic identities, isolated storage and fake supplier, Stripe and email sinks. Deny real outbound requests. For concurrency, test with the Firestore emulator in addition to mocks. Record test name, revision, counters, outcome and unresolved gaps per row. Never use a fulfillment script as an audit check.

| Case | Exercise | Passing observation |
| --- | --- | --- |
| A1 | Commit failing regression cases for each reproduction. Include single personal and multi-send controls. | Baseline fails for the intended reason. Existing controls stay green. CI runs new tests. |
| A2 | Hang headers, hang body, malformed response, 429, 5xx and exhausted budget. | Each read stops within its remaining allowance up to 5 s. Overall polling stops within 20 s using fake time. Failures back off and expose age. No write to supplier. |
| A3 | 21+ completed parents, mixed partial and recovered orders, 15 repeated failures, ties, overlapping scans and restart during backfill. | Healthy sixteenth item progresses by the next eligible pass. Mailed history falls out of scans. No lost work, false clean coverage or duplicate transition after restart. Missing index raises a visible fault. |
| A4 | Invalid authentication, ambiguous IDs, early, repeated, reordered and missing events, stale lookup after refund or change of attempt. | Only a unique verified lookup advances the matching delivery and household once. Parent, receipt and Health preserve conflicts. Polling catches missed events. Zero charges, submits, receipts or refunds from sync. |
| B1 | Kill personal workers after queue claim and after supplier acceptance. Replay a stale result against a newer claim. Include paid, comp and promotion paths. | Without payment re-entry, stale attempts surface once for review. No automatic replay. Late IDs remain attributable and conflicts stay visible. |
| B2 | Inject 401, 402, 403, 429, 5xx, timeout, missing ID and malformed payload across ordinary and prepared submissions. | Uncertain attempts stay blocked. Systemic failures stop affected writes while reads continue. Pending siblings remain intact. Logs contain no personal data or raw payloads. |
| B3 | Place 16 ineligible parents before ready work. Interleave two 250-card batches, personal, multi-send and expiring synthetic approval with overlapping workers. | Every eligible queue progresses under finite load. Every supplier start respects the shared clock. No duplicate attempt. Unproven artwork operations stay deferred. |
| B4 | Simulate five-minute, one-minute and due-time wakeups with latency, crash reservation and missed ticks. | Compare start gaps, wait times, reads, calls and completion by queue. With aligned one-minute ticks, a 2 s response plus 180 s cooldown permits the next start at 240 s. No live change. |
| C1 | 10, 11 and 250 cards, weekend, replayed payment, failed alert, late manifest, competing traffic, refund and dispute. | Zero early orders. Original deadline survives replay. Eligible work releases after hold without a plan. Financial exceptions remain blocked. Admin shows progress and alert failure. One normal capture and receipt. |
| C2 | Sibling refund, unallocated adjustment, pending or full refund, dispute, late acceptance. Compare valid price versions, eligible discounts and unknown international costs. | No unsafe reissue. Admin explains the block. Show contribution assumptions and flag losses without changing quotes, discounts or eligibility. |
| C3 | Roll forward and back during a partial backfill and active claim. Rehearse incident handoff and synthetic desktop/mobile Admin review on isolated staging when approved. | Deadlines, pending work, evidence, claims and cooldown survive. No live delivery, email or payment. Record any hosted gaps separately. |

**Release review.** Require engineering signoff on counters and migration, operator review of the checklist and explicit authorization for production. Keep live pricing inbox proof, sustained processor acceptance and any supplier pilot separate from offline acceptance. No live order or marketing clearance follows from this worksheet.

## Execution results · December 29

Staging candidate based on production 7dff7da with the e615f2a staging lock check preserved. No basket code, subscription, supplier trial, price change, scheduler change, live reissue or production migration.

- **A1–A4 passed offline.** See wedding-status-regression, wedding-status-polling and wedding-status-webhook. Status reads have a 5 s ceiling within a 20 s polling budget. Historical discovery yields after 8 s at most before further reads start. Firestore operations already in flight can still add latency. A targeted check has separate health reporting. Added unique supplier IDs and household ownership to two old fixtures. The 404 test now requires a sanitized HTTP error.
- **B1–B2 passed offline.** See wedding-order-readiness, handwrytten-batch-transport, handwrytten-pacing and wedding-reissue-failures. Paid, promotional, comp and consumed personal jobs remain protected across a stale claim. A systemic response pauses the shared transport, and 429 preserves a longer supplier wait. Queue work and accepted siblings are never blindly replayed.
- **B3–B4 passed in simulation.** A 40-parent fixture reaches eligible items 17 and 40 on successive passes. Separate clock simulation uses two competing calls on every wake-up, two alternating sets of 250, one personal and one multi-send submission, a 2 s fake response and one missed wake. This exercises the actual transactional clock with a prescribed workload. Full scheduler throughput, continuous priority traffic, live billing and all upstream rate limits remain unverified. Artwork preparation stays behind the clock pending evidence of safe retries.
- **C1–C2 passed offline.** See large-order, wedding-order-readiness, wedding-dispatch, wedding-reissue and wedding-reissue-failures. Checked deadline preservation, delayed manifest, alert outage, refund and dispute exceptions, pricing warnings, replay and conflict fences. The current batch-wide restriction stays in place. Reconsider only with exact allocation for every adjustment, no pending or external unallocated amounts, no disputes, verified remaining capture and fresh checks at approval, claim and acceptance.
- **C3 local checks passed.** TypeScript, network-denied CI and focused reruns. Firestore emulator with synthetic data verified personal recovery, single-card reissue failure paths, 16 tied concurrent status lookups with exactly 16 transitions, an expired poll lease and a refund during a lookup. Interrupted backfill and lease takeover were rehearsed in tests. Live rollback was not attempted. Review the runbook before any production decision.

| Wake-up | Wake-ups | Competing claim checks | Personal and multi finish (s) | Studio A and B finish (s) |
| --- | ---: | ---: | --- | --- |
| Five minutes | 502 | 1,004 | 302 / 1,802 | 150,302 / 150,602 |
| One minute | 2,004 | 4,008 | 242 / 1,442 | 120,002 / 120,242 |
| Next eligible instant | 502 | 1,004 | 184 / 1,094 | 91,062 / 91,244 |

Seconds from eligibility. The last studio completion also gives the maximum wait including response. Add 86,400 seconds to each studio time from payment for the pricing hold. Each claim checks the clock once, with additional control, cooldown and transaction retry reads. These counts exclude the rest of the scheduler and are not billing estimates.

| Domestic cards | Regular | Saved $6.50 ceiling | Hypothetical 20% off regular |
| ---: | ---: | ---: | ---: |
| 1 | $3.56 | $1.13 | $1.81 |
| 10 | $28.58 | $14.01 | $13.04 |
| 11 | $30.50 | $15.45 | $13.60 |
| 25 | $57.33 | $35.49 | $21.41 |
| 100 | $201.11 | $142.85 | $63.23 |
| 250 | $488.66 | $357.57 | $146.87 |

Estimated contribution uses $4.88 per domestic card and 2.9% plus $0.30 per checkout, before ads, support, overhead, tax remittance and refunds. Separate scenarios. A saved rate requires an eligible existing plan. No offers created. International costs require verification.

**Hosted review pending at commit.** Confirm exact staging revision, review-only flags, manual release and disabled reissue. Inspect authenticated desktop and narrow Admin with no live provider actions. Live pricing inbox verification and physical volume tests remain separate decisions.
