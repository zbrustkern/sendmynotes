# Sprint 0047 · Staging acceptance record

## December 19 release decision

Zeke authorized production from staging build `build-2026-12-19-006` at `6565a9b`. Only the production fee scheduler audience and release documentation differ from that candidate. The rollback baseline is `9e390c5` (December 18 build 003). Reconcile in-flight transfers before a rollback. Preserve existing coverage dates, selectors and financial facts.

- The cancellation access test failed before the fix and passed afterward. Non-payers and revoked payers cannot use the in-progress cancellation status to obtain receipt details.
- TypeScript, isolated CI and Chrome and WebKit checks passed. Hosted WebKit verified all four studios. Two simulated 503 responses on the deployed Christmas return screen retained the original checkout and offered retry without a reload.
- A fresh fictional two-card $18 staging reservation was canceled unpaid. The report showed one project start, one excluded test checkout, zero live checkout starts and zero purchases.
- Physical iPhone testing, live wallet completion and ad provider receipt remain unconfirmed. Deferred cleanup of empty transfer drafts remains an engineering follow-up. No campaign launch or paid placements were authorized.

## Earlier staging record


December 19, 2026 · [Plan](../../SPRINT-0047.md) · [Muse guide](../../../MUSE_STUDIO_MEASUREMENT.md)

Use staging base `169f0d4` for sprint changes and main `9e390c5` for the cumulative review. Confirm the candidate SHA, hosting traffic and `/api/revision` agree before replay. Production, ads, boosts and campaign routing remain on hold. The [worker notes](../../drafts/SPRINT-0047-BLOCKERS.md) describe an intermediate checkpoint. This record covers integration.

## Local checks

Local checks passed with `npm run test:ci`, `node_modules/.bin/tsc --noEmit --incremental false` and `git diff --check`. The wedding runner discovers all 40 wedding suites, including `wedding-sprint-0047`. The CI runner also explicitly runs `muse-capture-fee`. Run `tests/muse-studio-browser.cjs` on the isolated mock server with Chrome and with `WEBKIT=1`. The browser tests use iPhone 13 dimensions, intercept checkout responses and block external requests.

| Cases | Observed locally | Remaining limits |
| --- | --- | --- |
| T01–02 | One final slot across saves and transfer. The sixth signed-in transfer fails. A 65-second cancellation delay, expired lease, quota rollover and stale worker still converge on one destination. Artwork tests retain the reserved identity. | Inspect real distributed contention separately. The exact crash after offer release was not injected. A pending external action stays fenced for replay or operator review. |
| T03–04 | Conflict, rejected receipt and concurrent edits preserve work. Sample saturation leaves normal draft intake available. Tour previews stay local. | A crash immediately after save can lose a receipt. No loss rate assumed. A live capacity test was excluded. |
| T05–07 | Twelve stale backups expire and twelve valid backups remain selectable. The anonymous chooser returns 200 with zero database reads. A backup hint returns a path, label and action flag. POST rechecks eligibility. Wrong route, expiry, reconciliation, editor identity and revocation cases fail closed. Christmas recovery uses the occasion route. | Review the real full-list experience and saved link handoff in returning mobile browsers. A browser holds 12 backup sessions per studio cookie. Group and Christmas share one. |
| T08 | Both engines and all four studios passed tour Back, project steps, chooser, locked review, Back and Forward. Christmas retained the sender field on HTTP 429 and 500 and recovered on retry. Three paths canceled and Wedding simulated settlement winning the cancel race. One Back left the reopened review. | The first test attempt targeted a collapsed input. The corrected test opens the section first. A separate development favicon conflict was excluded from browser requests. Test physical gestures independently. |
| T09–11 | Consent, storage fallback, editor exclusion, nested field projection, reversed lineage order, test-only starts, bad captures and historical coverage were exercised. | A private handoff can leave subsequent attribution unknown. The 31-day read deadline still needs observation under real volume. |
| T12 | Missing, late, mismatched, duplicate, wrong-mode and timeout evidence, repair, six attempts and expiry exercised with fakes. Staging read-only Firestore probes for due work, cleanup and recent facts all returned 200 with empty samples. | No live Stripe lookup or payment. Unsupported `py_` evidence stays unknown. Verify the authenticated job separately without changing checkout switches. |
| T13–14 | Report fixtures reproduce $139 gross, 17 cards, cumulative counts 2 / 2 / 1, estimates $18.99 and $32.41 and verified $18.39 for the five-card fixture. Conflicting allocations block estimates. Re-read after refunds and won or lost disputes. | Verified contribution needs fee and invoice evidence. No paid customer or customer-level acquisition cost can be inferred from synthetic orders. |

The studio payment suites simulate confirmation and return handling for $45 and $94. Staging suppresses advertising. They establish payload behavior only. Wallet completion, provider acceptance and live attribution remain unverified.

## Staging handoff

- **Astra** — Match the serving revision and verify manual dispatch, review-only mode and test fulfillment. Check the protected social reader, chooser, tagged starts, mobile browser flow and fee-only scheduler. Never trigger dispatch or settle a real payment. Keep the fee worker separate from wedding reconciliation. If unhealthy, pause only `stripe-fee-reconciliation` in staging, retain evidence and investigate. Check safe aggregate logs for exhausted retries and stale work.
- **Gemini** — Review cumulative changes against main. Prioritize reservation expiry around provider actions, offer release and stale replay, consent withdrawal, scope and session revocation, paid classification and fee isolation. Report reproducible blockers against this revision.
- **Muse** — Use a unique synthetic tag per run. Compare before and after for sessions, one qualified start, one excluded test reservation and zero live sales. Reopen the same checkout twice. Confirm price, arrival estimate, seasonal resume, cancellation and explicit selection confirmation. Stop before payment.
- **Zeke** — Use the [tagged staging entry](https://staging.sendmynotes.com/christmas?utm_source=instagram&utm_medium=organic_social&utm_campaign=qa_s47_winter&utm_content=g04_reel) in fresh private Safari and both Meta browsers on a real iPhone. Tour twice, go Back, start, add two fictional names, reach $18, swipe back, resume, refresh and cancel. Repeat as a returning visitor.

Keep credentials, return links, buyer data, order references and payment identifiers out of evidence. Release requires separate approval.
