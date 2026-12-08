# Sprint 0041 operator notes

The staging configuration lives in `apphosting.staging.yaml`. Production uses `apphosting.yaml` with its own pinned digest. Never reuse staging credentials in production. There is no automatic expiry, fixed campaign list or January cutoff.

## Before enabling a new environment

1. Verify the intended Firebase project and serving revision. Keep the existing deny-by-default Firestore rules. Browser clients must never read or write the private collections directly.
2. Enable `NEXT_PUBLIC_SOCIAL_CAPTURE_ENABLED` at build time and `SOCIAL_CAPTURE_ENABLED` at runtime. Test all five public entry points and check one parent snapshot per payment path. Keep analytics optional on every checkout.
3. Record each verified start time as UTC epoch milliseconds in the environment's private Firestore document `system_config/social_reporting`. The independent numeric fields are `sessions`, `checkout_starts` and `orders`. Keep the earliest actual reliable time, never backdate coverage. A missing field reports unavailable coverage. If capture is interrupted, conservatively move the affected cutover to restored service and record the gap in release evidence.
4. Generate a random 32-byte token in a secure environment, encoded as base64url without padding. Store only the SHA-256 digest of the exact encoded token as 64 lowercase hex characters in Secret Manager. Grant access to the named backend alone. Pin the intended version as `MUSE_SOCIAL_KEY_SHA256`. Do not include a newline. Set `SOCIAL_READER_ENABLED=true` only when ready. The founder enters the original token through Muse's secure form.
5. Verify 401 without credentials, 405 for unsupported methods and the aggregate schema for an authorized GET. Check actual serving traffic before publishing a URL. No production payment, fulfillment or email is required.

## Daily use

Use `GET /api/stats/social?since=YYYY-MM-DD&until=YYYY-MM-DD` over HTTPS with an Authorization bearer header. Use at most 31 Chicago days and examine all three coverage objects before comparing days. Re-read previous periods to include late adjustments. A null is an unmeasured value. Campaign output is already net of refunds and disputes. Do not subtract them twice. When a fully refunded purchase appears, gross and refund amounts can be positive while paid orders and net are zero.

**Keep promo codes off Muse links.** The tracker intentionally skips URLs containing `code`, `discount` or `promo` to protect private links. These URLs record no new organic session or touch, even with valid UTMs. Use the four UTMs alone, for example `https://sendmynotes.com/?utm_source=instagram&utm_medium=organic_social&utm_campaign=first_30_days&utm_content=bio`.

Use impersonal lowercase campaign and post codes up to 48 characters. Separate words with underscores or hyphens. Do not put a name or any private information in a URL. Syntax checks cannot identify every human name that looks like a valid slug. Rejected labels share the reserved value `other`.

Expand an order or studio batch in `/admin` to mark or undo Friends & Family. A newer admin action takes priority over an earlier manifest, including explicit undo. Admin wins a timestamp tie. A genuinely later reviewed manifest wins over an older admin action. Reload on a version conflict. Test, complimentary and unresolved safeguards still apply. Family changes never alter payment or mailing.

## Limits and rollback

- Per instance, 20 authenticated GETs per rolling minute. Instances do not share counters. A 429 calls for a pause. Each source is bounded to 4,000 records, with a 1,200-parent limit, 2,400 linked adjustment limit and 15-second response deadline. Split the date range on 503. Investigate remaining failures before drawing conclusions.
- For immediate report shutdown set `disabled: true` in `system_config/social_reporting`. The reader fails closed with 503. To rotate, provision a new digest version, repin the binding and verify all serving revisions reject the old token. Unset the kill switch only after verification. Disabling an old secret version by itself does not clear already-running instances.
- Disable the reader independently with `SOCIAL_READER_ENABLED=false`. For capture rollback switch off both capture flags and rebuild. Preserve financial facts, audit revisions, original order evidence and legacy advertising attribution. Never rewrite immutable refund relationships to resolve a mismatch.
