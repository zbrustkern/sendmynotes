# Sprint 0042 pre-production review

December 8, 2026 · Code revision `0a1995f` · Staging only

This update supersedes the environment and duplicate-account notes in [the initial staging record](STAGING.md). The production branch and cloud resources have not been changed. Both production access flags are false in the proposed configuration.

## Findings addressed

1. **Public request cost.** Before contacting Firestore or the pinned client metadata endpoint, each server process limits authorization requests to 30 per minute, token requests to 90, revocations to 30, anonymous MCP requests to 60 and bearer-bearing MCP requests to 240. Each bucket initially allows one minute of traffic and then refills continuously. Exhaustion returns a private HTTP 429 with a retry delay. The limits apply to valid and invalid attempts and reset on instance replacement. They bound per-instance work, so a distributed attack can still consume capacity across instances. The separate authenticated report limit remains 20 per rolling minute across the deployment. Metadata requests coalesce and cache successful validation for 60 seconds and failures for five seconds. Access verification uses a read-only transaction.
2. **Grant cleanup.** All authorization codes, access grants, refresh grants and families receive a Firestore timestamp called `ttlAt` one hour after their numeric expiration. Grant validation still rejects expired records immediately. A used refresh digest stays available for replay detection throughout its family's lifetime. The staging TTL policy is active. A targeted, version-checked backfill added only the timestamp to 52 existing records. An immediate recount found zero missing values. Deletion by Firestore is asynchronous.
3. **Backlog scaling.** The reader queries explicit open dispatch states, reconciliation, newly settled held batches with zero completed manifest entries, and open children including legacy status-only holds. It joins parents found through deliveries and refund jobs independently. No broad due-date or unfiltered held-parent scan remains. The checkout writer initializes the manifest counter at zero and commits each increment with its child documents. A malformed historical parent with no dispatch state, no zero counter, no open child and no refund evidence cannot be discovered by these filters. Quarantine such records in a separate historical audit if found.
4. **Environment separation.** Production requires an explicit production environment, exact project and service, matching SDK identity, HTTPS issuer and audience, independent grants, matching schema and its own limiter document. The private staging consent and preview expiry remain in force. After explicit approval, only the secondary staging account was disconnected. ChatGPT confirmed disconnection and retained Primary. A fresh read on Primary succeeded.

## Validation

The regression suite passed 96 tests, including authentication limits, simultaneous metadata checks, negative caching, read-only transactions, TTL fields, cross-environment isolation, replay detection and the historical studio regression. TypeScript and the full Next.js build passed. The studio regression excluded 2,010 completed parents and 2,010 draft parents while retaining a missing manifest, a status-only hold and a rejected delivery on a closed parent.

The new staging indexes on `deliveries.status` and `weddingBatches(status, completedCount)` were ready before cutover. A projected staging check returned 363 held children under 15 studio parents, nine without dispatch state and none completed. A two-period 62-day read took 1.98 seconds locally against staging, with 962 returned documents across 46 SDK calls. The earlier sample was lower. This change bounds growth from closed batches while preserving older outstanding deliveries. Open work can still exceed the safety caps, which return explicit coverage gaps.

## Hosted result

At 6:08 p.m. Chicago time on December 8, Firebase served revision `sendmynotes-staging-build-2026-12-09-001` on 100% of staging traffic. The primary connector returned a fresh staging report with complete obligations coverage. Both new access and refresh records had the expected timestamps, with no missing TTL fields across 54 records. The 62-day hosted comparison returned HTTP 200 in 1.44 seconds. Discovery and consent succeeded. Missing MCP credentials returned 401, unsafe redirects and malformed token requests returned 400, and the negative GET and Muse isolation checks passed. The public limiter was exercised under load in isolated tests, without flooding the hosted service.

The remote production branch remained at `d7af3fd` and staging at `0a1995f`. No production secrets, records, indexes, accounts or schedules were provisioned.

## Production activation after founder approval

1. Deploy with both flags off. Confirm production project `sendmynotes-2a417`, service `sendmynotes`, issuer `https://sendmynotes.com` and audience `https://sendmynotes.com/mcp`. Never reuse a staging connection or credential.
2. Check existing production indexes first. Add only missing field overrides for delivery state and status, the two report composites for telemetry and studio manifests, and TTL policies on `business_health_limits.expiresAt` and `dot_reporting_oauth.ttlAt`. Preserve unrelated indexes. Verify readiness with projected queries.
3. Generate a new high-entropy internal bearer and its lowercase SHA-256 digest in production Secret Manager. Bind separate pinned versions to `DOT_REPORT_INTERNAL_KEY` and `DOT_REPORT_KEY_SHA256` at runtime. Restrict access to the production backend. Never share these values with the client or reuse Muse credentials.
4. Create the production-only `system_config/dot_reporting` document with `disabled` true, an initial integer `grantEpoch`, the verified founder's normalized email SHA-256 as `founderHash` and an approved future epoch-millisecond `expiresAt`. Decide the production access lifetime before enabling. The staging 24-hour preview is independent.
5. After approval, enable `DOT_REPORT_ENABLED` and `DOT_MCP_ENABLED` for production, then enable the document and authorize the private production client with fresh founder consent. Verify denial of wrong clients, wrong subjects, staging grants and Muse credentials. Reconcile aggregate reads and run a bounded delivery test. Confirm actual retry deduplication and partial weekly failure handling before starting any continuing schedule.
6. To suspend, pause the briefing and atomically set `disabled` true and increment `grantEpoch`. Verify refresh rejection and loss of report access while Muse continues to work.

Repeat-buyer metrics, sitewide sessions and conversion, spend and missing cost inputs remain unavailable where evidence is insufficient. No production schedule has been started.
