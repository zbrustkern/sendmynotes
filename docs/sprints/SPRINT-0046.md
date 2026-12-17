# Sprint 0046 · SendMyNotes launch readiness

**December 16, 2026 · In progress · Base bc63e22 · Production and campaigns held**

**Recommendation — hold the combined production release and all paid traffic.** Two follow-up tests changed the decision. Iris’s card could say “Dear Nora” with no warning. A tab could get a fresh $27 quote after another tab cleared all three recipients. Neither test completed a payment. Fix both first, then prove the people, words, artwork and price stay together through checkout.

[Work plan](#work-plan) · [Pricing and payment tests](#pricing-and-payment-tests) · [Release decisions](#release-decisions) · [Feedback and responses](#feedback-and-responses) · [Editable review register](evidence/SPRINT-0046/REGISTER.csv)

## December 17 corrective pass after independent review

Muse gave a conditional desktop go. Gemini found two reproducible purchase blockers. The follow-up includes all seven engineering refinements. Keep production and paid traffic on hold pending evidence on the new hosted candidate.

| Owner | Scope and decision | Acceptance |
|---|---|---|
| Personal · 1A | N01 clears the guard and canceled editor buffer synchronously. N09 covers personal multi-send with at least two recipients. Keep binds the normalized name, exact recipient ID and effective greeting. | Cancel, re-add, reload a real draft, test body-only and custom names, change acknowledged text and verify server rejection. |
| Studio · 1B | N02 and M10 preserve explicit greetings and complete letters, resolve conflicting fields, explain short ZIPs and suppress false change labels. Existing drafts retain their meaning. | Compare CSV, paste and XLSX through save and reimport, including older custom notes. |
| Entry · 2A | N05 separates occasion drafts. F21 and N08 convert editable samples in place after owner confirmation. Keep real rows, edited cover and shared wording. Render the studio heading at first paint. | Verify direct and tagged return, mixed list and 250 real rows after conversion, including at the device limit. |
| Checkout · 2B | N03, N04, F15, F16, F23 and M14e cover Back, truthful cancellation, scoped reopen, saved vs pending approval counts, rapid approval and multiline recovery. | Preserve selection and locks. Reject stale writes after Group and Christmas switch. Their shared cookie can require reopening the opposite tab. |
| Artwork and pages · 2C | D02 keeps Fit during pan and pinch. M12 and N07 cover chooser timing, sender metadata and policies. | Check edge markers and first visible proof. Verify both timing ranges, sender images and footer links. |
| Growth · J | N06 requires a trace by event type and unique logical action before any paid placement. Preserve staging suppression. | Resolve ordinary navigation 429s and prove consent, one purchase per settled order, none on cancellation or reload, with actual creative and device tests. |
| Release · I | Match /api/revision to the serving rollout. Verify test keys and manual dispatch. Use a fresh isolated decline, retry and settlement on this build. | Record immutable order content, replay, no dispatch and independent reviews. Physical devices, inbox, tracking, operator and rollback remain separate evidence. |

## Execution update · December 16

**Local checkpoint e7f7239.** TypeScript, offline CI, the production-mode build and local Chrome checks passed. The [execution record](evidence/SPRINT-0046/REVIEW.md) separates local results from [remaining release checks](drafts/SPRINT-0046-BLOCKERS.md). None of the 31 findings has independent closure. The five-day estimate covers local engineering and offline tests. Reassess if production containment becomes necessary. Hosted payment and physical devices remain separate dependencies.

Gemini’s second review adds the following required checks.

- A checks every inheriting row including the first. Dear Sarah addressed to Alex and Jordan must raise two warnings even when nobody matches. Preserve collective greetings and personal overrides.
- B tests a reservation in tab B while A remains in Review. Reject mutation, quote and delayed unmount writes, surface the lock and protect the reserved batch.
- D fixes the incorrect shared badge. Direct inspection at bc63e22 found a two-row textarea already in place. Trace the reported newline loss through the saved note and actual review. Preserve multiline paste and consider all three overrides.
- G reconciles every row, separating existing matches with or without source IDs from repeated rows in one import.
- E/H reconcile the dated font evidence and working stock policy. Keep HEIC device tests open. Align visible estimates and both occasion schemas.
- F leaves billing name empty until the payer supplies it.

## Decisions for founder review

| Decision | Recommended direction | What would change the call |
|---|---|---|
| Release scope | Keep the approved combined pricing and safety release. Start with the two reproduced defects. Check production exposure immediately. | If existing live paths are exposed while the candidate waits, bring a narrowly scoped containment option to the founder the same day. |
| Returning customers | Require a visible Start new path and a durable edit after approval. A clean-browser pass alone leaves returning buyers exposed. | Fresh and saved-project tests pass on the same build in all four studios. |
| Uploads | Require proof that Fit preserves the image. Investigate before changing the renderer. | If an affected surface can be isolated safely, propose a smaller launch with accurate copy and preserved drafts. Otherwise hold it. |
| Paid traffic | Keep spend at zero for this launch decision. Treat each channel and landing page separately. | Require a new campaign decision with named owner, creative, cap, measurement evidence and stop rules. |

**Decisions already made.** Keep personal multi-send and fix it. Keep the outside-back stationery imprint. Retain the first-five pricing rule, 250-card limit, explicit selection, separate household cards and reviewed import suggestions. Gift details remain reference-only. The sprint does not authorize production flags, deployment or ad spend.

### What happened to the earlier challenges?

| December 15 challenge | Decision carried forward | Where to verify it again |
|---|---|---|
| Separate pricing from safety to reduce risk. | The founder chose one release and a 250-card cap. Put safety first in engineering order. Preserve compatible readers through rollback. | A–B and I. Compare a frozen old order with a fresh 100-card quote. |
| Bring four mobile fixes into launch. | Retain full-width payment and final total, page-scrolling selection, visible upload tools and chosen-style bulk review. | B, D–F. Record all four on Safari with the keyboard open where relevant. |
| Avoid one-by-one confirmation for normal wedding lists. | Keep bulk suggestions, visibly editable US defaults and explicit overrides. The restored CSV passed. Fresh paste and XLSX remain open. | G. Repeat with clean and mixed lists and record the number of manual corrections. |
| Keep starter messages easy to use. | Remove unresolved tokens, prompt for the sign-off and show the note immediately. Allow unchanged valid starters. | A. Test empty, untouched valid and customized starters with the mobile header visible. |
| Test browser Back, investigate the slow thank-you route and decide on the imprint. | Forward recovered in Muse’s run. One follow-up load was quick. Keep the outside-back imprint. | C, E and H. Test recovery and page usability separately from network idle. Compare actual proof assets. |

## Evidence and scope

Use the [December 16 recheck](evidence/SPRINT-0046/REVIEW-2026-12-16.md) for provenance, the [December 15 remediation plan](evidence/SPRINT-0046/REMEDIATION.md) for earlier decisions and the original reviewer kit for fixtures. The recheck saw staging at [bc63e22](https://github.com/zbrustkern/sendmynotes/commit/bc63e2279b6afa418a57c49f9ae7a4c67c4b7c05), with application code from 3d22a13. Muse’s cached revision is unknown. Gemini inspected code. The browser recheck used desktop Chrome, including a phone-width window. Physical Safari, Meta webviews, wallets and hosted completion remain open.

Keep the original engineering IDs stable. R1 covers selection, R2 note validity, R3 import and approval, R4 projects and artwork, R5 household cards and R6 payment and timing. Muse’s later R3 maps to R5, R4 to R3 and R5–R6 to R4. Use M and G IDs below for individual December 16 findings. Astra’s earlier selection and blank-note discoveries remain mandatory regressions.

**Before implementation · Release lead + QA.** Record current main, serving revisions, rollout percentage and effective flags for both environments. Add a safe staging revision identifier to test evidence. Check live exposure to selection reset, blank notes and legacy placeholder fronts using read-only release and configuration evidence. Reproduce unsafe paths on a matching isolated fixture. Record unknowns and escalate any credible current exposure immediately. No customer edits or live checkout attempts. Reuse the outstanding device, attribution and editor checks from sprints 0043–0045.

## Work plan

**Planning assumption** — three engineering owners covering personal, checkout and studio work, plus a shared tester and release operator. Allow roughly five working days to a decision if devices and isolated payment testing are available. These are timeboxes for coordination. A failed gate extends the schedule. Re-estimate after the first reproductions.

| When | Owner and work | Exit evidence |
|---|---|---|
| Day 1 | Release lead pins the baseline. Personal **A** and Checkout **B** write failing tests. Studio reproduces **C–D**. QA starts **E** with marked images. | Exact fixture, build, observed failure and expected result for each path. Identify the first image mismatch or record the outstanding test. |
| Days 2–3 | Personal and Checkout finish **A–B**, then share **F**. Studio finishes **C–D**. QA pairs on **E**. | Regression tests pass locally, including stale requests, cancelled checkout and preserved approvals. |
| Days 3–4 | Studio handles **G**. Personal covers **H**. Operator prepares **I** scenarios and reviews private offers. | One integrated staging candidate with test results, changed files and rollback instructions. Freeze the revision for review. |
| Days 4–5 | QA and operator run **I**. Independent reviewers repeat the failed paths. Growth prepares **J** in parallel. | Signed release decision per route, separate placement decisions, evidence links and named owners for every open item. |

### A · Protect the greeting on every personal card — R2/R5 · P0

- Start with `app/preview/entry/client.tsx`, `lib/multi-send/greeting-guard.ts` and the checkout contract. Bind overrides to stable recipient IDs. Prevent a surviving personal greeting from becoming another person’s default.
- Recheck inherited named greetings across the whole list after edits, removal, undo, restore and before server acceptance, including discounted and free paths. Require correction or deliberate acknowledgement for the affected person and current text. Invalidate it when either changes. Preserve explicit writing and true collective greetings.
- **Pass** on home and Kindness & Support. Add Iris and Nora Park at the same address, remove and re-add Iris, then Nora. Reverse the sequence, reload, try three people, shared first names and separate units. Compare each name, envelope and resolved text through the frozen test order. Two intentional cards cost $18. Exact duplicates, blank or whitespace bodies, greeting-only notes, unnamed recipients and unresolved template tokens cannot proceed. Keep usable starters without an extra review checkbox.

### B · Reject a stale selection before it becomes payable — R1 · P0

- In `ReviewPanel.tsx`, `lib/wedding/project.ts`, `lib/wedding/checkout.ts` and the checkout route, version the saved selection per authorized editor and project. Compare the expected version and exact recipient IDs and content revisions at write, quote and atomic reservation. Treat missing or stale state as requiring review. Protect checked-out snapshots through cancellation or reconciliation.
- Reconcile on focus, refresh, resume and browser navigation. Show what changed and let the editor review explicitly. Never silently union sets or replace a newer server choice from tab storage. Show the count hidden by filters.
- **Pass** when a new Review starts with zero selected and Select all is deliberate. Start the conflict test with two tabs showing three selected cards. B clears to zero, then A reloads and tries to save, quote and reserve. No stale $27 quote or payable order. Repeat with one selected, a same-count swap, out-of-order responses, an older client and two authorized editors. Freeze A’s valid checkout in a separate case and verify B cannot overwrite it.

### C · Make starting and resuming dependable — R4 · Release gate

Replace native confirmation with accessible in-page choices. Preserve the old project, avoid a return-link prerequisite, distinguish samples from editable projects and place failures by the action. Retain abuse controls. Simulate a 429, offline response and double tap. Provide resume or safe retry with at most one new project. A read-only tour should create none.

**Pass** with clean and restored profiles in Wedding, Kids, Group and Christmas. Test both directions between Christmas and Group, including separate tabs. Reopen both saved drafts unchanged. Exercise actual Back, Forward, swipe-back, cancellation and an interrupted upload. Verify an active lock is visible before edits and cancellation preserves work. Test personal recovery just inside and outside the stated recovery window with a controlled clock.

### D · Save exactly what the sender edited — R2/R3 · Release gate

In `WritingPanel.tsx` and the project commands, preserve the draft through explicit Save, Discard, failure and retry. Show the affected count before committing changes. Recompute on every relevant edit. Show Saved only for the acknowledged revision. Keep the active person visible and the personal/shared badge accurate. Render bulk review in the selected studio style with an explicit fallback if unavailable.

**Pass** with ten approved notes, eight personal bodies and ten inherited closings. A shared body edit affects two. Adding a closing change affects ten unique notes overall, eight additional if two already lost approval. Exclude paid and out-of-scope rows. Preserve unaffected approvals. Repeat before and after autosave and after cancelling Kids checkout. Reload, check the reason and approval count, preserve newlines, and reject empty or placeholder bodies with visible field errors. Compare the final text to the immutable test record.

### E · Prove the front and handwriting — R4 · Artwork and QA

Use `CardPanel.tsx`, `lib/wedding/artwork-policy.ts` and the artwork worker. Prefer a sanitized reproduction or an equivalent marked image. Put unique marks in four corners and lettering at the right edge. Run portrait and landscape inputs against both card formats at Fit 1×. Record source bounds, tool preview, prepared output, saved proof, Review, payment and the approved supplier dashboard proof. Distinguish preview clipping from actual trim. Change the first faulty stage.

**Pass** when Fit retains the full intended image and Fill makes cropping explicit. Opening Upload, Crop, Format or Text brings controls into view. Confirm the exact current proof with one clearly labeled action. Failed replacement, delayed render and reload preserve the previous accepted art. Empty lettering stays absent, typed lettering matches, and style changes rerun fit. Keep wording approval separate from visual acceptance. Confirm font mappings and both back designs with current evidence. Dashboard evidence is acceptable under the founder’s existing decision. Physical print remains unverified.

### F–H · Checkout clarity, imports and promises

| Work | Acceptance for this candidate | Follow-up if safe |
|---|---|---|
| **F · R5/R6** | In `Step4ReviewAndPayment.tsx` and studio Review, separate payer, recipient, receipt destination and optional Link. Show the complete count, list and server total beside Pay. Identify the previewed person. Preserve confirmed receipt details within the right project. Test empty entry, retries and no-wallet fallback. | Explore additional wallets after end-to-end evidence. |
| **G · R3** | In `WeddingListImport.tsx` reconcile all input rows, preserve order and personal edits, distinguish existing matches from duplicates, flag invalid ZIPs and disclose international fees. US manual entry defaults visibly to US. Never overwrite explicit countries. Test CSV, paste and XLSX on a fresh project and re-import. | Expand rare-name heuristics only with fixtures and reviewable suggestions. |
| **H · R6** | Distinguish holiday greetings from thank-yous. Correct unsupported timing in both occasion JSON-LD templates and visible checkout. Keep personal paths, equipment explanation, privacy and help discoverable. Check /send/thank-you readiness and ongoing requests separately. One slow network-idle wait does not establish a blocked page. | Full directory redesign, interactive homepage preview and visual consolidation. |

Protect the ten-household zero-manual-edit import. Include Hannah & Sam Brooks, Aunt Clara Jenkins, Mr. & Mrs. David Rivera and Brooks Family. Review suggestions in bulk, edit in Words, then approve separately. A gift stays visible for reference. Test a missing name, explicit overseas address, ZIP 6270 and repeat import without losing a customized note.

## Pricing and payment tests

**I · Release operator and checkout engineer.** Preserve $9 each for the first five in a studio payment, then $7 for each additional card, up to 250. Each payment restarts the count. Personal cards stay $9 each before offers. Tax and domestic mailing are included. Each eligible international envelope adds $5. Keep valid private agreements and frozen historical terms.

| Scenario | Expected result before offers |
|---|---|
| Studio 1 / 2 / 4 / 5 / 6 | $9 / $18 / $36 / $45 / $52 |
| Studio 9 / 10 / 11 / 12 / 25 / 26 | $73 / $80 / $87 / $94 / $185 / $192 |
| Twelve together / two orders of six / twelve personal / twelve together with two international | $94 / $104 / $108 / $104. Explain the two different reasons for $104. |
| Studio 100 / 101 / 120 / 249 / 250 | $710 / $717 / $850 / $1,753 / $1,760. With two international at 250, $1,770. |
| Zero / 251 | No payable selection. Reject 251 in the UI and API without truncation. |

The founder accepted higher totals for some lists. Against the previous pricing, 11 rises $4.50, 12 rises $4 and 100 rises $60. Watch those quantities separately. The effect on demand and batch margin remains unknown.

1. **Offline first.** Test every quantity from 1 to 250. Exercise 250 distinct recipients, swaps across row 100, interruption after 100 and before the last ten, retry, eligibility, valid and expired plans, offer allocation, historical receipts and full and partial refunds. Verify cent sums against frozen lines independent of sort order. Use isolated records and mock transport only.
2. **Hosted evidence under separate test authorization.** Confirm test mode, held delivery, isolated inbox and disabled supplier dispatch before proceeding. Compare estimator, Review, quote, payment, frozen records, receipt, tracker and operator view. Test decline and retry, double tap, interrupted return, one successful settlement, 11+ hold and alert, a 250-card order and a partial refund with an offer and international mailing. A mounted form or an estimator result cannot close these checks. Keep blocked checks open. Never run fulfillment scripts.
3. **Timing · December 17 founder update.** At all quantities show the standard 1–2 business days for preparation and 2–7 business days of domestic transit. Ten of eleven selected costs $80 and eleven costs $87. No extra day appears in public dates, pages, tracker or receipts. Keep the internal 24-hour supplier pricing review for production orders of 11 or more only. Staging uses its own test safety controls. Avoid guaranteed dates.

## Release decisions

**Engineering handoff.** Extend the existing suites for multi-send contracts and checkout, wedding checkout, shared wording, writing review, import, artwork, cover editing, receipts and rate-lock promotions. Record the failing case before repair and the passing result after it. Require type checks, offline CI and a production build before hosted review. Store sanitized results under the assigned sprint’s evidence directory. Never include customer data, private return links or payment secrets.

**Same-build checklist.** Record build, flags, browser, viewport, profile state, route, exact synthetic selections, expected and actual result and redacted evidence. Apply each relevant scenario to desktop, 390 × 844 and physical iPhone Safari. Include actual browser navigation, autocorrect, keyboard, autofill, proof controls, full-width payment fields and no nested recipient scrolling. Repeat affected tests whenever the build changes.

| Route | Required evidence before marking ready | Additional hold on promotion |
|---|---|---|
| Home, personal and occasion | A and F. Blank and bad-address errors scroll into view. Compare both $18 cards after reorder. Check direct and tagged routes. | Verify flags independently. No automatic multi-send activation or paid directory traffic. |
| Group | B–F. Three to zero, one of eleven at $9, ten of eleven at $80 and equal-count swap survive return. | No broad ads. Muse’s suggested pilot requires a new founder decision. |
| Christmas | Four of five stay selected at $36. New and restored Group projects stay independent. Verify tagged holiday URLs and timing. | Keep seasonal messaging accurate. No automatic boost. |
| Wedding | Ten named imports, nine selected at $73, saved personal notes, closing edits and approved back proof. | Hold gift-personalization claims. Confirm support, price locks and actual creative before a pilot. |
| Kids | One of two at $9, post-cancel edit, real Photos/HEIC and failed replacement, both orientations with edge marks. | Require parent validation and working camera-roll recovery on the intended browser. |

**Production.** Close A–D and the applicable proof, order, pricing and device checks. Any wrong person, wording, unresolved artwork loss, stale authorization, missing draft, repeated payment, private-data exposure or unintended dispatch holds the affected path. Hold the combined candidate if a shared defect remains or isolation is unproven. Cosmetic follow-ups can move to L with an owner and review date. Publish a separate go, hold or blocked decision for every route. A founder release decision is still required.

**J · Paid placements.** Match each real ad, URL, route and price. Creative was absent from this review. Test Instagram and Facebook in-app browsers on targeted devices, including Android where targeted. Verify actual Apple Pay or Google Pay completion wherever advertised and usable card fallback. Check consent, private attribution, slow flags and event deduplication. Exclude samples, staff, staging, free orders and retries from paid sales. Track refunds separately. Count a real recipient added as a purposeful start and a confirmed paid order as a sale. The $3.56 remaining on a regular $9 domestic single before ads and overhead cannot establish a batch acquisition budget.

Pause immediately for any integrity failure or broken measurement. Investigate payment or upload failures by device. Treat 20 relevant paid landings with zero purposeful starts as Muse’s proposed inspection point pending campaign confirmation. No placement inherits clearance from another.

**Rollback.** Before release, prove readers and workers support legacy and `studio-first-five-v2` frozen orders up to 250. On a mismatch stop affected new checkouts, preserve in-flight orders, reconcile holds and payment status, and revert new quotes and copy together only to a compatible version. Never reprice an existing payment. Record the operator and recovery evidence.

**L · Later product work.** Additional Kids and seasonal art, single-card upload, gift merge, broader wallet expansion, unified style names and a directory rebuild remain outside the critical path. Retain accurate claims and working fallbacks while those wait.

## Feedback and responses

The [editable register](evidence/SPRINT-0046/REGISTER.csv) gives each observation a proposed owner, a retest and space for a reviewer reply. All rows start open. M14 has six independent checks. M04 and G10 share B. M02 and G03 share D. Overlap does not add engineering estimates.

**Decision key.** Block marks a reproduced purchase-integrity failure. Fix means the proposed change is in scope. Verify requires a discriminating test before choosing a fix. Keep preserves a founder decision and checks its presentation. Split separates a current correction from a later enhancement. Release gates above take precedence over any individual row.

**How to close a row**

1. The owner records the build, environment and evidence. Use **Pass**, **Fail**, **Blocked** or **Untested** for the retest. Distinguish an observed symptom from a proposed cause.
2. A second reviewer repeats the test and records agreement or a counterexample. A clean profile cannot clear a restored-profile defect. A worker test cannot clear a browser proof.
3. The release lead records **Close**, **Reopen** or **Defer** with rationale, verifier and date. Require an owner and due date for deferrals. Leave blockers open until reproduced failures pass their negative tests. For a split decision, link the follow-up and close only the proven portion.
4. Preserve the original finding and reply. Append another dated attempt under the same ID if the build changes or someone disputes closure. Use synthetic data and sanitized artifacts only.

**Prompt for reviewers**

> Start with your assigned ID and try to disprove our response. What did you see on the named build, which exact state made it happen, and what evidence would change your verdict? Include the smallest repeatable sequence, expected and actual results, and a redacted artifact. Identify anything you could not test. Give separate production and paid-placement calls, plus the strongest reason your call could be wrong. Stop before payment or communication unless the release operator has explicitly arranged an isolated test.


### Muse · restored desktop sessions

| ID · work | Feedback | Response and next action |
|---|---|---|
| M01 · C | Start new seemed dead across four restored studios. | **Fix.** Clean Christmas, Group and Kids created projects. Dismissing a native dialog reproduced silence. A rate limit remains unproven. Replace the prompt and handle real failures. |
| M02 · D | Shared edits reverted while the screen said “Saved”. Kids retained approval after cancel. | **Fix.** Dismissal reproduced the revert. Accepting changed three approvals to zero in Group and Kids. The post-cancel case stays open. |
| M03 · A | Iris inherited Dear Nora after both were removed and re-added. | **Block.** Reproduced at Address. A survivor becomes the default and the guard misses a first-row mismatch. No payment attempted. |
| M04 · B | A second tab silently retained an obsolete selection. | **Block.** Kids returned a new $27 quote for three after the server recorded zero. Reservation and payment remain untested. |
| M05 · E | Fit 1× clipped THANK YOU in portrait and landscape. | **Verify.** Four marked worker outputs retained edges. The browser, saved proof and trim remain open. Locate the first differing stage before changing crop math. |
| M06 · E | Style changed wrapping with approvals intact. Tailored Caps overflowed. | **Fix.** Wording approval and visual fit are distinct. Label both, rerun fit on style changes and invalidate stale visual acceptance. |
| M07 · E | Back imprint and city varied by studio. | **Keep.** Keep the founder-approved stationery mark. Compare the actual stock and format. Explain the Phoenix postmark separately. |
| M08 · F | Guest checkout appeared to require a Link account. | **Fix.** Separate optional Link enrollment from the SendMyNotes purchase. |
| M09 · F | Kids lost receipt email after reload. Destination was unclear. | **Verify.** A blank pre-reservation input and a lost confirmed destination carry different risks. Label and protect the chosen address. |
| M10 · G | Five rows appeared as four. Duplicate, ZIP and foreign fee messages conflicted. | **Fix.** Keep the ten-household zero-edit path. Make every row accountable with a specific reason and show the eligible $5 charge earlier. |
| M11 · E | Fallback handwriting, slow proof and preset crop tools weakened trust. | **Verify.** Check real load and failure time. Label approximations, hide inapplicable controls and retain work on retry. Full catalog redesign can wait. |
| M12 · H | Home underplays studios, timing, inside view, equipment and support. | **Split.** The chooser already links to Christmas. Prioritize clear paths, timing, real-pen explanation and support. Schedule the larger interactive preview separately. |
| M13 · H | Christmas cards and Christmas thank-yous are easy to confuse. | **Fix.** Different occasions need distinct intent and estimates. Avoid unsupported holiday deadlines. |
| M14a · F | Pay enabled once fields loaded, before entering a card. | **Verify.** A ready form can allow an attempt. Require visible validation and duplicate protection. |
| M14b · B | Waiting (0) hid every selected row while the total stayed $87. | **Fix.** Filtering should preserve selection and explain what is hidden. |
| M14c · C | Browser Back left Wedding and Kids. Forward recovered. | **Verify.** Browser history can leave an entry page. Protect the draft, selection and checkout on return. |
| M14d · D | Quick navigation clipped the active name. | **Fix.** Make the current person distinguishable while typing or approving. |
| M14e · D | Personal closing lost a newline and still said Using shared note. | **Fix.** Preserve multiline personal closings and check all overrides for the badge. Treat a changed mailed message as a blocker. |
| M14f · E | Kids designs changed during the session. | **Verify.** Portrait and landscape use different presets. A mid-session deployment remains unproven. |

### Gemini · code review

| ID · work | Feedback | Response and next action |
|---|---|---|
| G01 · F | Billing name defaults to the recipient. | **Fix.** Code supports this risk. Leave billing blank unless a payer supplied it. |
| G02 · F | One mobile preview appears beside the total for several cards. | **Fix.** The full list exists elsewhere. Label one preview and show the order count beside the full total. |
| G03 · D | First-edit confirmation can miss a later shared signature change. | **Fix.** The first dirty transition can undercount. Recompute the total affected recipients from effective field changes. |
| G04 · H | Career leads /send. Structured data promises 2–5 transit days without handling. | **Split.** Correct or omit inaccurate structured estimates now. Personal-first ordering fits the brief. Defer the full directory redesign. |
| G05 · E | Stock, font IDs, labels and sender branding may conflict. | **Split.** December composer evidence includes Anita and Caitlin. Confirm current mapping. Vellum is a working spec. Keep the back imprint and audit sender metadata separately. |
| G06 · E | HEIC support and fallback were reported absent. | **Verify.** JPEG-copy guidance exists. Actual camera-roll conversion and browser recovery remain unverified. |
| G07 · J | Missing initial flag on /send could change tagged visitor behavior. | **Verify.** The code difference alone cannot prove a visible flash or a lost attribution. Keep flag decisions independent. |
| G08 · E | Only three Kids presets, possible balloon mislabel and limited landscape art. | **Split.** Orientation explains two names. Check actual displayed assets now and backlog additional themed art if mappings pass. |
| G09 · G | “Mr. and Mrs.”, suffixes and compound surnames can produce weak greetings. | **Fix.** Offer reversible bulk suggestions for clear names. Keep uncertain parses pending with inline edits. Respect the supplied greeting. |
| G10 · B | Tab storage can win over the saved server selection. | **Block.** The $27 stale quote confirms the risk. Use the same repair as M04. Focus refresh alone leaves races. |
| G11 · H | Holiday cards lack a pre-Christmas arrival cutoff warning. | **Fix.** State the risk of arrival after Christmas. A precise cutoff requires verified operational evidence. |
| G12 · I | An admin preset still uses $6.50 at 100 cards. | **Verify.** An intentional private offer can coexist with $710 public pricing. Identify owner and terms before changing it. |
