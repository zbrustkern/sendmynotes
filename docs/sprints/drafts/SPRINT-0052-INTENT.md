# Sprint 0052 intent — Reliable fulfillment on the current account

## Seed

Plan the fixes identified after the three-card founder test. Assess readiness for a real large order. Keep the paid details locally until release, and evaluate whether one exclusive worker could submit a paid basket without involving concurrent shoppers.

## Pyramid index

**L0** — Make the next paid order observable and recoverable without duplicating mail.

**L1** — Ensure mailing evidence reaches the right card, keep work moving after failures, and protect existing payments, release rules and receipts.

**L2** — [Context](#context) · [Success criteria](#success-criteria) · [Decisions](SPRINT-0052-MERGE-NOTES.md)

## Context

- Production base `7dff7da`. The live three-card proof finished supplier acceptance after two controlled recoveries. No sustained three-minute run has been demonstrated. Preserve the existing deadline on any in-flight work.
- Sprints [0048](../SPRINT-0048.md), [0049](../SPRINT-0049.md) and [0051](../SPRINT-0051.md) established operator visibility, acquisition evidence and supervised recovery. Sprint 0050 lives on the separate campaign branch.
- Follow the [canonical brief](../../CANONICAL_PROJECT_BRIEF.md), [product specifications](../../CANONICAL_PRODUCT_SPECS.md) and [incident runbook](../../WEDDING_INCIDENT_RUNBOOK.md). Keep founder proofs separate from acquisition.
- [Semantic index](../../SEMANTIC-INDEX.md) unconfigured. No chapter ledger. Used the production source, existing tests and the [batch decision](../../proposals/2026-12-29-handwrytten-batch-decision.md).
- Studio dispatch and status live in `lib/wedding/dispatch.ts`. The supplier webhook spans several order shapes. Personal queue recovery, polling and pricing alerts require distinct evidence.

## Constraints

Paid and eligible first. Preserve the 11-card threshold, 24-hour review, pay-as-you-go capability, 180-second minimum, existing prices, one receipt and both disabled reissue controls. Plan only. No vendor requests, deployment or purchase as part of planning.

## Success criteria

A missed webhook, failing supplier lookup, personal worker crash or old completed parent cannot hide eligible work indefinitely. Prove progress with synthetic data. Retain operator evidence for uncertain attempts. Separate supplier-dependent decisions from work available now.

## Planning and open questions

The configured Claude Fable 5.1 and Codex GPT-6 Astra drafting workflow stopped at preflight because the Claude CLI was absent. Codex prepared this plan directly using the founder-supplied Gemini review. No new external review. The founder prefers a short-lived basket for exactly one paid batch. Determine the minimum supplier guarantees for that design, including recovery if the last response is missing.
