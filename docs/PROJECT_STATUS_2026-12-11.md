# Project status · December 11, 2026

## Product and operating state

The ordinary guest journey supports one folded card at $9 including domestic mailing. The eligible international mailing upgrade adds $5. The private two-hour second-card offer changes eligible checkout totals. Group, wedding and kids’ birthday studios have their own quantity pricing. The December 9 production flag read showed the personal builder’s add-recipients switch disabled. All three studios have independent production purchase paths. The November 30 founder decisions cover their formats, pricing and house-stationery explanation. [Product specifications](CANONICAL_PRODUCT_SPECS.md) · [Studio release](sprints/evidence/SPRINT-0039/REVIEW.md) · [Second-card recovery](sprints/evidence/SPRINT-0040/REVIEW.md)

The founder chooses individual follow-ups manually. The production release configuration keeps manual follow-up delivery, automated post-purchase delivery and account reminder delivery disabled. Dot supports founder-authorized on-demand reads. Scheduling remains paused. [Project brief](CANONICAL_PROJECT_BRIEF.md) · [Production configuration](../apphosting.yaml) · [Dot acceptance](sprints/evidence/SPRINT-0042/PRODUCTION.md)

Public agent links now lead to forms. The hosting layer can still log a legacy incoming URL before the redirect clears its private fields. Engineering owns the logging follow-up. [Release evidence](evidence/card-link-privacy-2026-12-11.md)

## Business evidence

The November 8–December 7 Chicago window had seven captured paid orders, seven single cards, $63 gross, zero refunds or disputes and $63 net sales. The source lacks eligible sessions, buyer counts, supplier costs, fees and contribution for that window. Maintain the founder’s separate November 9 baseline of six purchases outside friends and family. The observed $3.56 contribution applies to an undiscounted domestic single before advertising and operating expenses. [Window and coverage](sprints/evidence/SPRINT-0042/PRODUCTION.md) · [Founder’s economic baseline](evidence/business-facts-2026-11-09.md)

## Operator decisions

**Closed December 11 by the founder.** The founder reviewed the rejected card and payment-verification case and considers the available follow-up complete. The aggregate report can still show the source statuses. Reopen only if new case evidence or a customer inquiry arrives. This decision records the operator’s disposition. It establishes no new payment, refund or mailing outcome.

**Service health remains unknown.** The report reads an optional synthetic probe with no established production writer. When checking a release, inspect the serving revision and exercise the relevant public route. Publish a continuous-health claim only after a probe owner, cadence and fresh evidence exist. [Probe contract](sprints/SPRINT-0042.md)

## Questions with a closing decision

| Question | Owner and checkpoint | Closure evidence or decision |
| --- | --- | --- |
| Can a sender reopen saved art, and can another account see it? | Engineer, next hosted account/mobile check | Synthetic owner and second account exercise reopen, reuse and denial. Resolve the known timeout and retain redacted results. |
| Where does Apple Pay complete? | Device tester and founder, next mobile check | Record device, browser, wallet availability, fallback and payment result separately. Staging test captures support only their tested environment. |
| What physical fit and paper claims can we make now? | Product owner, before changing copy | Use the adopted 120 lb vellum working spec and format-specific proofs. Reopen stronger SKU or fit claims when the supplier confirms the SKU or representative physical samples demonstrate the claimed fit. |
| Can an operator process a privacy request and recover a partial failure? Which private-storage cleanup jobs run? | Founder and engineer, next operations review | Confirm responder and backup coverage, secure return channel, synthetic two-owner storage and request rehearsal, and latest job receipts in each environment. Reconcile prior evidence before scheduling work. [Runbook](OPS.md) |
| When should a paused sender or reporting job run? | Founder, when requesting activation | For manual mail verify footer, reply path and opt-out. For automated mail include consent and controlled delivery. Dot scheduling requires staging retry deduplication and partial-week failure evidence. |
| Which metrics justify new collection? | Founder and reporting owner, next business review | Name the decision and denominator. Preserve historical cutovers and missing costs. Keep the dated purchase figures above as the baseline. |
| Does the older personal multi-send greeting check still need hosted acceptance? | Engineer, before enabling the personal add-recipients switch | Verify per-recipient envelope names and inside greetings after an edit. Existing studio acceptance covers the separate studio journeys. [Historical checklist](NEXT_PRODUCTION_RELEASE.md) |

[Release history and closeout process](RELEASES.md) · [Cleanup work and estimates](proposals/2026-12-09-cleanup-and-release-records/PLAN.md)
