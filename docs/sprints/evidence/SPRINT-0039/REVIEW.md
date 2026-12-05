# Sprint 0039 release verification

The staging candidate extends Sprint 0038 at `8373d38`. The production release includes the staged group, wedding, and kids’ birthday studio updates and the same-session personal card offer. The personal builder’s “add recipients” setting is independent of the three studios.

## Purchase and release checks

- Seven multi-send suites exercise checkout creation and recovery, price allocation, payment convergence, recipient presentation, held test orders, webhook replay, and fulfillment/refund behavior using injected adapters.
- All 27 multi-card studio suites passed. All five group-card proof checks passed with the Mac system fonts available.
- The second-card checkout regression follows a $9 baseline, a $7 domestic single, and a $16 two-recipient order. It exercises capture and single-use settlement. Session, restart and report regressions cover privacy, expiry, retries, first-paid history and operational versus reviewed financial evidence.
- An independent code review raised issues with confirmation timing, recovery after a lost checkout response, the original payment timestamp and later financial reclassification. Regression coverage and implementation changes address those paths.
- The umbrella test stops on the existing handwriting-size assertion in `staging-polish.test.tsx`. The older `root-auto-select.test.tsx` suite also has existing assertion failures. Both reproduced on the previous staging code. The root selection suite produced 44 passes and 8 failures on both revisions.
- The release uses held Stripe-test payments on staging. Production verification uses serving revision, public routes and read-only pricing or access checks. Apple Pay on physical Safari remains unverified.

## Hosted purchase evidence

The original guest browser completed a $9 Stripe-test payment and received the $2 offer. It quoted one domestic card at $7 and paid $16 for two domestic recipients. Replaying confirmation preserved the same capture. A fresh redemption and a session holding only the receipt link were declined. [Personal checkout results](staging-second-card-checkout.json)

Each of the Group, Wedding and Kids studios independently captured $18 in Stripe test mode for two approved recipients. All six cards ended in manual hold awaiting release. [Studio results](staging-studio-purchases.json)

## Design basis

Baymard's checkout study found the confirmation page a suitable place for a relevant additional offer once the buyer can verify the original purchase. Shopify's post-purchase UX guidance emphasizes clear prices and leaving the buyer free to move on. The design uses one optional invitation, states the mailed price, and shows the expiry without a countdown. The $2 amount is a commercial hypothesis. Customer repeat purchases and their contribution will determine how it performs. [Baymard confirmation-page research](https://baymard.com/research-articles/order-confirmation-page) · [Shopify post-purchase UX guidance](https://shopify.dev/docs/apps/build/checkout/product-offers/ux-for-post-purchase-product-offers)

## Deployment

Commit `313361b43f0079b58b2ffb1e5886d869c41e03b4` reached 100% of staging and production traffic on December 5. Nine public route, access and pricing checks passed on each environment. Production purchases and mail created by the checks were both zero. The older personal builder’s add-recipients switch was on in staging and off in production. Group, Wedding and Kids were independently available in production. [Staging rollout](staging-rollout.json) · [Production rollout](production-rollout.json) · [Staging checks](staging-public-checks.json) · [Production checks](production-public-checks.json)
