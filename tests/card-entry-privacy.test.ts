import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { config, middleware } from "../middleware";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { campaignEntryUrl, cardShortcuts } from "../lib/card-entry-links";

const origin = "https://sendmynotes.com";
const privateNames = [
  "to", "toName", "toFirst", "toLast", "toStreet", "street1", "street", "toStreet2", "street2",
  "toCity", "city", "toState", "state", "toZip", "zip", "note", "message", "printed", "greeting",
  "handwritten", "prompt", "cover", "ToStReEt",
];

for (const path of ["/", "/new", "/preview/entry", "/send", "/send/thank-you", "/thank-you/wedding", ...cardShortcuts.keys()]) {
  const url = new URL(path, origin);
  for (const key of privateNames) {
    url.searchParams.append(key, "synthetic-private-value");
    url.searchParams.append(key, "duplicate-private-value");
  }
  url.searchParams.set("utm_source", "google");
  url.searchParams.set("recover_artwork", "1");
  const result = middleware(new NextRequest(url));
  assert.equal(result.status, 307);
  const next = new URL(result.headers.get("location")!, origin);
  assert.equal(next.pathname, cardShortcuts.get(path) || path);
  assert.equal(next.search, "?utm_source=google&recover_artwork=1" + (path === "/occasions/christmas" ? "&occasion=christmas" : ""));
  assert.equal(result.headers.get("referrer-policy"), "no-referrer");
  assert.match(result.headers.get("cache-control")!, /no-store/);
  assert.equal(middleware(new NextRequest(next)).headers.get("location"), null);
}

const mixedCase = new URL("/occasions/Christmas?note=private&utm_campaign=winter", origin);
assert.ok(unstable_doesMiddlewareMatch({config, nextConfig: {}, url: mixedCase.href}));
const holiday = middleware(new NextRequest(mixedCase));
assert.equal(holiday.headers.get("location"), origin + "/?utm_campaign=winter&occasion=christmas");
assert.equal(middleware(new NextRequest(origin + "/occasions/other")).headers.get("location"), null);

const campaign = new URLSearchParams("utm_source=meta&fbclid=test&extra=private&note=private&discount=test&accountDraft=draft");
assert.equal(campaignEntryUrl(campaign), "/send?utm_source=meta&fbclid=test&discount=test&accountDraft=draft");
assert.equal(middleware(new NextRequest(origin + "/order/example?state=return")).headers.get("location"), null);
console.log("Card link privacy, public shortcuts, campaign parameters and private handoffs passed.");
