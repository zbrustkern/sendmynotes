import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { needsJpegCopy, pluralize } from "../components/wedding/client";
import {
  ALLOWED_BROWSER_EVENT_NAMES,
  isAuthorityEvent,
  sanitizeMetadata,
} from "../lib/telemetry-schema";
import { sendWeddingPurchaseConversion } from "../lib/wedding/attribution";
import { flushPendingTelemetry } from "../lib/telemetry";
import { fireWeddingBrowserPurchase, trackWeddingLanding, trackWeddingReservation } from "../lib/wedding/attribution-client";
import {
  ALL_SUPPORTED_WEDDING_FONT_IDS,
  WEDDING_BRIDAL_FONTS,
  WEDDING_DEFAULT_FONT_ID,
  WEDDING_FONT_CATEGORIES,
  isSupportedWeddingFontId,
  weddingFontCssFamily,
  weddingFontDisplayName,
} from "../lib/wedding/fonts";
import {
  getThankYouLayoutMetadata,
  getThankYouPageMetadata,
  getWeddingPageMetadata,
} from "../lib/wedding/metadata";

async function testServerMetaCapiConversion() {
  const prevStaging = process.env.STAGING_REVIEW_ONLY;
  const prevToken = process.env.META_CONVERSIONS_API_ACCESS_TOKEN;

  try {
    let called = 0;
    const fakeFetch: typeof fetch = async () => {
      called++;
      return new Response(
        JSON.stringify({ events_received: 1, fbtrace_id: "trace_123" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    // 1. Suppresses on staging even when livemode=true and token present
    process.env.STAGING_REVIEW_ONLY = "true";
    process.env.META_CONVERSIONS_API_ACCESS_TOKEN = "meta_test_token";
    const stagingResult = await sendWeddingPurchaseConversion({
      batchId: "wb_staging_1",
      studioProfile: "wedding",
      currency: "usd",
      capturedCents: 9000,
      count: 10,
      buyerEmail: "Couple@Example.com",
      livemode: true,
      fetchImpl: fakeFetch,
    });
    assert.deepEqual(stagingResult, {
      sent: false,
      reason: "staging_or_test_suppressed",
    });
    assert.equal(called, 0);

    // 2. Suppresses when livemode=false
    process.env.STAGING_REVIEW_ONLY = "false";
    const testModeResult = await sendWeddingPurchaseConversion({
      batchId: "wb_test_1",
      studioProfile: "wedding",
      currency: "usd",
      capturedCents: 9000,
      count: 10,
      buyerEmail: "Couple@Example.com",
      livemode: false,
      fetchImpl: fakeFetch,
    });
    assert.deepEqual(testModeResult, {
      sent: false,
      reason: "staging_or_test_suppressed",
    });
    assert.equal(called, 0);

    // 3. Suppresses when Meta CAPI token is missing
    delete process.env.META_CONVERSIONS_API_ACCESS_TOKEN;
    const noTokenResult = await sendWeddingPurchaseConversion({
      batchId: "wb_no_token",
      studioProfile: "wedding",
      currency: "usd",
      capturedCents: 9000,
      count: 10,
      buyerEmail: "Couple@Example.com",
      livemode: true,
      fetchImpl: fakeFetch,
    });
    assert.deepEqual(noTokenResult, {
      sent: false,
      reason: "staging_or_test_suppressed",
    });
    assert.equal(called, 0);

    // 4. Suppresses on optOut, gpc, or attributionV2 denied / gpc_restricted
    process.env.META_CONVERSIONS_API_ACCESS_TOKEN = "meta_live_token";
    for (const attribution of [
      { optOut: true },
      { gpc: true },
      { attributionV2: { consentState: "denied" } },
      { attributionV2: { consentState: "gpc_restricted" } },
    ]) {
      const consentRes = await sendWeddingPurchaseConversion({
        batchId: "wb_consent_1",
        studioProfile: "wedding",
        currency: "usd",
        capturedCents: 9000,
        count: 10,
        buyerEmail: "Couple@Example.com",
        attribution,
        livemode: true,
        fetchImpl: fakeFetch,
      });
      assert.deepEqual(consentRes, {
        sent: false,
        reason: "consent_suppressed",
      });
    }
    assert.equal(called, 0);

    // 5. Sends deduplicated Meta CAPI Purchase on live consented batch
    let capturedUrl = "";
    let capturedBody: { data: Array<Record<string, unknown>> } | null = null;
    const recordingFetch: typeof fetch = async (input, init) => {
      called++;
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body || "{}"));
      return new Response(
        JSON.stringify({ events_received: 1, fbtrace_id: "trace_live_1" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const liveResult = await sendWeddingPurchaseConversion({
      batchId: "wb_live_42",
      studioProfile: "corporate",
      currency: "usd",
      capturedCents: 72700,
      count: 100,
      buyerEmail: "  Bride.And.Groom@Example.COM ",
      attribution: {
        fbp: "fb.1.1700000000.123456",
        fbc: "fb.1.1700000001.AbCdEf",
        attributionV2: { consentState: "granted" },
      },
      livemode: true,
      fetchImpl: recordingFetch,
    });

    assert.equal(called, 1);
    assert.equal(liveResult.sent, true);
    assert.equal(liveResult.eventsReceived, 1);
    assert.ok(capturedUrl.includes("/events?access_token=meta_live_token"));

    assert.ok(capturedBody);
    const events = (capturedBody as { data: Array<Record<string, unknown>> }).data;
    assert.equal(events.length, 1);
    const ev = events[0];
    assert.equal(ev.event_name, "Purchase");
    assert.equal(ev.event_id, "wb_live_42");
    assert.equal(ev.event_source_url, "https://sendmynotes.com/send/group");

    const customData = ev.custom_data as Record<string, unknown>;
    assert.equal(customData.value, 727);
    assert.equal(customData.content_name, "Group cards");
    assert.equal(customData.currency, "USD");
    assert.equal(customData.content_type, "product");
    assert.equal(customData.num_items, 100);

    const expectedEmailHash = createHash("sha256")
      .update("bride.and.groom@example.com")
      .digest("hex");
    const userData = ev.user_data as Record<string, unknown>;
    assert.deepEqual(userData.em, [expectedEmailHash]);
    assert.equal(userData.fbp, "fb.1.1700000000.123456");
    assert.equal(userData.fbc, "fb.1.1700000001.AbCdEf");
  } finally {
    if (prevStaging === undefined) delete process.env.STAGING_REVIEW_ONLY;
    else process.env.STAGING_REVIEW_ONLY = prevStaging;
    if (prevToken === undefined)
      delete process.env.META_CONVERSIONS_API_ACCESS_TOKEN;
    else process.env.META_CONVERSIONS_API_ACCESS_TOKEN = prevToken;
  }
}

async function testBrowserPurchaseHelper() {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevPublicStaging = process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY;
  const prevFetch = globalThis.fetch;

  try {
    delete process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY;
    const fbCalls: unknown[][] = [];
    const gtagCalls: unknown[][] = [];
    const storage = new Map<string, string>();
    const telemetry: Array<{ route_template: string; event_name: string; properties: Record<string, unknown> }> = [];
    globalThis.fetch = async (input, init) => {
      assert.equal(input, "/api/telemetry");
      telemetry.push(JSON.parse(String(init?.body)));
      return Response.json({ received: true, accepted: true });
    };
    (globalThis as { window: unknown }).window = {
      fbq: (...args: unknown[]) => fbCalls.push(args),
      gtag: (...args: unknown[]) => gtagCalls.push(args),
      location: new URL("https://sendmynotes.com/thank-you/kids-birthday"),
      sessionStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
        removeItem: (k: string) => storage.delete(k),
      },
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
        removeItem: (k: string) => storage.delete(k),
      },
    };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { globalPrivacyControl: false } });

    trackWeddingLanding("kids", false);
    trackWeddingLanding("kids", false);
    trackWeddingLanding("corporate", false, true);
    assert.equal(fbCalls.length, 1);
    assert.equal(fbCalls[0][1], "ViewContent");
    assert.equal((fbCalls[0][2] as Record<string, unknown>).content_url, "https://sendmynotes.com/thank-you/kids-birthday");
    const realReservation = {
      batchId: "wb_reserved",
      studioProfile: "corporate",
      currency: "usd",
      totalCents: 1800,
      count: 2,
      internationalCount: 0,
      hasPromotion: false,
    } as const;
    trackWeddingReservation(realReservation);
    trackWeddingReservation(realReservation);
    trackWeddingReservation({ ...realReservation, batchId: "wb_consent_denied", measurementRestricted: true });
    assert.equal(fbCalls.length, 2);
    assert.equal(fbCalls[1][1], "InitiateCheckout");
    assert.equal((fbCalls[1][2] as Record<string, unknown>).content_name, "Group cards");
    assert.equal((fbCalls[1][2] as Record<string, unknown>).content_url, "https://sendmynotes.com/send/group");
    assert.equal(gtagCalls.length, 0);
    fbCalls.length = 0;

    const historicalSample = fireWeddingBrowserPurchase({
      ...realReservation, sampleBatch: true, batchId: "wb_older_demo",
    });
    assert.deepEqual(historicalSample, { fired: false, reason: "non_customer" });
    assert.equal(fbCalls.length, 0);
    assert.equal(gtagCalls.length, 0);

    // Suppressed on staging
    const staged = fireWeddingBrowserPurchase({
      batchId: "wb_b1",
      studioProfile: "wedding",
      currency: "usd",
      totalCents: 900,
      count: 1,
      stagingReviewOnly: true,
    });
    assert.equal(staged.fired, false);
    assert.equal(fbCalls.length, 0);
    assert.equal(gtagCalls.length, 0);

    // Fires Meta Pixel Purchase + Google Ads conversion + GA4 purchase once
    const first = fireWeddingBrowserPurchase({
      batchId: "wb_b2",
      studioProfile: "kids",
      currency: "usd",
      totalCents: 1850,
      count: 2,
      stagingReviewOnly: false,
    });
    assert.equal(first.fired, true);
    assert.equal(fbCalls.length, 1);
    assert.equal(fbCalls[0][0], "track");
    assert.equal(fbCalls[0][1], "Purchase");
    assert.equal((fbCalls[0][2] as Record<string, unknown>).content_name, "Kids’ birthday thank-yous");
    assert.deepEqual(fbCalls[0][3], { eventID: "wb_b2" });
    assert.equal(gtagCalls.length, 2);
    assert.equal(gtagCalls[0][1], "conversion");
    assert.equal(
      (gtagCalls[0][2] as Record<string, unknown>).transaction_id,
      "wb_b2",
    );
    assert.equal(gtagCalls[1][1], "purchase");
    assert.equal((gtagCalls[1][2] as Record<string, unknown>).page_location, "https://sendmynotes.com/thank-you/kids-birthday");
    assert.equal(
      (gtagCalls[1][2] as Record<string, unknown>).transaction_id,
      "wb_b2",
    );

    // Deduplicates second call for same batchId
    const second = fireWeddingBrowserPurchase({
      batchId: "wb_b2",
      studioProfile: "kids",
      currency: "usd",
      totalCents: 1850,
      count: 2,
      stagingReviewOnly: false,
    });
    assert.equal(second.fired, false);
    assert.equal(second.reason, "duplicate_suppressed");
    assert.equal(fbCalls.length, 1);
    await flushPendingTelemetry();
    assert.ok(telemetry.some(event => event.event_name === "wedding_landing_viewed" &&
      event.route_template === "/thank-you/kids-birthday" && event.properties.studio === "kids"));
    assert.equal(telemetry.filter(event => event.event_name === "wedding_checkout_started" &&
      event.route_template === "/send/group").length, 1);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined)
      delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window: unknown }).window = prevWindow;
    if (prevNav === undefined)
      delete (globalThis as { navigator?: unknown }).navigator;
    else Object.defineProperty(globalThis, "navigator", prevNav);
    if (prevPublicStaging === undefined)
      delete process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY;
    else process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY = prevPublicStaging;
  }
}

function testMetadataGeneration() {
  const prevStaging = process.env.STAGING_REVIEW_ONLY;
  try {
    process.env.STAGING_REVIEW_ONLY = "true";
    assert.deepEqual(getThankYouLayoutMetadata().robots, {
      index: false,
      follow: false,
    });
    assert.deepEqual(getWeddingPageMetadata().robots, {
      index: false,
      follow: false,
    });

    process.env.STAGING_REVIEW_ONLY = "false";
    assert.deepEqual(getThankYouLayoutMetadata().robots, {
      index: true,
      follow: true,
    });
    const thankYouMeta = getThankYouPageMetadata();
    const weddingMeta = getWeddingPageMetadata();
    assert.deepEqual(weddingMeta.robots, { index: true, follow: true });
    assert.deepEqual(thankYouMeta.title, {
      absolute: "Thank-you cards | SendMyNotes",
    });
    assert.deepEqual(weddingMeta.title, {
      absolute:
        "Wedding Thank-You Notes Written in Real Pen & Ink | SendMyNotes",
    });
    const ogImages = weddingMeta.openGraph?.images as Array<{ url: string }>;
    assert.deepEqual(ogImages, [{
      url: "/wedding/hero-wedding-photo.jpg", width: 680, height: 880, type: "image/jpeg",
      alt: "Newlyweds walking through a sunlit garden",
    }]);
    assert.deepEqual(weddingMeta.twitter?.images, [ogImages[0].url]);
  } finally {
    if (prevStaging === undefined) delete process.env.STAGING_REVIEW_ONLY;
    else process.env.STAGING_REVIEW_ONLY = prevStaging;
  }
}

function testCameraRollTypes() {
  for (const name of ["IMG.HEIC", "photo.heif"]) {
    for (const type of ["", "application/octet-stream", "image/unknown"]) {
      assert.ok(needsJpegCopy({ name, type }));
    }
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      assert.equal(needsJpegCopy({ name, type }), false);
    }
  }
  for (const type of ["image/heic", "image/heif", "image/heic-sequence"]) {
    assert.ok(needsJpegCopy({ name: "photo", type }));
  }
  assert.equal(needsJpegCopy({ name: "other.bin", type: "application/octet-stream" }), false);
}

function testGrammarAndTelemetrySchema() {
  assert.equal(pluralize(0, "envelope"), "0 envelopes");
  assert.equal(pluralize(1, "envelope"), "1 envelope");
  assert.equal(pluralize(2, "envelope"), "2 envelopes");
  assert.equal(pluralize(1, "card"), "1 card");
  assert.equal(pluralize(4, "card"), "4 cards");
  assert.equal(pluralize(1, "address", "addresses"), "1 address");
  assert.equal(pluralize(2, "address", "addresses"), "2 addresses");

  const funnelEvents = [
    "wedding_landing_viewed",
    "wedding_project_started",
    "wedding_sample_started",
    "wedding_cover_saved",
    "wedding_list_imported",
    "wedding_checkout_started",
    "wedding_purchase_completed",
  ];
  for (const name of funnelEvents) {
    assert.ok(
      ALLOWED_BROWSER_EVENT_NAMES.has(name),
      `${name} must be in ALLOWED_BROWSER_EVENT_NAMES`,
    );
    assert.equal(
      isAuthorityEvent(name),
      false,
      `${name} must not be blocked by isAuthorityEvent`,
    );
  }

  const { sanitized } = sanitizeMetadata("wedding_purchase_completed", {
    batchId: "wb_123",
    count: 10,
    totalCents: 9000,
    stagingReviewOnly: false,
    email: "private@example.com",
  });
  assert.deepEqual(sanitized, {
    batchId: "wb_123",
    count: 10,
    totalCents: 9000,
    stagingReviewOnly: false,
  });
}

async function testExportedHeroImages() {
  const files = [
    ["hero-wedding-photo.jpg", "jpeg", 680, 880],
    ["hero-handwritten-note.webp", "webp"],
    ["hero-handwritten-note.jpg", "jpeg"],
    ["hero-card-envelope.webp", "webp"],
    ["hero-card-envelope.jpg", "jpeg"],
  ] as const;

  for (const [name, expectedFormat, width = 960, height = 960] of files) {
    const filePath = join(process.cwd(), "public", "wedding", name);
    const stat = statSync(filePath);
    assert.ok(stat.size > 1000, `${name} must be non-empty`);
    const meta = await sharp(filePath).metadata();
    assert.equal(meta.format, expectedFormat);
    assert.equal(meta.width, width);
    assert.equal(meta.height, height);
    assert.equal(meta.exif, undefined, `${name} must have no EXIF`);
    assert.equal(meta.icc, undefined, `${name} must have no ICC`);
    assert.equal(meta.iptc, undefined, `${name} must have no IPTC`);
    assert.equal(meta.xmp, undefined, `${name} must have no XMP`);
  }
}

function testBridalFontCatalogAndCss() {
  assert.equal(WEDDING_BRIDAL_FONTS.length, 10);
  assert.equal(WEDDING_DEFAULT_FONT_ID, "hwAnita");
  assert.deepEqual(WEDDING_FONT_CATEGORIES, [
    "Romantic & Script",
    "Whimsical & Modern",
    "Classic & Tailored",
  ]);

  const css = readFileSync(
    join(process.cwd(), "app", "thank-you", "wedding.css"),
    "utf8",
  );

  for (const font of WEDDING_BRIDAL_FONTS) {
    const ttfPath = join(process.cwd(), "public", font.fontFile);
    const stat = statSync(ttfPath);
    assert.ok(stat.size > 10_000, `${font.fontFile} must be a non-empty TTF`);

    if (!font.usesGlobalCssVar) {
      const familyMatch = font.cssFontFamily.match(/"([^"]+)"/);
      assert.ok(
        familyMatch,
        `${font.id} cssFontFamily must declare quoted font name`,
      );
      assert.ok(
        css.includes(`font-family: "${familyMatch[1]}"`) &&
          css.includes(`url("${font.fontFile}")`) &&
          css.includes("font-display: swap"),
        `wedding.css must declare @font-face with font-display: swap for ${font.id}`,
      );
    }
  }

  assert.equal(ALL_SUPPORTED_WEDDING_FONT_IDS.length, 14);
  for (const id of ALL_SUPPORTED_WEDDING_FONT_IDS) {
    assert.ok(isSupportedWeddingFontId(id), `${id} should be supported`);
    const family = weddingFontCssFamily(id);
    const display = weddingFontDisplayName(id);
    assert.ok(family.includes("cursive"), `${id} cssFamily should fallback to cursive`);
    assert.ok(display.length > 0, `${id} displayName must be non-empty`);
  }

  assert.equal(weddingFontDisplayName("hwAnita"), "Heirloom Script");
  assert.equal(weddingFontDisplayName("hwChase"), "Graceful Script");
  assert.equal(weddingFontDisplayName("hwAdam"), "Clean Classic");
  assert.equal(weddingFontDisplayName(undefined), "Heirloom Script");
  assert.equal(weddingFontCssFamily(undefined), '"HW Anita", cursive');
}

function testBridalCopyJargonPurge() {
  const files = [
    "components/wedding/WeddingWorkspace.tsx",
    "components/wedding/CardPanel.tsx",
    "components/wedding/PeoplePanel.tsx",
    "components/wedding/WeddingListImport.tsx",
    "components/wedding/WritingPanel.tsx",
    "components/wedding/DraftAssistant.tsx",
    "components/wedding/ReviewPanel.tsx",
    "components/wedding/SharingPanel.tsx",
    "components/wedding/useWeddingDraft.tsx",
    "app/thank-you/wedding/address/page.tsx",
  ];
  const banned = [
    "15 MiB",
    "5 MiB",
    "Partner editor 1",
    "Thank you for thinking of us.",
    "Cancel this reservation",
    "Model details unavailable",
    "Another writer saved a change",
    "Aster & Blanche",
    "Apple Pay",
  ];

  for (const rel of files) {
    const content = readFileSync(join(process.cwd(), rel), "utf8");
    for (const phrase of banned) {
      assert.equal(
        content.includes(phrase),
        false,
        `${rel} must not contain "${phrase}"`,
      );
    }
  }
}

async function main() {
  await testServerMetaCapiConversion();
  await testBrowserPurchaseHelper();
  testMetadataGeneration();
  testCameraRollTypes();
  testGrammarAndTelemetrySchema();
  await testExportedHeroImages();
  testBridalFontCatalogAndCss();
  testBridalCopyJargonPurge();
  console.log(
    "Passed all wedding attribution, metadata, hero image, font catalog, and UX checks.",
  );
}

void main();
