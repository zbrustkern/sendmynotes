# Gemini · Review Sprint 0049

Please independently review SendMyNotes Sprint 0049, Paid acquisition readiness. Work read-only in `/Users/zeke/code/sendmynotes/.delivery/runs/20261221-sprint-0049` on base `9027540`. Read the local `docs/sprints/SPRINT-0049.md` and `docs/sprints/drafts/SPRINT-0049-MUSE.md`. The planning files may be uncommitted. Use AGENTS.md, both canonical product documents, docs/MUSE_STUDIO_MEASUREMENT.md and the relevant reporting and attribution code as evidence.

Zeke wants a lean plan for deciding if a batch occasion can support paid acquisition. Christmas organic begins December 26. Wedding Search is a separate January hypothesis. Spend authorization is $0. Review only. No account access or changes, publishing, test purchases, fulfillment, deployment or implementation.

Focus on five questions.

1. Trace one organic Instagram click, one Facebook paid link and one Google Search link through lib/stats/social-touch.ts, lib/attribution-classifier.ts and lib/stats/social-report.ts. Which results can be attributed to a specific creative, which only to a studio, and which remain unknowable? Check a canceled and resumed checkout and a later paid touch.
2. Recompute the economics and proposed stop points. Try a two-card purchase, two identical five-card purchases, a twelve-card purchase, a full refund, a missing fee and overlapping paid sources. Could the scorecard overstate available margin, count one order twice or imply a unique buyer?
3. Can the proposed provider checks be completed without buying ads or placing a live order? Distinguish payload correctness, receipt, deduplication and attribution. Identify the smallest read-only evidence needed for each channel.
4. Would the plan escalate on a lucky single order, spend against the wrong occasion, or hold indefinitely for evidence we cannot collect? Suggest one practical correction if necessary.
5. Check the Muse brief against actual studio capabilities, pricing, URLs, timing, privacy and current organic calendar. Identify anything to cut before Dec 26.

Return APPROVE PLAN or REVISE FIRST. Give up to five material findings, each with a file or section, a concrete failure example and the smallest change. Separate readiness work from later launch blockers. Close with what can wait. Approval of this document never authorizes spend.
