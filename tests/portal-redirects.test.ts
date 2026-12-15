import assert from "node:assert/strict";
import { cardShortcuts } from "../lib/card-entry-links";
import nextConfig from "../next.config";
import sitemap from "../app/sitemap";
import { OCCASION_ALIASES, OCCASION_METADATA } from "../lib/seo-scenarios";

async function runPortalRedirectTests() {
  assert.equal(typeof nextConfig.redirects, "function", "next.config.ts must export redirects()");
  const redirects = [...await nextConfig.redirects!(), ...Array.from(cardShortcuts, ([source, destination]) => ({ source, destination, permanent: false }))];

  const bySource = new Map<string, { destination: string; permanent: boolean }>();
  for (const rule of redirects) {
    assert.ok(!bySource.has(rule.source), `Duplicate redirect source: ${rule.source}`);
    bySource.set(rule.source, {
      destination: rule.destination,
      permanent: Boolean(rule.permanent),
    });
  }

  // No redirect chains or loops
  for (const [source, rule] of bySource.entries()) {
    assert.notEqual(source, rule.destination, `Self-redirect on ${source}`);
    assert.ok(
      !bySource.has(rule.destination),
      `Redirect chain detected: ${source} -> ${rule.destination} -> ${bySource.get(rule.destination)?.destination}`
    );
  }

  // Existing redirects preserved
  assert.deepEqual(bySource.get("/preview"), { destination: "/", permanent: false });
  assert.deepEqual(bySource.get("/refund-policy"), { destination: "/return-policy", permanent: true });
  assert.deepEqual(bySource.get("/refunds"), { destination: "/return-policy", permanent: true });
  assert.deepEqual(bySource.get("/returns"), { destination: "/return-policy", permanent: true });

  // Portal shortcuts resolve to live portals
  const expectedShortcuts: Array<[string, string]> = [
    ["/weddings", "/thank-you/wedding"],
    ["/wedding", "/thank-you/wedding"],
    ["/wedding-thank-you", "/thank-you/wedding"],
    ["/wedding-thank-yous", "/thank-you/wedding"],
    ["/send/wedding", "/thank-you/wedding"],
    ["/send/weddings", "/thank-you/wedding"],
    ["/kids", "/thank-you/kids-birthday"],
    ["/kids-birthday", "/thank-you/kids-birthday"],
    ["/kids-birthdays", "/thank-you/kids-birthday"],
    ["/kids-thank-you", "/thank-you/kids-birthday"],
    ["/birthday-thank-you", "/thank-you/kids-birthday"],
    ["/send/kids", "/thank-you/kids-birthday"],
    ["/send/kids-birthday", "/thank-you/kids-birthday"],
    ["/christmas", "/send/group/christmas-thank-you"],
    ["/occasions/christmas", "/"],
    ["/group", "/send/group"],
    ["/groups", "/send/group"],
    ["/group-cards", "/send/group"],
    ["/bulk", "/send/group"],
    ["/corporate", "/send/group"],
    ["/business", "/send/group"],
    ["/send/groups", "/send/group"],
    ["/send/bulk", "/send/group"],
    ["/thank-yous", "/thank-you"],
    ["/thankyou", "/thank-you"],
    ["/thankyous", "/thank-you"],
    ["/studios", "/thank-you"],
    ["/studio", "/thank-you"],
    ["/birthday", "/send/birthday"],
    ["/birthdays", "/send/birthday"],
    ["/sympathy", "/send/sympathy"],
    ["/condolences", "/send/sympathy"],
    ["/congrats", "/send/congratulations"],
    ["/congratulations", "/send/congratulations"],
    ["/anniversary", "/send/anniversary"],
    ["/anniversaries", "/send/anniversary"],
    ["/get-well", "/send/get-well"],
    ["/thinking-of-you", "/send/thinking-of-you"],
  ];

  for (const [source, destination] of expectedShortcuts) {
    assert.deepEqual(
      bySource.get(source),
      { destination, permanent: false },
      `Expected ${source} -> ${destination} (307)`
    );
  }

  // No /send/* redirect may shadow a valid /send/[occasion] route or alias
  const activeSendOccasions = new Set([
    ...Object.keys(OCCASION_METADATA),
    ...Object.keys(OCCASION_ALIASES),
    "group",
  ]);
  for (const source of bySource.keys()) {
    if (source.startsWith("/send/")) {
      const segment = source.slice("/send/".length);
      assert.ok(
        !activeSendOccasions.has(segment),
        `Redirect ${source} shadows active /send/${segment} route`
      );
    }
  }

  // Sitemap includes all live multi-card studios without duplicates
  const entries = sitemap();
  const urls = entries.map((e) => e.url);
  assert.equal(new Set(urls).size, urls.length, "Sitemap must not contain duplicate URLs");
  for (const required of [
    "https://sendmynotes.com/thank-you",
    "https://sendmynotes.com/thank-you/wedding",
    "https://sendmynotes.com/thank-you/kids-birthday",
    "https://sendmynotes.com/send/group",
  ]) {
    assert.ok(urls.includes(required), `Sitemap missing ${required}`);
  }

  console.log(`PASS: ${redirects.length} redirects and ${entries.length} sitemap entries verified.`);
}

runPortalRedirectTests().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
