# Batch receipt release checks

The email receipt opens a standalone batch status page. Buyers can see the studio, reference, card count, captured amount, refunds, and known mailing status. The receipt URL does not authorize project access. Owners can use the device where the project was created, their linked account, or a private recovery link saved from the sharing panel.

## Before promoting the receipt

- Confirm **Click tracking** is off for the exact domain in `RESEND_FROM_EMAIL` (default `orders@sendmynotes.com`) in the Resend Domains dashboard. Record the domain and setting with the release evidence. Resend implements click tracking by rewriting URLs with domain-level settings. A rewritten receipt link could disclose the fragment to the redirect provider. Keep promotion pending until the setting has been verified. [Resend tracking configuration](https://resend.com/blog/open-and-click-tracking) · [Resend sender reference](https://github.com/resend/resend-skills/blob/main/skills/resend/references/sending/overview.md)
- Open a captured fixture email in a fresh browser. Both its HTML action and plain-text link should open the correct batch receipt. The separate code remains available in clients that remove fragments. Verify that requests, logs, browser history, and referrers contain no bearer URL and that the receipt document loads no trackers. Confirm that its code cannot resume, edit, export, or pay for a project.
- An authorized operator can revoke a current batch receipt through the existing same-origin admin endpoint `POST /api/admin/wedding/batches` with `{"action":"revoke_receipt","batchId":"<batch ID>"}`.
- Receipt sending uses the same Resend idempotency key and message on retries. If a provider response remains unknown past the 23-hour retry window, reconcile the existing provider record before any manual resend. Changing the receipt template or the App Hosting derivation secret while a batch send is pending can strand its attempt. The stored credential hash remains valid until expiry or revocation.

## Review legacy device links

Commit `563371c` introduced receipt-created owner device invites with exactly 30 days between creation and expiry. Owner-created device invites use seven days, update the project's recovery pointer, and write an `invite_device` audit entry in the same transaction. Source history shows this is the distinction between the two writers. A legacy invite identifies its project and, if redeemed, records the exact session hash and actor. It does not identify the recipient, batch, or person who opened it.

1. Inspect retained device invite records in the authorized environment. Require the receipt writer's exact expiration interval and shape, the matching project and owner, and neither an owner-issued audit entry nor a project recovery pointer to that invite. Send attempts can write an invite even if email delivery later fails. Keep the review limited to positively identified records.
2. New redemption of a positively identified legacy receipt invite is blocked. For a retained invite identified by the operator, the same-origin admin action `{"action":"revoke_legacy_receipt_invite","inviteId":"<invite hash>"}` repeats those checks in a transaction. It revokes only the matching invite and its directly associated owner session when the stored linkage, owner, project, and timestamps agree.
3. Record aggregate invite and session counts and any gaps. The normal cleanup job can remove expired invite records while associated sessions are still active. Missing or ambiguous records do not justify revoking other devices, collaborator sessions, or explicit owner recovery links.

The production inventory at 2026-12-01 03:29 UTC found three retained device invitations. Zero matched the 30-day receipt pattern. The studio batch collection contained zero retained batches. No invitations or sessions required revocation in this review. These counts cannot establish the history of expired or deleted records.

## Delivered message check

On December 1, 2026 at 12:08 UTC, the production Resend sender `orders@sendmynotes.com` delivered one labeled fictional Group receipt to the founder’s Gmail inbox. Both received MIME parts contained the same direct SendMyNotes batch receipt URL and intact fragment. The code had no live batch behind it. A separate fresh Chrome profile redeemed a local fixture, displayed the expected amount and hold status, and cleared the fragment with zero project cookies. The production email key returned HTTP 401 on the domain-list endpoint, so the admin setting itself still needs independent confirmation if configuration-level sign-off is required.
