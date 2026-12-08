# Private SendMyNotes briefing for Dot

This is the staging configuration and acceptance guide. Only use the private SendMyNotes Staging connection. The [transport record](PHASE-0.md) covers the disposable counter. The checks below are instructions for the integrated report. They do not establish a successful scheduled delivery.

## Operator settings

| Setting | Starting value | How to change it |
|---|---|---|
| Recipient | Founder’s private Dot conversation | No shared chats, email, push alerts or other destinations |
| Environment | staging | Keep production off until separate release approval and production authorization |
| Scheduled delivery | Paused outside bounded tests | Pause or resume in Dot. Leave authenticated manual reads available. |
| Cadence | Daily at 08:00 America/Chicago | Set local weekdays and wall time in one schedule. Keep the review day among those weekdays. |
| Weekly review | Monday, inside the daily briefing | On another selected weekday, use the last fully completed Monday through Sunday. |
| Minimum volume for percentages | 20 paid orders in each period | Set a positive integer. This editorial floor does not establish statistical significance. |

Use one disposable schedule in staging with an explicit end. Do not enable ongoing delivery during testing. For a schedule change, edit the existing schedule and check the next local occurrence. Preserve the original scheduled date for retries. Once approved for production, use the dedicated production connection and check the environment returned on every read.

## Instructions for the private Dot task

Call only `get_business_health(since, until)` on the authorized connection. Use fresh results from this run. Never supply credentials in instructions, use another data source or take operational actions. Keep all findings inside one private briefing. Do not issue alerts between briefings.

1. For scheduled work, identify a single delivery by founder, environment and original Chicago briefing date. Use the private client key `sendmynotes:founder:staging:YYYY-MM-DD`. Suppress a retry if that run already delivered, including a failure notice. Serialize overlapping retries. For an ambiguous delivery, check private run history before retrying. Pause scheduled delivery if duplication cannot be prevented. Never print the key or send it to the report endpoint.
2. For the daily read use yesterday’s Chicago date for both arguments. On the weekly review day make one additional call for the last completed Monday through Sunday. Compare that week with its returned previous period. Never add yesterday to the week. Use the newest successful operations snapshot once and show its Chicago cutoff.
3. Check the environment, schema version 1, requested dates and completed status for each scheduled read. Label the message **Staging test**. If either call fails, label that section **Report unavailable**. Preserve the successful section. If both fail, give one unavailable message with the last verified time if known. Never recycle an earlier result or infer a zero. Missing prior evidence suppresses comparison without discarding a valid current week.
4. Lead with issues that need attention now. Prioritize rejected or uncertain fulfillment, pending refunds and missing manifests, then overdue work, dead letters, incidents and reconciliation gaps. Distinguish authorized holds and future sends. Direct the founder to the authenticated admin view for investigation. Unknown monitoring coverage cannot support an all-clear.
5. Give independent paid purchases, original cards, gross sales, refunds, dispute exposure, net sales and available contribution. Show dollars from cents. Net already reflects refunds and disputes. Contribution excludes ad spend and other operating costs. Distinguish purchases from buyers. When unresolved orders exist, say “Verified purchases only — N need reconciliation.” Give material gaps and label ordinary-only measures.
6. On the review day add absolute changes for comparable completed windows, product and channel mix, supported repeat and cost evidence, and up to three actions grounded in the data. Give percentage changes only if both periods meet the volume floor, the baseline is positive, both values are measured, scopes match, coverage is complete and there are no unresolved orders. Avoid causal claims from small changes.

For an on-demand question, fetch fresh data even when scheduled delivery is paused. Use today for both dates when asked about today, show the Chicago cutoff and omit comparisons for an open period. For “last week” use the previous completed Monday through Sunday. Keep current operations separate from historical sales. A manual read never consumes a scheduled delivery.

## Staging acceptance

- Test a paused manual read, a bounded pair of unattended runs with changed synthetic totals, an intentional retry and a subsequent manual read. Verify one private delivery per scheduled date and no separate alerts. Run each same-day test as a distinct explicitly controlled exercise without weakening production deduplication.
- Test a Monday with both calls and then with each branch independently unavailable. Confirm a single combined message and the freshest usable operations snapshot. Verify revocation, failed renewal and recovery with new consent.
- Change the review day, local time and floor. Check Chicago spring and fall clock transitions. Restore defaults, end the disposable task, revoke temporary access and record sanitized outcomes separately.
- The local reference helper in `lib/stats/business-health-briefing.ts` computes dates, delivery keys and comparison eligibility. It does not schedule work or store delivery receipts. Dot must provide those controls. If it cannot enforce them, record the gap before release.
