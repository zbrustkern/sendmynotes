# Sprint 0045 — Mobile cover editing across the multi-send studios

**Codex plan · December 14, 2026 · Reviewed against `ab9ee50` · Phase 1 target December 18–23, Chicago**

## Pyramid index

- **L0** — Keep the front in view while a guest crops, changes format and adds lettering, then show exactly which proof will be saved.
- **L1**
  - Preserve `f12a62b` as the prior checkout candidate. Repeat physical checkout on the new staging build.
  - Share one editor across Wedding, Kids’ Birthday and Group, including the Christmas variant.
  - Ship touch editing, four landscape designs and measured lettering clearance together.
  - Validate optional AI comparison and the other four designs separately with parents and couples.
- **L2** — [Schedule](#release-sequence) · [Evidence](#what-we-verified) · [Editor](#phase-1--shared-guest-editor) · [AI](#phase-2--optional-ai-edits) · [Acceptance](#release-checks-and-rollback)

## December 14 implementation update

The founder cleared isolated Phase 1 development after a checkout walkthrough without submitting a payment. The [confirmed QA fixes](evidence/SPRINT-0045/DEC14-QA.md) are a separate local commit. [Phase 1 evidence and screenshots](evidence/SPRINT-0045/PHASE-1.md) cover the editor, four landscape compositions, isolated worker, build and local browser tests. Checked items below describe local implementation. The founder subsequently authorized promotion through staging after review. Physical acceptance remains open. Production is outside this release.

## Release sequence

| When | Responsibility | Exit condition | Focused hours |
|---|---|---|---:|
| December 14–17 · 0043 | Device tester and checkout engineer | Complete the [physical iPhone matrix](evidence/SPRINT-0044/REVIEW.md#physical-iphone-matrix) against frozen staging. Decide each channel independently. | Existing sprint |
| December 18 | Release owner | Christmas organic only on verified placements after sign-off. Record disposition of every untested cell. Preserve the checkout candidate and its evidence. | Existing sprint |
| December 18–23 · Phase 1 | UI and artwork engineers, QA | A through D, including new physical-device acceptance before editor release | 18–29 |
| Phase 2 · after Phase 1 feedback | Product, artwork and AI engineers | E and F with separate usability and release decisions | 8–11 |

**26–40 engineering hours total.** Estimates assume artwork sources and devices are available. Calendar waits, creative review and parent or couple recruitment are separate. Aim to have Phase 1 ready for December 26. Do not squeeze Phase 2 into the Christmas deadline.

Keep the December 18 release independent. A failing iPhone cell stays on hold. Preserve the original candidate for any required reruns. Build the editor off a separate branch after the checkout gate. If staging is still needed for checkout, use local mocks or a separate isolated preview for editor QA. No overwriting the checkout candidate, releasing mail, changing payment flags, publishing campaigns or enabling paid acquisition as part of this plan.

## What we verified

- [Editor](../../components/wedding/CardPanel.tsx) starts new photos in Fit, ignores pan in that mode and caps the slider at 2×. The [worker](../../lib/wedding/artwork-worker-source.ts) supports up to 3× under current size limits. The UI tracks three text treatments but lacks a selector. The [front preview](../../components/wedding/CardFaces.tsx) draws the optional guide as an overlay.
- [Read-only measurements](evidence/SPRINT-0045/BASELINE.md) found 11 of 24 synthetic lettering cases inside the outer 75 px band. Two arched portrait examples exceeded the canvas by 20 px. These are renderer fixtures, not a customer defect rate. The existing single-line studio input defaults to classic serif.
- All eight presets are portrait. At landscape Fill, Botanical and Birthday Balloons predict 163 ppi even at 1×. The four native defaults are the first artwork priority.
- The [image endpoint](../../lib/wedding/ai.ts) reads private project artwork at admission and execution. The editor can supply a preset ID or omit a saved front. A returned candidate currently replaces the source. [Image provider](../../lib/wedding/ai-provider.ts) expects PNG reference bytes. Account verification, project quota and timeout remain in force.

## Phase 1 — Shared guest editor

### A · Visible preview and navigation · 4–6 h

- [x] Use the shared `CardPanel.tsx`, `CardFaces.tsx` and `app/thank-you/wedding.css`. Preserve occasion, wording, project recovery, guest access, pricing and the existing desktop workflow. Apply the toolbar to real and editable sample projects. Keep the finished-card tour read-only.
- [x] On a phone, show the front above **Crop**, **Format**, **Text** and **Preview card**. One tool panel at a time. Move upload, replace, gallery and account transfer behind **Change image**. Keep the current AI helper secondary until Phase 2. Give changes a reversible cancel action and one explicit save/continue path.
- [ ] Constrain the preview by available height. Keep the active control and preview visible together at 320, 375, 390 and 430 px, including with the keyboard up. Respect browser bars, safe insets, text zoom and landscape rotation. Release sticky positioning as the editor ends. Never obscure return address or navigation. Maintain 44 px touch targets, visible focus and accessible labels.
- [x] Preview the server-composed front before accepting edits. Support Front, Inside and Outside back. No implicit save when comparing. Reuse a prepared proof only for an identical source, orientation, crop and lettering. Surface composition errors and retain the draft.

### B · Touch crop and quality · 5–8 h

- [x] Default customer uploads to **Fit whole photo**. Switch visibly to **Fill card** on intentional drag or pinch. Ignore taps and jitter. When an axis has no crop room, explain how to zoom. Fit resets zoom to 1 and both offsets to zero. Do not discard uploaded originals.
- [ ] Use pointer capture, pan on one pointer, pinch around the gesture midpoint with two, clamp to the image boundaries, and handle cancellation, pointer loss and rotation. Apply `touch-action: none` only to the front image during Crop. Verify ordinary scrolling on every other surface. Support keyboard adjustments and accessible positioning controls as alternatives.
- [x] Keep `zoom` between 1 and 3 and `x,y` between −1 and 1. Convert display movements to the worker’s normalized crop offsets, including direction. Update estimates from the loaded, orientation-correct source dimensions. For Fill use the larger output-to-source ratio times zoom. For Fit use the smaller ratio at 1×. Show a gentle warning when `round(300 / scale) < 200`. Keep the worker authoritative for limits and final warnings. Test 199/200 ppi, large panoramas, fit recovery and failed replacements.
- [ ] Round-trip the draft across reload, retry, tool changes and saved-project recovery. Retain existing HEIC advice, valid converted JPEGs and the prior crop on rejection.

### C · Lettering and trim · 2–3 h

- [x] Offer Classic serif, Gentle arch and Playful stack in Text. Support the exact-text limits of 40 graphemes and three lines. Explain unsupported glyphs or overflow in place. Replace the silent preview failure with a visible recovery path. Never silently rewrite or drop words.
- [x] Keep full-bleed backgrounds. Place an optional, initially hidden **Show trim guide** control inside Text or advanced settings. Explain that the line will not print. Exclude the guide from finished proofs, saved files and exports. Keep the separate handwriting inset unchanged.
- [x] Fix [the shared renderer](../../lib/upload/lettering-renderer.ts) for both orientations. Measure actual glyph outlines, ascenders, accents, arch lift, rotations and shadow. Reposition, reduce arch or scale within the readable limit, or explain that the text does not fit. Enforce a 75 px inset on all four sides at 300 ppi. Never shrink the whole photograph to satisfy the lettering guide.
- [x] Rebuild `lib/wedding/artwork-worker.cjs` using the documented esbuild command in its source. Test SVG and worker render parity in portrait 1275 × 1650 and landscape 1650 × 1275, including the [baseline](evidence/SPRINT-0045/baseline.cjs) with `--require-safe`. Add permanent bounds regressions, raster and upload-studio checks. Preserve accepted historical proofs and paid snapshots.

### D · Orientation-aware artwork and acceptance · 7–12 h

| Entry | Current portrait | New 1650 × 1275 landscape composition |
|---|---|---|
| Wedding | Botanical | Florals at opposite corners with clear space for the heading |
| Kids’ Birthday | Birthday Balloons | Balloons and scattered confetti framing open lettering space |
| Group | Misty Pines | A wide continuous tree line and clear sky |
| Christmas Group | Laurel Wreath | Evergreen and berries arranged across the wider front |

- [x] Prepare four separately composed landscape masters, 4–6 h. Keep existing portrait defaults and stable IDs. Resolve a format-specific master when the sender chooses Landscape. Do not force existing projects into landscape. Use original or cleared work without baked-in wording. Inspect all exports at full size, including metadata, edges and lettering contrast under the [photography rules](../CANONICAL_PROJECT_BRIEF.md#photography-handling).
- [x] Implement a shared allowlisted resolver in `lib/wedding/artwork-policy.ts` and use it in the gallery, live preview, `lib/wedding/artwork.ts` and composition requests. Missing landscape companions retain explicit Fit/crop of the known original until Phase 2. No arbitrary client paths. Round-trip portrait → landscape → portrait, preserving the original and per-format edits. A customer upload never turns into a preset when switching.
- [x] **Keep landscape on the existing compose route.** Keep the direct landscape-preset rejection in `validation.ts`. Persist a verified normalized upload with its orientation and crop. Preserve a trusted source-preset ID for re-editing a composed preset after reload, validated against server-side provenance. Never infer it from a filename or user-provided URL. Legacy uploads without provenance remain uploads.
- [ ] QA, 3–6 h. Verify thumbnails, front and back, saved master, reload, approval, review, checkout quote and frozen orientation using isolated fixtures. Confirm dimension 3/top fold vs 4/side fold and the correct upright back. Test stale edits and return-link handoffs. No dispatch scripts. Repeat phone acceptance on the new revision. Earlier device passes apply only to the earlier build.

## Phase 2 — Optional AI edits

### E · AI edit with reversible comparison · 6–9 h

- [ ] Validate with parents and couples before rollout. Watch whether they can crop, type, preview, restore the original and send without signing in. Record observed friction and requested edits separately. Keep guest editing, previews and checkout independent of AI availability.
- [ ] Within **AI edit**, show verified sign-in if needed, the server-reported remaining allowance (up to three images per project in a rolling 24 hours), availability and applicable wait state. Respect feature, pilot, concurrency and budget gates. Explain which image and prompt will be shared. Require explicit consent for each selection or prompt change. No automatic generation or external upload.
- [ ] Resolve a saved cover even before the sender opens manual editing. Distinguish allowlisted preset references, authorized project uploads and prompt-only creation. At admission and execution, bind the same selected image, orientation and reference to the job. Normalize JPEG presets to PNG before the PNG-only provider. Never send address, note or unrelated project data. Keep exact lettering as an editable layer outside the generated pixels.
- [ ] Store the original reference and crop, accepted version, unaccepted candidate and undo snapshot separately. Version the project-scoped session draft and restore only authorized references matching the current revision. Never persist raw image bytes, credentials or consent. **Compare** and **Discard** leave the accepted image unchanged. **Use this version** accepts it explicitly. **Undo** restores the previous crop, format and lettering. The normal save path commits the choice.
- [ ] Use mock provider tests for valid and unknown presets, missing or cross-project uploads, consent withdrawal, sign-in, exhausted allowance, 120-second timeout, replay, refresh, late results and stale drafts. Reconcile unresolved jobs by ID before retry. Reuse idempotency keys for the same intent, refresh allowance after attempts and never overwrite newer edits.

### F · Remaining landscape masters · 2 h

- [ ] Apply D’s artwork, orientation and proof checks to Olive & eucalyptus, Ivory garden florals, Botanical arch and Garden roses. Verify every gallery entry against the registry. Hold any uncleared composition without blocking Phase 1.

## Release checks and rollback

- [x] Run TypeScript, production build, offline CI, artwork and AI fixtures, and desktop and phone-width browser tests. Save sanitized proof comparisons, input/output dimensions, revision and observed failures. No real provider, customer upload, payment, mailing or production deployment in local checks.
- [ ] On physical iPhone Safari and relevant Instagram/Facebook webviews, repeat Crop, keyboard, scrolling, camera roll, draft recovery and checkout on each changed entry. Use the [0043 safety and payment criteria](SPRINT-0043.md#work-and-acceptance-tests). A simulated browser width does not count as device evidence.
- [ ] Confirm the separate account Upload Studio still accepts and returns artwork, including shared lettering changes. The single-card builder retains its [portrait-only contract](../CANONICAL_PRODUCT_SPECS.md). A broader personal-builder rollout needs its own format and checkout proof.
- [ ] Hold any failing placement. If needed, withdraw the new toolbar or AI drawer independently, preserve normalized saved art, source references and paid proof hashes, and fall back to the prior verified editor. Stop release on crop mismatch, out-of-bounds lettering, lost edits or a guest sign-in requirement.
