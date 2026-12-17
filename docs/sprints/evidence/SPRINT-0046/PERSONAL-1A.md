# Package 1A · Personal N01 / N09

December 17, 2026. Local implementation complete; no package blockers.

N01: every Cancel discards the editor buffer and clears the parent navigation guard and focus callback synchronously, before a one-recipient editor can unmount. Undo also clears the buffer, guard, stale live preview and errors. Ordinary unmount retains genuine recovery storage while releasing the guard.

N09 applies only to personal multi-send lists with at least two recipients. Single-recipient behavior is unchanged. UI and checkout validate inherited and custom greetings, plus a clearly punctuated salutation on the first body line when the effective greeting field is empty. Collective greetings remain valid. Intentional nicknames use explicit Keep.

The optional recipient `greetingAcknowledgement` contains `recipientId`, normalized `greeting`, and normalized `recipientName`. The server compares all three against current content. Keep retains inheritance; changed defaults therefore require another acknowledgement. Custom wording and name edits invalidate the corresponding exception. Acknowledgements survive sanitized draft persistence and are included in immutable order snapshots. Historical custom greetings receive review if mismatched rather than silently bypassing validation.

Focused local suites passed using `node --import tsx`, isolated temporary mock storage, test-mode mock payments, and `tests/support/deny-external-network.cjs`:

- `tests/personal-editor-cancel.test.tsx`: actual component event handlers under a persistent hook harness; immediate Cancel guard release, typed buffer discard, one/two-recipient cases, greeting cancel, Undo, remount/reload recovery and Keep preserving inheritance. This is not a browser/device test.
- `tests/personal-greeting-acknowledgement.test.ts`: same-address Iris/Nora in both orders, body-only greetings, custom exceptions, collective and single behavior, normalized acknowledgement, recipient replacement/name changes, default changes and persistence.
- `tests/multi-send-contracts.test.ts`: existing contract regressions retained; obsolete custom-bypass expectation adapted.
- `tests/multi-send-checkout-route.test.ts`: existing route regressions plus body/custom rejection, stale name/text acknowledgements, explicit acceptance and exact frozen $18 mock-order messages. Existing intentional Lee-and-Pat replacement now acknowledges that wording explicitly.
- `tests/draft.test.ts`: 106 checks passed, including collapse/undo and persistence.

`git diff --check` passed. No staging, commit, network, deployment, live payment, email, secret access or fulfillment. Full build, type check, broad suite, hosted checkout and physical-device checks remain with the release lead. Concurrent entry-context and other package edits were preserved.
