# Sprint 0048 — Actionable studio failures in Admin

**December 20, 2026 · Revision 2 after Gemini review · Production baseline `abea71e` · Proposed timebox of 3–4 engineering days**

Gemini recommended revision after static review. This plan incorporates all three findings. The payment return fix below changes customer behavior independently of logging. Zeke authorized implementation and staging only. See the [review guide](evidence/SPRINT-0048/REVIEW.md).

## Pyramid index

**L0** — When a sender gets stuck, Zeke can open [Admin incidents](https://sendmynotes.com/admin?tab=incidents), see what failed and how often, and know the first thing to check.

**L1** — Cover starting or saving a project, loading a proof and reaching or resuming payment across Christmas, Group, Kids and Wedding. Keep successful recoveries quiet. Make missing monitoring visible.

**L2** — [Decisions](#what-earns-a-row) · [Implementation](#build-order) · [Tests](#acceptance-fixtures) · [Rollout](#rollout-and-review)

## Why this sprint

The [Instagram proof investigation](evidence/SPRINT-0047/PROOF.md) found a hosting 502 near a successful render. We could not establish what loaded on the phone. Sprint 0047 added recovery. We still need to know when recovery runs out.

The Dec 19 production check found zero open incidents, no configured Admin alert recipient and no verified synthetic check. The [incident logger](../../lib/incident-logger.ts) already groups some Stripe and fulfillment errors. Studio errors can reach the sender without reaching that feed. A failed feed request can also look like a clean queue.

## What earns a row

Show the first credible blocker immediately as an **Admin warning**. These are observed attempts. Counts cannot establish unique customers, lost orders or conversion rates.

| Sender action | Trigger and single reporting owner | First operator action |
| --- | --- | --- |
| Start a project | Project route reports unexpected server failure on creation. A request lost before reaching the app is outside coverage. | Check create errors and storage availability around the last occurrence. |
| Save a note or recipient | The save request fails unexpectedly. Count once per failing draft until saved or discarded. | Reproduce a save and reload with fictional data. Check the project route for errors. |
| Review card proof | Editor exhausts recovery, encounters an unexpected render failure or cannot display the returned image. | Compare artwork response and image delivery for the affected build and browser. |
| Open or resume checkout | Review panel cannot open or restore payment, or cannot verify status after return. Keep one attempt through repeated status checks. | Inspect checkout status and reconciliation first. Never infer a failed charge or advise paying again. |

**Example fixture** — “Christmas thank-yous · Proof image failed to load · Instagram browser (reported) · 3 attempts · last seen 10:17 AM CT · build X.” The row includes the proof action above.

- A recovered proof shown after polling generates one quiet structured recovery log only. If a visible blocker later recovers, keep its history and log the recovery once. A single success cannot close a group.
- Ignore normal validation, expected limits, permission denials, card declines, cancellation, checkout replacement, navigation aborts and superseded edits. Exclude intermediate polls. Never label an abandoned tab a failure.
- Keep existing server alerts for trusted payment and fulfillment incidents. Browser observations cannot trigger email, change severity or initiate recovery. No new paging thresholds.

## Build order

### 1. Reuse the incident feed and protect customer work · 1 day

- Use `logIncident` with `SYSTEM`, `warning` and server-authored descriptions. Group by environment, serving build, studio, stage, reason and coarse browser family. Treat Instagram, Facebook and Safari as hints. Fall back to unknown. Keep group dimensions fixed so first-event metadata stays accurate.
- Generate one random `operationId` per attempt and reuse it across retries. Emit only the first warning per attempt, even if later steps fail for a different reason. Reuse the open group's existing last-100-key deduplication. A new failed attempt increments the group. After resolution, a fresh failure opens a new group. Quiet recoveries bypass `logIncident` because it opens a row even for info.
- Use same-origin POST with [authHeaders](../../components/wedding/client.ts). Validate the session, project and studio server-side. Require `edit` for drafts, proofs and status reads, `pay` for checkout open, resume and confirm. Preserve [checkout](../../app/api/wedding/checkout/route.ts) batch and payer checks. Never log headers. Cap the body at 1 KiB. Require a random UUID, fixed stage/reason/outcome combinations and a dedicated [rate limit](../../lib/wedding/rate-limit.ts). Accept no free text. Keep pre-session reporting server-only.
- Limit new telemetry to those fields and server time. Exclude customer and order IDs, card content, emails, URLs, query strings, raw user agents, IPs, exception text and credentials from new diagnostics. Respect privacy controls. No marketing events or persistent browser identifiers.
- Send independently of the customer request with bounded work and no retry loop. Use a supported post-response hook for server writes. A dropped report is possible. A sink failure emits a fixed diagnostic without recursive reporting. Telemetry must never affect the customer response, save, proof, quota, payment or fulfillment.

### 2. Instrument the four outcomes · 1–2 days

**Start and save.** Report unexpected creation failures in the [project route](../../app/api/wedding/project/route.ts). For [notes](../../components/wedding/WritingPanel.tsx) and [recipients](../../components/wedding/PeoplePanel.tsx), classify actual write failures in [useWeddingDraft](../../components/wedding/useWeddingDraft.tsx). The hook has no automatic retry. Its error state also covers local validation. Count only a network `TypeError` from the request or a `WeddingRequestError` with 408 or 5xx. Keep one ID through further autosaves and manual retries. Log recovery once when the draft is saved. Clear on discard or draft switch without claiming recovery.

**Proof.** Carry the existing request UUID from [compose through polling](../../components/wedding/proof-request.ts) to the [card panel](../../components/wedding/CardPanel.tsx), including failures. Ignore outer signal cancellation and stale callbacks. Keep individual poll timeouts eligible for recovery. Send one compose only. Count a recovered response only when the matching proof fires `onFrontLoad`. A broken proof image earns one display warning. Ignore unrelated preview images. Acceptance stays explicit.

In [proofStatus](../../lib/wedding/artwork.ts), check job binding, policy and expiry first. Distinguish an unexpected render failure with a coded 503 from a rejected input (409). The stored `retryable` verdict also includes 429 and 499. Preserve a safe cause classification at write time so throttling and cancellation stay quiet. Leave ambiguous legacy verdicts unclassified.

**Checkout.** In [ReviewPanel](../../components/wedding/ReviewPanel.tsx), remove the fallback that passes stale status to `progress` after a failed return confirmation. Treat status and required confirmation as one verification attempt per active batch in memory. On network failure, 408 or 5xx keep the in-place “Check payment status” action and hide payment and cancellation actions. Preserve safe retry on 429 without warning. Keep permission errors explicit. Clear retry state only on a definitive result. After a reported interruption, log one recovery on verified success. Never use a batch ID as telemetry. This protection must work with reporting disabled.

Keep staging and test activity separate from production. Save a log query for quiet recoveries and failed writes in the sprint evidence.

### 3. Make Admin trustworthy · 1 day

- In the [existing feed](../../app/admin/page.tsx) show open groups by most recent occurrence, count, first and last seen, build, context and next action. Preserve [acknowledge, resolve and verify](../../app/api/admin/incidents/route.ts) and older records. Show loading, unavailable with retry, or clearly dated stale results. Only a valid response with zero unresolved incidents can show a green navigation shield or zero open alerts. Apply the same loading, error and stale state to both the badge and feed.
- Keep existing critical email behavior and global subscription unchanged. Defer email status UI. Keep synthetic health unknown without a real check.

## Acceptance fixtures

| Exercise with fictional data | Required evidence |
| --- | --- |
| Abort mid-poll. Separately simulate a lost compose response (502) then a loaded proof, broken image, exhausted polls, server render failure or rejected input. | One compose each. Abort, rejection, throttle and cancellation stay quiet. Only a loaded recovered proof logs recovery. Broken image, exhaustion and server failure each warn once. No automatic acceptance. |
| Fail creation. Try blank and overflowing notes, duplicate recipients and 409 conflicts. Repeat 503 saves, then successfully save. | One creation warning. Zero validation or conflict warnings. One warning and one recovery per failing draft. Discard produces no recovery. |
| Fail open and resume separately. On return, fail status twice with 503, then return status 200 and confirm 503, finally confirm a settled payment. | Open and resume each warn once. The return sequence produces one warning and one recovery. No premature resume or cancel, new payment or email. Repeat with reporting off and with 429 alone to verify safe UI without warnings. |
| Replay one report ten times, make a fresh attempt, resolve and fail again. | Counts 1 then 2, then a new open group. Old history and trusted critical alerts survive. |
| Exercise expected outcomes above, forged fields, invalid sessions, oversized payloads and each privacy exclusion. | No spurious rows, customer data or email. A telemetry timeout or throttle leaves the original flow unchanged. |
| Fail initial Admin load and refresh, supply malformed data, then restore a valid empty response. Simulate an existing critical incident with an in-memory mail sink. | No false green badge or feed. One send per new eligible error group. No outbound mail during tests. |

Extend [artwork tests](../../tests/wedding-artwork.test.ts), [reliability tests](../../tests/sprint-0009-reliability-controls.test.ts), [proof browser tests](../../tests/wedding-proof-browser.cjs) and [studio browser tests](../../tests/muse-studio-browser.cjs). Run focused suites and typecheck. Capture sanitized before/after counts, build and Admin evidence. Verify all four studio labels with fixtures.

## Rollout and review

Astra implements after review and proves the failure cases locally. Muse checks a normal staging journey. Astra simulates a lost proof response in a controlled browser on staging and verifies recovery and exhaustion against Admin and logs. No real payments or mail. Zeke decides on production and any real test email separately. Use one server switch to disable new reporting if it creates noise or affects customers. Preserve existing critical alerts.

For the first week, check Admin daily. At week’s end, review the most repeated open blocker, reproduce it and assign a fix or record why no action is needed. Compare recurrence on the next build.

Defer independent outage probes, broad crash collection, personal checkout expansion, fee and attribution monitoring, historical cleanup and new dashboards. Email status polish is already cut from the 3–4 day target.
