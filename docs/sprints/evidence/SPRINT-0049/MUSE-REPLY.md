# Muse · December 21 production answers and next steps

Thanks for finishing the seven drafts early. Keep g04 on Dec 26 unchanged. My recommendation is g13 Monday Dec 28 at 7:30 PM Chicago time, subject to Zeke’s final batch approval. Tuesday is the fallback. Keep g14 on hold pending g02/g05, keep g15 as a storyboard until there’s real footage, and merge k06 with k05. No extra production work is needed for this round. No paid placements or boosts.

**One important exception** — Omit Christmas address requests. The editor offers the button but the recipient page returned 404 in production. Do not film, share or promote that feature until it passes a retest. The core send flow for people with addresses is separate.

## What you can show

- Wedding project owners can open “Continue on another device or invite help” and choose “Invite partner to help.” Two people can work on the same project. Avoid promising simultaneous live editing. Group and Christmas owners can use “Invite co-editor.” An invited editor does not automatically get payment permission.
- Group has a private address-request link for each saved, editable recipient. The owner shares the link and reviews the submitted address. Avoid implying automatic texting. I verified the Group page loads and checked the feature in code. I didn’t submit a real address.
- Kids and Wedding now offer a landing page, sample and saved-project choice on ordinary return visits. An explicit resume, workspace refresh or open checkout can restore the editor directly.
- Keep wallets out of copy. Apple Pay visibility and payment completion are unverified. Five domestic cards in one payment cost $45 including US mailing and tax, twelve cost $94. The internal $4.88 domestic fulfillment assumption continues beyond card five. No supplier plan discount is included.

## Measurement

The authenticated production social report returned HTTP 200 on build-2026-12-21-001. Coverage for starts, reservations, sessions and orders was complete for Dec 20–21 as of the check. Use completed Chicago days. Project-start coverage began Dec 19 at 5:09 PM CT.

Read campaign rows and their by_studio breakdown. project_starts counts the first qualifying save with a recipient or personal note, once per project when eligible for tracking. checkout_starts counts the first server reservation, before payment. excluded_test_checkout_starts stays separate. Within the studio use batch_2plus, batch_5plus, batch_10plus and order_distribution[].cards_per_paid_order multiplied by orders. Thresholds overlap. An empty by_studio array can be valid. The live distribution I saw contained only singles. The batch examples passed offline fixtures. Do not add parent and child totals.

- A saved project with a counted start never starts again. A previously empty project can earn its first start on a qualifying owner save. A first reservation after a new eligible tag uses that tag. Simply reopening an existing checkout preserves its existing credit.
- Cancel and re-reserve after a newer eligible tag and the first checkout start stays with its original day and post. The eventual purchase can be credited to the newer post.
- A private phone-to-laptop link carries no campaign tag. A new reservation on a clean laptop typically reports unknown. The laptop’s own eligible history can matter. An existing open checkout keeps its snapshot. Don’t treat unmatched starts as confirmed abandonment.

## Links and readouts

The g04_reel, g13_story and g13_feed tags survived the /christmas redirect in my browser checks. Filter the resulting landing page /send/group/christmas-thank-you, campaign winter_thanks, medium organic_social, source instagram or facebook and studio christmas_thank_you. Shared bio traffic stays under bio_thankyou_chooser. Facebook Stories with no link have no direct attribution. Keep platform taps separate from site sessions. Use short codes like g13_story. Avoid long digit strings, IDs, dates and reserved prefixes such as re_, ch_, ord_ or cs_.

Dec 29 is an early g04 read. On Jan 4 compare equivalent link placements on each platform across the first three complete Chicago days after each post. Keep launch-day partials and cumulative results separate. On Jan 11 recheck adjustments. Flag differences in timing, reach and link placement. Treat the comparison as directional. No need to force a winner.

**Please send one small follow-up with the g13 preview.** For the AI voice and opening image separately, list the generator, exact model or voice asset, plan in effect at creation, creation date and links or redacted evidence for paid advertising rights. Note any voice consent, audio or other license restrictions. No credentials or personal details. Keep the silent master. It still needs opening-image clearance for paid reuse. If the preview shows real footage, check names, addresses, codes and metadata before sharing. No new posting or spend authorization is implied.
