# Sprint 0046 · Execution record

## December 16 baseline

Read-only Firebase App Hosting and Cloud Run checks found production on build 2026-12-12-001 at 4523274 (100%, automatic dispatch), staging on 2026-12-16-002 at bc63e22 (100%, manual release, review mode, test publishable key). Remote main and staging matched. Public flags showed personal multi-send off in production and on in staging. Both showed international mailing off and the current personal experience on.

Production ReviewPanel initializes selection with the first 100 ready cards. The old personal note transition lacks the candidate body validation. The previous reviews flag uploaded placeholder risk. No customer order was inspected or attempted. The aggregate Chicago Dec 16 report through 18:07 showed zero captured orders. It does not measure sessions or exposure. Recommend preparing a separate small containment patch if live traffic or incidents warrant it. Do not deploy without a release decision.

[Register](REGISTER.csv) · [Earlier recheck](REVIEW-2026-12-16.md). Open gates include physical Safari and Meta browsers, isolated hosted test orders, evidence for real creative and independent rechecks.

## December 16 local checkpoint

**e7f7239 · Local only · Production HOLD · Paid placements HOLD for every route.** This commit contains the implementation and [Chrome scenarios](browser.cjs). The [sprint](../../SPRINT-0046.md) and [feedback register](REGISTER.csv) track unresolved decisions. No remote branch, deployment, payment, email, supplier order or campaign was initiated in this pass.

### Immediate production decision

The risk on 4523274 precedes this candidate. Prepare an isolated containment release if the combined candidate has to wait and organic traffic reaches these paths. Limit that patch to explicit studio selection, clearing unsafe restored choices, blocking empty personal bodies at entry and checkout, and excluding placeholder text in generated artwork if reproduced on the live revision. Preserve existing pricing, switch settings and in-flight checkout terms. Require isolated reproduction on the production baseline, negative tests, a rollback check and a release decision. Actual path usage remains unknown. A zero sales count cannot rule out exposure.

### Local checks

TypeScript (`tsc --noEmit --incremental false`), offline `npm run test:ci` including 34 studio test files, and a production-mode `npm run build` with a mock environment passed. Chrome ran on isolated local development data at 390 × 844 with synthetic senders, manual release and review mode. The browser script restricts browser traffic to loopback and allows only listed mutations and quotes. It needs an isolated mock app on 127.0.0.1 port 3177 and Playwright with Chrome. Use a fresh disposable data directory. [Browser results](chrome-results.txt) record the final run.

| Work | Failure or question | Result at the checkpoint | Evidence still needed |
|---|---|---|---|
| A · M03 | Iris and Nora exchanged greetings after remove and re-add. Dear Sarah bypassed the guard for Alex and Jordan. | The latter failed before the fix. The contract now finds both mismatches. Kindness & Support restored Iris’s greeting and warned for Nora in the original sequence. The checkout route rejects unresolved inheritance. | Reverse the sequence, undo, reload, and compare the accepted order for each person on the hosted revision. |
| B · M04 G10 | A second tab could quote $27 after another cleared three cards. | The first local run still showed three until refresh. After adding a cross-tab refresh signal, both tabs showed zero before reload, the server stored zero and the reopened tab made no fresh quote. Transaction and component tests reject stale saves, quotes, reservations, same-size swaps and writes after a partner reserves. Frozen retries keep their original batch. | Repeat a real two-tab lock and cancel in staging. Compare UI and frozen identities. |
| C · M01 | Start new appeared unresponsive. | All four studios returned a new empty project ID for clean entry and another after restore. Keep current preserved the Kids ID. The local Christmas redirect was checked separately for 307, path and campaign parameter, then opened at the allowed loopback origin. | Check hosted redirects, legacy saved work, 429 recovery, offline retry, double tap, Back and Forward, and Group versus Christmas switching. |
| D · M02 M14e G03 | Wording reverted and the shared badge ignored personalized closings. | Kids discarded and then saved a shared edit. Three approvals dropped to zero and the edit survived reload. The ten-card fixture covers two affected bodies and ten distinct affected closings overall. At bc63e22 the editor already used a two-row textarea. A two-line closing persisted through the API and reload with the body still shared and the badge personalized. | Repeat after cancelling checkout. Compare review text and the frozen order. The original cause of the collapsed newline remains unproven. |
| E · M05–07 M11 G05–06 | Fit clipping, handwriting evidence, proof delay and HEIC. | Both 1200 × 900 and 900 × 1200 charts retained four corners and the right-edge marker in both prepared formats. Added explicit proof acceptance, crop guidance and a bounded compose wait. Kept the imprint. Recorded the two Dec 1 composer observations separately from earlier font evidence and the working stock specification separately from SKU confirmation. | Trace the marks through UI and supplier proof. Check actual iOS Photos and rejection recovery. A passing worker test does not settle clipping. |
| F · G01–02 | Billing names and order summaries could mislead the payer. | The UI leaves the payer’s name for them to supply, distinguishes Link and receipt destination, and identifies multi-card scope. Local tests cover stale responses, receipt scoping, payment retries and hidden selections. | Verify actual Stripe fields, confirmed receipt destination, full totals and no-wallet fallback. |
| G · M10 G09 | File counts hid skips and mixed them with existing records. | Added per-row dispositions, prior-match preservation, ZIP guidance and international fee disclosure. The clean Kids paste added three named households without individual correction. | Repeat clean CSV, paste and XLSX including the ten-household file and five-row exception case. |
| H · G04 G11 | Both occasion schemas understated mailing time. | Both templates share handling of 1–2 and domestic transit of 2–7 business days. Holiday timing warns of possible late arrival. | Inspect rendered structured data and copy on both hosted templates, tagged links and holiday paths. |
| I · G12 | Price continuity and old orders. | Offline checkout tests cover every quantity to 250, rejection at 251, a 250-card mock order, and historical terms. The admin $6.50 option is a private offer control. Public pricing is unchanged by this sprint. | Verify plan eligibility, receipts, hosted settlement and decline, refunds, tracker, operator views, alert and rollback. |
| J · G07 | Campaign landing state and purchase measurement. | Both occasion templates now receive the initial feature flag. | Inspect campaign URLs with actual creative, device browsers, wallets, consent and deduplication. No spend approved. |

**Compatibility decision.** An older unfrozen studio selection without a version requires the sender to select recipients again. It cannot authorize a new quote. Existing frozen checkouts retain their terms. Keep this behavior visible in returning-user tests.

### Test references

- Personal checks live in `tests/multi-send-contracts.test.ts`, `tests/multi-send-checkout-route.test.ts` and `tests/personal-checkout-review.test.tsx`.
- Studio checks include `tests/wedding-checkout.test.ts`, `tests/wedding-review-selection.test.ts`, `tests/wedding-writing-review.test.ts`, `tests/wedding-import-template.test.ts`, `tests/wedding-artwork.test.ts` and `tests/wedding-marketing-readiness.test.ts`.
- The register records only the scope tested in each row. No row has independent sign-off. See [remaining dependencies](../../drafts/SPRINT-0046-BLOCKERS.md).
