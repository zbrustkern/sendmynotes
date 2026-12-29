# Sprint 0052 review decisions

## Planning record

Direct Codex synthesis of the [intent](SPRINT-0052-INTENT.md), prior Gemini review, founder clarification and offline reproductions. The default paired CLI workflow was unavailable. The bundled ledger reads a different format and reported zero entries. Append only to the repository's existing JSON ledger in the isolated planning worktree. No release, implementation or supplier test approved.

## Decisions

- Keep per-card submissions while waiting. One basket at a time is a real candidate at low volume. The critical issue is what remains at the supplier after an interrupted operation. Do not assume the API has one global basket, an isolated basket, one authorization or an atomic submission.
- Use authenticated studio events to expedite a read. Current regression coverage expects a studio event alone to leave the record unchanged. Reuse one verified transition to avoid teaching two code paths how to interpret supplier status.
- Reproduced two independent polling failures. The first 15 completed parents can hide the sixteenth. Fifteen failing lookups can consume 45 calls across three passes. Filtering out mailed parents only fixes part of this.
- Preserve the 24-hour hold at 11. Alert receipt for a studio incident does not establish delivery of a pricing alert. An unacknowledged pricing email does not extend the hold.
- A one-minute timer does not guarantee 20 starts an hour. With two-second responses and fixed wakeups, 182 seconds rounds up to 240. The full route also reconciles payments, reviews and refunds. Measure that cost before changing schedules.
- Keep refund allocation and promotion economics in the sprint as executable safety checks. Changes to eligibility or minimum contribution need separate review. Existing saved plans already exclude promotion stacking. Never let missing supplier capability become a reason to relax an existing money or mailing safeguard.
- A successful limited trial would support the observed size and cadence only. There is no evidence-based automatic jump from six cards to a 250-card marketing promise.

## Baseline verification

At `7dff7da` the existing large-order, wedding-dispatch, wedding-fulfillment-review and handwrytten-pacing suites passed with isolated mock storage and outbound networking blocked. Their coverage does not prove the new acceptance cases. The [review worksheet](../evidence/SPRINT-0052/REVIEW.md) records proposed proof separately.
