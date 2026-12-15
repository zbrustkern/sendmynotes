# December 14 staging QA and local corrections

Firebase reported 100% staging traffic on `sendmynotes-staging-build-2026-12-15-001` at `f12a62b` during the recheck. The original tester did not see a build string. The retest used fictional data in desktop Chrome, blocked third-party requests and stopped before payment. No release, fulfillment or mail was requested.

| Finding | Hosted observation | Isolated correction or disposition |
|---|---|---|
| Personal checkout | Two recipients reached $18 review with no visible test notice. Selecting Boston left Chicago in the mailing summary. Campaign tag survived. | Show the test or hold notice and test action from checkout configuration. Bind the preview and postal details to the selected recipient. Preserve live payment behavior. |
| Christmas discovery | Both shortcuts returned 404. Both root query aliases showed 26 designs. The existing Group Christmas entry worked at five cards for $45. Its share image matched Laurel Wreath in the hosted metadata check. | Use /christmas for the multi-send thank-you studio and /occasions/christmas for the seven individual designs. Support both query aliases and a link from the filtered gallery into Group. Preserve campaign tags and remove private card fields. |
| Group choices | Four designs including Laurel Wreath. | Add the seven existing holiday illustrations to the Group gallery. Keep the original defaults for general and Christmas Group. Defer loading offscreen gallery images. |
| Kids lettering | A uniform 1275 × 1650 JPEG with empty lettering had no SVG overlay. The saved project had zero lettering characters. No pixels differed from the solid background after save or after clearing session storage and reloading. | No reproduction. Added a blank-lettering raster regression. Retain the reported symptom for follow-up if a specific input or older draft reproduces it. |
| Group approval | Approving after sign-off changes at 0, 350 and 800 ms returned successful save and approval responses. Each retained the fingerprint and one approved row. | No reproduction. No change to approval sequencing. |
| Payment choices | Group and Wedding use the same automatic payment method setting. The hosted retest blocked provider scripts. | No evidence of separate app method lists. Available wallets and payment methods remain device and provider checks. |
| Loading | General Group opened in about 1.2–1.4 s. Creating the project took about 0.85–1.95 s. | A few observations cannot establish performance or a regression. No speed improvement claimed. |

The founder walked through phone checkout without placing an order and cleared isolated editor development. Payment completion, decline and recovery, receipt and attribution, Apple Pay, camera-roll HEIC and in-app browsers remain unverified on a physical iPhone. See the [device matrix](../SPRINT-0044/REVIEW.md#physical-iphone-matrix). The desktop checks do not clear those cells.

Local checks passed on the isolated branch. Chrome followed both shortcuts, selected seven holiday designs on the root aliases and /send, switched back to All, retained the test campaign and removed private query text. TypeScript and the card link, redirect, personal review, checkout resume, multi-send checkout and presentation, studio gallery and isolated artwork suites passed. Payment-mode and address assertions use local fixtures.

## Second report and staging follow-up

Firebase served `70972be` on staging build `2026-12-15-002` after the review fixes. Review-only flags, supplier test mode, manual release and the test publishable key were confirmed. Hosted Chrome prepared and reopened each landscape default and restored its portrait source. The Christmas routes and filters passed, including mixed-case Christmas. Personal review showed the test notice and $18 test action with both addresses and the correct second mailing summary. No payment was submitted.

Repeated the empty-lettering test at 390 px with a uniform 1275 × 1650 JPEG. The prepared proof, saved image and reloaded image had zero nonuniform pixels and the saved text length was zero. Neither the reviewed main revision nor staging had the reported placeholder string in the builder. This does not rule out an older saved image, draft or a device-specific case.

The additional live-site report led to these staging changes.

- Use the project's note for the handwriting preview. Shared notes keep the shared wording. When gift details are present, explain how to use Personal notes to thank recipients individually. The separate sample tour still uses fictional gift-specific notes.
- Match the catalog's Olive & Laurel Wreath title. Label the portrait artwork Floral bunting and the landscape artwork Birthday balloons. Keep both artwork files and existing cover IDs stable.
- Recognize Greeting name in spreadsheets. Preserve a state or province entered before choosing a country and match full region names to codes when available.
- Label the local estimate until the server returns a batch quote. A cleared selection invalidates prior requests. The server continues to validate the total and address before payment.

The follow-up passed the optimized build, offline CI and a local Group walkthrough. A fictional recipient retained IL after choosing the US, a sign-off edit was approved on the first click, and the complete one-card project received a $9 quote. Performance, wallet availability and physical-device checks remain separate.
