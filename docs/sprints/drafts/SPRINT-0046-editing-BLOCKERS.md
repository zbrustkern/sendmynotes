# Sprint 0046 package 2B handoff · December 17, 2026

Local implementation complete; no local implementation blocker. Hosted, physical-device and payment verification remains with the release lead. These local results do not close the independent release gates.

- **N03/F16:** Review distinguishes same-tab cancellation from a changed or unconfirmed selection while preserving explicit reconfirmation. The personal approval button flushes its own editor before invoking approval. Clean editors adopt the rendered revision before fast input; dirty editors retain their original revision fence. Failed synchronous saves can retry. An unmounted editor cannot initiate another queued write.
- **N04:** Project-switch and checkout-lock conflicts no longer offer an overwrite. Workspace offers **Reopen this project**, using the existing authenticated backup-session restore endpoint for the original ID without reloading or flushing unsaved fields. Only that restore request omits the current-project header, because the current cookie belongs to the other project; subsequent requests retain project and revision fences. No server enforcement changed. The two tabs still share a profile cookie: reopening one can require reopening the other. Recovery requires a valid existing backup session; failure retains the edits and reports the error.
- **F23:** Pending shared wording and personal previews identify unsaved text and explain that approval counts describe saved notes. Save/discard and checkout safeguards remain.
- **M14e:** Shared/template and individual wording buffers are saved synchronously to project-scoped tab session storage, with the original revision, and removed after acknowledged save or discard. LF/CRLF text stays intact. Storage-unavailable browsers retain the existing before-unload warning; durable recovery there is not claimed.

## Local evidence

All passed using local synthetic fixtures and mock transport, without external network, payment, email or fulfillment:

- `node --import tsx tests/wedding-draft-recovery.test.ts` — LF/CRLF recovery before debounce, acknowledged cleanup, concurrent flush and delayed-save revisions, fast clean edit before passive effect, dirty conflict fence, project/lock classification, offline and 429 retry, discard, and no post-unmount queued writes.
- `node --import tsx tests/wedding-writing-review.test.ts` — direct personal sign-off paste → immediate approve uses saved row revision and final normalized multiline note; shared previews, exact identities, stale-review rejection and approval guards.
- `node --import tsx tests/wedding-review-selection.test.ts` — local cancellation copy and reconfirmation, equal-count/version changes, delayed response, frozen selection, optional Link and mocked payment form behavior.
- `node --import tsx tests/wedding-project-reopen.test.ts` — wrong-project rejection, original-ID restore, studio header retention and subsequent project/revision fences (mock transport; not hosted backup-cookie validation).
- `node --import tsx tests/wedding-people-manual-save.test.ts` — 16 existing form checks covering the shared hook's manual save, conflict and paid-lock behavior.
- `git diff --check` passed.

## Integration boundaries

Owned changes: ReviewPanel, WritingPanel, useWeddingDraft and the above focused tests. Supporting changes: client.ts scopes header omission to `project/restoreProject`; WeddingWorkspace adds only project-switch detection and the reopen notice/action. Concurrent sample/entry changes in WeddingWorkspace belong to the lead. No staging, commits, dependencies, full build, typecheck, deployment or sprint-ledger changes performed.

Lead still owns F15 Back/resume, sample/entry transitions and hosted checks. Repeat actual two-tab Group/Christmas restore with server locks, cancellation, slow/offline saves, reload, browser navigation and physical Safari on the frozen candidate. The new tests establish local behavior, not hosted checkout settlement or physical mailed content.
