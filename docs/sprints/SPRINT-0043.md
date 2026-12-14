# Sprint 0043 — Multi-Send Marketing Readiness

**Codex revision 2 · December 13, 2026 · Target December 14–18, Chicago time**

**Decision for Friday** — Aim for a Christmas organic preview on verified channels. Protect the Wedding demo fix and the shared privacy repair first. Defer the reusable configuration work. Keep Wedding paid acquisition on hold pending its January checks.

**Execution update · December 14.** Local implementation and automated verification are complete. [Evidence and outstanding acceptance checks](evidence/SPRINT-0043/REVIEW.md) record the verified scope. Hosted staging, physical iPhone testing and release approval remain open. The original acceptance criteria below are the test plan, not a release sign-off.

## Pyramid index

- **L0** — Show a sender what their recipient will open, then prove the path from a campaign link to one recoverable, correctly priced purchase.
- **L1**
  - Fix Wedding’s fictional notes first. Make all three demos open on a finished card.
  - Give Christmas visitors a five-card Group experience and parents a drawing-to-card example.
  - Test payment recovery on physical iPhones, prove the Wedding offer can be honored and trace paid clicks to the batch.
  - Decide separately on Christmas organic, Kids testing and a later Wedding paid pilot.
- **L2** — [Current evidence](evidence/SPRINT-0043/REVIEW.md) · [Decisions](#release-decisions) · [Evidence](#baseline) · [Schedule](#delivery-plan) · [Acceptance tests](#work-and-acceptance-tests) · [Release](#definition-of-done-and-rollback) · [Review resolutions](#review-resolutions)

## Release decisions

Friday’s deliverable is a tested candidate and a **go, hold or limited test** decision for each destination. A missing external check stays open with an owner. Release each destination only after its checks pass.

| Destination | Proposed use | Minimum evidence to proceed |
|---|---|---|
| Christmas Group | Organic previews Dec 18–24, then direct links Dec 26–Jan 10 | Pass D1, the five-card sample and price, exact landing attribution, private returns and physical checkout/recovery. Prioritize Safari and Instagram. Hold each unverified placement. Recheck links before Dec 26. |
| Kids’ Birthday | Parent sessions now, venue demonstrations in early January | Supervised testing can surface friction now. Before broad promotion, demonstrate the artwork flow and price, document camera-roll results and a usable fallback, and pass checkout for the target browser. Hold paid until parent validation. |
| Wedding | Organic after the demo fix. First candidate for a capped January paid pilot | For organic, pass the demo and remove any unverified offer. For paid, also pass physical checkout and recovery, support and rate-lock verification and D2 for the intended channel. Founder decides any capped pilot separately. Verify actual platform credit before expanding spend. |
| General Group, directory, personal builder | Keep general Group available, directory for navigation and personal multi-send on hold | No broad Group ads, directory ad traffic or change to the independent personal add-recipient switch. |

**All three studios share the project response.** D1 must pass before promoting any of them. Duplicate payment, accidental dispatch, exposed private data or incorrect charges block the affected release. An isolated Google measurement failure can wait for January only if organic tracking, privacy and checkout pass independently.

## Baseline

Review against `zbrustkern/sendmynotes` **`origin/main` at `4523274`** (December 12 snapshot). The planning checkout at `3bb821c` predates the launch. Recheck main, the serving revisions and effective flags before implementation. All paths below refer to the newer snapshot. The repository has no configured semantic index or chapter ledger.

- `docs/CANONICAL_PROJECT_BRIEF.md`, `docs/CANONICAL_PRODUCT_SPECS.md` and `docs/PROJECT_STATUS_2026-12-11.md` govern audience, studio formats, pricing and claims. Preserve sender identity, existing back proofs and the sender’s words.
- `docs/sprints/SPRINT-0038.md` and `docs/sprints/evidence/SPRINT-0039/REVIEW.md` cover studio launch and held $18 two-card Stripe tests per studio. Sprint 0040 covers personal checkout recovery. Its results cannot certify the studio flow.
- `docs/sprints/evidence/SPRINT-0041/{REVIEW,OPERATIONS}.md` records staged organic touches and excluded test purchases. `docs/sprints/evidence/SPRINT-0042/PRODUCTION.md` covers aggregate reporting. Neither establishes Google credit, physical Apple Pay, live multi-card fulfillment or batch margin.
- The supplied December 5–13 sales report through about 7:26 p.m. Chicago showed one $9 single and zero studio purchases. Eligible studio sessions were unavailable. No conversion rate, uplift target or acquisition budget follows from those counts. Reconcile actual supplier and processing charges when a genuine batch exists. Never extrapolate single-card contribution.

## Delivery plan

Assume two engineers, a physical-device tester and an operator with mailbox and runtime access. Estimates cover hands-on work and focused tests. Waiting for access adds elapsed time. The Friday target is conditional on the checkpoints below.

| ID | Deliverable | Owner | Hours | Dependency |
|---|---|---|---:|---|
| A · P0 | Correct Wedding demo data | Experience | 2–3 | None |
| B · P0 | Physical checkout, recovery and camera roll | Tester + checkout | 7–11 | Held staging, iPhone, app access |
| C · P0 | Support and rate-lock verification | Operator + checkout | 2–3 | Mailbox and runtime access |
| D1 · P0 | Remove attribution from client responses and test both roles | Checkout | 0.5 | Before widening capture |
| D2 · P0 | Paid click continuity and delayed tag handling | Checkout | 7–10 | D1, isolated event sinks |
| E · P1 | Shared tour, envelope and edited-draft safeguards | Experience | 6–8 | A |
| F · P1 | Christmas Group route, metadata, resume and reporting | Checkout + experience | 6–10 | Group profile, D1 |
| G · P1 | Occasion heroes | Experience + design | 4–6 | Tuesday asset decision |
| H · P1 | Introductory quantity pricing | Experience | 2–3 | Existing quote functions |
| I | Integrated regressions and decision record | Both | 3–4 | Candidate build |

**Estimated work is 39.5–58.5 person-hours** across P0 (18.5–27.5), P1 (18–27) and integration (3–4). Count D1 once, separately from D2. Reserve another **4–6 hours** for failed device runs and integration fixes. **Plan capacity for 43.5–64.5 hours** including that reserve. J is out of scope. Re-estimate new payment infrastructure, native image conversion or a missing promotion capability separately.

| Date | Experience engineer | Checkout engineer, tester and operator | Decision |
|---|---|---|---|
| Mon Dec 14 | Reproduce rows 2 and 7, complete A, start E | Isolate D1, start D2 tests, inspect C, confirm staging holds and device access | No expanded capture before D1 passes. |
| Tue Dec 15 | Finish the tour flow, prepare G previews and H | Start F routing and privacy tests. Run baseline B on available devices. Check C. | By end of day switch missing photos to renders and hide unverified Wedding claims. |
| Wed Dec 16 | Integrate E, Christmas copy, heroes and pricing | Verify F metadata, resume, private return and organic parent. Start Christmas B first. | Freeze the Christmas candidate. If access or capacity slips, use the reduced scope below. |
| Thu Dec 17 | Fix candidate blockers and test stale samples | Finish physical tests on changed paths and D2 retry tests independently | Retest affected cells after fixes. Keep unfinished D2 changes off the organic candidate. |
| Fri Dec 18 | Complete I together | Reconcile evidence, holds and remaining blockers | Record decisions by destination and browser. No automatic launch. |

**If time or access slips by Wednesday** — Protect A, D1, safe offer copy, the Christmas portions of E–H, and I. Test Christmas in Safari and Instagram first, including the handoff. Defer Facebook, remaining Kids and Wedding device cells, other hero polish and unfinished D2 work in that order as needed. Track every deferred check with an owner and due date before the corresponding campaign. If the Christmas path lacks evidence, hold the affected links. With one engineer, use this reduced scope from day one.

## Work and acceptance tests

### A · Trustworthy Wedding examples

`lib/wedding/project.ts` seeds rotating gifts against one shared linen-napkin body from `lib/wedding/profiles.ts`. `lib/wedding/domain.ts` resolves a row override before a template or shared body. **The defect is demonstrated in seeded samples.** Real starts use different defaults.

- [ ] Use deterministic fictional rows with `insideName`, envelope name, gift, memory and `bodyOverride`. Give the shared fallback gift-neutral wording. Keep every other seeded note either matched or neutral. Leave real-project defaults unchanged.
- [ ] Assert the resolved greeting, body, sign-off and fit for all 100 Wedding rows. Check the following three in both the tour and editable sample. Preserve international examples and missing-address cases.

| Seed | Fictional greeting | Illustrative body for review |
|---|---|---|
| 001 | Dear Maya and Eli, | We used your linen napkins for our first Sunday dinner back home. I tried your little fan fold, Maya, and finally got it on the fourth try. Thank you for teaching me. |
| 002 | Dear Priya, | Thank you for the blue serving bowl. We filled it with lemons the way you did at the rehearsal dinner. It makes even our tiny kitchen feel ready for company. |
| 007 | Dear Aunt June, | We planted basil with your garden trowel this morning. Thank you for getting our first garden started. We’re saving the first batch of pesto for you. |

Use the existing couple’s sign-off. For old samples, offer a fresh corrected demo only through E’s protected switch. Never bulk-rewrite saved projects. Verify a new real project has zero recipients, no fictional message or approvals, and an unchanged shared-writing flow.

### B · A purchase survives leaving the phone browser

Use a physical iPhone in Safari, Instagram and Facebook. Open a real link inside each app. Run **three studios × three browsers** on approved staging, plus Christmas in each promoted browser. Rerun changed cells on the final candidate. Reuse these runs for D2. Test redirect-based authentication as well as ordinary confirmation. Record device, OS, app version, build, route, payment method and outcome for each cell.

- [ ] Budget starts per cookie store. In `lib/wedding/project.ts`, five successful creations under one `smn_wedding_device` cookie exhaust a 24-hour window across studios. Each sample also consumes five units of hourly deployment capacity. Test five mixed creates, a sixth returning `429 project_rate_limit`, existing-project resume and recovery after expiry. Test the shopper sequence of three demos followed by a real start, and confirm the limit does not prevent access to saved work. Record friction without relaxing production limits.
- [ ] Assign independent staging profiles or test devices to unrelated runs. Reuse a project for retries. Keep the same cookies, storage and tags through each complete create → payment → recovery test, except for the intentional handoff. Log starts by anonymous test cell. For further runs use a fresh isolated staging profile or wait for expiry. Never clear a customer session, change production limits or count a reset as recovery.
- [ ] Before payment verify staging identity, Stripe test mode, manual release, disabled outbound delivery and isolated analytics. Stop on any mismatch. In a new, non-demo project use two synthetic domestic recipients for an $18 Stripe-test total. Confirm one paid test parent, two held children and the correct receipt. No fulfillment scripts.
- [ ] For each cell interrupt before confirmation, background and reopen, then retry. Exercise a decline and an interrupted return after success in each browser. Refresh, double tap and reopen the private receipt. Assert preserved words, addresses, selected rows and accepted quote, one successful capture and no duplicate batch. Pending payment must reconcile before retry. Verify one-time owner handoff from each in-app browser to Safari and reject replay.
- [ ] Record Apple Pay visibility, eligibility, sheet, cancellation and actual completion separately. Always exercise card fallback. An unavailable wallet stays unverified. An in-app failure permits a limited handoff only after the same draft completes safely in Safari. Never label that native success.
- [ ] In Kids, choose a fresh HEIC-origin photo and a JPEG from Photos. Check what the picker actually supplies, orientation, crop, preview and reopen. `CardPanel.tsx` and `lib/wedding/artwork-policy.ts` currently support JPEG, PNG and WebP. Distinguish device conversion from native HEIC decoding. For rejected input, preserve the draft and show a tested supported-format retry. Use synthetic artwork without children’s personal data.

### C · The advertised Wedding offer can be honored

- [ ] Operator verifies ownership, inbound delivery and a reply from `weddings@sendmynotes.com` using an authorized controlled exchange. Record only timestamps and results. If unanswered or inaccessible, replace every affected contact with a verified alternative or hide the invitation.
- [ ] Inspect the serving production revision read-only. Record pass, fail or unknown for **each** condition in `weddingPromotionCheckoutAvailable` (`lib/promotions-v2-admin.ts`, `lib/promotions-v2-store.ts`). Check runtime overrides. The readiness variable appears in `apphosting.staging.yaml` and is absent from `apphosting.yaml`. A saved project price plan is a separate mechanism.

  1. `PROMOTION_WEDDING_CHECKOUT_READY === "true"`.
  2. `promotionReservationsEnabled("wedding", [])` passes both global and Wedding switches.
  3. `weddingCheckoutEnabled()` passes.
  4. `readPromotionV2Ready()` finds an active cutover with a safe integer `cutoverAt`.

- [ ] In isolation and held staging, issue a capped `locked_unit_rate` test code and verify two eligible split batches, remaining allowance, cancellation release, replay, expiry, exhaustion, no stacking and unchanged international surcharge. For a $6.50 test rate, two domestic cards cost $13 instead of $18. Confirm quote, charge, receipt and ledger agree.
- [ ] By Tuesday end of day, if any check fails or remains unknown, including mailbox access, remove the code invitation from both the callout in `WeddingWorkspace.tsx` and FAQ in `lib/wedding/profiles.ts`. Test both states and all support links. Keep regular pricing and the one-card option. Never enable a production flag or issue a live code as a test.

### D1 · Keep attribution private before expanding capture

At `4523274`, `weddingState` in `lib/wedding/project.ts` removes two social fields but leaves `project.attribution` in the serialized project. Owners and invited editors can receive that field. This is a code finding. No live customer responses were inspected.

- [ ] Remove `attribution` alongside `pendingSocialCheckout` and `socialAttribution` from the client projection. Keep allowed values only in private records. Ship this fix independently of D2.
- [ ] Seed synthetic Google and Meta IDs. Assert that the private project retains sanitized values and that owner and redeemed editor responses omit the field and values. Exercise create, GET, save, redeem, transfer and resume. Check batch responses, receipts, recovery links, logs and evidence for leaks.

### D2 · Keep paid attribution through settlement and delayed script loading

**Click continuity.** `components/AttributionTracker.tsx` captures Google IDs. `lib/wedding/attribution-client.ts` drops them, and checkout intentionally reads the current payer’s payload independently of the project.

- [ ] In `WeddingLink.tsx` handle `wbraid` and `gbraid` alongside `gclid` on public links. In `readWeddingAttributionPayload` pass validated IDs, `utmTerm` and sanitized `attributionV2` where permitted. Verify all callers in `components/wedding/` — `WeddingWorkspace.tsx`, `ReviewPanel.tsx` and `TransferToWedding.tsx`.
- [ ] Test each ID separately via direct, directory and supported transfer paths. Follow landing → sample → real project → refresh → reservation → settled parent. Compare private project and batch fields against their respective sanitizers. Document any intentional differences. Project creation accepts sanitized `referrer`, `googleClientId` and `capturedAt` that the batch sanitizer omits. Do not widen collection without a demonstrated need. Keep organic first and last touches separate.
- [ ] Verify known public paths survive `safeSocialPath`. An unlisted `/send/[occasion]/[slug]` stays excluded. Check any proposed paid destination explicitly before use. Never broadly allow dynamic paths to recover a missing label.
- [ ] Test opt-out, Global Privacy Control, withdrawn consent, stale IDs, blocked storage, collaborators and new devices. A new browser may legitimately lack click history. Record the gap and never copy the original owner’s IDs into another payer’s checkout. Payment and recovery must work without tracking.

**Tag timing.** `fireWeddingBrowserPurchase` currently marks the whole batch sent before checking for `gtag`. `MarketingScripts.tsx` suppresses scripts on private entries. A delayed script or Stripe return can therefore lose the Google event.

- [ ] Follow the bounded retry pattern in `lib/google-ads.ts`. Track Google Ads, GA4 and Meta independently by batch. Guard concurrent attempts, respect legacy deduplication and mark each event queued only after its own tag call succeeds. Distinguish pending, exhausted and suppressed outcomes. Recheck consent and eligibility on every attempt.
- [ ] Simulate Stripe authentication returning to `?return=payment` with a synthetic secret. Verify private URLs never load marketing tags or transmit secrets. Check that `WeddingWorkspace.tsx` cleans the URL, the script can mount safely and `ReviewPanel.tsx` reconciles settlement. If privacy cannot be guaranteed, suppress and report the gap. Never bypass suppression to satisfy the test.
- [ ] With isolated sinks, attach a tag spy 500 ms late. Require one Ads `conversion` and one GA4 `purchase` for the $18 USD parent with `transaction_id === batchId`, correct destination and two items on the purchase. Repeat with reload, duplicate settlement, partial tag failure, permanent absence and consent withdrawal during retry. Assert no duplicate Meta event and no live sends from staging, founder, sample, failed or restricted paths.
- [ ] Record three separate outcomes — internal persistence, browser evidence (applicable click cookies such as `_gcl_aw` or `_gcl_gb` and event calls), and actual platform credit. Synthetic events cannot establish the last outcome. Leave it pending until an authorized pilot produces evidence. No new server uploader.

### E · A finished card before the list

Open the tour only from in-memory state after explicit `start(true)` returns `projectCreated === true` for the new fictional sample. Never infer entry from `sampleProject`, a saved step or all-sample row IDs. GET, retry returning an existing project, refresh, invite redemption, active payment, Stripe return and receipt recovery must retain their existing flows.

1. Show the finished front immediately with a visible way to open it.
2. Open the handwritten inside for a named recipient. Next and Back switch between genuinely different notes, including all three Wedding examples and at least two each for Kids, general Group and Christmas.
3. Close the Wedding sequence with row 003, a complete US household. Give it a fictional name and matching picnic-blanket thank-you, then show its white envelope. Keep Priya’s UK address and row 007’s missing street in the list. For every tour, display a clearly fictional US return name and address only in the preview. Never save them or borrow personal data. Assert both address blocks are complete and “Add your return address” is absent.
4. Offer **Start my own project** and secondary **Explore the list**. A real start uses the protected new-project flow. List exploration retains the original warnings and editing tools.

- [ ] Reuse `CardFaces.tsx`, the resolved note and the envelope rendering in `ReviewPanel.tsx`. Keep tour navigation independent of payment controls. Test keyboard focus, screen reader labels, readable handwriting and unclipped controls at 390 px and desktop.
- [ ] Guard every replacement action, including fresh demo and real start. Flush pending changes and inspect current state. All-sample rows alone cannot prove a draft is untouched. Require explicit confirmation and a valid saved return link before replacing edited or uncertain work, including revision above 1, uploaded art, changed rows or any real recipient. Cancel or failed save leaves the draft open. Test edited note, upload and mixed-list reload separately. The real row must remain editable.
- [ ] Keep address warnings in the list. The tour offers neither approval nor checkout. Direct requests containing a sample ID still fail server-side, including mixed selections. Verify demo events never count as a real start or purchase. Confirm active drafts survive entry, exit, refresh and browser Back.

### F · Christmas thank-yous on Group

Add the static route `app/send/group/christmas-thank-you/page.tsx` at **`/send/group/christmas-thank-you`**. Verify it wins over the dynamic send route. Reuse `app/send/group/page.tsx` access checks, metadata helpers, workspace and existing `corporate` profile. Keep the Group session, checkout, receipts and reporting identity. No fourth studio.

| Setting | Christmas entry | Regression check for /send/group |
|---|---|---|
| Headline | Christmas thank-yous, taken care of. | A personal card for everyone on your list. |
| Estimate and sample | 5 domestic cards · $45 | 50 domestic cards · $350 |
| Cover | Laurel Wreath, `preset-thankyou-laurel` | Misty Pines |
| Sample | A specific Christmas gift, e.g. a scarf worn on the walk home, then a different recipient and gift | General personal correspondence |
| People panel | Add a recipient first, import collapsed and available | Upload first |
| Primary action | Send my thank-yous | Start my group cards |

- [ ] Pass an allowlisted Christmas key through `app/api/wedding/project/route.ts` to `createWeddingProject` for Group only. Persist an optional immutable `occasion` in `lib/wedding/domain.ts`. Reject later mutation through `projectPatch` in `lib/wedding/validation.ts`. Old projects default to general Group when their profile is `corporate`. The estimate never adds recipients to a real project. Keep real wording gift-neutral.
- [ ] Check server-rendered title, description, canonical, Open Graph URL/image and social card in `lib/wedding/metadata.ts`. The Christmas page uses its own URL and Laurel Wreath. Compare with the unchanged Group page. Verify both return the intended share preview without query strings.
- [ ] Apply the occasion to the font sample in `CardPanel.tsx`, “How it works” step 2 and supporting text in `WeddingWorkspace.tsx`, and initial import state, button order, emphasis and placeholders in `PeoplePanel.tsx`. Christmas must show neither picnic wording nor an import-first instruction.
- [ ] Use the route for a fresh landing and the stored occasion for an open project. Redeem a device link on `/send/group#wedding=…` and verify manual entry, collapsed import, Christmas wording and the chosen cover survive. Test the studio link in a simulated receipt with an authorized session, repeat create, saved-project switching in both directions and Stripe returns. Preserve the existing Group cookie and return-link protections. Never change an existing project because of a campaign URL.
- [ ] Register only the exact public route in `lib/stats/social-touch.ts` and `lib/wedding/measurement.ts`. Verify Group classification through `measurement-report.ts`, private fragment and payment-return suppression in `MarketingScripts.tsx` and `AttributionTracker.tsx`, no duplicate landing on reload and one excluded test parent with the correct campaign and creative. Keep arbitrary subpaths excluded.

Example for testing one creative, with a distinct `utm_content` per placement. Use direct studio links and keep `promo`, `discount` and `code` off campaign URLs. Verify all three exclusions.

```text
/send/group/christmas-thank-you?utm_source=instagram&utm_medium=organic_social&utm_campaign=christmas_thanks_2026&utm_content=scarf_reel_01
```

### G and H · Occasion-specific heroes and prices

**Tuesday, December 15, end of day Chicago time is the asset cutoff.** The checked-in `public/wedding/` hero set lacks these occasion-specific interiors and the drawing sequence. For each missing or unapproved image, use a clearly labeled product preview from `CardFaces.tsx`, approved presets or fictional artwork and the same example note. Never delay the Christmas candidate for a photo shoot.

Replace the shared Grandma note in `WeddingWorkspace.tsx`. Leave general Group positioning unchanged. Keep the calculator editable. Derive all examples from `lib/wedding-pricing.ts` and compare with the server quote for an ordinary domestic selection in one checkout.

| Entry | First visual | Introductory totals including domestic mailing |
|---|---|---|
| Wedding | Wedding front and matching personal thank-you from A | 100 for $650. Keep the $9 try-one option and explain that 1 then 99 costs $702 at ordinary rates. |
| Kids | Original drawing → same art on a folded card → handwritten inside. Retain the existing headline. | 5 for $45 · 8 for $72 · 12 for $90 (default) · 20 for $150 |
| Group | Personal family update and matching note | 50 for $350 |
| Christmas | Laurel Wreath and gift-specific note | 5 for $45 |

- [ ] Test 10/11, 25/26 and 99/100 boundaries, invalid quantities and the $5 eligible international surcharge. Never price Wedding’s mixed-country fictional list as 100 domestic cards.
- [ ] Use approved, sanitized photos or clearly labeled product previews. Keep originals private. Inspect full-resolution exports, metadata, handwriting, codes and backgrounds before publishing. Check alt text, mobile crop, load behavior and consistency across hero, tour and selected preset. Do not promise Christmas delivery, human handwriting or exact physical parity.

### Deferred work

J (P2, 3–5 hours) moves out of this sprint. After the Christmas experiment, decide whether to extract shared occasion configuration. Additional occasions, a CMS, reporting redesign, new wallets and fulfillment changes remain out of scope.

## Definition of done and rollback

- [ ] On the implementation revision run TypeScript, build, `npm run test:wedding`, `npm run test:google-attribution` and isolated social capture/report regressions. Extend the wedding studio profile, attribution UX, measurement, rate-lock, artwork, checkout, receipt and manual-entry suites. Add browser tests for A/E/F and price assertions for H. Use mocks and network isolation locally.
- [ ] For each proposed release, repeat the desktop and 390 px journeys plus all applicable B cells on hosted staging. A partial release leaves the deferred work open. Confirm manual holds after capture. If the staging report remains unavailable, distinguish independently inspected parent records from unverified aggregate reporting. Record a failed or blocked check candidly.
- [ ] Publish a sanitized matrix in `docs/sprints/evidence/SPRINT-0043/REVIEW.md` with revision, environment, device, browser, observed result, evidence reference, owner and next check. Include screenshots, quote comparisons, attribution presence and event counts without identifiers. Separate verified, failed, unavailable and untested. No customer data, codes, secrets or private URLs.
- [ ] After separate release approval, promote the tested revision in reversible slices. Verify serving revision, public pages, pricing and safe sample rendering without live payments or dispatch. Record Friday’s destination decisions, unresolved issues and who will check the first genuine batch.
- [ ] On regression, withdraw the affected campaign link, restore the prior landing or disable the new tour, and revert D2 independently while retaining D1 and the private-route exclusions. Keep existing projects, paid batches, receipts, financial facts and original coverage intact. Recheck saved projects and private returns before reopening. Never roll back to an inaccurate rate-lock claim.

## Review resolutions

The six findings are incorporated. See the local verification record for results and pending hosted checks.

| Finding | Resolution | Release consequence |
|---|---|---|
| 1. Attribution in project responses | D1, owner and editor regression tests | Blocks all studio promotion |
| 2. Missing IDs and late Google tag | D2, three callers and per-event retries | Holds affected paid acquisition |
| 3. Device start limit | B, isolated staging profiles and explicit limit test | Untested browsers stay on hold |
| 4. Envelope and draft safety | A/E, domestic example, preview-only sender and protected switching | Blocks affected demo |
| 5. Christmas entry and resume | F, exact route, metadata and immutable project choice | Blocks Christmas links |
| 6. Assets and rate-lock gates | G/C, Tuesday fallbacks | Use labeled renders and remove unverified promises |
