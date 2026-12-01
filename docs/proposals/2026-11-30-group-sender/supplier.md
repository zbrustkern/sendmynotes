# Handwrytten folded A2 artwork

**Evidence for design review · November 30, 2026**

The account’s recorded dimensions response identifies folded A2 landscape as **dimension 3** and folded A2 portrait as **dimension 4**. The November 30 documentation review establishes how to select those formats and prepare a proof. Handwrytten subsequently saved and rendered both synthetic designs. The founder chose its dashboard as the acceptance reference for this release. [Authenticated October 11 catalog response](../../evidence/handwrytten-dimensions-2026-10-11.json) · [Handwrytten API reference](https://www.handwrytten.com/api-redoc/)

| Property | Portrait | Landscape |
| --- | --- | --- |
| Open trim, width × height, from catalog | 8.5 × 5.5 in | 5.5 × 8.5 in |
| Closed panel, derived from fold | 4.25 × 5.5 in, left fold | 5.5 × 4.25 in, top fold |
| Upright trim image at 300 ppi | 1275 × 1650 px | 1650 × 1275 px |
| Critical-art safe area, based on 0.25 in inset | 3.75 × 5 in | 5 × 3.75 in |
| Exterior spread viewed flat | Back on left and front on right | Inverted front on top and upright back below |
| Inside when opened | Writing on right | Writing on bottom |

### Separate files and API fields

- The customizer takes separate front and back images. Its April 2026 guide calls for high-resolution JPEG or PNG at 300 ppi. The supplier prints in CMYK. Keep an upright screen master and proof color conversion on the export. The existing project upload limit of 15 MiB and accepted WebP input belong to our intake. The documented API upload schema gives a binary file and image type without a byte ceiling. [Handwrytten customizer guide, pp. 1–2](https://cdn.handwrytten.com/www/2026/04/Card-Customizer-Quick-Guide-APR2026_v2.pdf) · [Handwrytten API reference](https://www.handwrytten.com/api-redoc/)
- The API documents `GET /v2/design/dimensions` for the format IDs. For future implementation, `POST /v2/cards/uploadCustomLogo` accepts multipart `file` and `type`. `POST /v2/cards/createCustomCard` takes `dimension_id` and `cover_id` for the front. Our portrait integration uploads the imprint as a logo and sets `back_type: "logo"` with `back_logo_id`. The reference also offers `back_size_percent`, alignment controls and `back_cover_id` for full back artwork. Use one back-placement method and prove the result at the intended size. The image-quality check at `/v2/cards/checkUploadedCustomLogo` can flag resolution. [Handwrytten API reference](https://www.handwrytten.com/api-redoc/) · [Current adapter](https://github.com/zbrustkern/sendmynotes/blob/63887a56eb227f47675fe77193d75f7859677f50/lib/handwrytten.ts)

### Where the printed template needs interpretation

1. **Trim and bleed.** The April guide’s landscape front and back rows give a 5.75 × 4.375 in image with bleed. The safe area is 5 × 3.75 in. At 300 ppi the bleed height falls on a half pixel. The generic web guidance, combined-spread table entry and illustrated exterior use different descriptions. Use trim pixels for proofs, retain source pixels beyond the crop for export, and verify the template’s exact cut and fold-edge rounding in the supplier’s separate-file flow. [April guide, pp. 1 and 5](https://cdn.handwrytten.com/www/2026/04/Card-Customizer-Quick-Guide-APR2026_v2.pdf) · [Supplier design specifications and source templates](https://www.handwrytten.com/resources/card-design-specifications/)
2. **Which way is up.** Page 5 shows an upside-down front above an upright back on the *combined exterior spread*. A closed-card preview should show both faces upright. The API describes the front image and the back image or logo independently. It does not specify whether a separate landscape upload is rotated during placement. Verify the transfer from upright master to processed front and back, using asymmetric artwork with legible edge labels. [April guide, p. 5](https://cdn.handwrytten.com/www/2026/04/Card-Customizer-Quick-Guide-APR2026_v2.pdf) · [API field reference](https://www.handwrytten.com/api-redoc/)
3. **Inside clear space.** Page 2 specifies 2 × 1 in at the upper right for folded landscape. Page 5 illustrates a 2 × 1 in blank at the upper left of the top inside panel. Keep both interior panels free of printed decoration for this release. The handwritten greeting, message and sign-off occupy the lower panel. Verify the handwriting envelope for each offered style with short and long notes and explicit breaks. [April guide, pp. 2 and 5](https://cdn.handwrytten.com/www/2026/04/Card-Customizer-Quick-Guide-APR2026_v2.pdf)

### How to review a landscape send

Use a synthetic finished front with a clear top edge, the proposed colophon and a representative note. Compare the upright UI, retained master and saved supplier rendering. Check legible back type, imprint size, bleed, top fold and writing placement. Record the actual transform, export pixels, back-placement settings and observed fit in the format definition. The founder approved the retail schedule for these senders. Actual supplier cost for a mailed landscape batch can be recorded from its first receipt. The two dashboard designs below were saved without placing an order. [Landscape back at folded trim](landscape-back.svg) · [Product cost evidence](../../CANONICAL_PRODUCT_SPECS.md)

## Saved dashboard evidence

Portrait design **471270** and landscape design **471271** each returned one front, inside and back preview. On both records `cards/view` reported 0.30 in margins, font size 34 and 500 catalog characters. SendMyNotes uses a conservative 450-character combined note limit. The upright separate front and centered 100% back-logo inputs produced upright closed-card faces in the returned landscape proof. The inset corner labels survive and the outermost bleed is cropped. The house, imprint and location are legible. The inside image is blank stationery until a note and handwriting are selected in the dashboard composer. [Actual landscape front](supplier-proofs/landscape-front.png) · [Actual landscape back](supplier-proofs/landscape-back.png) · [Recorded dimensions and IDs](saved-designs.json) · [Font-fit suite](proofbook.html)

On December 1, the Handwrytten composer displayed the near-limit and deliberate-break specimens on landscape design **471271** in all six offered styles. All 12 compositions showed complete sign-offs with no visible clipping. The 448-character Ambitious Anita specimen on portrait design **471270** also showed a complete closing. The dated review records the observed line wraps and writing panel for each synthetic specimen. [Composed-note review](supplier-proofs/composed-note-review-2026-12-01.json)
