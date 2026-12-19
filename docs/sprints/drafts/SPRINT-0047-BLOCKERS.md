# Sprint 0047 execution-worker handoff

## Cross-owner integration

- `lib/wedding/resume.ts` exports `canResumeWeddingCheckout(tx, actor, project, canPay)`. The chooser and `weddingState().canResumeCheckout` use it. The actual checkout resume/status boundary in owner-controlled `lib/wedding/checkout.ts` must use the same eligibility rule (or an equivalent shared call) for pending checkout resume. Do not apply pending-only eligibility to settled receipt reads. The worker did not edit checkout.ts or checkout routes.
- New `tests/wedding-sprint-0047.test.ts` is automatically discovered by `node scripts/wedding/test.mjs`; register it in the explicit CI list owned by the primary executor.
- Expired pre-action claims are released in a bounded retention pass. Claims with external actions remain reserved and carry `recoveryRequired` for operator reconciliation. This pass requires the existing retention job to execute; no scheduler or external operation was performed here.

## Evidence and remaining acceptance

- Initial isolated regression exposed the old Christmas invite-path assertion, the old assumption that a failed artwork adoption has no destination identity, and start tests relying on a stale attribution fallback. Updated those assertions to preserve the new requirements. A later component regression caught unguarded browser history access; fixed it and reran selection checks.
- New deterministic fixtures cover a final-slot draft/transfer race, six checkout IDs under one account, canceled-transfer replay, a delayed 65-second cancellation reply with lease and quota rollover, stale worker fencing, receipt conflict/write failure, concurrent first work, collaborator/missing/denied/test attribution, sample saturation isolated from ordinary intake, anonymous chooser zero reads, expired/held payment hints, explicit backup recovery, and stale cookie cleanup.
- Browser execution was explicitly reserved to the primary executor. `tests/muse-studio-browser.cjs` now uses the consolidated chooser contract and includes tour Back. Chrome/WebKit T08 failed-save 429/500, cancellation/settlement and Next router behavior still require integrated execution; no browser pass is claimed.
- Full T02 crash-after-offer-release and T03 post-commit process-crash/revocation races are not exhaustively fault-injected by the new fixtures. Existing transfer, artwork, privacy, retention and selection suites remain part of regression. Keep these additional acceptance cases visible before promotion.
- Project-start receipts are optional post-commit writes with a two-second caller bound and one transaction attempt. A process crash between customer commit and receipt write can undercount; no stale reconstruction or pending analytics marker is introduced. Safe reason logs contain no identifiers.
- Sample capacity is independently bounded to six persisted samples per shard/hour across sixteen shards (at most 100 sample rows plus project/member/session and quota writes per sample); tours remain local. The independent network sample limit is six/minute. Production load suitability is unverified; no live calls were made.

## Final local verification

- `node scripts/wedding/test.mjs`: **40 wedding test files passed**, isolated disk mocks and deny-external-network guard.
- Subsequent focused reruns: `wedding-transfer`, `wedding-muse-start`, `wedding-sprint-0047`, and `wedding-review-selection` passed after their final relevant changes.
- `tsc --noEmit --incremental false`: passed after final changes.
- No browser execution, live calls, credential reads, external operations, installs, deployment, fulfillment scripts, git writes or subagents.
