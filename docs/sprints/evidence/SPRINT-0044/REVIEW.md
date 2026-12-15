# Sprint 0044 — Staging verification

**December 14, 2026 · Chicago · [Combined source f12a62b](https://github.com/zbrustkern/sendmynotes/commit/f12a62b4dd58d77a0a539462d56040534a80453e)**

## Staging decision

**Ready for physical iPhone testing.** Firebase confirmed the rollout of `f12a62b`. The staging service routed 100% to `sendmynotes-staging-build-2026-12-15-001` in us-central1, replacing `sendmynotes-staging-build-2026-12-12-001`. The build identifier uses the UTC date. Production and main were unchanged.

- Both [staging](https://staging.sendmynotes.com/send/group/christmas-thank-you) and the [App Hosting origin](https://sendmynotes-staging--sendmynotes-staging.us-central1.hosted.app/send/group/christmas-thank-you) passed all four preview checks. The staging pages declare noindex and nofollow.
- All eight staging sample walkthroughs passed in Chrome at 390 and 1280 pixels. Verified pricing, sample counts, distinct notes, envelope, project-response privacy and suppressed Google and Meta tags. The hosted browser allowed only same-origin reads and fictional project creation. It blocked external traffic and all other writes, including telemetry and checkout. This check cannot establish reporting, payment, camera-roll or recovery behavior.
- The serving configuration showed the staging project, both review-only flags enabled, studio checkout enabled, Stripe test publishable key, manual release and Handwrytten test mode. Manual follow-up, post-purchase and reminder delivery were off. The server Stripe key is a secret reference. Its value was not inspected. Recheck payment mode at checkout. No order, charge, email or mailing was initiated.
- To repeat the read checks from the project root run `python3 docs/sprints/evidence/SPRINT-0044/share.py staging` and repeat with `backend`. With Playwright and Chrome installed, `node docs/sprints/evidence/SPRINT-0043/browser.cjs --staging-samples` creates eight fictional projects. To roll back, restore the prior staging revision and pause device testing.

The [Sprint 0043 report](../SPRINT-0043/REVIEW.md) records the earlier local evidence. Keep that sprint open for hosted payment recovery and device acceptance. Hold unverified Christmas channels, keep Kids supervised and keep Wedding paid on hold. The Wedding rate-lock invitation stays hidden.

## What changed and how it was checked

| Area | Before | Final local evidence |
|---|---|---|
| Google campaign entry | On home and Wedding the three configurations stripped click and UTM fields and blanked a public referral. GA4 sent only the path. | [Config and tracker tests](../../../../tests/wedding-attribution-timing.test.ts) exercise three synthetic destinations, five public routes, each click ID, direct entry, repeated renders, a late tag and the directory → Wedding → back sequence. Only the initial visit includes campaign fields and an external referral origin. |
| Private and restricted visits | The two page-view gates differed. An unavailable session store stopped initialization even when local storage worked. | [Shared policy](../../../../lib/marketing-policy.ts) gates tag initialization and both page-view paths. Private URL changes stop delayed dispatch. Cleaned payment returns keep a blank referrer. [Purchase tests](../../../../tests/wedding-attribution-queue.test.ts) cover blocked reads, conflicting choices, withdrawal, retry exhaustion and duplicate suppression. First-party acquisition rules are unchanged. |
| Share images | Initial assertions failed on the Grandma image and missing Laurel Wreath dimensions. | [Server HTML checks](share.py) verify canonical and image URLs, dimensions, alt text, robots and byte equality for all four images. Wedding uses the 680 × 880 garden photo. I inspected it at full resolution and found no identifying text. Sharp found no EXIF, IPTC, XMP or ICC data. Christmas uses the 1275 × 1650 wreath. |
| Camera roll | A generic binary MIME type on an HEIC filename bypassed the retry. | [Picker checks](photo.cjs) preserve the cover and 1.25× crop with zero uploads for a rejected file. A JPEG with an HEIC name reaches mocked artwork intake once. [Type cases](../../../../tests/wedding-attribution-ux.test.ts) cover both extensions, empty types, native HEIC, JPEG, PNG and WebP. Existing byte checks remain active. |

With synthetic tags, the directory example carries `utm_source=google`, `utm_medium=cpc`, `utm_campaign=winter`, `utm_content=card`, `utm_term=thanks` and a synthetic click ID. The referral becomes `https://search.example`. The next view is `https://sendmynotes.com/thank-you/wedding` with an empty referral even when the link forwards those parameters. Staging suppresses advertising. Only a separately authorized live pilot can establish platform credit.

## Local validation

- Passed `npx --no-install tsc --noEmit`, `npm run build` and `npm run test:ci`, including `npm run test:wedding` (32 test files). The build emitted workspace lockfile and Node module warnings.
- Passed `npm run test:google-attribution` with isolated test storage, mock payments and the external-network blocker. An earlier standalone fixture run stalled. Both purchase measurement and queue tests passed under the isolated setup.
- Passed [Chrome walkthroughs](../SPRINT-0043/browser.cjs) at 390 × 844 and 1280 × 900 for Christmas, Wedding, Kids and general Group with local mock projects. Staging-mode tags stayed off. All four pre-hydration preview checks passed.

## Physical iPhone matrix

Each link opens staging. Safari uses a direct link. Open Instagram and Facebook links inside the named app for those cells. Campaign labels identify test placements. No device result has been inferred from responsive Chrome.

| Studio | Safari | Instagram | Facebook |
|---|---|---|---|
| Christmas | [Pending · first](https://staging.sendmynotes.com/send/group/christmas-thank-you) | [Pending · first](https://staging.sendmynotes.com/send/group/christmas-thank-you?utm_source=instagram&utm_medium=organic_social&utm_campaign=qa_sprint44&utm_content=christmas_instagram) | [Pending](https://staging.sendmynotes.com/send/group/christmas-thank-you?utm_source=facebook&utm_medium=organic_social&utm_campaign=qa_sprint44&utm_content=christmas_facebook) |
| Wedding | [Pending](https://staging.sendmynotes.com/thank-you/wedding) | [Pending](https://staging.sendmynotes.com/thank-you/wedding?utm_source=instagram&utm_medium=organic_social&utm_campaign=qa_sprint44&utm_content=wedding_instagram) | [Pending](https://staging.sendmynotes.com/thank-you/wedding?utm_source=facebook&utm_medium=organic_social&utm_campaign=qa_sprint44&utm_content=wedding_facebook) |
| Kids | [Pending](https://staging.sendmynotes.com/thank-you/kids-birthday) | [Pending](https://staging.sendmynotes.com/thank-you/kids-birthday?utm_source=instagram&utm_medium=organic_social&utm_campaign=qa_sprint44&utm_content=kids_instagram) | [Pending](https://staging.sendmynotes.com/thank-you/kids-birthday?utm_source=facebook&utm_medium=organic_social&utm_campaign=qa_sprint44&utm_content=kids_facebook) |
| General Group | [Pending](https://staging.sendmynotes.com/send/group) | [Pending](https://staging.sendmynotes.com/send/group?utm_source=instagram&utm_medium=organic_social&utm_campaign=qa_sprint44&utm_content=group_instagram) | [Pending](https://staging.sendmynotes.com/send/group?utm_source=facebook&utm_medium=organic_social&utm_campaign=qa_sprint44&utm_content=group_facebook) |

Follow [0043 deliverable B](../../SPRINT-0043.md#work-and-acceptance-tests). Record the serving build, phone, OS, app version, entry placement and outcome. Use independent staging profiles for unrelated cells. Stay below five starts per device cookie per day and keep the same session through recovery.

1. Reconfirm staging, Stripe test mode, manual release, disabled outbound delivery and isolated analytics before payment. Use two fictional domestic recipients in a fresh real project, with an $18 test total. Stop if any safety check fails. Never release or fulfill an order.
2. Test decline, backgrounding, interrupted authentication, retry and private receipt recovery. Check preserved words and addresses, one captured test parent, two held children and no duplicates. Check one-time handoff to Safari and reject replay. Record wallet visibility, cancellation and completion separately from card fallback.
3. Reconcile tagged staging parents with the social report, including reload and private-link exclusions. In Kids, try an HEIC-origin camera-roll image and a JPEG, record actual picker type, crop, orientation and reopen. Keep evidence free of secrets, private links, real photos and personal details.
