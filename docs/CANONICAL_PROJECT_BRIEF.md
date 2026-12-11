# Send My Notes: canonical project brief

**Established October 11, 2026. Reviewed December 11, including November 30 studio decisions.**
See the [December operating status and open questions](PROJECT_STATUS_2026-12-11.md) and [release history](RELEASES.md).
**Read first.** This is the current source of truth for audience, positioning,
brand roles, commercial baseline, payment evidence, and use of photography.
Product claims are governed by [canonical product specifications](CANONICAL_PRODUCT_SPECS.md).
Older proposals, experiments, and factory plans are historical context where they
conflict with these documents. A document's claim to be canonical or verified is
not itself evidence.

## Founder decisions and answers

| Topic | Canonical answer | Implication |
| --- | --- | --- |
| Audience | Personal senders are the core storefront audience. On November 30 the founder authorized a general group sender for individual senders, including a corporate sales customer. | Preserve personal positioning on the main storefront. The group sender accepts the customer’s own artwork, list and words. The wedding and kids’ birthday senders serve couples and parents. |
| Primary value | A thoughtful gesture made seamless. | The emotional impact of a physical personal note leads; phone convenience removes the work of sending it. |
| Customization | The custom aspect is part of thoughtfulness. | Preserve personal words and meaningful design choice. The placement of custom artwork generation remains a design hypothesis; the founder has not approved hiding or removing it. |
| Stationery quality | Secondary to the thoughtful gesture. | Quality supports the emotional promise. Paper specifications and atelier language must not dominate the sending flow. |
| Commercial baseline | **Six confirmed purchases outside friends and family**, confirmed by the founder November 9, 2026. October 11 had zero independent purchases and one founder test; that is historical. | Count purchases, not six assumed unique buyers. Exclude founder/friends/family testing, free orders and comps from independent acquisition reporting. Do not infer a conversion rate without an eligible-session denominator. |
| Single-card economics | **$9.00 price − $4.88 Handwrytten − $0.56 Stripe = $3.56 contribution (39.6%)**, for an undiscounted single domestic card. | Founder-confirmed November 9; two supplier receipts independently corroborate $4.88. Before advertising and other operating costs; not net profit or a universal fee schedule. |
| Follow-up policy | **Updated November 20, 2026:** Founder chooses each email manually from admin. Manual 1:1 follow-ups (including optional thank-you discount codes) are permitted for early customers and incomplete checkouts who provided an email. Automated sequences remain opt-in and paused by default. | Strictly honor unsubscribes, bounces, and complaints (`email_preferences`), include one-click unsubscribe links in every message, and auto-skip sympathy and other sensitive occasions by default. Manual outreach never manufactures opt-in consent or alters order classification; include the configured business postal address in the footer whenever set. |
| Payments | The founder successfully paid through Stripe. Apple Pay has not been personally tested. | A successful Stripe payment does not verify Apple Pay availability or payment in Safari or Meta's in-app browsers. |
| SendMyNotes brand | Sender-facing convenience service. The founder's intended direction is to purge Aster & Blanche from SendMyNotes. | Use SendMyNotes throughout the sender journey. The founder allows one brief house-stationery explanation beside the actual outside-back proof in all three studios. |
| Aster & Blanche brand | Recipient-facing landing page reinforcing the quality and thoughtfulness of the card if a recipient looks it up. A small optional sending funnel already exists there. | Keep the imprint on all three studios. The founder authorizes restrained, attributed links to single cards, Wedding, Kids and Group in the lower sending section of the recipient site. |
| Photography | Existing physical-product photos are authorized for marketing, provided the founder's personal information is excluded or edited out. | Only publish visually reviewed, sanitized derivatives. Never expose names, addresses, emails, order identifiers, or identifying codes from originals. |

## Historical ad evidence — October 11, 2026

Three founder-supplied previews were reviewed on October 11: Facebook feed,
Instagram Stories, and Audience Network mobile native. Visible copy includes:

- “Your words. Real pen and ink.”
- “Your words. Real ink. Mailed for you.”
- “A thoughtful card, without the stationery drawer or mailbox trip.”
- “Choose your design, type your message, and we will write it in” (the remaining
  text is behind “See more” in the supplied feed preview).
- “$9 including mailing”, the displayed domain `sendmynotes.com`, and “Shop now”.

The creative shows a close-up of actual handwriting. It sells a personal note
made convenient rather than AI novelty or a stationery specification. The site
should continue that promise. In the Stories preview, placement controls overlap
the headline and price region; this is a visible layout issue, not evidence of its
effect on clicks or sales.

At that review, the displayed domain did not establish the actual configured destination URL,
UTMs, campaign optimization event, outbound clicks, landing-page views, or
placement spend. Those were unknown in the October 11 preview review. See the dated
[November 9 business and release snapshot](PROJECT_STATUS_2026-11-09.md) for newer evidence. Do not infer an ad destination from an
unrelated professional thank-you route in the old dashboard.

## Measurement rules

The October 11 dashboard snapshot reports 160 visits, 5 cover selections, 6 notes
written, 5 address entries, 1 checkout initiation, and 1 paid order. These are
historical dashboard outputs, not a validated sequence of unique customer
completions. The existing metrics rollup increments event counters and counts
some step navigation as completion. Repeated activity, default card selection,
and entering a step can distort the implied funnel.

Report independent paid customer orders separately from founder testing, free
orders, refunds, and fulfillment failures. Establish unique eligible sessions,
step views, actual step completions, wallet readiness, and payment failures before
claiming precise abandonment percentages. The reporting window and amount of
founder/bot traffic in the 160 visits remain unconfirmed.

Older 2.1% or 3.5% conversion baselines, 145-second completion times, forecast
uplifts, repeat-order assumptions, and experiment sample sizes are not measured
results. Recalculate experiment plans from verified traffic and baseline data.

## Boundaries for the redesign

Guest sending, clear total price, preservation of the sender's words, and mobile
ease support the agreed value proposition. Custom cover generation, handwriting
controls, previews, scheduling, reminders, and address-book placement need to earn
their place through usability and conversion evidence.

The prior personal return-address requirement remains the working physical
product constraint; the founder has not authorized replacing it with a studio
address. Simplify entry while preserving the sender's identity on the envelope.

No final design paradigm or UI rollout has been selected by this brief. The
existing `/new` implementation is a candidate, not a proven conversion winner.
Changes in manufacturing specifications must come from supplier evidence, not
copy experiments. All brand copy must be accurate: do not claim human handwriting,
letterpress manufacture, embossing, archival certification, or a sender-local
postmark without evidence.

## Photography handling

Use the original photos as private source material. Crop out personal data when
possible; otherwise remove it in a derivative, then inspect the exported image at
full resolution. Check the card, envelope, handwriting, background, barcodes, and
metadata. Do not present a sanitized image as proof that the original physical
card lacked those details. Avoid altering the depicted handwriting or product
quality in a way that misrepresents fulfillment. Authorization to use photography
does not mean existing raw files are ready to publish.

## Evidence maintenance

Supplier charges and the current independent-purchase baseline are resolved as of
November 9. See [business evidence](evidence/business-facts-2026-11-09.md) and the
[product specifications](CANONICAL_PRODUCT_SPECS.md). Keep the October 11
[integration audit](HANDWRYTTEN_INTEGRATION_AUDIT.md) as historical evidence, not a
current defect list. Apple Pay end-to-end, exact physical message fit, and any
unrecorded paper/envelope manufacturing details still require their own evidence.
The old dashboard window is a historical measurement limitation, not a block on
reporting the founder-confirmed six purchases.
