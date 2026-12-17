# Send My Notes: canonical product specifications

**Reviewed December 11, 2026.** October 11 API verification is retained; November 9 founder confirmation, supplier receipts and current supplier pages update the facts. Companion to the
[canonical project brief](CANONICAL_PROJECT_BRIEF.md).

Use this table for customer copy, preview geometry, payment descriptions, and
fulfillment changes. An unresolved detail is not permission to reuse an older
claim. This document describes verified configuration and supplier guidance; it
does not claim the current storefront has been corrected.

| Property | Canonical status | Evidence / copy rule |
| --- | --- | --- |
| Fulfillment provider | Handwrytten API v2. | `lib/handwrytten.ts` uploads artwork, creates a custom card, then submits an order. |
| Single-card format | **A2 Folded Portrait**, `dimension_id: 4`. | Confirmed by authenticated read-only `GET /v2/design/dimensions`. |
| Single-card folded dimensions | **4.25 × 5.5 inches** (portrait). | Live card catalog independently reports `details_size: "4.25 x 5.5"` for dimension 4. |
| Single-card open dimensions | **8.5 × 5.5 inches**. | Live dimensions response: `open_width: "8.500"`, `open_height: "5.500"`, `format: "folded"`. |
| Single-card front aspect ratio | **17:22**, approximately 0.7727. | Derived from verified folded dimensions. 5:7 artwork is not the same geometry; do not describe it as exact A2 parity. |
| Cover | Customer-selected or generated artwork, uploaded as `type: "cover"`. | Printed artwork; source imagery is not evidence of a letterpress process. |
| Interior | Message written by automated equipment holding real pens. | Supplier documentation; integration sends `message` and a handwriting `font_label`. |
| Optional greeting | Concatenated with the note into the same pen-written message. | Current implementation does not send the optional greeting as a separate printed header. |
| Paper weight / finish | **120 lb vellum cardstock — founder-selected working specification, November 9.** | Handwrytten publishes #120 vellum for design-file printing. Founder is approximately 90% certain this is our stock and explicitly selected it. This is the adopted working spec, not independently verified API-SKU evidence; no cotton or archival certification claim. |
| Envelope | **White envelope**, addressed and mailed by Handwrytten. | Supplier custom-card design specifications, rechecked November 9. No envelope basis-weight or special-finish claim is needed; the older 70 lb claim has no recorded source. |
| Addressing | Request includes recipient and personal sender/return address. | Preserve personal return identity; verify the produced envelope before claiming exact preview parity. |
| Postage | Supplier says First-Class USPS and a real stamp. | General supplier FAQ; no explicit stamp selection in current order payload. Do not promise a particular stamp design. |
| Mailing origin | Supplier says Phoenix, Arizona postmark. | Do not imply the postmark is local to the sender or Lake Forest. |
| Preparation time | Supplier general guidance: aim to complete in **1–2 business days**, dependent on queue and order size. | No verified 2 PM ET cutoff or same-day guarantee for this integration. |
| Transit time | Supplier FAQ: typically **2–7 business days domestically**, may take longer. | Separate transit from preparation; estimate rather than guarantee. Another supplier article gives 1–5 days, so the FAQ's broader window is the interim guidance. |
| Tracking | Order/fulfillment status is supported; actual tracking depends on service and returned data. | Do not promise tracked delivery or confirmed receipt for every stamped letter. |
| Single-card customer price | Regular domestic single **$9 USD**, including mailing. Eligible international destinations add **$5**. | [Server pricing](../lib/order-pricing.ts) sets the 900-cent base and 500-cent upgrade. Applicable discounts and the private repeat offer can change the payable amount. Studio pricing appears below. |
| Actual supplier charge | **$4.88 per single domestic card**, including **$3.75 card + $0.82 postage + $0.31 tax** in the reviewed orders. | Founder confirmation November 9 and actual Handwrytten order receipts dated November 4 and 7. These are actual observed charges, not catalog estimates; recheck if destination, taxes, pricing or product changes. |
| Stripe fee | **$0.56 on an undiscounted $9.00 single-card charge.** | Founder-confirmed November 9. Do not apply this fixed amount to discounted, international or multi-card payments. |
| Single-card contribution | **$3.56 / 39.6%** after the confirmed supplier and Stripe charges. | Arithmetic: $9.00 − $4.88 − $0.56. Before advertising, generation/hosting/support costs and refunds; not net profit. |
| Handwriting styles | October 11 API evidence covers five mapped styles: Casual David, Charming Chase, Carefree Kate, Executive Adam, Dapper Will. | Authenticated `GET /v2/fonts/list`; do not equate font availability with verified physical line wrapping. |
| Message fit | Safe limit not established by this audit. | Legacy UI permits 500 note characters plus a separate greeting; `/new` uses 450 combined. Neither alone proves physical fit across styles, line breaks, and margins. |
| Apple Pay | **Unverified end to end.** | Founder tested a Stripe payment, not Apple Pay. Device-type labels do not verify a configured wallet. |
| “60 seconds” | Experience target, **not measured completion time**. | Do not confuse checkout speed with preparation or delivery speed. |

## Large orders and claims · December 15, 2026

The founder requested a 24-hour window for supplier pricing review on individual orders above ten cards and narrower voluntary remedies for problems outside SendMyNotes’ control. December 17 clarification from the founder — this is a private production control for the first large orders. Keep the alert and release checks on verified live payments. Staging skips this pricing hold. Use the standard 1–2 business day preparation and 2–7 business day domestic transit estimates at every quantity. Keep the internal timer out of customer pages, receipts and date calculations. The proposed 60-day claim deadline and terms require review. See [policy evidence and operating notes](CLAIMS_AND_LARGE_ORDERS.md) and [release status](RELEASES.md).

## Group senders · November 30, 2026

The founder approved three entries for group sending. Wedding, kids’ birthday thank-you and general group projects share the following product decisions.

| Item | Specification |
| --- | --- |
| A2 portrait | Supplier dimension 4, side-fold, 4.25 × 5.5 inches closed, upright 1275 × 1650 pixel trim artwork. |
| A2 landscape | Supplier dimension 3, top-fold, 5.5 × 4.25 inches closed, 5.5 × 8.5 inches open, upright 1650 × 1275 pixel trim artwork. Dedicated upright back colophon. |
| Studio price · December 15 staging decision | Each checkout includes up to 250 selected cards. The first five are $9 each and every additional card is $7. Tax and domestic mailing are included. Add $5 per eligible international envelope. The count restarts for each separate payment. Personal cards remain $9 each before offers. |
| Earlier studio checkouts | Preserve the frozen quote and receipts. Previously one rate applied to all selected cards at 1–10 for $9 each, 11–25 for $7.50, 26–99 for $7 and 100+ for $6.50. |
| Planned cards | A founder-approved project list can lock its unit price for later payments within its term. The ordinary rate applies to a fresh selection without an approved plan. Charge only selected cards. |
| Proof acceptance | The founder accepts Handwrytten dashboard proofs for this release. Saved design 471270 is portrait and 471271 is landscape. Both have a 0.30-inch supplier writing inset. The production fit check uses a conservative 450-character limit and estimates line breaks by handwriting and orientation. Each real note can wrap differently in the supplier tool. |

The proofbook contains the six captured dashboard faces and 420 handwriting cases, with separate supplier and local review fields. The inside capture is the supplier’s blank base design. Each note’s dashboard composition must be inspected to record a font-fit result. [Specifications and evidence](proposals/2026-11-30-group-sender/supplier.md) · [Open the proofbook](proposals/2026-11-30-group-sender/proofbook.html)

**Studio handwriting evidence · December 16.** The [December 1 supplier composer review](proposals/2026-11-30-group-sender/supplier.md) also records Ambitious Anita (`hwAnita`) and Cozy Caitlin (`hwCaitlin`). Those are dated composer observations. Confirm the current catalog and individual composition before claiming current availability or physical fit. The October five-style API check covers a different scope.

## Evidence and authority

1. [Founder decisions](CANONICAL_PROJECT_BRIEF.md) establish product strategy and
   the November 9 purchase baseline. [Business evidence](evidence/business-facts-2026-11-09.md) records actual costs and their scope.
2. Live authenticated catalog responses establish our selected format. The
   sanitized [dimensions evidence](evidence/handwrytten-dimensions-2026-10-11.json)
   and [supported-style evidence](evidence/handwrytten-styles-2026-10-11.json) contain
   no keys, message content, addresses, or customer identifiers.
3. [Handwrytten API documentation](https://www.handwrytten.com/api-redoc/) describes
   endpoint contracts.
4. [Supplier FAQ](https://www.handwrytten.com/about/the-company/) supports real pens,
   personal return address, stamp, postmark, and general fulfillment timing. Its
   120 lb statement relates to a design-file printing option and does not confirm
   this API-created product's stock.
5. [Supplier design specifications](https://www.handwrytten.com/resources/card-design-specifications/)
   and [customizer guide](https://cdn.handwrytten.com/www/2025/07/Card-Customizer-Quick-Guide-2025.pdf)
   distinguish folded A2 from flat 5 × 7 cards.

## Evidence updates and narrow remaining details

The November 9 [business evidence record](evidence/business-facts-2026-11-09.md)
closes the supplier-cost question with actual receipts and records the founder's
Stripe fee. Preparation, transit, postage, postmark, real-pen writing and white
envelope facts are supported by current supplier documentation. No new order was
placed to establish these facts.

The founder selected **120 lb vellum** on November 9 after reviewing the supplier
FAQ, with approximately 90% confidence that it is the stock for our product. This
resolves the working specification choice; the public FAQ does not explicitly
identify API dimension 4, so the verification scope stays visible. Record direct
SKU confirmation if obtained; do not describe the choice as a measured or
independently supplier-verified result. Envelope weight is not required product copy.
A universal character limit or exact on-screen/physical line-wrap match also
needs separate evidence. Supplier templates establish layout guidance, not a
successful physical-fit test for every font and message.

Supplier facts must be reverified if the dimension, product, account pricing, or
fulfillment contract changes. Do not A/B test conflicting physical specifications
as if both were true.
