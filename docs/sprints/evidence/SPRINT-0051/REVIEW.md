# Sprint 0051 · Acceptance worksheet

**Part A staged review candidate. Part B remains gated.** Start with an isolated datastore and deny network egress. Inject fake time, transport, receipt, alert and payment services. Use fabricated identifiers, no production snapshots or live destinations. Fail the run on any real provider request. Count calls at the transport boundary, not just the final document state.

## [Part A] December 28 regression · synthetic fixture v1

Use two distinct starting points. For a new batch, simulate one successful capture of 2,700 cents for three domestic cards with one cover and three distinct notes. Use live-mode founder flags **only inside the isolated fixture**. Reply A with one supplier ID, B with an ambiguous response and C with an interrupted response. The two error shapes are deliberate test inputs, not claims about the actual supplier's responses.

Include a matching `financial_facts/fact_cap_<pi>` with the same operation ID, provider and object ID, USD, capture type, `amountCents: 2700`, `livemode: true` and `commercialKind: "founder_test"`. The read-only operations report uses the paid parent projection. Dispatch independently verifies the fact.

For an existing batch, seed A accepted and B/C quarantined with one attempt each, no codes or order IDs for B/C, and parent checking. Evaluate all read and alert paths first. Record these assertions separately.

| Check | New batch | Existing batch |
| --- | --- | --- |
| Initial simulated order submissions per A/B/C | 1 / 1 / 1 | 0 / 0 / 0 |
| Extra submissions on repeated monitoring, sync, restart and rejected-card retry | 0 / 0 / 0 | 0 / 0 / 0 |
| Open uncertain obligations | 1 parent, 2 cards | 1 parent, 2 cards |
| Independent orders, revenue and conversions contributed | 0 / $0 / 0 | 0 / $0 / 0 |
| Operator view | Same affected batch, two distinct attempts to investigate | Same batch, historical details unavailable |
| Payment and mailing | One captured payment. No automatic refund. No claim of mailing. | No new processor call, no buyer email replay. |

## [Part A] Decision tests

| Scenario | Check | Offline evidence |
| --- | --- | --- |
| New mixed batch | Synthetic founder checkout, three domestic cards. One acceptance, two unknown outcomes, one submission each across repeated scans and dispatch attempts. | wedding-dispatch |
| Historical incident | Scheduler-authenticated review-only POST twice. One incident, two cards, unchanged batch. No Stripe, receipt or supplier calls. | wedding-fulfillment-review |
| Privacy | Inject address, token and private-message markers. Check stored diagnostics, rendered review, incident payload and mock alert. No response body or exception text. | handwrytten-batch-transport, wedding-fulfillment-review |
| Failed notification | Fail once, retry after delay with the same incident ID. Resolve underlying rows and reopen a fresh episode. | wedding-fulfillment-review |
| Expired worker | Global pause on, parent paused or pricing held. Quarantine only expired claims. Keep other holds. | wedding-fulfillment-review |
| Zero rejected | No writes to a paused or pricing-held batch. No release through a positive rejected retry while held. | wedding-dispatch |
| Preparation | Separate logo and card failures. Show blocked preparation even without a supplier order. | handwrytten-batch-transport, wedding-dispatch, wedding-fulfillment-review |
| Refund first | Reservation, pending and failed each block worker claim. Only confirmed success counts as refunded. | wedding-dispatch |
| Worker first | Refuse reservation for dispatching or quarantined entries. A refund does not recall accepted mail. | wedding-fulfillment-review, wedding-dispatch |
| Late result | Preserve late IDs and flag conflicting money state without sending a second time. | wedding-dispatch |
| Scope and access | Legacy webhook ignores studio and ambiguous IDs. Wrong role, cross-origin and missing refund confirmation fail. | wedding-fulfillment-review |
| Scale | 250 affected cards, one episode. Find a batch older than 40. Targeted status sync reaches an ID outside the first 15. | wedding-fulfillment-review |
| Operations | Live, positive captured cents and valid settlement. Include status-only child and refund job lacking a founder field. Exclude test, preview and staging. Check sales separately. | business-health-operations, business-health-sales |
| Tracker | Checking or incomplete evidence → “Checking mailing status”. Complete manifest accepted → “Accepted by our mailing partner”. Every row mailed → “All cards marked mailed”. | wedding-fulfillment-review |

**A sign-off pending** — Review the read-only example from Wedding Batches on staging. Confirm environment, actual scan coverage and alert suppression. Repeat with provider egress blocked and synthetic records in an emulator before production. Test concurrent claims, fresh alert failure and rollback separately. Never infer supplier delivery from a local mock.

## [Part B] Recovery decisions · unavailable in this build

| Scenario | Required observation |
| --- | --- |
| Proven existing order | Verify mode, account, card and exact attempt. Bind a unique ID once without submitting. Check singles and both delivery namespaces. |
| Evidence missing, dashboard omission, billing ambiguity or ownership conflict | No attachment, refund or release. Escalate. |
| Confirmed absence | Recording evidence alone cannot mail. A new single-use authorization allows at most one attempt on the unchanged card. |
| Stale client, wrong role, cross-origin, wrong mode, changed proof or altered replay | Reject without mutation. Exact idempotent replay returns the prior result. |
| Two operators race | A single grant wins and cannot be consumed twice. |
| Refund after authorization | Refuse worker claim. |
| Claim before refund | Refuse refund reservation. |
| Crash, expiry or late acceptance | Preserve evidence. No second attempt. |
| Timed out authorization or flag rollback and re-enable | Invalidate unused grants. Never resurrect a grant. |
| Old attachment | Automatically reach newly attached records outside the regular first 15, without submitting. |

**B sign-off pending** — Require independently verified supplier matching and absence rules, audit and concurrency evidence, separate activation decisions and a per-envelope founder decision. No mutation endpoints or reissue worker are enabled here.
