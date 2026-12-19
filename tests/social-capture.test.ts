import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { NextRequest } from "next/server";
import { SOCIAL_WINDOW_MS, safeSocialPath, safeSocialSlug, sanitizeSocialAttribution, socialEntry } from "../lib/stats/social-touch";
import { clearSocialAttribution, observeSocialEntry, readSocialAttribution } from "../lib/stats/social-client";
import { SMN_SESSION_V2_KEY } from "../lib/journey-identity";

const origin = "https://example.invalid";
const tagged = (path = "/", source = "instagram", content = "bio") =>
  new URL(path + "?utm_source=" + source + "&utm_medium=organic_social&utm_campaign=first_30_days&utm_content=" + content, origin);
const now = Date.now();
const unknown = { state: "unknown" } as const;

async function main() {
  Object.assign(process.env, {
    NODE_ENV: "test", SMN_TEST_DATA_DIR: mkdtempSync(join(tmpdir(), "smn-social-")),
    SOCIAL_CAPTURE_ENABLED: "true", NEXT_PUBLIC_SOCIAL_CAPTURE_ENABLED: "true",
  });
  for (const key of ["K_SERVICE", "FIREBASE_CONFIG", "GOOGLE_CLOUD_PROJECT", "FIREBASE_PRIVATE_KEY"]) delete process.env[key];
  const { firestoreDb, isFirestoreMock } = await import("../lib/firebase-admin");
  assert.equal(isFirestoreMock, true);
  const { POST } = await import("../app/api/telemetry/social/route");

  for (const path of ["/", "/thank-you", "/thank-you/wedding", "/thank-you/kids-birthday", "/send/group","/send/group/christmas-thank-you"]) {
    for (const source of ["instagram", "facebook"]) {
      const url = tagged(path, source);
      url.searchParams.append("fbclid", "ignored");
      const result = socialEntry(url, unknown, now)!;
      assert.deepEqual(result.landing, { utmSource: source, utmMedium: "organic_social", utmCampaign: "first_30_days",
        utmContent: "bio", landingPath: path, observedAt: now });
    }
  }

  for (const parameter of ["code", "discount", "promo"]) {
    const privateLink = tagged();
    privateLink.searchParams.set(parameter, "test");
    assert.equal(socialEntry(privateLink, unknown, now), null);
  }
  const a = socialEntry(tagged(), unknown, now)!;
  const b = socialEntry(tagged("/thank-you", "facebook", "second_post"), a.snapshot, now + 1)!;
  const direct = socialEntry(new URL("/", origin), b.snapshot, now + 2)!;
  assert.deepEqual(direct.snapshot.first, a.landing);
  assert.deepEqual(direct.snapshot.last, b.landing);
  assert.equal(direct.landing, undefined);
  assert.deepEqual(sanitizeSocialAttribution(b.snapshot, now + SOCIAL_WINDOW_MS).first, b.landing);
  assert.equal(sanitizeSocialAttribution(b.snapshot, now + SOCIAL_WINDOW_MS + 1).state, "unknown");
  assert.equal(socialEntry(new URL("/", origin), unknown, now)?.snapshot.state, "no_utm");
  const paid = socialEntry(new URL("/?utm_source=google&utm_medium=cpc", origin), b.snapshot, now + 3)!;
  assert.equal(paid.snapshot.state, "other");
  assert.equal(paid.snapshot.first?.utmContent, "bio");
  assert.equal(socialEntry(new URL("/", origin), paid.snapshot, now + 4)?.snapshot.state, "other");

  for (const value of ["a@b.invalid", "https://private", "312_555_0123", "abcd1234567", "wb_abcdef", "ABC", "x".repeat(49), null]) {
    assert.equal(safeSocialSlug(value), "other");
  }
  assert.equal(safeSocialSlug("next_2027-02"), "next_2027-02");
  assert.equal(safeSocialPath("/send/group?token=secret#secret"), "/send/group");
  assert.equal(safeSocialPath("/send/private-suffix"), null);
  const duplicate = tagged();
  duplicate.searchParams.append("utm_content", "second");
  assert.equal(socialEntry(duplicate, unknown, now)?.landing?.utmContent, "other");
  for (const path of ["/order/123", "/account/profile", "/thank-you/wedding#wedding=secret", "/send/group?return=payment",
    "/?payment_intent_client_secret=secret", "/?redirect_status=succeeded", "/?token=secret"]) {
    assert.equal(socialEntry(new URL(path, origin), unknown, now), null);
  }

  const data = new Map<string, string>();
  const requests: Record<string, unknown>[] = [];
  let blocked = false;
  const storage = {
    getItem(k: string) { if (blocked) throw Error(); return data.get(k) ?? null; },
    setItem(k: string, v: string) { if (blocked) throw Error(); data.set(k, v); },
    removeItem(k: string) { if (blocked) throw Error(); data.delete(k); },
  };
  let type = "navigate";
  const session = new Map<string,string>();
  const sessionStorage = {getItem: (k:string)=>session.get(k)??null,
    setItem:(k:string,v:string)=>session.set(k,v), removeItem:(k:string)=>session.delete(k)};
  const browser = { location: tagged(), localStorage: storage, sessionStorage, performance: { getEntriesByType: () => [{ type }] } };
  Object.assign(globalThis, { window: browser, document: { referrer: "" },
    fetch: async (_path: string, init: RequestInit) => { requests.push(JSON.parse(String(init.body))); } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Test Browser" } });
  const visit = () => observeSocialEntry(true, false, "granted", false);
  visit();
  browser.location = tagged("/send/group");
  observeSocialEntry(false, false, "granted", false);
  type = "reload";
  visit();
  type = "navigate";
  observeSocialEntry(true, false, "granted", true);
  observeSocialEntry(true, true, "granted", false);
  assert.equal(requests.length, 1);
  assert.equal(readSocialAttribution()?.last?.landingPath, "/");
  data.set(SMN_SESSION_V2_KEY, JSON.stringify({ ...JSON.parse(data.get(SMN_SESSION_V2_KEY)!), lastActivityAt: now - 31 * 60_000 }));
  visit();
  assert.notEqual(requests[1].sessionId, requests[0].sessionId);
  data.set("smn_privacy_consent", "denied");
  assert.equal(readSocialAttribution()?.restricted, true);
  assert.equal(readSocialAttribution()?.state, "unknown");
  blocked = true;
  assert.equal(readSocialAttribution()?.state, "unknown");
  observeSocialEntry(true, false, "denied", false);
  blocked = false;
  data.set("smn_privacy_consent", "granted");
  assert.equal(readSocialAttribution()?.state, "unknown");
  blocked = true;
  visit();
  assert.equal(readSocialAttribution()?.last?.landingPath, "/send/group");
  blocked = false;
  assert.equal(JSON.parse(session.get("smn_social_attribution_v1")!).last.landingPath, "/send/group");
  clearSocialAttribution(false);
  assert.equal(session.has("smn_social_attribution_v1"), false);
  assert.equal(readSocialAttribution()?.state, "unknown");
  Reflect.deleteProperty(globalThis, "window");

  const send = async (body: unknown, headers: Record<string, string> = {}) => POST(new NextRequest(origin + "/api/telemetry/social", {
    method: "POST", headers: { "content-type": "application/json", host: "example.invalid", origin, "user-agent": "Safari", ...headers },
    body: JSON.stringify(body),
  }));
  const receipt = requests[0];
  const entries = () => firestoreDb.collection("social_landing_sessions").get();
  assert.equal((await send(receipt, { origin: "https://untrusted.invalid" })).status, 403);
  assert.equal((await send({ ...receipt, extra: "a".repeat(2200) })).status, 400);
  assert.equal((await send({ ...receipt, landingPath: "/order/id" })).status, 400);
  const ignored: Record<string, string>[] = [{ "sec-gpc": "1" }, { cookie: "smn_founder_device=1" }, { "user-agent": "facebookexternalhit" }, { purpose: "prefetch" }];
  for (const headers of ignored) {
    await send(receipt, headers);
  }
  await send({ ...receipt, consent: "denied" });
  assert.equal((await entries()).size, 0);
  assert.equal((await send(receipt)).status, 204);
  const original = (await entries()).docs[0];
  await send({ ...receipt, observedAt: now + 123 });
  assert.equal((await entries()).size, 1);
  assert.deepEqual((await entries()).docs[0].data(), original.data());
  assert.match(original.id, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(original.data()).sort(), ["landingPath", "observedAt", "receivedAt", "utmCampaign", "utmContent", "utmMedium", "utmSource"]);
  await send({ ...receipt, utmContent: "another_post" });
  await send({ ...receipt, utmCampaign: "next_campaign" });
  await send(requests[1]);
  assert.equal((await entries()).size, 4);
  console.log("Social entry, privacy, storage, expiry, session rotation and receipt replay passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
