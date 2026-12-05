import assert from "node:assert/strict";
import { discoverSecondCardSession, previewCheckoutPromotion, resolveSecondCardPrice, privateReceiptHeaders } from "../lib/checkout-promotion-client";

async function main() {
  const original = globalThis.fetch;
  let count = 0;
  let response: unknown;
  const seen: Array<{path: string; token: string | null}> = [];
  globalThis.fetch = async (input, init) => {
    count++;
    seen.push({ path: String(input), token: new Headers(init?.headers).get("authorization") });
    return Response.json(response);
  };
  try {
    const actor = { uid: "a", getIdToken: async () => "token-a" };
    const stale = { uid: "b", getIdToken: async () => { throw new Error("expired"); } };
    const signal = new AbortController().signal;
    for (const mode of ["offer", "baseline"] as const) {
      response = { eligible: true, mode, expiresAt: Date.now() + 60_000 };
      assert.equal(await discoverSecondCardSession(actor, signal), mode);
      assert.deepEqual(resolveSecondCardPrice(mode, undefined, false), {mode});
    }
    response = { eligible: false };
    assert.equal(await discoverSecondCardSession(actor, signal), "absent");
    assert.deepEqual(resolveSecondCardPrice("absent", "offer", true), {mode: "offer"}, "the active payment owns a reservation");
    assert.ok(resolveSecondCardPrice("absent", "offer", false).message);
    assert.ok(resolveSecondCardPrice("unavailable", "offer", false).message);
    assert.equal(resolveSecondCardPrice("unavailable", undefined, false).message, undefined, "an ordinary buyer can still pay");
    response = { valid: true };
    await previewCheckoutPromotion({country:"US", secondCard:"offer"}, undefined, await actor.getIdToken());
    assert.deepEqual(seen.map(r=>r.token), Array(4).fill("Bearer token-a"));
    assert.equal(seen.at(-1)?.path, "/api/discount/validate");
    await assert.rejects(discoverSecondCardSession(stale, signal));
    assert.equal(count, 4, "an auth failure cannot silently retry as a guest");
    assert.deepEqual(await privateReceiptHeaders(stale, "checkout-capability"), {"x-view-token":"checkout-capability"});
  } finally {
    globalThis.fetch = original;
  }
  console.log("Fresh-tab offer/baseline, signed-in discovery/pricing, price review, held checkout and receipt fallback passed.");
}
main().catch(error => { console.error(error); process.exitCode=1; });
