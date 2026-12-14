# Sprint 0043 · Local verification and release decisions

**December 14, 2026 · Implementation candidate on `codex/sprint-0043-marketing` based on `4523274`**

The local candidate is ready for hosted staging review. Production is unchanged. Keep the sprint active until the outstanding acceptance checks are resolved. All browser examples below use fictional people and local mock projects. The staging notice comes from the safety flags on the local build.

## Release decisions

| Destination | Evidence now | Decision |
|---|---|---|
| Christmas Group | Laurel Wreath, five fictional cards, $45 total and manual entry. Metadata and Group resume passed locally. | Hold public links until hosted attribution, private returns and physical checkout pass. Test Safari and Instagram first for Dec 18. |
| Kids’ Birthday | Drawing-to-card preview, party-size pricing and a synthetic unsupported photo prompt passed. | Allow supervised testing on the candidate. Hold promotion pending real camera roll, recovery and parent feedback. |
| Wedding | Matched gifts, four distinct example notes, a complete fictional domestic envelope and regular pricing. The code invitation is removed. | Hold paid. Before organic promotion verify the deployed privacy repair, sample and support copy. |
| Other paths | General Group keeps its 50-card example, Misty Pines and import-first behavior. | Keep directory navigation and personal multi-send availability unchanged. |

## Phone-width screenshots

[Christmas](christmas-landing.png) · [Kids](kids-landing.png) · [Wedding](wedding-landing.png) · [General Group](group-landing.png)

[Finished front](christmas-front.png) · [Personalized note](wedding-inside.png) · [Illustrative envelope](christmas-envelope.png)

## Local evidence

- TypeScript, Next.js production build, full offline CI, all 32 Wedding test files, the Google attribution suite and five group proof checks passed. The build registered the static route definition at `/send/group/christmas-thank-you` with dynamic rendering. The build reported nested workspace lockfiles and Node module warnings. Tests used the existing dependency installation copied from the checkout with the same lockfile.
- [Chrome walkthrough](browser.cjs) ran in isolated contexts at 390 × 844 and 1280 × 900 with off-origin requests blocked. All four routes passed both widths. Checked front, different resolved notes, envelope, no horizontal overflow, fresh real start, manual/import priority and prices. The phone-width run also exercised list exploration and reload. Wedding retained an edit after a protected project switch. Christmas reopened on the standard Group URL. A synthetic HEIC input triggered a JPEG retry prompt. No native HEIC or physical-device conclusion follows.
- [Project regressions](../../../../tests/wedding-marketing-readiness.test.ts) cover all 100 Wedding rows, including the blue serving bowl and garden trowel, distinct Kids notes, five Christmas notes, immutable occasion, owner link redemption, an unmodified legacy Group start, a sixth start rejected in one device window and expiry. The production limit remains unchanged.
- [Response privacy](../../../../tests/wedding-attribution-private.test.ts) verifies owner and editor, create, save, resume, redeem and transfer. Sanitized first-party values remain in private storage. A legacy test now checks private storage separately from the client response.
- [Click continuity](../../../../tests/wedding-attribution-continuity.test.ts) exercised each Google ID through local synthetic reservations and held $18 test parents. [Delivery timing](../../../../tests/wedding-attribution-timing.test.ts) and [queue tests](../../../../tests/wedding-attribution-queue.test.ts) exercised delayed tags, a synthetic Stripe return, replays, partial failure, restricted consent, missing storage and deduplication. The tests use an injected Stripe adapter and tag spies. No platform credit or hosted payment is implied.
- [Rate-lock tests](../../../../tests/wedding-rate-lock-promotion.test.ts) cover split-batch pricing, caps, surcharges, hold/release/consume and stacking restrictions with isolated data. Ordinary quantity rates and checkout behavior remain unchanged.
- The connected staging business-health reader returned an internal error for Dec 8 and Dec 13. This reader does not supply per-link organic verification. Separately reconcile tagged parents and the social report after staging deployment. Do not infer zero activity.

## Production readiness · read-only inspection

The production service reported 100% traffic to `sendmynotes-build-2026-12-12-001`. No flag, reservation, code, payment, message or shipment was created in production.

| Wedding check | Result |
|---|---|
| Promotion checkout readiness | **Failed.** The serving revision has no `PROMOTION_WEDDING_CHECKOUT_READY` setting. The code requires explicit true. |
| Global and Wedding reservation switches | Passed configuration inspection. Neither disable switch was set. |
| Studio checkout | The checkout switch was true. Full runtime payment eligibility was not tested on production. |
| Offer cutover | Active with an integer cutover time. |
| Mailbox | No inbound or sent match for the Wedding alias in the connected mailbox. That does not establish whether it works elsewhere. The general support address had inbound evidence. No controlled exchange was sent. |

The candidate uses the existing general support contact, removes the rate-lock promise from both FAQ and callout and retains the $9 single-card option. The operator must verify receipt and reply, all four gates and a controlled held staging redemption before restoring that offer.

## Remaining acceptance

| Physical iPhone | Safari | Instagram | Facebook |
|---|---|---|---|
| Christmas | Pending · first | Pending · first | Pending |
| Wedding | Pending | Pending | Pending |
| Kids | Pending | Pending | Pending |
| General Group | Pending | Pending | Pending |

1. Release owner, before staging payment tests — verify the serving build, test keys, manual release, outbound suppression and analytics isolation. Stop on mismatch. Run [the sprint matrix](../../SPRINT-0043.md#work-and-acceptance-tests) with independent staging profiles. Count starts per device store and preserve the same session through each recovery test.
2. Device tester, before each promoted placement — record app and OS versions, fallback card, wallet eligibility and completion separately, backgrounding, decline, interrupted authentication, one capture, two held children, receipt and owner handoff. Test a real HEIC-origin photo and JPEG in Kids. Keep failed or unavailable placements on hold.
3. Marketing and engineering, before sharing — verify separate tagged Christmas creative links, correct excluded test parent, no capture on private or code links and no duplicate on reload. Verify platform credit separately after an authorized pilot. Review actual supplier charges and fees only when a genuine batch exists.
4. If a problem appears, withdraw affected links, revert seasonal UI and event delivery independently, retain response privacy, saved projects and private return protections. Never restore the unverified offer just to roll back a UI change.

No shared release, physical iPhone checkout, actual card fulfillment, live ad conversion or customer conversion rate is asserted.
