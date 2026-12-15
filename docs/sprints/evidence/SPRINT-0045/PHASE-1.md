# Sprint 0045 Phase 1 local review

December 14 · Isolated branch `codex/sprint-0045-mobile-cover` · [QA corrections](DEC14-QA.md) in `055792f`

The founder cleared work on the editor after walking through phone checkout. No order was submitted on that phone. The pre-editor staging baseline was `f12a62b`. The founder subsequently approved the combined candidate for staging only.

## Fronts and controls

[Kids’ Text tool with the guide enabled](balloons390.png) · [Browser checks](browser.cjs) · [Baseline](BASELINE.md)

| Entry | Chrome width | Generated source | Prepared front |
|---|---|---|---|
| Christmas Group | 320 px | 1426 × 1103 | [Laurel Wreath](laurel320-proof.png) |
| Wedding | 375 px | 1423 × 1105 | [Botanical](botanical375-proof.png) |
| Kids’ Birthday | 390 px | 1423 × 1105 | [Birthday Balloons](balloons390-proof.png) |
| General Group | 430 and 1280 px | 1419 × 1108 | [Misty Pines](pines430-proof.png) |

Each illustration was generated separately in landscape, then sized to the 1650 × 1275 print canvas. The original detail is about 258 ppi at 5.5 inches wide. The crop calculator measures the exported source dimensions, so the displayed estimate can exceed original detail on these four designs. Full-size inspection found no identifying information, lettering or watermarks. The JPEGs contain no EXIF, IPTC or XMP metadata. Portrait defaults remain available. Other designs use the existing portrait source and default to Fit in landscape.

The trim guide is an optional preview overlay to help position important elements. It starts hidden and never enters composition. The shared renderer measures ink including arch lift, rotation and shadows, then moves lettering inside the 75 px margin or reports a fit error. Backgrounds can still reach all four edges. The separate handwriting inset is unchanged.

## Checks performed locally

- TypeScript, optimized Next build, offline CI and whitespace checks passed. The build warned about workspace root inference with multiple lockfiles.
- All 24 padded raster checks passed with zero violations or clipping. The planning baseline had 11 margin violations including two clipped examples. All six style and format comparisons matched the shared renderer pixel for pixel. The isolated artwork suite passed 21 cases, including untouched blank lettering and distinct provenance for uploads identical to a preset.
- Browser checks passed for the five entries and widths above. They covered switching orientation twice, synthetic two-finger pinch, Fit reset, optional lettering, all three treatments, overlength input, nonprinting guide, front/inside/back, reuse of an unchanged proof, recovery after reload, cancel and the HEIC warning with a synthetic file. The narrowest toolbar now wraps Preview card between words.
- The browser used mock project storage and the actual isolated artwork worker with in-memory proof storage. It blocked outbound requests and stopped before accepting the proof. Separate offline fixtures exercised normalized images, project validation, approval, pricing and frozen cover behavior. These checks do not represent a complete hosted save-to-payment journey.
- To reproduce, start an isolated Next development server on 127.0.0.1 port 3143 with mock Firestore, studio creation enabled and no cloud credentials. Provide Playwright with Chrome, then run `node --import tsx docs/sprints/evidence/SPRINT-0045/browser.cjs`. Set `SMN_SCREEN_DIR` to an existing private folder for screenshots. Run `npm run test:ci` for the offline suite, including the bounds regression.

## Preflight after independent review

The [generated cover regression](ai-regression.cjs) reproduced the premature continue action on `e660f9a`. The corrected editor prepares the generated asset and saves its proof before advancing even with no manual edits. The navigation warning names the current action before and after proof preparation. Run the browser fixture against the same local mock server with Playwright using `node docs/sprints/evidence/SPRINT-0045/ai-regression.cjs`. AI responses, storage and the save response are simulated. The test makes no provider requests. The offline suite covers mixed-case Christmas routing and private field removal.

## Remaining acceptance

Repeat real upload, keyboard, scrolling, rotation, text magnification, save and reopen, transfer, review and checkout on the editor candidate with hosted storage and physical iPhone Safari and relevant webviews. Check camera-roll HEIC, Apple Pay, decline and recovery, receipt and attribution separately. Verify the signed-in account Upload Studio handoff on that build. Keep [the earlier device matrix](../SPRINT-0044/REVIEW.md#physical-iphone-matrix) separate. AI comparison, additional landscape designs and personal-builder format changes remain outside this phase.
