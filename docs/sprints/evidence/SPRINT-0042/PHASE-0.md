# Sprint 0042 connection evidence

December 8, 2026 · Staging only · Phase 0 in progress

## Direct access through the connected Mac

- Firebase App Hosting served `6bee8b2` on 100% of staging traffic in revision `sendmynotes-staging-build-2026-12-08-003`. The disposable probe uses only a private staging configuration document. Successful reads atomically increment a counter and return synthetic aggregates.
- Hosted checks returned 401 for missing and incorrect credentials, 405 for HEAD, OPTIONS and POST, and 400 for duplicate or future dates. Authorized GETs returned nonces 1 and 2. The owner-only Mac reader returned nonce 3 at 22:27:18 UTC. Both cross-scope checks rejected the other reader’s staging credential with 401.
- Dot reached the connected Mac shell. Both interactive attempts reported unavailability. The independent counter stayed at 3. Dot reported restricted network access without a scoped approval option. The test schedule was paused before any scheduled success. Switching the active verifier to the internal hosted reader invalidated the Mac credential, confirmed by HTTP 401.
- Direct path verdict is no-go. No customer data, payment or dispatch activity was required for the test.

## Hosted path

The signed-in workspace offers custom remote MCP with OAuth. ChatGPT’s public client metadata lists the stable callback and supports public client authentication. The staging implementation pins the client, redirect, founder and read scope. The disposable probe expires automatically. Access grants are short-lived with rotating refresh credentials. Revocation can invalidate the grant family or advance the configured epoch.

Local verification covered 17 passing checks across the probe, consent, MCP, OAuth and existing social reporting tests, plus TypeScript. The HTTP checks above and local tests cannot prove a successful Dot connection.

## Acceptance record

Before implementing business reporting, record the live hosting revision, approved account connection, interactive nonce, two private scheduled nonces at least five minutes apart, renewal and retry behavior, manual read while paused, rejection after revocation, replacement grant success, cross-account isolation and cleanup. Keep secrets, redirect parameters, account identifiers and raw logs out of evidence.

## December 8 decision — GO with hosted OAuth

Firebase served 100% of staging on build 007, commit `6d8a7a5`. The founder’s private cloud plugin listed one read tool. ChatGPT sent a locale and the browser required an origin-preserving form policy. Both fixes are covered by tests. The public client used PKCE and a fixed callback. No credentials were copied to prompts or evidence.

| Dot action | Staging commit time (UTC) | Counter |
|---|---|---|
| Interactive | 22:58:39 | 4 |
| First unattended | 23:01:16 | 5 |
| Second unattended | 23:08:25 | 6 |
| Manual with hosted schedule ended and Mac paused | 23:09:13 | 7 |
| Grant revoked, refresh rejected with HTTP 400 | 23:09:47 | unchanged |
| Manual after new consent | 23:11:03 | 8 |

Private Dot messages agreed with the independent server counter. Both unattended reads had a successful token renewal, 429 seconds apart between reads, beyond the 240-second access lifetime. Each delivered once. No separate alerts observed. After revocation Dot answered “Report unavailable” and requested reauthentication. Replacing the grant advanced its epoch. The old family stayed invalid. Both disposable generations were then revoked and the probe disabled. The hosted job ended automatically and the Mac job remains paused. Permanent deletion awaits confirmation.

The second account and prior-grant replay checks used synthetic subjects in the isolated authorization tests. No second human account was connected. Negative scope, audience, client and subject checks passed. No forced client retry occurred. Verify duplicate handling again with the integrated briefing. Cloud checks used status and time projections. No claim is made about uninspected provider logs.

Proceed to staged reporting with Path B. Budget 16–26 engineering hours after this gate, excluding optional pipelines and review. Keep production disabled. Reauthorize separately for the integrated staging check, with consent describing the actual accessible data.
