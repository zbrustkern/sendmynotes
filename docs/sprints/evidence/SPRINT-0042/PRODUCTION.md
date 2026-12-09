# Sprint 0042 production verification

On December 8, 2026 the founder approved deployment and a one-year revocable grant. The private **SendMyNotes Live** ChatGPT plugin uses OAuth at https://sendmynotes.com/mcp for aggregate reporting. Staging remains separate. No continuing schedule or alerts were activated.

## Release and controls

- The first production build at `ea8f412` served all traffic with both flags off. Business health and MCP returned 503 and authorization discovery returned 404.
- All 96 selected regression tests passed and TypeScript passed. Firestore confirmed both delivery collection group indexes and both report composites ready, plus active TTL policies for rate limits and OAuth records.
- Firebase served `14b0ff6fdedb308abfac83778a64b0de25032a70` on 100% of production traffic in revision `sendmynotes-build-2026-12-09-002`. The remote main branch matched at 6:24 p.m. Chicago time.
- Separate pinned production credentials were bound at runtime. A valid internal request returned 503 before the founder grant was enabled. Discovery and consent checks passed. The service rejected unauthenticated MCP requests, an invalid redirect and malformed token input. Method, bearer, extra parameter, future date and Dot-to-Muse isolation checks passed.
- The first authorized admin did not match the founder and consent was denied. The matching founder completed consent without changing the account restriction. The grant expires December 8, 2027 at 6:13 p.m. Chicago time. For early suspension atomically set `disabled` true and increment `grantEpoch` in `system_config/dot_reporting`, then verify reads and renewal fail. See [activation and rollback](HARDENING.md).

## End-to-end read

Dot received a one-time request with no expected figures in the founder’s private conversation. Its production report was current at 2026-12-09T00:24:11.669Z. Production request logs show a successful MCP POST in that second. The hosted API, direct report and independent projection of capture records, parent amounts and linked adjustments agreed for November 8 through December 7, 2026 inclusive in America/Chicago.

| Verified captures | Paid orders | Cards | Gross | Refunds | Disputes | Net sales | Unresolved orders |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 7 | 7 | 7 | $63 | $0 | $0 | $63 | 0 |

Current operations are separate from that sales window. The report flagged one rejected card and one payment verification failure. No fulfillment or corrective action was taken. Service health was unknown because probe evidence was missing. Sitewide traffic, checkout starts, conversion, buyer counts, fees, supplier costs, contribution and ad spend lacked sufficient evidence for this window. Net sales are not profit.

This verifies an on-demand production read. Scheduled production delivery, retry deduplication and partial weekly failure behavior remain unverified. Keep recurring delivery paused pending separate validation.
