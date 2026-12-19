# Sprint 0047 — Studio recovery and trustworthy campaign reporting

**December 19, 2026 · Revision 2 · Approved for implementation and staging only**

**Execution** — See the [acceptance record](evidence/SPRINT-0047/REVIEW.md). Zeke authorized production after build 006. Physical iPhone checks remain unconfirmed. Campaign routing and paid traffic are unchanged.

**Revision 2** — Gemini’s first review concluded “revise first.” This revision incorporates the twelve requested amendments and records where the implementation should differ.

| Baseline | Evidence |
| --- | --- |
| Application | `96518dd` on staging build `build-2026-12-19-001`, reviewed by Gemini and tested by Muse |
| Planning base | `169f0d475f0025a3c571c38a1dc30ca3260b4502` on build `build-2026-12-19-002`. Only the staging stats secret version changed. Compare the full candidate with `9e390c5` on main. |
| Scope | Christmas thank-yous, Group, Kids’ Birthday and Wedding. Include personal cards in shared reporting, fee and transfer checks. |
| Owners | Astra implements and records evidence. Gemini reviews design and diff. Muse retests the customer journey and stats. Zeke checks physical devices and decides on release. |

## Pyramid index

**L0** — A sender arriving from a Reel can explore, save, resume and pay without losing work. Muse can explain which campaign earned a paid batch and how much contribution is known.

**L1** — Protect saves and transfers first. Keep visitors oriented on mobile. Measure eligible actions once. Separate test activity, estimated costs and verified sales.

**L2** — [Evidence](#what-the-retests-established) · [Build order](#implementation-plan) · [Numbers to reproduce](#acceptance-fixtures) · [Release checks](#definition-of-done) · [Review decisions](#review-decisions)

## What the retests established

| Observation | Interpretation and consequence |
| --- | --- |
| Muse’s December 19 Chicago row for `qa_winter_thanks / g04_reel` showed 2 sessions, 4 starts, 0 checkouts and 0 sales. | A session can contain several projects. In the review window Astra found one distinct tagged Christmas test checkout for two cards at $18. It had a start timestamp and checkout identifier. Test reservations are filtered. The first pass also produced two Group reservations without this tag. The evidence does not establish two lost Christmas starts. |
| The browser blocked a switch after two recent starts. | The exact message comes from the 12 saved backup slots for that studio cookie. Group and Christmas share those slots. Ordinary studio starts share a five-project, 24-hour device allowance. Signed-in transfers currently use an account-derived key. |
| Checkout Back kept the locked review in all four desktop flows. The sample’s Back button exited the studio. | Mobile WebKit and Chrome emulation confirmed opening the tour adds no history entry. The anonymous chooser issued three 401s. The authorized payer’s missing hint remains a reproduction case. Profile-only recovery routes can drop the Christmas occasion. The exact path in Muse’s first session is unknown. |
| Gemini and Astra reproduced a failed note save on a duplicate receipt, lost credit with missing browser evidence and incorrect paid attribution after database field selection. | Astra also reproduced a collaborator’s campaign taking the owner’s start. Missing browser evidence can mean consent withdrawal. Automatically restoring an old tag risks misattribution. |
| The unpaid QA row had an empty order distribution. | Cost fields currently exist inside paid order groups. No sale was expected. The founder confirmed $4.88 per domestic card beyond five on December 19. Invoice allocations and actual processing fees remain separate evidence. |

## Review decisions

| Review | Disposition and evidence |
| --- | --- |
| 1 · Transfer safety | Accept checkout-bound reservations and recovery after cancellation. Correct one diagnosis. `multiSendCheckoutOwnerKey` accepts `checkoutId` but hashes the signed-in user alone. A local check produced one key for six checkout IDs and a different key for another user. The proposed per-checkout signed-in bypass was not reproduced. Test actual admission separately. |
| 2, 9, 12 · Attribution and accounting | Accept. Local simulations reproduced stale Reel A credit after both a new Reel and a Google click. The current test database ignores nested projections. Separate original start and capture attribution, apply redaction and align disputes. Document cross-device uncertainty for Muse. |
| 3, 4 · Reliability | Accept separate policies. A project-start receipt may be lost after an otherwise successful save. No loss percentage has been measured. Fee evidence needs recoverable retries independent of the checkout runtime. |
| 5–8, 11 · Recovery | Accept the recovery, route, authorization and history requirements. Use the project route to see scoped backup cookies. Verify Next.js behavior in browser tests before changing history internals. Keep explicit confirmation after cancel. |
| 10 · Capacity | Separate server sample and ordinary budgets. Drop the proposed 20-draft ceiling. Protect pending transfers from cleanup and retain existing ordinary rate controls. |

## Implementation plan

**Proposed scope after Gemini’s review** — Resolve all nine critical and high findings before promotion. Amendments 10–12 simplify capacity controls, preserve selection confirmation and clarify measurement limits. The fixture IDs below define required outcomes. No new analytics worker, automatic reconfirmation or 20-draft device cap.

| Order | Work | Engineering days | Exit condition |
| --- | --- | --- | --- |
| 0 | Reproduce the failures and verify infrastructure | ½ | Failing tests or a recorded reproduction, documented scheduler and quota choices |
| A | Transfers, saves and capacity | 1–1½ | A rejected transfer cannot mutate its source. Analytics cannot reject a save. |
| B | Recovery, routes and Back | 1–1½ | Authorized recovery and a predictable return path in all four studios |
| C | Attribution, reporting and dispute parity | 1–1½ | Strict database projections and shuffled inputs pass the same fixtures |
| D | Processing fees and contribution | 1–1½ | Optional fee retries converge independently of checkout and fulfillment |
| E | Integrated regression and staging evidence | ½ | One revision, redacted results and explicit outstanding checks |

**Estimate — 5–7 engineering days for one developer**, excluding reviewer and physical-device availability. Gemini’s 4½–6 days assumes the simplified design. The additional allowance covers the dedicated fee retry path and transfer recovery across interruptions. At Step 0 verify scheduler access, index configuration, retention, operational ownership and the two reporting contracts. Re-estimate before building if a new service, historical migration or broader schema change is needed. No deadlines depend on a guessed launch date.

### A. Protect the source checkout and the customer’s work

**Review items 1, 4 and 10 · H3, H4, L1 · Muse F21**

**A1 · Identity and admission.** Keep the limit of five qualifying starts in 24 hours. Use the originating device for standard drafts and guest transfers. Preserve the stable account key for signed-in transfers. These are separate quota pools today. Switching between a signed-in transfer and an ordinary draft can use different allowances. Document and test that boundary. Bind the chosen hash to the transfer once. Reservation and destination `pendingStartKey` use the same key even after a retry. Authorization, quota identity, source checkout and worker lease are separate concepts.

| Transfer point | Required invariant |
| --- | --- |
| Admit | In `sourceClaim()` verify ownership, prior proof, content and replay. Atomically reserve by source `checkoutId` in `weddingStartLimits/active_<key>` with the group claim. Count completed starts plus distinct outstanding reservations, including in ordinary saves. At capacity reject a new claim with 429 before any write, payment cancellation, offer release, project creation or artwork copy. |
| Before external work | Secure destination intake capacity and a reusable destination identity first. Persist a fenced “external action pending” state before the first irreversible call. Check lease ownership at each transition. Replay only the same authorized operation with its original idempotency identity. |
| Timeout or lost reply | An expired lease permits a new worker, never a second reservation. Reconcile actual payment and offer state after a timeout, including a crash after cancellation but before local acknowledgement. A cancellation flag written only after a successful reply cannot cover this gap. Persist confirmed progress. Paid or ambiguous sources cannot be copied as unpaid. Expose retry or operator recovery. A stale worker cannot complete or release a newer claim. |
| Recover or finish | A confirmed cancellation or release keeps the same checkout’s right to finish even across a quota reset. Keep outstanding claims durable across window rollover. Exclude them from the expired-limit sweep in `retention.ts`. Resolve stale pre-action holds in a bounded pass and surface stuck external actions to an operator. Release only proven pre-action failures and restore the prior group state. Resume the same destination and artwork, then atomically consume once, clear the pending key and mark transferred. Replays return that project. |

**A2 · Save first.** In the customer transaction, authorize the actor, check revisions, persist the first real recipient, import, completed transfer or custom note, and update quota and `pendingStartKey` once. Samples qualify only on conversion with retained work. Ignore unchanged examples, previews, blank drafts, replays and legacy drafts without a marker.

Return a minimal sanitized receipt from the winning transaction only. After commit, perform a bounded create-if-absent on `social_project_starts/{projectId}`. An identical receipt succeeds. Conflicts and failures emit a safe reason counter, never overwrite evidence or turn a successful save into an error. Do not call external services from a retryable database transaction. No project-level pending analytics marker. A crash between commit and receipt can undercount starts. Document this loss window without estimating a rate. Monitor failures, label known coverage gaps and never reconstruct attribution from stale data.

Use an explicit public project field list. Scrub `attribution`, `socialAttribution`, `pendingSocialCheckout` and obsolete quota metadata during eligible draft purge. Test revoked consent and deletion around the post-commit write. Retain required financial facts. No receipt may expose a person, project, click or payment identifier in public reports or logs.

**A3 · Separate sample capacity.** Client tours consume no server capacity. Isolate persisted samples in `deployment_sample_<hour>_s<shard>` with a stricter, independent network budget. Preserve the ordinary intake budget and network safeguards. Verify aggregate write cost before fixing sample thresholds. Reuse only proven untouched, same-owner, same-studio, same-occasion empty drafts. Never discard artwork, imports, edits or checkout locks. Test missing cookies and saturation with local counters. Use bounded cleanup. Do not attach blanket TTL deletion to numeric expiry fields or live transfer reservations.

### B. Keep customers oriented and authorized

**Review items 5–8 and 11 · M2, M3, L1 · Muse F15, F21 and issues 1–8**

1. **Saved projects.** Before enforcing 12 backup slots, validate bounded cookies server-side. Expire definitively stale, revoked or deleted backups at their original path. Reuse safely empty work. Preserve access on transient errors or uncertain ownership. At capacity show the authorized list, current-project recovery and “Get my private return link” on both landing and workspace. Explain how to save the link before switching. Replace `window.confirm` with accessible inline confirmation for leaving unsaved edits. Reset the warning after success. Distinguish a full list, five starts, temporary throttling and shared capacity.
2. **Christmas continuity.** Use `entryProfile(profile, occasion).path` for device and invite links, account list and resume, cross-studio recovery, current-project and saved-project actions, checkout links and the payment return URL. Fix the profile-only branches at `project.ts` lines 402, 556, 569 and `WeddingWorkspace.tsx` line 295 in the baseline. Redeem private tokens safely before canonical navigation. Never leak them into history, marketing URLs or logs. Restore the actual saved occasion in both directions. Keep genuine Group projects labeled Group.
3. **Chooser and entry hints.** Consolidate into one private, uncached `GET /api/wedding/project?checkoutStatus=all` so existing path-scoped backup cookies are available. Start with active sessions. Bound backup checks, use an explicit saved-project selection for backup-only recovery and never switch on GET. Anonymous visits return 200 with an empty list and zero database reads. Recheck only on a persisted page restore or meaningful session change.
4. **Permission.** Share one server-side eligibility check with `weddingState().canResumeCheckout` and reauthorize the actual resume. Require pay permission, matching actor, project and batch, valid session, unexpired project and batch, no revocation or reconciliation hold and a supported pending status (`preparing`, `ready`, `issuing` or `awaiting_payment`). Return only safe labels and fixed routes. An editor without payment authority gets no payment hint.
5. **History.** Give the sample a history entry and visible “Back to studio” action. Reset step state on new or restored projects. Preserve Next.js routing through its supported history behavior and test the installed implementation. Protect unrelated state when clearing invite and payment parameters. Failed saves on Back must retain edits and realign the visible step. Payment Back returns to locked review. Forward resumes the same checkout. After cancellation or settlement consume the transient payment entry so a single Back moves to the prior step. Never re-enable settled payment.
6. **Campaign experience.** A returning tagged visitor sees the seasonal offer, example, sample and clear resume or fresh-start choices. Prioritize an authorized open checkout. Preserve ordinary direct resume and private handoffs. Place the existing estimate beside $45 for five cards. Allow 1–2 business days for preparation plus typically 2–7 business days for domestic transit. No guaranteed holiday arrival. Keep Sprint 0046’s explicit selection confirmation after cancel. Improve the instruction and use “cards” and “saved projects” consistently. Defer automatic confirmation reuse and other wording polish.

### C. Preserve attribution and align both reports

**Review items 2, 9 and 12 · H1, H2, M4 · Muse measurement**

- **Projection and privacy.** Read the minimum required fields for Google and Meta click evidence, email classification, V2 schema, touch and missing reasons, opt-out, GPC and `isRedacted`. Apply the same nested projection to queries and out-of-window parent fetches. Exercise a strict mock of both `.select()` and `getAll(..., {fieldMask})`. Suppress campaign credit in both blocks on redaction or consent restrictions. No raw identifiers in responses.
- **Owner evidence.** Pass the verified actor, transfer restrictions and test flags into start handling. An editor can consume the project’s first qualifying start but cannot supply its campaign. Only use still-eligible, permitted owner evidence. Unknown stays unknown when consent or owner eligibility cannot be established. Distinguish blocked storage, denial and GPC. On permitted visits try tab storage after local storage failure, then page memory. Purge or suppress all layers after withdrawal, avoid unnecessary reloads and preserve the original 30-day expiry.
- **One start, latest purchase evidence.** Group by server-issued `checkoutLineageId` before aggregation. Deduplicate independent of read order. Anchor the start to the original reservation time, studio and eligible touch. Break equal timestamps deterministically with a stable internal key. Any test parent makes the lineage test-only for start counts. Flag mixed evidence for investigation. Never move the original start to a later day or count it twice. Retain separate server times for the original start and each new reservation. For legacy records with ambiguous evidence, flag the conflict and withhold unsupported credit. A fresh purchase gets a new lineage. Classify actual captures separately using verified evidence.
- **Re-reservation.** Keep the original checkout identity and timestamp separate from the new reservation’s attribution evaluation time. Validate the latest touch at that reservation, including one observed after the first checkout timestamp. A later eligible Reel changes purchase credit. A newer external campaign supersedes organic credit. `other` alone does not prove paid traffic. A direct visit cannot restart expiry. Respect opt-out, private-entry and missing evidence before any fallback. Keep verified paid purchases in `paid_attributed_orders` only.
- **Report contract.** Preserve source, medium, campaign, content, landing page, actual studio, Chicago day, authorization and exclusion buckets. Keep test, founder, friends/family, free, admin and unresolved activity separate from paid customer orders. Add `excluded_test_checkout_starts` to eligible campaign and studio counts. A test reservation is distinct from `excluded_test_orders` after capture. Mask unsupported zeros on every new count, `unknown_card_count` and the paid block. Use the appropriate verified coverage boundary. Sort paid studios and surface unresolved adjustments. Count an isolated malformed capture once as unresolved without credit or a full-report outage. If its campaign cannot be trusted, report it under unknown. Deduplicate the same malformed document across scans. Keep deadline and source-cap failures explicit.
- **Disputes.** Reuse the business-health validation of reviewed outcomes, payment association, evidence dates and resolved losses in both reports. Use the same cutoff. Open disputes show exposure, lost disputes deduct the verified loss, won disputes restore the sale. Reject conflicting evidence or adjustments exceeding gross as unresolved. A retained sale has positive net after refunds and dispute losses. Keep zero-net captures in financial history and social order distributions, exclude them from retained paid, quantity thresholds and contribution categories. Distinguish full refunds from `fully_disputed` when a positive dispute loss reduces net to zero, including mixed refund and loss. Preserve existing captured-card semantics.
- **Read budget.** Start with four concurrent independent chunks and one shared deadline and budget per source. Keep dependencies ordered and preserve caps. Re-fetch original capture dates after late corrections. Test the 31-day boundary and the business-health consumer schema.
- **Muse handoff.** Document that private “Continue on laptop” recovery or blocked storage can leave later activity unattributed. Unknown origin cannot establish abandonment. Preserve valid same-session navigation without matching people across devices.

### D. Recover fees without affecting payment

**Review items 3 and 9 · M1, M4 · Founder cost clarification**

1. **Every capture path.** Use one isolated fee-enrichment helper after recorded personal and studio captures, including webhook, direct confirmation and reconciliation. Accept signed `charge.updated` events arriving first. Missing capture, missing balance data or timeout produces bounded retry work. A fee failure does not retry the payment, block settlement or generate a settlement-error incident. Preserve normal signature, mode and genuine settlement error handling.
2. **Independent retries.** Propose a private `stripe_fee_retries/{paymentIntentId}` record with environment isolation, minimal linkage, lease, `nextRetryAt`, at most six attempts and bounded expiry. Deduplicate concurrent work. Verify a scheduled, authenticated fee-only drain with checkout paused. The wedding reconciliation route currently depends on payment runtime and includes dispatch. Do not invoke it for fee recovery. Verify the single-field query and cleanup on staging before enabling. Monitor oldest work, exhaustion and enqueue failures. Provide bounded read-only fee lookup and idempotent repair from recent capture facts if enqueue fails. Never expose retry data to clients.
3. **Evidence.** Validate charge, payment intent, capture, currency, amount, mode, balance source and fee arithmetic. Exercise supported identifiers with representative provider fixtures. Keep `py_` conditional until verified. No unchecked prefix widening. Preserve any verified fee and flag conflicting evidence. Missing fees stay null.
4. **Economics.** Propagate supplier status as `verified`, `missing` or `conflict`. Invalid evidence or `duplicate_cost` blocks estimates. Preserve verified `payment_fee_cents`, `fulfillment_cost_cents` and `contribution_cents`. Subtract fees and allocation once from adjusted net. Only an ordinary, unadjusted domestic order with known positive card count, explicit `international_count === 0` and a missing allocation qualifies for `estimated_fulfillment_cost_cents` at 488 cents per card. Require a verified fee for `estimated_contribution_cents`. Never estimate a disputed, refunded, unknown-destination or conflicting order. A verified allocation displaces the estimate. No assumed plan discount or fixed card fee.
5. **Reading results.** For each studio, reconcile `verified_contribution_orders` + `estimated_only_contribution_orders` + `unknown_contribution_orders` to retained paid orders. Mask pre-coverage zeros. Empty distributions are expected without a sale. Distribution amounts are cents per order, multiplied by `orders` for totals. Legacy `_usd` totals stay in dollars. Purchases do not establish unique acquired customers.

## Acceptance fixtures

Use deterministic offline fixtures for sales and payment events. Hosted checks use fictional drafts and stop at the test payment form. Run each case independently unless stated.

**Muse’s acceptance query** — Request `/api/stats/social?since=YYYY-MM-DD&until=YYYY-MM-DD` for the Chicago test dates. Filter campaign rows by source, `organic_social`, campaign, content and landing page. For `christmas_thank_you` reconcile project starts, live and excluded test checkouts, paid orders, batch thresholds and order distributions. Compare studio counts to their parent row without adding the two levels. Report partial coverage and unknown costs. Repeat on the original capture date after a simulated refund.

### Required regression cases

These are acceptance criteria for execution. Run payment, timeout, contention, invalid data and capacity scenarios offline. Use the integrated candidate for guest, navigation and aggregate read checks.

| ID | Setup | Pass condition |
| --- | --- | --- |
| T01 | Four starts used. Race two drafts and a guest transfer in the same device pool for slot five. Repeat with six checkout IDs under one signed-in identity. | One winner. Sixth qualifying start rejected. A refused transfer changes no source state, offer, intent, artwork, project or session. Replaying a completed transfer costs zero. |
| T02 | Expire the worker lease during a 65-second simulated cancellation. Crash before recording the reply, then after offer release. Force a quota reset and retry with a stale worker. | Reconcile first. No second slot or cancel, no stranded paid or canceled source. One destination, one copy, one completion. Pre-action failure restores the prior state. Uncertain payment stays fenced and recoverable. |
| T03 | Race first note and recipient. Repeat with import, converted sample and transfer. Inject matching and conflicting receipts, failed writes and a post-commit crash. | Exactly one quota unit. A committed edit survives reload. No conflict overwrite. Report dropped evidence safely. No private project fields on any public path or eligible purged draft. |
| T04 | Saturate persisted sample capacity with and without device cookies. Exercise ordinary drafts and untouched same-occasion reuse. | Ordinary intake remains available. Preview makes no writes. Existing customized, differently scoped or locked work is preserved. |
| T05 | Twelve stale backups, then twelve valid backups with only two starts, then five starts with empty backups. Test from landing and workspace. | Stale slots clear. Valid full list shows inline recovery and link action. Five-start message is distinct. Switch without native dialogs or silent loss. Confirm 24-hour reset. |
| T06 | Invite, cross-studio redemption, account list and resume, saved swap, existing project button and payment return in both Group and Christmas. | URL, heading, price and stored occasion agree. No token leaked. Tagged returning visits retain the sample and clear choices. |
| T07 | Anonymous chooser, restored page, expired batch, non-payer, revoked pay rights, reconciliation hold and backup-only valid checkout. | One initial request, 200 and zero anonymous reads. Only a persisted restore refetches on pageshow. No unauthorized hint or resume. Authorized backup can be explicitly reopened. |
| T08 | Fresh tab tour Back, new project Back, failed save with 429 or 500, cancel and settle in Chrome and WebKit. | Correct landing and step, edits intact, no dead Back, no resurrected payment or router breakage. One explicit selection confirmation remains after cancel. |
| T09 | Strict nested field masks for both reads. Include V2 denial, redaction, editor’s different tag, revoked consent, blocked storage and private handoff. | Results match permitted unprojected fixtures. Denied or unavailable evidence never restores a stale campaign. Confirm guest, founder and transfer flags. |
| T10 | Cancel Reel A, re-reserve from Reel B or Google on a later Chicago day. Reverse input order, include mixed test flags, retry across midnight and after expiry. | One original start on A’s day, purchase credited to B or independently verified paid Google only. Mixed test lineage produces one excluded start. Same output for reversed inputs. |
| T11 | Pre-coverage range, bad capture present in two queries, one conflicting adjustment, valid neighboring sale, maximum 31-day window and over-budget case. | Unsupported zeros are null. Isolated bad capture gives one unresolved entry and HTTP 200. Paid unresolved evidence is visible. Valid totals survive. Budget failure returns explicit unavailability. |
| T12 | Personal and studio captures through all entry points. Deliver charge update first, duplicate, timeout, missing balance, enqueue failure, retry exhaustion and wrong-mode evidence. | Legitimate fee-only timeout acknowledged without settlement incident. Retry works when checkout is paused. One verified fee, no charge replay. Unsupported or conflicting evidence stays unknown. |
| T13 | Duplicate conflicting supplier allocations, unknown international count, mixed destinations, missing fee and later verified allocation. | No fallback estimate on conflicts or uncertain domestic scope. Contribution coverage counts reconcile. Both cost sources remain distinct. |
| T14 | On a $94 capture test full loss, $20 refund plus $74 loss, open dispute, won dispute with no refund, partial loss and adjustments exceeding gross. | Both reports agree at the same cutoff. Zero-net loses all paid thresholds. A full win restores $94 and one retained sale. Partial loss retains positive net. Excess is unresolved. |

### Commercial and conversion examples

| Case | Required result |
| --- | --- |
| Two tours, eight empty drafts, then one personal note and three edits | Zero qualified starts until the note persists, then exactly one. One tagged receipt when eligible. |
| Reopen one tagged $18 Christmas test reservation twice | One excluded test start, zero live starts, sales and revenue. No distribution. Mock the corresponding live reservation separately and expect one live start before payment. |
| Synthetic 5-card and 12-card domestic captures on the same campaign | Two retained purchases, $139 gross, 17 cards. Cumulative 2+, 5+, 10+ counts are 2, 2, 1. Each order appears once in its studio. |
| 5 cards, $45 paid, fixture fee $1.61, no invoice | Estimated supplier cost $24.40 and estimated contribution $18.99. Verified contribution is null. Insert an actual fixture allocation of $25 and expect verified $18.39. |
| 12 cards, $94 paid, fixture fee $3.03 | Estimated cost $58.56 and estimated contribution $32.41. Remove the fee and contribution becomes unknown. The fee examples are synthetic test inputs. |
| Partial then full refund of the 12-card order | Re-read the purchase day. A partial refund reduces net once. Full refund leaves one retained order and counts 1, 1, 0. Check disputed, free, family and test fixtures separately. |
| Bare Facebook ID, explicit Instagram organic tag, Google-only paid click, conflicting clicks, withdrawal, editor save, expired tag | Verify classified and projected results agree. No false paid Facebook order, no lost eligible Google paid order, no double credit, no collaborator credit or restored restricted tag. |
| Standard and redirect payment simulations in four studios | At confirmed capture only, Meta browser and server Purchase share an event ID. Google Ads uses the matching transaction ID. Verify USD 45 and USD 94. Exercise missing return storage and webhook-first settlement. Confirm test, staging and restricted paths suppress outbound ads. |

## Files summary and test coverage

Paths are relative to the repository. Baseline line references are for review. Register every new offline suite in CI, especially `tests/muse-capture-fee.test.ts`, which the current `scripts/test-ci.mjs` list misses.

| Cases | Implementation surfaces | Extend these suites |
| --- | --- | --- |
| T01–04 | `lib/multi-send/checkout.ts`, `lib/wedding/{transfer,project-start,project,rate-limit,retention}.ts`, transfer and project routes | `wedding-transfer`, `wedding-transfer-artwork`, `wedding-muse-start`, retention tests |
| T05–08 | `app/api/wedding/project/route.ts`, `lib/wedding/{project,profiles,server,checkout}.ts`, `components/wedding/{WeddingWorkspace,SampleTour,ReviewPanel,ResumeCheckout}.tsx` | `wedding-project-reopen`, `wedding-review-selection`, `wedding-marketing-readiness`, `wedding-checkout`, `muse-studio-browser.cjs` |
| T09–11, T13–14 | `lib/stats/social-*.ts`, `lib/attribution-classifier.ts`, `lib/stats/business-health-{source,report}.ts`, `docs/MUSE_STUDIO_MEASUREMENT.md` | `social-report`, `social-capture`, `social-family`, `attribution-classifier`, `wedding-attribution-*`, business-health sales and schema |
| T12 | `app/api/webhooks/stripe/route.ts`, `app/api/checkout/confirm-order/route.ts`, `lib/wedding/checkout.ts`, `lib/stripe-capture-fee.ts`, capture ledger, protected scheduler, access rules and index configuration | `muse-capture-fee.test.ts`, capture, reconciliation, webhook and retry fixtures |

## Definition of done

- [x] **Plan review** — Gemini requested revision. Zeke authorized Revision 2 through staging.
- [x] **Local candidate** — See the acceptance matrix for tested and remaining cases. Astra records the diff, failing cases and passing reruns for T01–T14 and the commercial examples. Run typecheck, `npm run test:ci`, the fee suite and WebKit/Chrome browser tests against isolated mocks. Confirm the candidate preserves frozen quotes, older checkouts, recipient selection, payment holds, refunds and access controls.
- [x] **Staging candidate** — After authorization, verify commit, serving revision at `/api/revision`, staging-only credentials, test payments, ad suppression and manual dispatch controls. Use the same revision for all reviews. No real payments, outbound email, ads, fulfillment scripts or releases of test orders.
- [ ] **Muse** — Run fresh and returning profiles across all four studios. Compare before/after deltas for a fresh QA campaign. Verify studio, start, excluded test checkout and recovery. Confirm 401 for absent credentials and 405 for unsupported methods. Use secure access for authorized checks. Share only aggregate, redacted evidence.
- [ ] **Zeke** — On a physical iPhone, use private Safari, then Instagram and Facebook in-app browsers. Open the tagged Christmas link, tour twice, Back, start, add two fictional recipients, reach $18, swipe back, resume, refresh and cancel. Check a returning visit and the chooser. Record device, browser, build, expected and actual results. Record wallet visibility separately from completed payment.
- [ ] **Gemini** — Review the full diff against main and rerun high-risk cases. No unresolved save, transfer, privacy, attribution or payment blockers. Each open lower-priority finding has an owner and disposition.
- [x] **Handoff** — Attach a redacted results matrix to `docs/sprints/evidence/SPRINT-0047/REVIEW.md` during execution. Update `docs/MUSE_STUDIO_MEASUREMENT.md` and the sprint ledger. Keep skipped tests visible. Production requires a separate decision by Zeke after review.

**Staging entry for the device check**

`https://staging.sendmynotes.com/christmas?utm_source=instagram&utm_medium=organic_social&utm_campaign=qa_s47_winter&utm_content=g04_reel`

Repeat with a distinct test campaign per browser or record deltas. Confirm redirects preserve all four tags. Use only synthetic public tags in the campaign URL. Exclude credentials, private return links, payment references and customer information from all shared artifacts.

## Risks, dependencies and rollback

- Use the [project brief](../CANONICAL_PROJECT_BRIEF.md), [product specifications](../CANONICAL_PRODUCT_SPECS.md), [Sprint 0041 privacy and measurement rules](SPRINT-0041.md), [operations notes](evidence/SPRINT-0041/OPERATIONS.md) and [Sprint 0046 evidence](evidence/SPRINT-0046/REVIEW.md). Keep the 31-day maximum, existing cutovers and protected reader. Plan any new index, retention or worker dependency before enabling it.
- A save failure, invalidated checkout, incorrect recipient or price, unauthorized resume, mixed test revenue or privacy regression stops rollout. Disable the affected optional reader or worker where possible. Restore the last known good application and matching reader/writer together, preserving the current environment’s secret pin. Verify serving traffic, draft recovery and reporting. Before rolling back, stop new transfer claims and reconcile in-flight cancellations and retries with compatible code. Never strand a canceled source or discard fee work. Keep financial facts intact. Record any coverage gap without backdating.
- Green staging tests do not establish live ad receipt, Apple Pay or Link completion. Keep paid campaigns and boosted posts off. The production rollout was authorized separately. No supplier subscription, survey, new pricing or campaign launch is included.
