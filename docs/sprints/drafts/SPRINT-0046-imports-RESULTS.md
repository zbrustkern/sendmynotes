# Sprint 0046 · package 1B · local implementation result

December 17, 2026. N02 and M10 corrective implementation complete locally. No implementation blockers. This is not hosted verification or release approval.

## Changes

- Import review and saved note serialization share `lib/wedding/import-wording.ts`. Bare names keep the existing Dear-name convention. Explicit Dear, Hi, Hello, Hey, To and Dearest salutations retain their wording and punctuation exactly once, subject to the existing note whitespace normalization.
- Message bodies use the supplied greeting and shared closing. Detected complete letters retain their own text. Every personal message offers a body/complete-letter choice and displays the rendered note using the same resolver as Words and proofs. Conflicting supplied/embedded greetings block import until the sender chooses. A closing choice supports unusual closings without appending another closing. Gifts remain reference information.
- Existing saved households are not migrated or reinterpreted. Unrelated People saves preserve legacy inside-name values, custom greetings, bodies, closings and approvals. Newly entered explicit salutations are stored in the existing explicit greeting field. Legacy wording can be deliberately corrected in Words; this package does not silently rewrite previously reviewed notes.
- Short US ZIP explanations use the same rule before and after saving, including a missing country paired with a valid US region. The precise ZIP error leads the saved address explanation.
- Reimport change notices compare the reviewed greeting, body, closing and normalized address, avoiding false notices caused by accepted US-country/name suggestions. Actual differences remain visible. Unique stable IDs survive the copied review rows; duplicate detection no longer mistakes a review copy for a second source row. Reimports preserve saved edits and add zero matching recipients.

## Local verification

All commands passed, using local isolated mock storage for persistence tests:

- `tests/wedding-import-wording.test.ts`: synthetic CSV, TSV and XLSX through production parser, review, import patch and saved project records; rendered preview equals saved note/proof resolver; salutations, greeting conflicts and both choices, complete letters, body closings, gifts, saved ZIP, unchanged comparisons, approved edits and legacy representation.
- `tests/wedding-import-review-ui.test.ts`: executes the actual importer with local hook/transport substitutes; exact rendered note, unchanged/changed notices, stable IDs, conflict submission guard and explicit letter choice. No browser or network.
- `tests/wedding-people-manual-save.test.ts`: 16 checks, including missing-country short ZIP, legacy unrelated saves and new explicit salutation entry.
- `tests/wedding-import-template.test.ts`: existing downloaded template round trip across Wedding, Kids and Group, stable IDs, ten-household suggestions, leading zeros, paid locks and preserved personal edits.
- `tests/wedding-import.test.ts`: existing five-format parser, exception, privacy, quota and isolated mock route checks.
- Scoped `git diff --check` passed.

Use `NODE_ENV=test SMN_TEST_DATA_DIR=<fresh-private-temp-directory> node --import tsx <test-file>` for the persistence suites. The UI-only suite runs with `node --import tsx tests/wedding-import-review-ui.test.ts`.

## Lead handoff

No changes to `lib/wedding/project.ts`, sample transitions, hosting, billing, email, secrets, fulfillment, package.json or sprint ledger. No staging or commits. No full build, tsc or broad tests were run.

The lead retains sample-to-real capacity, whole-candidate type/build checks, real browser/device checks, source → Words → rendered proof → frozen isolated test order verification, authorized post-remediation settlement/decline checks, and release disposition. Local resolver parity does not establish supplier or physical output. No external operation was performed.
