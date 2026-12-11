# Public card-link privacy · December 11, 2026

Application commit `ef5d6c5fbebc55ac4faf06ffcd4ea58f6edc49c1` descends from the portal-shortcut release `680c539`. Firebase App Hosting reported successful rollouts on staging and production. Cloud Run served 100% of traffic on `sendmynotes-staging-build-2026-12-11-002` and `sendmynotes-build-2026-12-11-002`, respectively.

| Check | Result |
| --- | --- |
| Public instructions | Staging and production returned HTTP 200 with the reviewed file byte for byte. The file uses ordinary public links and directs private details into the form. |
| Direct and campaign entry | Synthetic note and street fields were removed on the first application redirect. A Google campaign tag continued to the catalog. The redirect included private/no-store and no-referrer headers in both environments. |
| Public shortcuts | The wedding shortcut, preview alias and thank-you page removed synthetic personal fields. Root, tagged catalog, thank-you occasion, wedding studio, new builder and sitemap returned HTTP 200. |
| Browser | Mobile-width Chrome on staging opened the kindness-and-support scenario from a legacy link. The synthetic note marker was absent from the editor, subsequent observed resource URLs and referrers. A guest entered new words and addresses and reached the $9 review screen. No payment was submitted. Physical iPhone and wallet acceptance remain open. |
| Local | TypeScript, card-link privacy, portal redirect/sitemap and 58 remediation assertions passed before promotion. Regression cases cover repeated fields, case variants, campaign attribution, saved-draft parameters and receipt routes. |

**First-request logging.** A bounded staging Cloud Logging search found the synthetic marker in the Cloud Run request-log stream. An incoming URL reaches hosting before the application can redirect it. The staged observation used synthetic values. It establishes the logging boundary and does not establish any real customer disclosure. Engineering owns review of ingress retention, access and selective omission before any future personal-link functionality. Keep public guidance on form entry.

**Rollback.** If a public route stops working, correct or revert the affected routing change against the previous `680c539` behavior and stage the same campaign, shortcut and guest checks. Preserve the corrected public instructions and privacy headers. Confirm the serving revision, public file and redirects after promotion.
