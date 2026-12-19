# Interrupted proof response · December 19, 2026

## Production observation

An Instagram visit at 10:16:56 AM Chicago time received HTTP 502 from App Hosting on `POST /api/wedding/artwork` after 1.48 seconds. Cloud Run recorded HTTP 201 after 4.24 seconds on the same endpoint, beginning 27 ms later. The hosting record had no shared trace ID or detailed reason. The timing, one render job, matching preset and project timestamps strongly link these events. The cause of the gateway interruption is unknown.

The Heirloom Tree job completed for portrait and Fit whole photo. The stored PNG generation and length matched its record. A handwriting choice was present and the last project write preceded the render. The new proof had not been accepted as the saved cover. These checks establish stored state only. They cannot show which image the phone displayed or recover unsaved device edits.

From December 12 at 00:00 UTC through December 19 at 16:40 UTC the production artwork endpoint had three iPhone Safari POSTs with HTTP 201, one identifiable Instagram POST with HTTP 502 and no identifiable Facebook POSTs. This small sample includes all artwork operations. Browser specificity remains unknown.

## Recovery contract

The initial compose sends a fresh random request ID. On an ambiguous response the client checks the existing private job up to six times, without resubmitting the render. Each check binds the same actor, project, source, orientation, crop and lettering. Existing same-origin, session, pilot and network checks apply. The ID is sent in the body and is never an access credential. The existing artwork job cleanup covers the record. No new collection or scheduler is needed.

A successful response still requires the proof image to load and the sender to accept it. Recovery never saves a cover automatically. Explicit validation, access and quota errors stay visible. If the job cannot be recovered, the editor explains that it could not load the proof and offers another attempt.

## Evidence and review

- [Service and route test](../../../../tests/wedding-artwork.test.ts) renders a real preset locally, checks byte equality and unchanged project revision, rejects mismatched edits or identities and verifies one allowance unit.
- [Browser test](../../../../tests/wedding-proof-browser.cjs) injects a 502, a pending status, recovery and a subsequent denial. It exercises iPhone WebKit emulation under Safari, Instagram and Facebook user agents. It does not exercise native apps.
- **Gemini** — Check request binding, project switching, expiry, error handling and the explicit proof acceptance boundary. Compare with `f7c84b6`.
- **Muse and Zeke** — On the latest staging revision, start a fresh Christmas project, choose The Heirloom Tree, Portrait, Fit whole photo and a handwriting style. Review the proof. Confirm no generic banner, inspect the tree and handwriting, accept, return to the card and reload. Check that the accepted cover persists. Repeat in Safari and the Instagram and Facebook iPhone browsers. Use fictional data only. Stop before checkout.

Production remains on hold. For a staging rollback, restore the preceding build and retain existing artwork jobs. The old compose request remains supported.
