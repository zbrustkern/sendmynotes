# Sprint 0039 release verification

The staging candidate extends Sprint 0038 at `8373d38`. The production release includes the staged group, wedding, and kids’ birthday studio updates and the same-session personal card offer. The personal builder’s “add recipients” setting is independent of the three studios.

## Purchase and release checks

- Seven multi-send suites exercise checkout creation and recovery, price allocation, payment convergence, recipient presentation, held test orders, webhook replay, and fulfillment/refund behavior using injected adapters.
- All 27 multi-card studio suites passed. All five group-card proof checks passed with the Mac system fonts available.
- The second-card checkout regression follows a $9 baseline, a $7 domestic single, and a $16 two-recipient order. It exercises capture and single-use settlement. Session, restart and report regressions cover privacy, expiry, retries, first-paid history and operational versus reviewed financial evidence.
- An independent code review raised issues with confirmation timing, recovery after a lost checkout response, the original payment timestamp and later financial reclassification. Regression coverage and implementation changes address those paths.
- The umbrella test stops on the existing handwriting-size assertion in `staging-polish.test.tsx`. The older `root-auto-select.test.tsx` suite also has existing assertion failures. Compare against unchanged staging before attributing either to this release.
- The release uses held Stripe-test payments on staging. Production verification uses serving revision, public routes and read-only pricing or access checks. Apple Pay on physical Safari remains unverified.

Rollout and hosted checkout evidence is collected after the Git revision is created.
