# Sprint 0040 release verification

Both patches shipped to staging and production on December 5, 2026 (Chicago time).

| Release | Implementation | Verification |
| --- | --- | --- |
| Confirmation and checkout recovery | `c31013d6065b14f1142521400bebbb850353a695` | Staging payment return and fresh-tab browser checks passed, then production served the release at 100%. |
| Indexed paid history | `c2b03a7acacd589b0498ab6ff1af002ce0658e5e` | Staging revision `sendmynotes-staging-build-2026-12-05-004` and production revision `sendmynotes-build-2026-12-06-001` served the writer at 100% before their indexed readers were enabled. |

## Checkout and confirmation

- The hosted staging payment return opened the private tracker. Closing the original tab before clicking the invitation still allowed a fresh tab in the same browser to recover the credit. A separate browser could not claim it. [Browser receipt](staging-browser.json)
- The staging source order was $9 in Stripe test mode. A domestic single quoted $7 and two cards cost $16 total. Replay produced one capture and the used credit could not be redeemed again. The same checkout passed after the indexed reader went live. All staging orders were held. [First checkout](staging-checkout.json) · [Indexed checkout](staging-indexed-checkout.json)
- Additional hosted browser scenarios used isolated session and pricing fixtures. Baseline attribution reached pricing, explicit regular-price selection survived reload, and discarding a draft cleared its note and addresses while recovering the browser offer. [Draft scenarios](staging-drafts.json)
- Focused local tests covered account switching and authenticated discovery and pricing, ordinary and suppressed invitations, bounded fast clicks, terminal eligibility responses, held intents, and the private redirect tracker. TypeScript, the production build and seven multi-send regression suites passed.
- One existing saved-artwork browser test timed out waiting for “Continue saved card” on both the prior storefront and this release. Recovery of that specific saved-artwork journey remains unverified.

## Paid-history migration

Production reconciliation examined all 64 order documents. The index represented 14 scoped identity keys and verification returned zero missing or stale entries, ambiguous records or unexplained differences. These counts describe stored records and keys. Staging verification after two further held orders covered 48 order documents and five identity keys, with zero missing entries or unexplained differences. [Migration receipts](migration.json) · [Reader rollback](paid-history.md)

After cutover, nine read-only checks per environment covered the storefront, all three studios, session and admin access, and public pricing. The regular domestic single quoted $9, and an unauthenticated credit request was rejected. Production checks created zero payments and zero mail. [Staging checks](staging-public.json) · [Production checks](production-public.json)
