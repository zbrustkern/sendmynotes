# Business health staging review

**Update** — See [the subsequent hardening and production checklist](HARDENING.md) for the current staging revision, environment controls and completed secondary account cleanup.

December 8, 2026 • Scope limited to SendMyNotes staging

## What to review

The private SendMyNotes Staging plugin calls [the authenticated MCP endpoint](https://staging.sendmynotes.com/mcp). Its single tool is `get_business_health(since, until)`. An unsigned browser request should fail. The [transport proof](PHASE-0.md) and [briefing instructions](BRIEFINGS.md) distinguish the disposable test from the integrated report. No production setup or ongoing schedule is authorized by this deployment.

The client obtains a private, revocable read grant through the founder's staging login. One in-process GET handler serves the adapter and the protected [HTTP endpoint](https://staging.sendmynotes.com/api/stats/business-health). The server never forwards an OAuth credential to that handler. The report has separate authorization, a shared 20-per-minute rolling budget and a fixed response schema. No issuer or deployment flag enables a production path here.

The staging configuration expires December 9 at 5:13 p.m. Chicago time. To stop access earlier set `disabled` to true and increment `grantEpoch` atomically on `system_config/dot_reporting`. Confirm direct access returns 503 and MCP rejects the old grant. Incrementing just the epoch rotates OAuth grants without disabling the backend. Require fresh consent after a rotation. Use separate, matching Secret Manager versions for the internal random bearer and its SHA-256 digest when rotating the backend. Keep both outside chat, source control and URLs. Keep the original probe disabled.

## Local and staging checks

- The Next.js build, TypeScript and 91 tests passed. The test environment used a new temporary directory and the repository's server-only stub. Tests include social parity, family decisions, repeat buyer regressions, studio accounting, issuer restrictions, excluded orders, leakage canaries, time windows, rate limits and briefing behavior.
- Firestore reports the delivery collection-group index and event name/time composite ready. The limiter expiry policy is active. Two independent Firestore clients alternating against the staging limiter accepted 20 admissions and denied the 21st within 4.64 seconds. The HTTP 429 response was checked in handler tests.
- The staged fixture used terminal records, no recipient data, no dispatch jobs and no payment activity. The historical date December 7, 2025 isolates the test from the current campaign. Both independent product and channel sums matched. The all-age delivery query found a rejected card under a completed multi-send parent. While the index built, the report explicitly returned missing index coverage and null obligations.
- For November 7 through December 7, 2026 plus its adjacent 31 days, a local run against staging took 1.78 seconds. The SDK observed 608 result documents across 45 calls, or approximately 620 reads with a minimum of one per empty query. This sample excludes authentication, limiter and provider billing adjustments. No invoice cost was verified.
- Limits per period include 4,000 results per fact date query, 1,200 parents, 2,400 adjustments, 2,400 cost records, 120 manifest counts capped at 10,000 deliveries each, 4,000 payment events and 1,200 starts per collection. Operations use 200-document pages, 100-parent joins, 2,000 rows per main source and 4,000 delivery rows with at most 250 manifest checks. The request deadline is 15 seconds.

## Coverage and release boundaries

Missing rollups, incomplete conversion links, unverified privacy/deletion history and absent spend evidence keep traffic, conversion, returning buyers and spend unavailable. Cost and contribution require actual records. Browser failure evidence covers ordinary purchases only. Missing probe evidence means unknown service health. No estimate substitutes for actual cost. A reviewed dispute outcome can change a historical net figure relative to Muse. Staging values never establish real sales.

Keep production disabled pending founder review. Production still needs its own validated issuer, runtime, credential bindings, scope isolation and index verification. Review the current public staging URL separately from the private OAuth grant. Never copy credentials into the conversation.

## Hosted verification

Firebase App Hosting served commit `e4a5796b14dd0759fcd4e1b11f3741859fdf3a76` on all staging traffic at 23:24:10 UTC in revision `sendmynotes-staging-build-2026-12-08-008`. The protected endpoint rejected bad credentials, extra parameters, future dates and non-GET methods. The report key was rejected at the social endpoint. The Chicago current-day response was in progress with no prior comparison.

The founder reauthorization flow presented the integrated scope and the private development plugin refreshed its tool metadata. At 23:25:39 UTC Dot retrieved two paid purchases and four cards from the historical fixture. Its first unattended combined briefing at 23:28:42 UTC reported $36 gross, $9 refunded and $27 net separately for Sunday and for the week ending on Sunday. The message showed unknown probe status. Adding two more $9 successful synthetic refund records after the period reduced paid orders to one and net to $9 on both hosted queries. Two captures and four original cards remained.

The second unattended combined briefing at 23:35:07 UTC showed one paid purchase, four original cards, $36 gross, $27 refunded and $9 net in each window. One private message arrived per run with no observed duplicates. The intervals were 385 seconds apart. Dot confirmed the two bounded jobs ended and the earlier Mac job stayed paused. At 23:36:22 UTC the manual current-day read showed an open window with no comparison. No standing alerts or production schedules were created.

All nine terminal test documents were removed with marker and version checks. The isolated sales window returned to zero. The rejected count dropped from four parents and four cards to three each. These are staging counts only. No workers, payment, fulfillment or customer communications ran as part of these checks.

The integrated grant was revoked. Its refresh returned 400 at 23:37:01 UTC and Dot reported unavailability. ChatGPT initially showed Connect and created another staging connection. When the original primary appeared, it needed Reconnect. Two post-consent Dot attempts still failed. After refreshing tool discovery, Dot reported the clean zero-capture baseline at 23:41:10 UTC. Always prefer Reconnect on the existing primary entry and refresh tool discovery after rotation. Two entries remain for the same restricted staging integration. Automatic review declined secondary disconnection because the target was ambiguous. Both share the staging expiry. No permanent test schedule deletions were authorized.

## Remaining validation before production

- Exercise a forced retry and a failed weekly branch in the actual client. Those paths and trend changes were covered in the reference tests. A successful two-run trial alone cannot prove exactly-once delivery.
- Check isolation with a separate human account if available. The automated negative checks used synthetic identities. Verify provider retention and log redaction policies independently.
- The pending refund, large completed outbox, duplicate webhook and partial-sale cases were exercised with isolated tests. No financial work queues were seeded on staging. Repeat the review with the appropriate isolated worker environment before release if live queue proof is needed.
- Resolve the duplicate staging connection in the founder's settings when appropriate. The two bounded checks finished and the Mac task is paused. Staging credentials expire separately from schedule history.
