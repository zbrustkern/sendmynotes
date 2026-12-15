# Sprint 0044 — Studio attribution and staging corrections

**Codex proposal · December 14, 2026 · Candidate `0f8ba0b` on `codex/sprint-0043-marketing`**

**Decision — Hold this candidate before hosted staging.** Fix four review findings in one short sprint. The largest risk is losing campaign context on public pages across the site. Target a corrected candidate by Tuesday, December 15, Chicago time. Keep the December 18 Christmas preview conditional on [Sprint 0043 acceptance](evidence/SPRINT-0043/REVIEW.md#remaining-acceptance).

## Pyramid index

- **L0** — Preserve campaign information on permitted public visits while keeping private links, payment returns and opted-out visitors out of marketing tags.
- **L1**
  - Test Google configuration and the first explicit GA4 page view together.
  - Make consent checks consistent when browser storage fails.
  - Fix Wedding and Christmas share previews and give parents a useful HEIC retry.
  - Hand one tested revision to the existing hosted and iPhone checks.
- **L2** — [Review](#review-findings) · [Schedule](#delivery-plan) · [Work and tests](#implementation-and-acceptance) · [Handoff](#definition-of-done) · [Rollback](#risks-and-rollback)

## Review findings

Compared the local candidate with its parent `4523274`. The checks below used the candidate’s inline scripts with synthetic inputs in an offline VM, the actual upload condition, source inspection and checked-in JPEGs. They establish application behavior. No live tag, payment, ad account or physical iPhone was exercised.

| Review item | What the candidate does | Disposition |
|---|---|---|
| 1 · High · Public attribution | [MarketingScripts](../../components/MarketingScripts.tsx#L70) overrides location and referrer on all three configs. Wedding with `gclid` and `utm_source`, and home with `gbraid` and `utm_medium`, produced bare paths and empty referrers. A promo URL stayed suppressed. [AttributionTracker](../../components/AttributionTracker.tsx#L290) also sends a path-only manual page view. That second behavior predates 0043. | **P0.** Fix both paths. The missing inputs are reproducible. The extent of lost Ads credit is unknown. |
| 4 · Low · Storage | With readable local storage and a throwing session read, the [deferred initializer](../../components/MarketingScripts.tsx#L18) never installed `gtag`. [Consent resolution](../../lib/journey-identity.ts#L126) selects the first usable store. The [purchase queue](../../lib/wedding/attribution-client.ts#L186) may therefore wait for a tag that cannot start. | **Bundle with P0.** Check each store independently and preserve every explicit denial. |
| 2 · Medium · Share images | [Metadata](../../lib/wedding/metadata.ts#L39) selects the image addressed to Grandma for Wedding. The existing [test](../../tests/wedding-attribution-ux.test.ts#L357) requires it. Christmas selects Laurel Wreath without dimensions. | **P1.** Correct the metadata and the stale assertion. Scraper cache behavior remains unverified. |
| 3 · Medium · Photo retry | [CardPanel](../../components/wedding/CardPanel.tsx#L142) sends `IMG.HEIC` with `application/octet-stream` to intake. Empty and HEIC MIME types trigger the retry. A JPEG with the same name also reaches intake, as desired. | **P1.** Catch the generic type without rejecting valid iPhone conversions. |

[Google’s GA4 configuration reference](https://developers.google.com/analytics/devguides/collection/ga4/reference/config#page_location) documents the location and referral defaults. The local tests establish what the app supplies to Google. Keep stored click IDs, queued calls, browser request evidence and credited conversions separate in reporting.

## Delivery plan

One engineer, **5–8 focused hours**, including local regression checks. Estimates exclude deployment, hosted QA, physical devices and external reporting delays. Start Monday, finish Tuesday and reserve Wednesday for fixes before the Thursday device rerun.

| Order | Owner | Work | Hours |
|---|---|---|---:|
| A | Engineering | Reproduce public and private cases, correct config and first page view | 2–3 |
| B | Engineering | Align storage decisions and retry suppression | 1–1.5 |
| C | Engineering | Share metadata, asset checks and assertions | 0.5–1 |
| D | Engineering | HEIC fallback and upload regression cases | 0.5–1 |
| E | Engineering / QA | Offline suites, build, browser checks and evidence | 1–1.5 |

A and B share the tag boundary. Review them together before handing off the candidate. C and D are independent. If the schedule slips, move the handoff and prioritize Christmas Safari and Instagram when ready. Keep unverified placements on hold. Leave the Kids drawing comparison for parent feedback.

## Implementation and acceptance

### A · Public campaign context

- [ ] In `components/MarketingScripts.tsx` and `components/AttributionTracker.tsx`, use one policy for the Google tag, Ads and GA4 configs and the first manual GA4 page view. Keep `send_page_view: false`. Build the location from a safe public origin and path. Allow only `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `gclid`, `wbraid` and `gbraid`. Reuse the existing 100-character UTM and 255-character click-ID checks. Drop ambiguous duplicates, invalid values, nested URLs, credentials and fragments. Never interpolate visitor text into executable script.
- [ ] On an eligible public entry, use only a validated external HTTP(S) referrer origin. Leave it blank for private, payment, same-site and malformed sources. Preserve the private-entry decision through address-bar cleanup. A cleaned Stripe return can resume eligible settlement reporting without regaining a campaign or payment referrer.
- [ ] Recheck the current URL and consent before deferred initialization and delayed page views, including when tags are already loaded. Suppress private routes, tokens, transfers, order and receipt links, promo/code/discount links, payment parameters and wedding fragments. Preserve staging suppression, existing first-party capture rules and the [path-only purchase payload](../../lib/wedding/attribution-client.ts#L273). Later internal navigation must not replay the entry campaign.
- [ ] Extend `tests/wedding-attribution-timing.test.ts` and exercise the actual tracker effect with tag spies. Test each ID separately with UTMs on home, Wedding, Kids, Group and Christmas, plus an untagged visit and directory navigation. Assert all configured targets, one eligible initial page view, no duplicate after rerender and no unknown query values. Switch to a private URL during a delayed load. Assert zero private calls and no secret in any payload. After a simulated cleaned return, assert a single conversion and purchase per eligible batch across retries and reload.

### B · Consistent consent when storage fails

- [ ] Apply the same marketing decision at render, Google and Meta initialization, page view and studio purchase retry. Scope the change to marketing. Preserve the general identity fallback in `lib/journey-identity.ts`. Read each store independently, including access to the storage property itself.
- [ ] Proposed rule — Global Privacy Control or a readable `denied` or `opt_out` wins over any grant. With one readable store, apply the existing consent rules to it. If neither can be checked, suppress marketing and stop retries. Distinguish unreadable consent from failure to write a deduplication marker after consent was checked. Keep the existing in-memory duplicate protection for the latter.
- [ ] Extend `tests/support/wedding-attribution-browser.ts` to model independent stores. Cover each failure direction, both unavailable, conflicting preferences, denial after scheduling, staging, and a late tag on an allowed visit. Assert zero calls and no pending timers when suppressed. Preserve per-destination retries and the existing sample, founder and restricted-batch exclusions in `tests/wedding-attribution-queue.test.ts`.

### C · Share previews

- [ ] In `lib/wedding/metadata.ts`, use `/wedding/hero-wedding-photo.jpg` (680 × 880) with alt text describing the couple walking through a garden. Set Laurel Wreath to its measured 1275 × 1650. Inspect the final image and metadata for personal information under the [photography rules](../CANONICAL_PROJECT_BRIEF.md#photography-handling). If the photo cannot be cleared, use the reviewed Botanical preset (896 × 1200) with matching alt text.
- [ ] Update `tests/wedding-attribution-ux.test.ts` and `tests/wedding-marketing-readiness.test.ts`. Inspect server-rendered HTML before hydration for absolute Open Graph and Twitter image URLs, correct OG dimensions, alt text, canonical and robots. Confirm the JPEGs resolve and match their dimensions. Keep Kids balloons and general Group Misty Pines unchanged.

### D · Camera-roll recovery

- [ ] In `components/wedding/CardPanel.tsx`, show the existing JPEG retry for HEIC/HEIF MIME types or case-insensitive `.heic` and `.heif` extensions with an empty, generic or unsupported type. Allow JPEG, PNG and WebP MIME types even when the original name remains. Retain [server byte validation](../../lib/wedding/artwork-policy.ts#L46) and the existing file picker. No HEIC decoder or expanded server formats.
- [ ] Extend the [browser fixture](evidence/SPRINT-0043/browser.cjs#L74) or add a focused equivalent. Verify both extensions with generic and empty types, native MIME, a real JPEG fixture renamed to `.HEIC`, PNG, WebP and unrelated invalid bytes. Rejection must leave the design and crop intact with no upload request. Confirm a subsequent valid selection succeeds. Record actual camera-roll behavior separately on iPhone.

## Definition of done

- [ ] **E · Local handoff.** Record failing-before and passing-after cases, exact revision, sanitized tag arguments, metadata and upload results in `docs/sprints/evidence/SPRINT-0044/REVIEW.md`. Run `npm run test:wedding`, `npm run test:google-attribution`, `npm run test:ci`, `npx tsc --noEmit` and `npm run build` using the isolated 0043 setup. Repeat the four-route Chrome checks at 390 and 1280 pixels with mock projects and outbound traffic blocked. Use synthetic tags for positive assertions and confirm review-only mode sends nothing.
- [ ] **Ready for hosted staging** once A–E pass and the corrected revision is identified. Keep [Sprint 0043](SPRINT-0043.md) active. Its December 14 report remains historical evidence. Do not promote `0f8ba0b` unchanged.
- **Hosted acceptance stays with 0043.** Verify the deployed revision, tagged first-party reporting and held test checkout, private returns and recovery. Use the [physical iPhone matrix](evidence/SPRINT-0043/REVIEW.md#remaining-acceptance). Start with Christmas Safari and Instagram, then Facebook and the remaining studios. Check native Kids photo selection and JPEG recovery. Keep Apple Pay evidence separate.
- **Campaign decisions stay independent.** December 18 Christmas organic links require passing channel checks. Kids stays supervised pending device and parent feedback. Wedding paid stays on hold for its own gates. Keep the rate-lock invitation hidden. Check applicable click cookies and outbound tag requests in an authorized measurement environment, then reconcile actual Ads credit during a separately authorized pilot. Never enable live marketing on review-only staging to obtain proof.

## Risks and rollback

- A private value or denied event reaching a tag blocks promotion. Revert the campaign-context change to path-only values and blank referrers while retaining privacy checks. Hold paid traffic until reverified.
- For a share image or picker regression, revert that isolated change and pause the affected link or device flow. Preserve the 0043 response redaction, draft protections, sample checkout block and purchase deduplication.
- No pricing, fulfillment, offer, supplier, personal-builder or studio redesign work. No production charge, mailing, campaign spend or external sharing is part of this sprint.
