# First large order · operator checklist

[Plan](../../SPRINT-0052.md) · [Admin](https://sendmynotes.com/admin?tab=wedding) · [Incident runbook](../../../WEDDING_INCIDENT_RUNBOOK.md) · [Pricing hold](../../../CLAIMS_AND_LARGE_ORDERS.md)

**Use today.** Zeke owns monitoring and escalation. Leave the existing automated release and submission path in control. Check records privately. No test dispatch, manual supplier order, forced release or replay. The additional Admin indicators in Sprint 0052 are planned. If a field is missing, use authorized read-only records or escalate to engineering.

## At payment

- [ ] Confirm one verified live capture for the frozen quote, expected amount and count. Check the manifest and household count once assembled. Investigate any mismatch, dispute, refund activity or missing receipt separately. A receipt alone cannot establish supplier acceptance.
- [ ] For 11 or more cards, record the original verified payment time and release time 24 elapsed hours later. Review costs and any requested date before release. A subscription is optional. An unanswered pricing email will not stop automatic release. If timing or payment is unsafe, escalate for authorized intervention **before** release.
- [ ] Check Admin independently during the hold and around release. Pricing mail routes to zeke@sendmynotes.com. Inbox delivery is unverified. The support incident alert is separate. Assign a monitoring handoff if release falls overnight.
- [ ] Check the scheduled jobs, outstanding eligible work on the shared account, supplier cooldown, studio pause and existing incidents. Avoid outside sends against this account. A count of active orders alone cannot tell us how many cards are waiting.

## Budget time for the queue

| Cards | Hold | First to last submission | Payment to last submission |
| ---: | ---: | ---: | ---: |
| 10 | None | 45 min | 45 min |
| 11 | 24 h | 50 min | 24 h 50 min |
| 25 | 24 h | 2 h | 26 h |
| 50 | 24 h | 4 h 5 min | 28 h 5 min |
| 100 | 24 h | 8 h 15 min | 32 h 15 min |
| 250 | 24 h | 20 h 45 min | 44 h 45 min |

Assumes immediate first slot on eligibility and one successful submission every five minutes thereafter. Add time for the first scheduler tick, preparation, other customers, missed slots and interruptions. Supplier production and postal transit follow separately. Do not promise arrival from this table.

## After release

- [ ] Watch the first three attempts one by one. Compare distinct supplier IDs, card references, charges or credit debits and remaining pending count. Preserve the three-minute minimum after each supplier response or failure. Check progress hourly while draining, with a named handoff as needed.
- [ ] Investigate after two missed eligible scheduled runs as a suggested monitoring threshold. Exclude a valid hold, cooldown or known competing slot. Check last run, oldest eligible wait, active claims, configuration and review queue. Never reset the clock.
- [ ] Escalate any ambiguous submission, duplicate, payment rejection, conflict or systemic error immediately. Check the actual scope of any automatic pause. A studio pause alone provides no assurance about personal or outside traffic. Follow the incident runbook for authorized containment. Keep uncertain attempts blocked. Confirm each outcome with the supplier before considering a remedy.
- [ ] Reconcile every original card against its disposition and billing. Leave reissue disabled. Never refund a sibling as a workaround. Escalate any refund request promptly since it can block reissue across the batch.
- [ ] Check explicit mailing evidence for each accepted order separately. A stale status lookup or missing webhook does not justify another order. Compare supplier records privately if Admin lags. Record outstanding issues, who owns the next check and when. Keep customer information out of evidence.
