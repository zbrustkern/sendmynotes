# SendMyNotes staging acceptance record

December 15, 2026, Chicago time. Application revision `3d22a133865f93eca6fb14b86cad8f75cf9b5fee` served 100% of staging traffic in Firebase build `build-2026-12-16-001`. Production was unchanged at `4523274`. Staging had both review flags enabled, the test publishable key, supplier test mode and manual release. Checks used fictional projects and a synthetic image. No payment was submitted, no email or invite was sent, and no supplier order was placed. Unpaid staging fixtures may remain.

## Hosted Chrome checks

| Path | Verified result |
| --- | --- |
| Four landing pages and studio chooser | At 390 and 1440 pixels, prices matched the new rule. Wedding showed $710 for 100, Kids $94 for 12, Group $360 for 50 and Christmas $45 for five. Opening a sample preview required no project creation. |
| Studio selection | Empty by default. Selecting all 10 Group cards quoted $80, 11 Wedding $87, 12 Kids $94 and 250 Christmas $1,760. After clearing and choosing only the last recipient, Words → Review, reload and switching to another project and back each retained one card for $9. Review used page scrolling at 390 px. |
| Wedding payment | The one-card quote and test payment setup agreed at $9. The payment form spanned 362 CSS pixels on a 390-pixel page without horizontal overflow. Browser Back returned to the chooser. Reopening Wedding kept the selected recipient. Editing stayed locked until server cancellation, then the card editor opened. |
| Wedding import | A pasted list with Name, Street, City, State, Zip and Gift produced reviewed greetings for a couple, an aunt and a titled couple. Shared preview used the handwriting font. One approval left all three ready. |
| Kids | A flat-color 1275 × 1650 JPG showed no lettering overlay when empty. After typing and clearing lettering, the prepared, saved and reloaded images each had zero pixels differing from the first pixel by more than two RGB values per channel. This fixture did not reproduce the audit's upload anomaly. |
| Kindness and Support | A blank body did not advance. A new card and reopening the prior tab draft restored the message. An incomplete address focused the name field in view. |
| /send/thank-you | Cold, warm and chooser navigation at both widths reached network idle. The earlier timeout did not reproduce in these six observations. |

## Automated checks and remaining release gates

TypeScript and npm run test:ci passed. The isolated checkout browser test needed an attribution mock and passed with it. Offline fixtures include same-household confirmation, invalid notes, preserved legacy checkout amounts and 250-card preparation, settlement, recovery and refund checks. The 250-card hosted check stopped at the quote. Saved rates act as ceilings. Existing offer terms still apply. Each ordinary studio checkout starts its own first five cards. Personal cards retain their original rate.

Keep production on hold for physical iPhone and in-app browser acceptance, HEIC, wallets, test decline and payment recovery through receipts, and further proof comparisons with the original artwork if available. Verify active offers, external campaigns and operational rollout before production. No changes were made to live ads or production feature flags. The existing production source contains the old selection and blank-note paths. Avoid rolling back to a reader that cannot interpret the new frozen quotes.
