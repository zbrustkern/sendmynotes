# Sprint 0051 intent — Reliable studio fulfillment

## Seed

“Okay please task a subagent to plan a sprint for 1.” Priority 1 covers supplier diagnostics, operator alerts and safe recovery of individual cards while waiting for Handwrytten.

## Pyramid index

- **L0** A paid card with no certain supplier outcome stays visible and cannot be mailed twice by recovery.
- **L1** Capture safe evidence, surface live exceptions, give an operator a per-card decision, prove crash and refund safety.
- **L2** [Context](#context) · [Boundaries](#boundaries) · [Acceptance](#acceptance)

## Context

- Production and staging have the December 28 homepage and Wedding release at `0b6ad05`. A live founder checkout settled once by Apple Pay. Of three domestic cards, one received a supplier ID and two had unknown outcomes after one attempt each. The supplier was contacted. Repeated addresses, validation, timing and rate limits are hypotheses only.
- [Sprint 0048](../SPRINT-0048.md) covered earlier studio failures. [0049](../SPRINT-0049.md) covered paid attribution and address collection. Local 0050 on a different branch covers paid Christmas measurement. No dependency on 0050.
- [Dispatch](../../../lib/wedding/dispatch.ts) quarantines ambiguous outcomes. [Operations](../../../lib/stats/business-health-operations.ts) suppresses founder activity at multiple points. [Admin](../../../app/api/admin/wedding/batches/route.ts) retries rejected cards only. [Runbook](../../WEDDING_INCIDENT_RUNBOOK.md) describes a reconciliation control that could not be found.
- The [semantic index](../../SEMANTIC-INDEX.md) is not configured. No chapter ledger was present. Use the project's JSON sprint ledger.
- Planning used the requested native Codex subagent and a separate review here. The external Claude Fable 5.1 and Codex GPT-6 Astra pairing could not run because the Claude CLI was missing. No Gemini review requested.

## Boundaries

Use the shared studio path. Preserve frozen wording, capture, paid prices and large-order safeguards. Keep founder activity outside acquisition and revenue reporting. Separate live physical obligations from test-mode fixtures. No implementation, provider calls, production changes, refunds, retries or mail in this planning task.

## Acceptance

A synthetic replay must surface one affected batch with two unknown cards, preserve the accepted sibling and show zero independent sales. Verify the result under concurrent operators, a stale worker, a refund, repeated jobs, interrupted alerts and missing historical details. What evidence permits matching an existing order? What is sufficient to declare a submission absent? Which actions can proceed with no supplier reply?
