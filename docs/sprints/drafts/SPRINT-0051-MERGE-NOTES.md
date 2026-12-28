# Sprint 0051 review decisions

## Planning

The requested [subagent draft](SPRINT-0051-RELIABILITY.md) was reviewed against production revision `0b6ad05`. This was a native Codex subagent plus parent review. The external Claude and Codex workflow stopped at preflight because Claude CLI was unavailable. No external review or founder approval is claimed. The bundled ledger helper reads YAML or TSV and reported zero sprints, so the existing JSON ledger was extended directly. 0050 is reserved on the separate campaign branch.

## Decisions after code review

- Keep the two-stage plan. The first release must find a historical unknown even without a provider response code. Never invent a reason. The supplier response could change our remedy without changing the need for visibility.
- [Dispatch](../../../lib/wedding/dispatch.ts) derives checking for quarantines and outstanding submissions. The standard submission scan skips checking parents. A dedicated bounded sweep can observe expired work without making these parents eligible for sending. Preserve state versions and retain late evidence.
- [Health operations](../../../lib/stats/business-health-operations.ts) filters founder records across aggregation, manifest expansion and refund jobs. Scope changes to live physical obligations. Preserve commercial reporting and coverage behavior. [Incident logging](../../../lib/incident-logger.ts) has bounded grouping memory. Deduplicate attempts durably and verify notification failure separately.
- The [Admin route](../../../app/api/admin/wedding/batches/route.ts) lacks a quarantine resolution action. Rejected-only retries cannot stand in for this. Preserve existing status polling. The [supplier webhook](../../../app/api/webhooks/handwrytten/route.ts) handles a different delivery shape. Do not count it as proof of studio recovery.
- Review [refund reservation](../../../lib/wedding/refunds.ts) and the worker claim together. Any refund state currently stops a claim, but a pending or failed refund cannot be called settled. Guard the reverse race too. An external refund cannot tell us whether mail exists.
- Explicitly defer live reissue while the provider evidence is insufficient. No broad retry capability, service-wide halt or supplier-specific timing change is justified by this incident. The [worksheet](../evidence/SPRINT-0051/REVIEW.md) defines counts for new and historical fixtures separately.

## Approval status

The founder subsequently authorized execution and staging review on December 28. Astra’s review moved claim, refund, webhook, pause and tracker guards into Part A. Production deployment and any action on the original cards remain separate decisions.
