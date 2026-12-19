# Sprint 0047 follow-up to build 004

Scope is staging only. The comparison starts at `353aa4d`. The tests use isolated data, mocked provider responses and no fulfillment.

| Finding | Expected behavior and local evidence |
| --- | --- |
| Late payment return | An expired, issued intent remains checkable by the authorized payer on the matching active project. Status never enables payment. The checkout suite rejects reissuance and revoked access, checks a concurrent cancellation and confirms the same successful intent twice for one purchase. The browser effect test covers missing session storage and a pending confirmation. |
| Stale offer release | The order, offer counters and transfer checkpoint share one transaction. The transfer test changes the lease after the payment checkpoint. The old worker cannot release the hold or fail the order. A retry releases it once. |
| Transfer capacity | A reservation takes a daily slot for 24 hours. After that, the source stays locked for recovery. The transfer test retires an uncertain hold, fills all five new slots and recovers the original destination twice without consuming another slot. |
| New campaign at transfer | Transfer uses the same checkout measurement rule as a new reservation. Tests preserve the original start time and identifier through a later external campaign, a newer tagged visit, a direct visit and unavailable attribution. |
| Multiple studios | The chooser probes up to 12 backups per studio cookie namespace. The Sprint 0047 test fills the Group namespace and still finds Kids and Wedding backup checkouts. Anonymous visitors still have zero database reads. |
| Unresolved orders | A capture amount mismatch counts once at both campaign and studio level with no retained purchase. Malformed captures go to the unknown studio. The report test also reorders three test reservations sharing a single checkout. |

## Muse follow-up

- Build 003 and 004 retests reused an earlier checkout. Both later reservations recorded `qa_s47_muse`. The original start belongs to `qa_winter_thanks`. A new test should use a new project and checkout. See `docs/MUSE_STUDIO_MEASUREMENT.md`.
- The local browser run in WebKit and Chrome exercised the four studios, Back and Forward, pending late returns and cancellation or settlement. It also exercised the saved list, public Kids and Wedding reentry, refresh, and an explicit return to the editor.
- A separate local WebKit run created 12 genuine backup sessions against the mock database, displayed all 12 options at the limit and restored a different project. The cap stays at 12 per namespace. The five-start rule is independent.
- The pricing line separates the included costs from the delivery estimate. The explicit selection check after cancellation remains in place.

Physical iPhone Safari, Instagram and Facebook checks remain open. Local browser evidence does not establish wallet, provider event or device behavior. The production scheduler, coverage cutover and release remain outside this change.
