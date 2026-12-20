# Sprint 0048 — Staging review

**December 20, 2026 · [Plan](../../SPRINT-0048.md) · Code baseline `abea71e` · Staging only**

## First staging pass

The offline CI suite, TypeScript, Chrome and WebKit passed on the first candidate. Admin browser fixtures covered failed reads, stale refresh, grouped displays and a valid empty queue. Staging build `build-2026-12-20-001` served `47b43be` at 100% traffic. Two controlled WebKit attempts in the Christmas studio sent one quiet recovery after two polls and one Admin warning after all six polls. The hosting path gave both events an unknown browser family. The follow-up sends an optional coarse hint for project starts and authenticated observations. The server accepts only Instagram, Facebook or Safari when its own classification is unknown. It never stores the original user agent in the incident.

## How to use the feed

Open [staging Troubleshooting](https://staging.sendmynotes.com/admin?tab=incidents) and check the latest unresolved group. Match the build, studio, browser hint and time to a controlled reproduction. Try the displayed next step. Only existing trusted errors remain eligible for critical mail. A warning means a sender encountered a blocker. It cannot establish abandonment, a failed charge, unique customers or lost revenue.

Keep the original incident open until the cause is understood. A retry can recover one attempt while another sender still has trouble. After a fix use the existing resolution controls and check for recurrence on the next build. Check daily for the first week after an approved production rollout. At week's end choose one recurring issue for follow-up.

## Log filters

In Cloud Logging, select the staging project and the rollout time range. Use this filter for counts by issue, build, studio and browser. Do not export raw requests.

```text
resource.type="cloud_run_revision"
resource.labels.service_name="sendmynotes-staging"
(jsonPayload.event="studio_recovered" OR jsonPayload.event="studio_diagnostic_failed" OR textPayload:"studio_recovered" OR textPayload:"studio_diagnostic_failed")
```

Recovery logs include the random operation key for matching retries. A write failure emits a fixed diagnostic. A closed tab, blocked request, expired session, restricted consent or lost network may leave no report. The feed cannot prove availability. Reports are grouped by environment, build, studio, issue and browser hint. Duplicate suppression covers the last 100 operation keys per open group. A new attempt after resolution can open another group.

Set `STUDIO_DIAGNOSTICS_DISABLED=true` for the affected backend and roll out its runtime configuration to stop the new writes. This preserves critical incidents, payment retry protection and prior records. No separate service or email subscription is required.

## Test scope

- Run `npm run test:ci` and `node_modules/.bin/tsc --noEmit --incremental false`. The wedding runner includes `wedding-diagnostic.test.ts`, artwork, drafts and review.
- With an isolated mock development server and Playwright, run `tests/muse-studio-browser.cjs` in Chrome and again with `WEBKIT=1`. Set `PORT` to the loopback server. Run `tests/wedding-proof-browser.cjs` and `tests/studio-incidents-browser.cjs` there too. These fixtures intercept external destinations and use fictional inputs.
- For hosted acceptance match the SHA, staging flags, traffic and public build before testing. Simulate a lost compose response and an exhausted poll sequence in a controlled browser. Compare warnings in the Admin data source with recovery counts. Keep payments, fulfillment and outbound email out of this exercise.
- Muse checks the normal journey. Gemini reviews the diff. Physical phone and live provider behavior require separate evidence. Production needs Zeke’s approval.
