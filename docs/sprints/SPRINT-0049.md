# Sprint 0049 — Paid acquisition readiness

**Engineering candidate · Staging only · December 21, 2026 · Production base `9027540` · Authorized spend $0**

[Production checks](evidence/SPRINT-0049/READINESS.md) · [Reply to Muse](evidence/SPRINT-0049/MUSE-REPLY.md) · [Scorecard](evidence/SPRINT-0049/SCORECARD.md)

Original handoffs for reference — [Gemini review prompt](drafts/SPRINT-0049-GEMINI.md) · [Muse creative brief](drafts/SPRINT-0049-MUSE.md) · [Decision rules](#when-to-ask-for-a-paid-test)

## Pyramid index

**L0** — Restore the Christmas address form and keep purchases attributable after a later paid click. Decide whether a specific occasion can support the cost of finding a paying sender. Finish with a recommendation Zeke can accept, decline or revisit.

**L1** — Verify recipient privacy, sender review and same-session campaign changes. Prepare the Christmas creative first. Use the December 26 organic campaign to look for purchases of several cards. Prepare Wedding Search as a separate January option. Compare contribution after advertising using only evidence we can support.

**L2** — [Staging scope](#staging-scope) · [Evidence](#what-we-know) · [Work and owners](#work-and-owners) · [Measurement](#how-to-read-the-results) · [Acceptance](#definition-of-done)

## Staging scope

Zeke authorized both engineering fixes for staging only on December 21. Production and spend are on hold. [Review guide](evidence/SPRINT-0049/REVIEW.md)

- Serve the existing address form at the Christmas invitation path, including previously issued unexpired, unredeemed links. Keep recipient pages private and retain owner review.
- Classify the later eligible purchase touch separately from session entry. Preserve the original checkout start and avoid double-counting in the organic and paid reports. No historical backfill.
- Remaining campaign tasks depend on future organic results, the actual creative exports and provider access. No external ads, messages or live purchase tests.

## Recommendation after review

Keep the December 26 g04 organic Reel. Prefer **Monday Dec 28 at 7:30 PM CT** for the g13 draft, with Tuesday as fallback and Zeke’s final batch approval still required. Keep the offer and voice consistent. Compare one gift with the whole list. Timing and placement differ, so treat the result as directional. No paid use until rights are documented for both the voice and opening image.

**Customer issue to address first.** The December 21 production baseline returned 404 for the Christmas private address link. Test an already-issued link and sender approval on staging. Keep this feature out of copy until verified. The normal flow with known addresses remains available. No production change is authorized here.

## Scope

Timebox preparation to two working days across December 21–24, with short readouts after organic posts run. Reuse the existing organic calendar and reporting. Draft locally. No publishing, scheduling, boosts, ad account edits, budgets, discounts, supplier enrollment, outreach, production changes or real payments. Existing organic approvals stand on their own. A completed sprint authorizes no spend.

## What we know

| Evidence | Implication |
| --- | --- |
| SendMyNotes Live, Chicago dates Nov 1–30 and Dec 1–20, 2026, read Dec 21 | 9 orders for $81 and 4 for $34. All 13 were single cards. 12 were attributed to paid traffic. Buyer counts, period spend and actual contribution were unavailable. These are orders, with no evidence yet of repeatable batch demand. |
| Muse handover, Google Search, Nov 2–8 only | $41.84 spent, 19 clicks and 3 attributed purchases worth $27. $13.95 per attributed purchase is a small historical sample. Current Google Ads reporting access is restricted to test accounts through our connector. |
| Sprint 0046 protected selection and price. Sprint 0047 added studio reporting and recovery. Sprint 0048 added Admin warnings and payment status retries. | Use the live studios, [measurement guide](../MUSE_STUDIO_MEASUREMENT.md) and [Admin incidents](https://sendmynotes.com/admin?tab=incidents). A mobile checkout smoke test and simulated purchase payloads leave live provider receipt and wallet availability unverified. |

### Economics before advertising

| Domestic order, one payment | Sales | Fulfillment | Processing | Contribution before ads |
| --- | ---: | ---: | ---: | ---: |
| 1 card, observed | $9 | $4.88 | $0.56 | $3.56 |
| 5 cards, illustrative | $45 | $24.40 | $1.61 | $18.99 |
| 12 cards, illustrative | $94 | $58.56 | $3.03 | $32.41 |

Use $4.88 per domestic card through and beyond five, with no plan discount. Batch fees above are [test examples](../MUSE_STUDIO_MEASUREMENT.md), never substitutes for missing live fees. At the old $13.95 acquisition cost those examples would leave $5.04 and $18.46 before overhead. A two-card sale signals intent but gives little room to acquire an order.

## Work and owners

| When, Chicago | Owner | Deliverable |
| --- | --- | --- |
| Dec 21 | Muse | Reported seven private concepts complete. g13 has voice and silent cuts. g14 waits on g02/g05. g15 needs footage. Retain w04/w05 and k06/k07 for January and merge k06 with k05. No additional creative work required before Dec 26. |
| Dec 21–24 | Astra | Verified production schema, tagged landing, editor controls and synthetic attribution. Record remaining evidence in the linked checks. Prepare a channel brief only if there is a plausible test. |
| Before batch approval | Muse + Zeke | Review the actual g13 export for privacy, claims, price, CTA and rights. Document generator, plan, asset, date and terms for each AI element before any paid reuse. |
| Dec 29 | Muse | Read g04 for Dec 26–28. Show g13 separately if posted. No early winner. |
| Jan 4 and Jan 11 | Muse + Astra | Use the scorecard for matched completed days, then refresh the original dates for disputes and refunds. Distinguish taps from site sessions and shared bio visits from linked posts. |
| Each readout | Zeke | Decide whether to hold, revise or request a costed test. No automatic launch. |

### Two proposed tests on paper

1. **Christmas, Instagram and Facebook.** Select one organic post with attributable purchase evidence. Draft a sales campaign measured on Purchase for US personal senders who have several people to thank. Use the same five-card offer and destination. Prepare placement-specific links. Do not boost the organic URL. Proposed cutoff for a paid Christmas decision is Jan 3. If evidence is thin by then, keep the rest organic through Jan 10.
2. **Wedding, Google Search.** Start with US couples looking for a service to write and mail multiple thank-yous. Draft exact and phrase variants of “wedding thank you cards written and mailed” and “send handwritten wedding thank you cards”. Screen out searches for free templates, wording examples, jobs and printable files. Check negative terms against intended searches. Prepare two ad drafts anchored in a personal detail for each guest. Evaluate Kids on organic evidence first.

Use the following as link specifications. Join the path to `https://sendmynotes.com` and set the four UTM parameters in table order. Only reuse `g04_reel` for the original asset. Allocate unused codes to new versions after checking Muse’s calendar.

| Path | utm_source | utm_medium | utm_campaign | utm_content |
| --- | --- | --- | --- | --- |
| /christmas | instagram | organic_social | winter_thanks | g04_reel |
| /christmas | facebook | organic_social | winter_thanks | g04_reel |
| /christmas | instagram | paid_social | winter_thanks_paid | xmas_ink_v1 |
| /christmas | facebook | paid_social | winter_thanks_paid | xmas_ink_v1 |
| /thank-you/wedding | google | cpc | wedding_search | mail_service_v1 |

Use g13_story on the Instagram sticker and g13_feed on the Facebook Reel link. Keep bio_thankyou_chooser separate. Facebook Stories have no direct link. Avoid date strings and reserved prefixes. Check the Christmas redirect to `/send/group/christmas-thank-you` preserves all four tags and the price. Use synthetic data and isolated tests. Keep QA, production organic and hypothetical paid traffic separate. No customer details, private links or IDs in tags.

**Local check on Dec 21.** At the destination paths, all five examples passed the [social parser](../../lib/stats/social-touch.ts) and [channel classifier](../../lib/attribution-classifier.ts) checks with plain UTMs. The two organic examples retained their campaign and content in the social parser. The general classifier labeled those same visits `other_campaign`. Use the social report for organic post comparisons. The three paid examples stayed outside organic and classified as paid social or paid search. These checks covered local parsing only.

## How to read the results

**Organic.** Read `/api/stats/social` in inclusive Chicago windows of at most 31 days. Select `bucket=campaign` and split by source, campaign, content, landing page and purchased studio. Keep parent totals separate from `by_studio`. Report sessions, first meaningful project starts, first reserved checkouts, retained orders, 2+/5+/10+ batches, cards and net sales. The thresholds overlap. A saved project's first reservation keeps its original checkout credit. A later qualifying touch may get purchase credit. The 30-day organic rule and private device handoffs can leave gaps. Never divide unrelated event counts to infer customer abandonment.

**Paid.** Keep platform spend and platform-attributed purchases side by side with verified server results. [The paid block](../../lib/stats/social-report.ts) groups by studio over the requested range. It cannot assign purchases to an ad, channel or creative. A lone active campaign still cannot rule out earlier paid touches. Never sum platform conversions across networks or add them to server sales. The pre-sprint build can omit a same-session organic-to-paid purchase from both social buckets. Verify the fix before mixing paid and organic traffic. Cross-check business health for overall totals, allowing for Christmas and Group being combined. Require a defensible match of spend and orders to the same scope and window before claiming campaign profitability. Otherwise show the studio comparison separately and mark campaign return unknown. Escalate a specific evidence gap before proposing any engineering.

**Scorecard.** Record the date range, as-of time, channel, studio, creative where supported, currency, reporting timezone, attribution window, coverage, exclusions, refund/dispute adjustments, cost basis, spend source and next action. Keep tests, free orders, friends/family and unresolved cases separate. Flag fulfillment problems. Use [the report contract](../MUSE_STUDIO_MEASUREMENT.md) for cents versus dollars. Count each distribution row by its `orders` frequency. Retain costs incurred on reversed sales. Show verified, estimated and unknown orders separately. Never fill missing costs with zero.

- Contribution after ads = net sales less processing fees, supplier charges and matched spend. Show no blended verified total if costs or scope are incomplete.
- Cost per retained order = matched spend divided by retained independent orders. At zero orders show spend lost and no ratio. Unique new buyers are unavailable, so leave customer acquisition cost and contribution per acquired customer unknown.
- If projects stall, check Admin for save or proof issues. If checkout stalls, check mobile payment and return warnings. If purchases appear only on one side, reconcile coverage, consent, timing and deduplication before changing creative.

**Provider checks in stages.** At $0, review [browser](../../lib/wedding/attribution-client.ts) and [server](../../lib/wedding/attribution.ts) fixtures, configured destinations and available read-only provider diagnostics. Previous single-card activity demonstrates only that path. Mark inaccessible evidence unknown. For the first eligible natural studio order, check USD total, one Meta Purchase across browser and server via the same event ID and the intended Google purchase action with transaction ID. A reservation alone must emit no Purchase. Keep live receipt, deduplication and ad credit distinct. Only a separately approved paid test can establish new ad credit. No synthetic live conversions. Do not rely on provider Group labels to isolate Christmas.

## When to ask for a paid test

**Proposed decision rules.** Christmas requires an attributable independent retained 5+ card order with at least 48 hours for initial checks, another meaningful project or reservation beyond that order, plausible demand relative to traffic and no unresolved checkout or economic concerns. One sale justifies investigation only. Review through Jan 3. With little evidence, skip holiday spend. Jan 4 remains the first planned comparison of both creatives.

For Wedding Search use relevant query demand, plausible cost per click, a working mobile checkout and healthy Google purchase configuration. Do not require a Wedding social sale. Divide expected cost per click by allowable cost per order for the required click-to-order rate. Compare with defensible evidence or show scenarios, keeping the rate unknown if unsupported. A Christmas sale cannot qualify Wedding.

For a future proposal use 50% of conservative pre-ad contribution per order as an initial target ceiling, rounded down to cents. The five-card example yields $9.49 and twelve cards $16.20. Use the smaller supported order size when uncertain. This is a planning cushion, not a measured conversion forecast.

The prior $50 Christmas and $100 Wedding ideas are **unapproved maximum scenarios**. Keep any further reserve unallocated. Before spending, Zeke would need to approve a specific channel, creative, dates, maximum total, stop rule and owner. Propose a review after twice the target cost with no verified order, or earlier if tracking, checkout or fulfillment breaks. Pause at that point, reconcile lagging orders and require a fresh decision. For any future launch require a platform-enforced total cap for the first tranche at or below the review limit. Daily monitoring alone is insufficient. Stop at the approved total regardless of results. If spend cannot be controlled at that size, hold. No automatic shift between channels.

## Definition of done

- [x] Muse reported seven concepts. [Original brief](drafts/SPRINT-0049-MUSE.md) is preserved for reference. Actual export and licensing review remain open.
- [x] Record the reporting checks and limitations, tagged destination proof and the scorecard with negative refund and overlapping attribution examples.
- [ ] Check the final g13 preview against [brand and image privacy](../CANONICAL_PROJECT_BRIEF.md) and [product claims](../CANONICAL_PRODUCT_SPECS.md). Record Zeke’s decision separately.
- [x] Log provider diagnostics or unresolved access gaps in the review guide.
- [ ] Decide whether the address-page fix is ready for release separately. Record paid tracking and license gaps before considering any ads.
- [ ] Deliver dated readouts. A documented hold is a valid result. All proposed timing, eligibility and margin thresholds remain recommendations for Zeke.
