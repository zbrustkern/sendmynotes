# Second-card paid history

Firestore holds one private document per environment and effective sender email or account ID. The document contains the lexicographically smallest two distinct paid parent order IDs. One matching ID can represent the source itself. Two IDs prove another purchase. Sorting makes captures and webhook replays deterministic. Grant claims and issued sessions keep their existing identities.

Historical membership follows the released `otherPaidOrder` predicate, including single and multi-send parents. A positive Stripe order with a verified measurement, or a bound intent and a status past pending/verification failure, counts. The existing test, comp, founder, and origin exclusions remain. A linked positive capture with the exact payable amount, currency, and environment can arrive before the order status or measurement. The index records it in the transaction that records the fact. An intent on a pending order alone does not count.

A refund, dispute, or later commercial review can disqualify a **current source**. The released history rule still counts a former purchase that was subsequently refunded or reclassified by review. Changes to the order flags used by the history rule, its effective contact, privacy consent, or deletion status do change index membership. When a previously counted identity changes, the small inventory rebuilds the two representatives from all remaining purchases. Account deletion requests exclude the owner's historical parents. Explicit omission wins over old email and sender-key fields. A legacy sender-key-only parent can match a future provided email. Index keys and order IDs stay on the server.

## Operate the migration

Deploy the dual-writing revision with the default legacy reader first. The operator uses Firestore application-default credentials and an authenticated gcloud CLI with access to the target project's runtime secrets. The CLI fetches the same pinned secret versions as App Hosting, using bytes in process memory. It prints aggregate counts. This operation calls no fulfillment, Stripe or outreach service.

Run the following per project, first with `sendmynotes-staging`, then with `sendmynotes-2a417`.

```sh
node --import tsx scripts/second-card-history.ts sendmynotes-staging dry-run
node --import tsx scripts/second-card-history.ts sendmynotes-staging apply
node --import tsx scripts/second-card-history.ts sendmynotes-staging verify
node --import tsx scripts/second-card-history.ts sendmynotes-staging enable
```

Dry-run and verify do not write. Apply reconciles exact contents and obsolete rows in one Firestore transaction and records aggregate audit counts. A terminated transaction can restart from the beginning. Concurrent captures either precede the inventory snapshot or update it after commit. Verify compares the materialized index with that inventory and runs the released queries for every matchable paid source. The output separates known saturation, contact/privacy and capture-timing corrections from unexplained differences. Enable repeats the comparison and requires reconciled coverage, zero unexplained differences, zero ambiguities, and no outstanding writes.

Production had 64 parents and staging 44 at the December 5 preflight. The single-pass census stops above 150 parents, avoiding partial coverage. Normal captures continue incrementally. If an identity repair outgrows the bound, affected stored representatives are discarded and new indexed issuance is held pending reconciliation. Regular checkout remains available. Revisit the census bound before the inventory reaches it. After direct administrative data corrections, reconcile with apply and verify before enabling the reader again.

To return to the released history logic, run `node --import tsx scripts/second-card-history.ts sendmynotes-staging rollback` with the intended project ID. This affects history selection independently of issued sessions, capture evidence and redemption balances. Re-enabling requires a fresh verified comparison.
