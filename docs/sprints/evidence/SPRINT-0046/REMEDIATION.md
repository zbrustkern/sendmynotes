# SendMyNotes release review and remediation plan

**December 15, 2026 · Revision 3 · Founder decisions incorporated · Execution plan**

**Hold the combined release. First check the current production revision for recipient resets and empty notes.** A sender who chose one $9 card returned from checking the wording to find 11 cards selected for $82.50. A different reset added a recipient while **lowering** the price. A total check alone will miss this. The sender's chosen recipients, approved words, artwork and final price must survive every trip through Review.

All three reviewers recommend a hold. No reviewer submitted payment. The reports establish exposure to unintended orders, with no evidence here of an actual mischarge, printed defect or misdelivery. The decisions below set the scope for implementation. Production release still depends on acceptance evidence.

### Founder decisions for this release

> **$9 each for the first five cards in an order. $7 for each additional card. U.S. mailing included.**

Apply the rule to **1–250 cards in a single studio checkout** across Wedding, Kids’ Birthday, Christmas and Group. For example, **12 cards cost $94**, saving $14 compared with 12 regular $9 singles. Show the total when the sender chooses a quantity. Replace the four-tier table with this explanation and a live estimate.

**One combined release.** Include the pricing update with R1–R6 and the four mobile fixes. Fix the personal household-address loop in R5. Keep the existing outside-back imprint visible in the proof. The [pricing workstream](#studio-pricing-and-rollout) retains per-checkout pricing, personal builder rates, valid saved rates and existing payment amounts. Refund allocation and handling a saved rate above the new regular price are implementation proposals flagged below.

| Decision | Recommended action |
|---|---|
| Existing production | Check the serving revision, enabled routes and switches against the selection and empty-note paths immediately. The December 12 main snapshot contains both the Review initializer and permissive single-note storage. Reproduce privately on that revision with synthetic data. If exposed, prioritize a narrow fix independent of the combined rollout. If unsafe checkout cannot be contained, pause affected purchase entry points while preserving paid-order recovery. |
| Combined candidate | Require R1–R6, pricing, 250-card capacity and mobile acceptance on the same candidate. R5 must pass with personal multi-send enabled in testing. Preserve the production switch setting until separately authorized. The existing large-order and claims checks still apply. |
| Christmas and other promotion | Hold new traffic until the actual destination, return path, price and target browser pass. Check Christmas first. Keep Wedding paid acquisition, any new offers and personal multi-send enablement separate from this decision. |
| Sequencing | The review recommended two releases to reduce billing risk. The founder chose to include the price update. Keep separate changes and rollback controls, then test and release them together. A failed gate holds the combined candidate. Immediate containment of a verified live safety defect remains independent. |

### What must pass

| Gate | Owner | Evidence required |
|---|---|---|
| [R1](#r1--preserve-the-intended-order--checkout-engineer-first) | Checkout | The same people, pricing version and quoted amount survive Back, refresh and resume. |
| [R2](#r2--stop-incomplete-and-unintended-messages--personal-builder-and-studio-engineers) | Builder and studios | Empty notes, unfinished recipients and unresolved placeholders stay out of payment. Errors appear where the sender can fix them. |
| [R3](#r3--make-ordinary-lists-reviewable--import-and-writing-engineers) | Import and writing | Common family greetings can be confirmed in bulk. Shared review displays the chosen handwriting. |
| [R4](#r4--preserve-drafts-and-prove-the-selected-front--project-and-artwork-engineers) | Projects and artwork | Upload controls open in view. The approved front and existing outside-back imprint survive recovery. |
| [R5](#r5--separate-household-cards-safely--personal-multi-send-owner) | Personal multi-send | Two distinct people at one address can reach a confirmed $18 review without a retry loop. |
| [Pricing](#studio-pricing-and-rollout) | Product, checkout and finance | All four studios support one checkout for up to 250 cards at the new rates. Historical orders, valid locks and existing payments retain their terms. |
| [R6](#r6--reconcile-checkout-and-timing--checkout-engineer-and-release-operator) | Checkout and operations | The mobile list and full-width payment form show the actual selection, final charge and timing. A retry produces one held test order. |

## What the three reviews establish

**M** means Muse, including the fix pack as one review. **G** uses Gemini's F-numbers. **A** uses Astra's full 29-finding report, including item 29 on upload privacy. The scores are judgments on different journeys. There is no defensible combined score, conversion forecast or delivery estimate for this work yet.

| Review | Score | Evidence and limits |
|---|---:|---|
| M | 4/10 | Three desktop passes at 1920 × 959 with saved projects, JPG, paste and five-row CSV. Strong evidence for return and edit failures. Fresh samples and phone layouts were outside this test. |
| G | 5.2/10 | Chromium at 390 × 844 with touch and a Safari user agent, plus 1440 × 900. Fresh entry, import, field visibility and creation limits. After the 429, Christmas and Group workspaces were samples. |
| A | 5/10 | Chrome desktop and phone emulation, synthetic files, all six purchase paths to Stripe. Repeated subset tests and screenshots across all four studio entries. Kids' *refresh repeat* stopped at Review. |

**Evidence baseline.** The December 15 phone review (`MOBILE-REVIEW.md` in the original run archive) records staging build 007 at `e944c56`. The working checkout predates it. Source references below use that pinned candidate. No reviewer supplied an immutable build ID for each pass. The earlier held payment tests (`STAGING-48c5467.md` in the original run archive) were on `48c5467`. They do not certify these navigation paths or the next build. The [main snapshot](https://github.com/zbrustkern/sendmynotes/blob/4523274a8f95d0a0665d944ef77fa60002fd8720/components/wedding/ReviewPanel.tsx#L300) is evidence of code overlap only. Live production was not checked for this synthesis.

Preserve the working parts. Keep the $9 mailed single, four-step structure, envelope proof, recoverable drafts, greeting mismatch warning, import mapping, fictional tour and explicit approval. Retest the reported December 14 fixes for staging labels, two-recipient previews, Christmas redirects, Greeting name mapping, state retention, quotes and distinct Wedding sample notes.

## Where the advice collides

| Question | Conflicting evidence or advice | Resolution for this release |
|---|---|---|
| Should Review select everyone? | M favors “Send all” as the default. A01 shows how that can undo a deliberate exclusion. M also saw 13 estimated and 11 locked. | Make selecting all an explicit action. Restore the exact subset, including none. Label list size separately. The active batch controls every payable figure. |
| Did a blank order go through? | M and G03 saw empty steps advance. A03 reached Stripe with a blank single. M saw “Needs note” in studios. | Block empty singles at entry and checkout. Keep studio drafts editable and prove unfinished rows cannot be quoted or bought. No new blank-inside option. An approved starter can be intentional. |
| Is import blocked? | G01–02 could not confirm in Words. A02 recovered through ten individual People edits. M's file mapped an explicit Greeting name. | Require a practical path for ordinary files missing both fields. Offer reviewed country and greeting suggestions in bulk, with edits in Words. Keep ambiguous rows pending. Defer the larger importer redesign. |
| Defaults versus privacy and accuracy | G proposes automatic US and greeting approval. M wants warnings on duplicates but separate household cards allowed. | Show proposed defaults and affected rows before committing. Preserve explicit countries, full notes, couples and international addresses. Distinguish duplicate identity from shared street address. |
| Is the upload corrupted? | M saw “Their party drawing…” on a restored upload. [Earlier flat-color checks](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/docs/sprints/evidence/SPRINT-0045/DEC14-QA.md) found no added pixels. A20 saw a previous design still actionable after upload failure. | Treat the discrepancy as a release test. Compare original pixels, live overlay, proof, saved master and order reference. Never infer printing from a screen or clear restored drafts based on a clean upload. |
| Remove locks and proof review? | M wants editing after checkout. G09 proposes auto-save and automatic fill. A19–21 show proof visibility, contrast and crop risks. | Save draft progress separately. Keep explicit proof acceptance, reversible Fit/Fill and orientation, and an immutable checkout. Offer safe cancellation before editing. Never crop silently. |
| Start fresh or preserve the draft? | M encountered a return-link requirement. G05 hit a daily limit. All value persistence. | Provide recoverable projects and a clear choice. Christmas remains a Group occasion with separate draft identity. Avoid creating server projects just to view examples. Keep abuse controls and private access checks. |
| Keep approval after signing? | M suggests preserving approval for sign-off edits. A06 saw the active recipient disappear offscreen. | A changed signature changes the message. Warn with the affected count, invalidate only changed approvals, keep the recipient visible and approve the persisted version. |
| Enter through design or words? | M prefers design first. G likes occasion deep links to Note. A12 could skip the unseen starter. | Keep the deep link with the chosen artwork, Change cover and actual text in view. A complete starter can advance unchanged in one tap. Use no extra checkbox or modal. |
| Change price tiers? | G10 proposes caps, marginal pricing or a sample credit. M and A15 favor visibility. | Replace the [existing all-card rates](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/docs/CANONICAL_PRODUCT_SPECS.md#group-senders--november-30-2026) for new regular studio orders with one graduated discount after five. Each additional card increases the ordinary base total by $7. Keep clear totals, drop threshold nudges and leave sample credits out. |
| Require email and prioritize wallets? | M wants universal receipt email and Apple Pay first. G retains optional single email and proposes studio wallets. A26 reports competing prompts. | Keep guest checkout, optional ordinary single email and required studio receipt email. Explain optional Link separately. Show available methods only. Native availability and completion remain unverified. |
| Are styles, branding and samples inconsistent? | M saw two styles, a back imprint and old names. G16 counted four and six styles and saw no brand confusion. A28 found fictional examples helpful. | Check route, orientation, flags and clean versus restored state. Preserve intentional demo identities. The founder confirmed keeping the imprint visible on the outside-back proof. Keep sender-facing copy personal and SendMyNotes-led. Never delete a real sender's text by matching names. Verify font IDs before unifying labels. |

## Work in release order

1. **Baseline and containment.** Record the actual production and staging revisions and switches. Verify the two live-risk paths on the matching build with synthetic data. Capture failing tests for clean, restored, legacy and open-checkout fixtures. Do not test with live payments or fulfillment.
2. **Contracts first.** Agree on the R1 selection snapshot, quote version, 250-card validation and payment cancellation states before changing consumers. Keep historical fixtures. Build the dual-version readers before enabling new quotes.
3. **Implementation ownership.** Checkout owns ReviewPanel, pricing, limits and R1/R6. The personal builder owner takes R2/R5 and the occasion-page investigation. The studio owner takes R3/R4 and the shared mobile styles. Finance verifies the new quote against promotions, refunds and historical records. Coordinate shared-file changes with the named owner.
4. **Integration.** Merge isolated changes into one candidate. Run both pricing versions, the capacity tests, the four mobile checks and the release checklist. Attach evidence before the release decision.

### R1 · Preserve the intended order — checkout engineer first

**A01, A15, A23, M P2-6/7, G10–11.** [ReviewPanel](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/ReviewPanel.tsx#L322) starts with the first 100 ready rows selected. [WeddingWorkspace](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/WeddingWorkspace.tsx#L945) mounts it only at Review. This explains why entering a return address on the same screen could pass while leaving and returning fails.

Keep the audit evidence intact. Replay the original prices on legacy fixtures. Use the final column for fresh regular domestic orders under the new schedule.

| Astra's regression case | Original choice | Observed reset | New expected after Back and reload |
|---|---:|---:|---:|
| Group → Words → Review, unchanged | 1 · $9 | 11 · $82.50 | Same 1 · $9 |
| Wedding refresh | 9 · $81 | 10 · $90 | Same 9 · $73 |
| Kids refresh | 1 · $9 | 2 · $18 | Same 1 · $9 |
| Christmas refresh | 4 · $36 | 5 · $45 | Same 4 · $36 |
| Group refresh | 10 · $90 | 11 · $82.50 | Same 10 · $80 |

- Persist the explicit selection by project and authorized editor outside the panel. Distinguish never chosen, cleared and restored. For missing or stale state require selection again. Never add newly ready rows. Explain unavailable or revised rows and require reconfirmation before paying.
- Bind quote, checkout and any resumed batch to the same recipient IDs, revisions, approved content, proof and payable amount. Reject stale changes server-side. Show the locked set on resume. After cancellation return to that subset. Keep receipt entry through ordinary Back navigation within the private session.
- **Pass** all five cases through payment setup. Compare exact IDs through the held order fixture, including a same-count swap, Clear → reload, filters, changed eligibility, concurrent edit, 101, 120 and 250 ready and a second project. No hidden additions, mixed totals or silent substitutions.
- **Browser history test with R4.** From the mounted Stripe form, use the browser’s Back button and iOS swipe-back as well as the app’s Back control. Exercise Forward, reload and a restored tab. A return to the project must show the same subset, price and visible checkout state. If browser history leaves the site, verify re-entry. An open checkout offers Resume or Cancel and edit. A pending payment reconciles before editing. No hidden lock, duplicate payment or unexpected selection.

### R2 · Stop incomplete and unintended messages — personal builder and studio engineers

**M P0-2, P1-10, P2-1/3/4, G03–04/18–19, A03–04/12/17–18/24.**

- In [personal entry](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/app/preview/entry/client.tsx) and [checkout creation](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/app/api/checkout/create-intent/route.ts), validate a non-whitespace body before advancing or creating payment, including restored, direct-step and alternate payment paths. Send structured fields for validation where only composed text exists. Greeting and signature stay optional. Remove template tokens at their source and catch unresolved known tokens on resume. Preserve typed line breaks and deliberate wording.
- **Occasion entry.** At 390 × 844, open `/send/thank-you/kindness-and-support` in a clean session. Compact the SEO header so the actual editable note is visible immediately. Remove bracketed template fields at the source across all occasions. Leave the optional sign-off empty with a visible prompt. One tap on Continue accepts a complete unchanged starter. Clearing the body blocks progression. Preserve saved personal text.
- Show the complete greeting in one editable field or clearly label the name-only field. Typing or pasting “Dear Iris,” must produce that line once in both builders. Keep the existing wrong-recipient warning. Show the selected artwork, inside, every recipient and personal return address before payment.
- Use persistent labels and field-level errors. Focus and scroll to the first invalid field above the keyboard and sticky bar. Clear errors on correction. Test both the occasion failure G04 and A24's successful name prompt. Preserve the explicit single-card deferred-address flow and its dispatch hold.
- **Pass** empty, whitespace, greeting-only, placeholder, invalid US ZIP, no recipients and missing sender cases, including direct API attempts. A blank form creates no row. A partial draft is visibly incomplete. [Studio readiness checks](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/domain.ts#L80) already require wording, identity, address and current approval. Prove only eligible, non-sample rows enter a batch. A valid subset can still proceed.

### R3 · Make ordinary lists reviewable — import and writing engineers

**G01–02/18, A02/06/16/29, M P1-2/3/4.** [Import preview](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/WeddingListImport.tsx#L296) applies the country choice to incoming rows. [People](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/PeoplePanel.tsx#L54) treats a supplied inside name differently from an envelope name.

- **Manual entry defaults to United States** for a new domestic recipient, with an obvious editable country selector. Switching country preserves compatible data and revalidates region and postal code. Do not reset an existing or supplied country. For imports, preview missing-country rows with valid U.S. state and ZIP as a group. Offer the same confirmed correction for previously imported rows. Separate address, greeting and duplicate counts.
- **Greeting rules.** Prefer an explicit greeting or inside name. Keep a complete imported message intact. Otherwise suggest the following lines beside the original envelope names for one bulk confirmation, with individual edits in Words. Preserve the printed names exactly. Do not infer gender or a missing partner’s name.

| Envelope input | Editable suggestion | Review |
|---|---|---|
| Hannah & Sam Brooks | Dear Hannah & Sam, | Bulk |
| Aunt Clara Jenkins | Dear Aunt Clara, | Bulk |
| Mr. & Mrs. David Rivera | Dear Mr. & Mrs. Rivera, | Bulk |
| The Brooks Family | Dear Brooks Family, | Bulk |

Reserve individual review for missing or conflicting identities, malformed names or a proposed greeting that cannot safely preserve the addressees. Offer the full envelope label as an editable fallback. An ampersand, honorific, family label or kinship term alone never blocks bulk review. Confirming greetings does not approve the finished notes.

- Match stable row IDs for updates. Warn on normalized name plus full address matches across manual, paste and files. Preview changes before applying. Never merge by street alone or overwrite personal wording, approvals or paid rows on reimport.
- Pin the active person and proof when advancing. Warn before shared edits reset approvals. Flush pending saves, refresh counts and reject approval against a stale revision. Recheck immediate and delayed sign-off edits.
- **Mobile gate 1 of 4.** In [WritingPanel](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/WritingPanel.tsx#L635), use the individual preview’s `handFont(p.handwriting)` and readable styling for each expanded shared note. Verify at 390 × 844 with two styles, long lines and a multiline sign-off. Retain exact text, wrapping, accessible fallback and the same approval content. No default blue monospace or claim of exact physical fit.
- **Pass** CSV, XLSX and paste with ten clean US rows missing Country and Greeting, then explicit columns, mixed destinations, ambiguous households, existing rows and repeated files. Include all four family examples. Ten valid rows can reach approval without ten separate forms. Selecting all ten gives $80, selecting six gives $52. Repeating the file adds zero unintended envelopes. An unresolved exception stays out of the quote. Repeat with 250 eligible rows through selection and quote. A 251st row must trigger a clear correction before committing, with no silent truncation.

### R4 · Preserve drafts and prove the selected front — project and artwork engineers

**M P0-1/3/4, P2-5/6/12, G05/09/20, A05/19–21/23.** Test these together. An old checkout or a failed replacement can make a stale front look like a renderer defect.

1. **Entry and limits.** From home, occasion and each studio offer Continue or Start new with safe recovery of the prior draft, without mandatory email or link creation. Preserve guest access before switching. Keep private links, permissions and payment returns scoped to their original project. New Christmas starts with seasonal artwork and wording. Switching either way never changes the other list. Distinguish fictional tour data from edited projects.
2. **Quota.** [Project creation](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/project.ts#L88) counts sample creations toward five starts per device window. A separate network limit also exists. Use a read-only tour or reuse an untouched example. Keep limits on real writes. Handle 429 beside the triggering control with accessible resume and retry guidance. Treat an expected unauthenticated lookup quietly while retaining authorization on private reads.
3. **Safe edits.** Before accepting a replacement, show Resume payment or Cancel checkout and edit. Warn if canceling a legacy checkout changes the applicable price. Verify cancellation on the server before unlocking. Reconcile pending or uncertain payment first. Retire old payable references and requote after edits. Require review of any changed total. Keep unfinished work recoverable on reload within private retention rules. If an upload fails, show Retry or explicitly retain the old front. Disable acceptance while the intended proof is missing or stale. Repeat the browser-history sequence in R1 before and after cancellation. Confirm the editor is genuinely unlocked and a replacement upload survives reload.
4. **Artwork evidence.** Use a known clean JPG, a synthetic drawing, an image with baked-in text and a preset. Test untouched empty, typed, then cleared lettering, fresh and restored, across all four entries. Compare the input, crop, text layer, prepared bitmap, saved and reopened master, Review, payment thumbnail and frozen order asset locally. Verify Garden roses by asset ID and image. [Birthday balloons is landscape-specific](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/artwork-policy.ts#L153). Confirm both orientations.
5. **Mobile gate 2 of 4.** Put direct Upload your photo and Browse designs actions beside the front. Lead Kids with photo or drawing and Wedding with photo. At 390 × 844 open Change image, Crop, Format and Text. After each drawer mounts, scroll its heading and first usable control above the sticky bar, with focus and keyboard clearance. Return to the changed proof before explicit acceptance.
6. **Back proof.** Preserve “Aster & Blanche Press of Lake Forest, Illinois” on the actual outside-back proof and corresponding stationery. Check portrait and landscape in the editor, saved proof and Review. Keep the sender journey branded SendMyNotes. Retain any existing brief house-stationery explanation there without adding a new marketing message.
7. **Pass** start each studio after touring all four, trigger a controlled limit, return to an older project and edit after checkout cancellation. No loss, cross-project change, unexplained text or previous artwork accepted accidentally. If the original anomaly cannot be reproduced, record the exact fixture and comparison evidence. Keep any unexplained mismatching path held until isolated or corrected.

### R5 · Separate household cards safely — personal multi-send owner

**M P0-5, G17, A25.** A [confirmation UI](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/v3/MultiSendAddressEditor.tsx#L71) and [server check](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/app/api/checkout/create-intent/route.ts#L125) already exist. Trace pair acknowledgements through save, normalization, draft restoration and payment serialization. Map failures to named rows with edit or remove actions. Clear stale errors and invalidate authorization for changed pairs only.

**Pass** two distinct people at one address can explicitly confirm two cards for $18. Test reversed order, a third person, different units, an exact duplicate, edits and reload. No raw IDs, retry loop or automatic merge. Run the enabled path on home and occasion entries, then check that the disabled UI and API still respect the switch. Disabling the feature cannot substitute for fixing or testing it. Studio list checks still apply.

## Studio pricing and rollout

**Pricing gate · M P1-1/6, P2-6/7 and P3, G06/10–11/20, A01/10/14–15.** Product owns the rule and customer language. Checkout owns the quote and payment. Finance and support own reconciliation and exceptions.

### What changes for senders and the business

Orders of one to five cards cost the same. Orders of 6–10 get cheaper. At 11 and 12, parents and Christmas senders pay **$4.50 and $4 more**, respectively. A 100-card Wedding order rises **$60**. The founder chose the simpler schedule with these trade-offs. Lead with the exact total and compare any stated savings to regular $9 singles only. There is no evidence yet that demand will hold at these prices.

| U.S. cards in one order | Previous regular total | New regular total | Change for sender |
|---:|---:|---:|---:|
| 5 | $45 | $45 | $0 |
| 6 | $54 | $52 | −$2 |
| 10 | $90 | $80 | −$10 |
| 11 | $82.50 | $87 | +$4.50 |
| 12 | $90 | $94 | +$4 |
| 20 | $150 | $150 | $0 |
| 25 | $187.50 | $185 | −$2.50 |
| 26 | $182 | $192 | +$10 |
| 50 | $350 | $360 | +$10 |
| 99 | $693 | $703 | +$10 |
| 100 | $650 | $710 | +$60 |

**Beyond the old cap.** A 120-person list can go through in one $850 order. Under the audited cap, separate orders of 100 and 20 cost $800 at the old rates. Under the new rule that voluntary split costs $860. A 250-card domestic checkout costs $1,760. No one should have to split just because their list exceeds 100.

**Business check.** The December 5–15 production report through about 7 p.m. Chicago recorded three paid singles and zero paid studio orders. It cannot establish demand at either price. As a planning scenario, using the [observed $4.88 domestic single supplier charge](../../../CANONICAL_PRODUCT_SPECS.md) per card and [Stripe’s standard U.S. domestic card rate](https://stripe.com/pricing) of 2.9% plus $0.30 once per order, a $94 order leaves about $32.41 after supplier and processing costs. A $710 order leaves $201.11. These estimates exclude ads, support, replacements and other costs. Confirm actual batch costs and processing fees from the first paid orders before promising further discounts. Assume no supplier volume savings.

### Pricing contract

- **Ordinary studio checkout.** Count 1–250 distinct eligible cards explicitly selected together. In cents, use `900 × min(n, 5) + 700 × max(n − 5, 0)`. Count eligible international cards in the same quantity and add $5 per international envelope separately. Preserve the current inclusive tax treatment. Zero selected means $0 and no payment action. Never use project size, prior purchases or the last previewed person to set the rate.
- **Split orders.** Each new checkout restarts at $9 for the first five. Split only on explicit sender choice or a disclosed eligibility restriction such as mixing a saved plan and extra recipients. Show both totals before a sender splits a known list. Twelve together cost $94. Two orders of six cost $104. One paid test card plus 99 later costs $712 versus $710 together. The fictional tour stays free. Highlight the separate timing rule for orders of 11 or more. Do not auto-split a list or introduce a sample credit.
- **Personal builder.** Preserve the regular $9 domestic single and current $9 per card for personal multi-send where enabled. At six or more, show the potential studio saving for comparable eligible orders. For 12 domestic cards, personal costs $108 versus $94 in a studio. Offer a voluntary transfer with a fresh quote and review of any offer, eligibility or timing changes. Never silently switch products, lose personalization or imply every personal order qualifies.
- **Offers and saved rates.** Honor approved rates for their recipient list and term, including across payments. Keep mixed selections separate and prevent stacking a saved plan with a code. If a regular quote is lower than a saved rate, show both and allow the sender to choose the cheaper valid option without forfeiting the remaining agreement. Account for purchased recipients once. Treat this choice as proposed policy for founder review. Preserve existing valid offer terms and inventory version-specific codes before cutover.

### Customer touchpoints

| Where | Required behavior and acceptance |
|---|---|
| Home, personal and occasion paths, `/send`, [studio chooser](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/app/thank-you/page.tsx) | Keep the single-card $9 offer. Give studio links the same two-price explanation. Remove old “from $6.50” claims. Avoid “$7 per card” without the first-five condition. Preserve attribution and private draft boundaries on transfer. |
| [Studio examples](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/StudioExample.tsx), [landing and sample flow](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/WeddingWorkspace.tsx), [FAQs](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/profiles.ts) | Use one live calculator with mailing included. Christmas shows 5 for $45. Kids shows 5 / 8 / 12 / 20 for $45 / $66 / $94 / $150. Group shows 50 for $360 and Wedding 100 for $710 as selectable examples. Lead with the rule and let people enter their own count. State the 250-card maximum in the calculator and FAQs. Update the paid test-card comparison and separate free demos from payable cards. |
| Campaigns and discovery | Audit seasonal aliases, SEO titles and descriptions, structured data, social previews, landing assets, ads, email templates, support copy and terms for studio price claims. Update active materials together or hold the affected promotion. Keep historical records and unrelated personal discounts intact. |
| Card, People and Words | Show the rule and timing from step one. Before manual entry, paste or upload, show “One card per envelope. Send up to 250 cards in one order.” Respect remaining project capacity when adding to an existing list. Label any hypothetical list estimate. Once a selection exists, show its count and estimate separately from unresolved rows. Recalculate after address, country, import, removal or approval changes. Keep exclusions through Back, return links and device handoff. |
| [Review, sticky summary and Pay](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/ReviewPanel.tsx) | Lead with “12 cards · $94”. Expand to “5 × $9 = $45” and “7 × $7 = $49”. Optional “Save $14 compared with 12 regular $9 cards” applies to the ordinary base only. Hide zero savings, avoid double counting offers and remove next-tier prompts. Label any blended figure as an average. Show international charges, actual offer, timing and final Pay amount together. |
| Confirmation, receipt, tracker, history and support | Repeat the purchased count and frozen total. Provide the price breakdown, offer, surcharge, payment status and any refund consistently across screen, email, exports and admin. Preserve past amounts on reopen or resend. Never expose private recipient details on public links. |

### 250-card capacity gate

The [People screen](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/PeoplePanel.tsx#L297) and estimator already allow 250. Checkout and some downstream readers still stop at 100. Use the shared studio limit for both project and checkout capacity. Keep the two counts distinct.

| Owner | Required change and acceptance |
|---|---|
| Studio and checkout | Remove the 100-row slices, checkbox ceiling and old limit copy from Review. Explicit Select all ready must include every eligible recipient across filters and pages. Preserve a deliberate subset. At 250 ready, deselect recipients on both sides of row 100, reload and confirm exact IDs. |
| API and pricing | Align [request handling](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/app/api/wedding/checkout/route.ts#L30), [selection validation](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/checkout.ts#L69), [finance](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/finance.ts#L85), [promotion quantity bounds](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/promotions-v2.ts#L9) and admin quote previews. Check the current 32 KiB request limit with the largest valid 250-row payload, including offer data. Keep a bounded size guard with distinct size and count errors. Preserve individual campaign caps and legacy price agreements. |
| Payment and operations | Verify persisted quote size, payment metadata, timeouts and retry behavior at 250. With the current 20-card preparation chunks, exercise all 13 chunks, including interruption after 100 and before the last ten. Resume without duplicates. In isolated fixtures verify one charge, one parent, the 11+ hold, 250 distinct delivery records after simulated release, correct alerts, reporting and reconciliation. No supplier calls. |
| Post-purchase | Update the [receipt](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/receipt.ts#L59), [retention](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/retention.ts#L98) and [mock dispatch](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/mock-dispatch.ts#L147) limits. Test first and last cards, private history, public redaction, full and partial refunds, exports and admin counts. Preserve unrelated AI quotas, pagination, worker chunk sizes and personal limits. |

**Rollback constraint.** Install 250-capable readers and workers before accepting larger orders. Keep them in service if new sales revert to 100. Exercise recovery of a pending 250-card order after rollback without repricing or splitting it.

### Billing, migration and rollback

1. **Version the quote.** Replace the single-rate assumption in [studio pricing](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding-pricing.ts) and [line allocation](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/finance.ts) with a new schedule identifier and two quantity lines. Reuse the calculation in all estimators. Keep the server authoritative for [checkout](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/checkout.ts). Store the schedule, selected IDs and revisions, price components, offer, timing and total with the order. Reject stale or mismatched quotes before payment.
2. **Allocate cents predictably.** For refund allocation, I propose dividing the base amount evenly across selected cards in integer cents, with leftover pennies assigned by stable recipient ID. Retain the two price lines for customer explanations. Twelve cards allocate as four at $7.84 and eight at $7.83. Apply destination charges and valid offer allocations to the right cards. For approved refunds, return each affected card’s recorded net amount without repricing the remainder. Verify partial and full refunds sum correctly independent of sorting and retry order.
3. **Check admin and promotions.** Update [plan approvals](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/price-plan-admin.ts), [plan preview](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/admin/GroupPricePlan.tsx), [offer evaluation](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/wedding/promotion.ts), [offer simulations](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/lib/promotions-v2.ts) and published offer presets. Stop deriving a new flat lock automatically from superseded bands. Require explicit approved terms for future locks. Match eligibility, caps, usage and discount cents between preview, checkout, settlement and refunds.
4. **Cut over safely.** Before activation, update canonical pricing and operating guidance on the release branch to reflect these decisions. Deploy readers for both versions first. Preserve paid, held, pending and valid open checkouts on their original terms. Requote uncommitted drafts under the new rule, show any difference and require fresh review. Never alter a live payment amount in place. Test a stale browser against the new server.
5. **Monitor and reverse.** Release the schedule, copy and quotes together. Record pricing version, studio, quantity band, quoted and paid totals, refunds and reconciled costs without personal data. Review 6–10, 11–25, 26–99, 100 and 101–250 card outcomes separately. On a mismatch, stop affected checkout creation and revert new quotes and copy together. Retain both readers and compatible workers until pending orders, holds, receipts and refunds are reconciled.

## R6 · Reconcile checkout and timing — checkout engineer and release operator

**M P1-1/8/9, P2-8/9, G10–11/15/19, A09–11/14–15/22/26.**

- Use one selected-batch summary from the pricing gate. Distinguish ready notes from missing sender or receipt details. An ordinary sixth card adds $7. If an edit changes offer eligibility, show the reason and changed total before payment.
- **Mobile gate 3 of 4.** At 390 × 844 remove the fixed height and inner scrolling from the Review recipient checklist in [wedding.css](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/app/thank-you/wedding.css#L939). Scope the change to that list. Use normal page scrolling, whole names and accessible checkboxes. Keep the sticky count and total in sync. Test the first and last row of 11 and 250 recipients, plus selection editing from payment.
- **Mobile gate 4 of 4.** Give Stripe the available mobile content width in a single padded container. Put the server-confirmed total immediately above the fields. For 11 regular U.S. cards show “$87 total · U.S. postage and tax included”. Remove misleading pre-offer language. Itemize actual international charges or discounts. Verify no clipped fields or horizontal scrolling at 390 × 844, narrower widths and on physical Safari. Compare Chromium at different device pixel ratios with WebKit before attributing width issues to the host page.
- Show real preparation progress or an indeterminate state. Wait for payment fields to signal readiness. Disable repeat submission. Offer status recovery only for a real pending attempt. [Checkout calls](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/components/wedding/ReviewPanel.tsx#L409) include quote, preparation advances and payment setup. Trace action and batch before interpreting six requests as duplicates. Prove one payable intent and one held order under double tap, slow responses, decline, retry and interrupted return.
- Keep estimates consistent at entry, Review and payment. The combined candidate adds 24 elapsed hours **before** preparation for 11+ cards in one paid checkout, including personal multi-send. Show the applicable wait, estimated 1–2 business days of preparation and typically 2–7 business days of domestic transit. No holiday arrival guarantee. Verify actual configuration before publication.
- **Pass** every quantity from 1 through 250 against the pricing contract. Include 1 / 2 / 4 / 5 / 6 / 7 / 13 / 18 at $9 / $18 / $36 / $45 / $52 / $59 / $101 / $136. Verify every row of the comparison table for both versions. The new base total increases at every step. Specifically verify 100 / 101 / 120 / 249 / 250 at $710 / $717 / $850 / $1,753 / $1,760. Reject 251 at the UI and API before creating payment. Never silently take the first 250.
- **Pass** 11 ready with 10 selected at $80 and no extra day. Selecting the eleventh makes $87 and adds 24 hours before preparation. Personal 11 remains $99 before offers with the same timing rule. Twelve studio cards including two eligible international envelopes total $104 before offers. Test splits, valid locks, expired plans, codes, cancellations, retry, partial refunds and historical receipts. Compare displayed, quoted, authorized, captured and recorded amounts in isolated fixtures. Test 250 including two international envelopes at $1,770 and verify refund allocations sum to the captured amount.

### Single thank-you route investigation

**G23 · Personal builder owner, before release.** The [hub](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/app/thank-you/page.tsx#L94) links the specific single thank-you action to `/send/thank-you` and its generic footer to `/send`. Point generic single-card actions at `/`. Keep the specific thank-you action contextual and test the direct URL even if inbound links move.

Record cold and warm direct loads and hub clicks at desktop and 390 × 844. Measure response, DOM readiness, first usable card and successful navigation. Inspect a sanitized request trace through 30 seconds, then navigate away and check for repeated requests or timers that persist. The report saw DOM ready around 2.5 seconds and a 30-second network-idle timeout. That alone does not establish a leak. Fix a blocked journey or confirmed runaway requests before release. Document harmless background traffic and use an actionable UI assertion for the regression test.

## Smaller changes and follow-up

| When | Work and acceptance | Sources |
|---|---|---|
| With the fixes if independently tested | Link Christmas from home and `/thank-you` once safe. Keep `/christmas` for the Group occasion and `/occasions/christmas` for the seven single designs. Point single-card links to `/`. Check direct, tagged and restored entry. Remove actual test defaults from fresh projects. Preserve private drafts and labeled demos. | M quick wins, G06/20/22, A13 |
| Same window if low risk | Make mobile titles and totals readable. Use artwork titles, correct entities, singulars and plus signs, remove duplicate disclaimers, zero savings and empty wallet dividers. Replace spatial copy. Demote address-later, bind sender labels and prevent duplicated names. Fix any blocked or clipped primary action before release. | M P2-1/2/8/13, G08/12/14–15/17/19/21–23, A09/24–27 |
| First follow-up | Offer comfortable zoom, crop and contrast guidance. Show a compact open card and envelope, honest approximate handwriting and upload privacy guidance. Keep the new price and timing summary visible. | M P1-1/5/7, G08–09/11/16, A05/14/19–21/28–29 |
| Next usability pass | Keep one obvious next action. Simplify shared writing, import instructions, batching and return address entry. Tuck sharing, filters and collaboration away without hiding recovery. Lead `/send` with personal occasions, remove unsupported statistics and jargon, improve occasion scrolling, support links and studio-specific examples. Measure actual interactive delays before optimizing. | M P2-7/10/11 and P3, G07/13/19–23, A07–08/12/22–25 |
| Separate product decisions | Evaluate editable gift insertion, additional Kids designs, personal photo upload, unified verified styles, new wallets, navigation experiments and larger consolidation. Preserve custom artwork access. Personal multi-send repricing, a sample credit, mandatory email and intentionally blank cards remain outside this proposal. | M post-release list, G strategy, A ideal flows |

## Release checklist

- [x] **Scope recorded.** One release with the two studio rates, 250-card checkout, R5 repair and existing outside-back imprint.
- [ ] **Product and finance** record the schedule version and effective date. Resolve the proposed partial-refund allocation and cheaper-regular-price option for saved plans before cutover.
- [ ] **Product and finance** verify each customer touchpoint against the quote, including existing offers, admin previews and resumed checkouts. Search for stale studio prices, sample comparisons, structured data and threshold prompts. Preserve historical evidence and single-card offers. Rehearse cutover and rollback with both versions.
- [ ] **Engineering** records build, switches, test environment and per-gate results. Add regressions beside the existing wedding checkout, artwork, import, shared wording, rate-limit and multi-send suites. Run offline CI on the integrated revision. Use synthetic data, isolated providers and redacted evidence. Never run fulfillment scripts as an audit.
- [ ] **QA** repeats R1–R6 plus pricing and capacity on desktop and narrow Chrome/WebKit, fresh and returning. Cover `/`, `/send`, `/send/thank-you/kindness-and-support`, `/thank-you`, Wedding, Kids, Group and both Christmas entry types. Record expected versus actual recipients, approved text, artwork reference and price. Attach the four 390 × 844 mobile results, actual browser Back from Stripe and return, the 250-card recovery run, outside-back proof and the single thank-you route timing findings.
- [ ] **Device tester** repeats critical paths on physical iPhone Safari, then each promoted [Instagram and Facebook placement](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/docs/sprints/evidence/SPRINT-0044/REVIEW.md#physical-iphone-matrix). Check Photos, HEIC or a clear fallback, proof, keyboard, payment width and recovery. Record wallet presentation separately from completion. Hold unverified placements and wallet claims.
- [ ] **Operator** verifies test keys, review holds, disabled live dispatch and isolated outbound mail before any separately authorized simulated payment. Verify confirmation, receipt rendering, retry and reconciliation with no real send. Check the [large-order runbook](https://github.com/zbrustkern/sendmynotes/blob/e944c56ba559bf2766c5be5334aa7eec109ee7fa/docs/CLAIMS_AND_LARGE_ORDERS.md) for policy review, supplier eligibility, alerts, queue readers and rollback before including that change.
- [ ] **Release owner** records pass or hold for every required gate on the combined revision. On a recipient, proof, price, payment or privacy mismatch stop the affected path, preserve records and reconcile pending orders. Inventory active holds before rolling back workers. Monitor mismatches, unexplained 429s, import exceptions, stale quotes and payment retries by build using aggregate events only. A confirmed unintended order warrants immediate containment.

**Evidence to attach per gate** — revision, route, device, starting state, fixture, expected and actual result, redacted screenshot or assertion, owner and disposition. A clean happy path cannot close a failed return path.
