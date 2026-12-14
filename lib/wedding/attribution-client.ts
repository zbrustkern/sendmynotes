"use client";

import { getStoredAttribution } from "@/components/AttributionTracker";
import { GA4_MEASUREMENT_ID, GOOGLE_ADS_CONVERSION_LABEL, GOOGLE_ADS_ID } from "@/lib/google-ads";
import { sanitizeAttributionSnapshot } from "@/lib/attribution-classifier";
import { sanitizeAttribution } from "@/lib/telemetry-schema";
import { safeSocialPath } from "@/lib/stats/social-touch";
import { classifyTrafficProvenance, resolveConsentState } from "@/lib/journey-identity";
import { trackMetaInitiateCheckout, trackMetaViewContent } from "@/lib/meta-ads";
import { getSessionId, isFounderDevice, trackEventV2 } from "@/lib/telemetry";
import { isPrivateStudioEntry, STUDIO_MEASUREMENT_VERSION, STUDIO_ORIGIN, type MeasuredStudio } from "./measurement";
import { STUDIO_PROFILES, type StudioProfileId } from "./profiles";

export type WeddingFunnelEventName =
  | "wedding_landing_viewed"
  | "wedding_project_started"
  | "wedding_sample_started"
  | "wedding_cover_saved"
  | "wedding_list_imported"
  | "wedding_recipient_saved"
  | "wedding_note_approved"
  | "wedding_checkout_started"
  | "wedding_purchase_completed"
  | "wedding_payment_confirmed";

const sent = new Set<string>();

function once(key: string, persistent = false): boolean {
  const storageKey = `smn_studio_${key}`;
  if (sent.has(storageKey)) return false;
  try {
    const storage = persistent ? window.localStorage : window.sessionStorage;
    if (storage.getItem(storageKey) === "1") return false;
    storage.setItem(storageKey, "1");
  } catch {
    // Retain document-level deduplication if storage is inaccessible.
  }
  sent.add(storageKey);
  return true;
}

function measurementSuppression(stagingReviewOnly = false): string | undefined {
  if (typeof window === "undefined") return "non_browser";
  const consentState = resolveConsentState();
  const stored = getStoredAttribution();
  if (consentState === "denied" || consentState === "gpc_restricted" || stored?.optOut || stored?.gpc) {
    return "consent_suppressed";
  }
  if (stagingReviewOnly || process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY === "true") {
    return "staging_suppressed";
  }
  const traffic = classifyTrafficProvenance({
    isFounderFlag: isFounderDevice(),
    userAgent: typeof navigator === "undefined" ? undefined : navigator.userAgent,
  });
  if (traffic.role !== "customer") return "non_customer";
  return undefined;
}

export function trackWeddingFunnelEvent(
  eventName: WeddingFunnelEventName,
  studio: MeasuredStudio,
  payload: Record<string, unknown> = {},
  options: { stagingReviewOnly?: boolean; uniqueBy?: string; persistent?: boolean } = {},
): boolean {
  const suppression = measurementSuppression(options.stagingReviewOnly);
  // Staging and founder activity remain available only as labeled first-party fixtures.
  if (studio === "unknown" || suppression === "non_browser" || suppression === "consent_suppressed") {
    return false;
  }
  const testActivity = suppression === "staging_suppressed" || suppression === "non_customer" || payload.testActivity === true;
  if (options.uniqueBy && !once(`${eventName}_${studio}_${options.uniqueBy}`, options.persistent)) return false;
  void trackEventV2(eventName, {
    ...payload,
    studio,
    testActivity,
    measurementVersion: STUDIO_MEASUREMENT_VERSION,
  });
  return !testActivity;
}

function studioMetaAllowed() {
  const current = window.location;
  if (!current || !safeSocialPath(current.pathname)) return false;
  const query = new URLSearchParams(current.search);
  return !isPrivateStudioEntry(current.pathname, query, current.hash) &&
    !query.getAll("return").includes("payment") &&
    !new URLSearchParams(current.hash?.replace(/^#/, "")).has("wedding") &&
    !["token", "viewToken", "discount", "code", "promo", "followupRef", "payment_intent", "payment_intent_client_secret", "redirect_status", "transfer", "transferToken", "secret"].some(key => query.has(key));
}

export function trackWeddingLanding(studio: StudioProfileId, stagingReviewOnly: boolean, founderPreview = false) {
  if (typeof window === "undefined" || !studioMetaAllowed()) return;
  if (!trackWeddingFunnelEvent("wedding_landing_viewed", studio, { testActivity: founderPreview }, {
    stagingReviewOnly,
    uniqueBy: getSessionId(),
  })) return;
  const profile = STUDIO_PROFILES[studio];
  trackMetaViewContent({ contentId: studio, contentName: profile.label, contentUrl: STUDIO_ORIGIN + profile.path });
}

export function readWeddingAttributionPayload(): Record<string, unknown> | null {
  if (typeof window === "undefined") return null;
  try {
    const consent = resolveConsentState();
    if (consent === "gpc_restricted") return { gpc: true };
    if (consent === "denied") return { optOut: true };
    const stored = getStoredAttribution();
    if (stored?.gpc) return { gpc: true };
    if (stored?.optOut) return { optOut: true };
    if (!stored) return null;
    const snapshotConsent = (stored.attributionV2 as { consentState?: string } | undefined)?.consentState;
    if (snapshotConsent === "gpc_restricted") return { gpc: true };
    if (snapshotConsent === "denied") return { optOut: true };
    const payload: Record<string, unknown> = {};
    for (const key of ["utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm", "fbp", "fbc", "fbclid"] as const) {
      const value = sanitizeAttribution(stored[key], key.startsWith("utm") ? 100 : 255);
      if (value) payload[key] = value;
    }
    for (const key of ["gclid", "wbraid", "gbraid"] as const) {
      const value = typeof stored[key] === "string" ? stored[key].trim() : undefined;
      if (value && value.length <= 255 && /^[A-Za-z0-9._~-]+$/.test(value)) payload[key] = value;
    }
    const landingPath = safeSocialPath(stored.landingPath);
    if (landingPath) payload.landingPath = landingPath;
    const attributionV2 = sanitizeAttributionSnapshot(stored.attributionV2);
    if (attributionV2) payload.attributionV2 = attributionV2;
    // Referrer, client ID and timestamps remain project-only server inputs;
    // checkout receives only the current payer's existing capture contract.
    return payload;
  } catch {
    return null;
  }
}

type BatchMeasurement = {
  batchId: string;
  studioProfile: MeasuredStudio;
  totalCents: number;
  count: number;
  currency: "usd";
  stagingReviewOnly?: boolean;
  founderTest?: boolean;
  sampleBatch?: boolean;
  measurementRestricted?: boolean;
};

export function trackWeddingReservation(params: BatchMeasurement & {
  internationalCount: number;
  hasPromotion: boolean;
}) {
  if (params.measurementRestricted || params.sampleBatch || params.studioProfile === "unknown") return;
  if (!trackWeddingFunnelEvent("wedding_checkout_started", params.studioProfile, {
    batchId: params.batchId,
    count: params.count,
    totalCents: params.totalCents,
    currency: params.currency,
    internationalCount: params.internationalCount,
    hasPromotion: params.hasPromotion,
    testActivity: Boolean(params.founderTest),
  }, {
    stagingReviewOnly: params.stagingReviewOnly,
    uniqueBy: params.batchId,
  }) || !studioMetaAllowed()) return;
  const profile = STUDIO_PROFILES[params.studioProfile];
  trackMetaInitiateCheckout({
    contentName: profile.label,
    contentUrl: STUDIO_ORIGIN + profile.path,
    value: params.totalCents / 100,
    numItems: params.count,
    currency: params.currency.toUpperCase(),
    eventID: params.batchId,
  });
}

type PurchaseDestination = "google_ads" | "ga4" | "meta";
export type WeddingPurchaseQueueState = "pending" | "queued" | "exhausted" | "suppressed";
type PurchaseAttempt = { state: WeddingPurchaseQueueState; timer?: ReturnType<typeof setTimeout> };
const purchaseAttempts = new Map<string, PurchaseAttempt>();
const purchaseParams = new Map<string, BatchMeasurement>();
const purchaseRetryDelays = [1000, 2000, 4000, 8000, 15000];
const purchaseDestinations: PurchaseDestination[] = ["google_ads", "ga4", "meta"];
const purchaseKey = (batchId: string, destination: PurchaseDestination) =>
  `smn_studio_purchase_${destination}_${batchId}`;

function purchaseSuppression(params: BatchMeasurement): string | undefined {
  const suppression = measurementSuppression(params.stagingReviewOnly);
  if (suppression) return suppression;
  if (params.founderTest || params.sampleBatch) return "non_customer";
  if (params.measurementRestricted) return "consent_suppressed";
  if (!studioMetaAllowed()) return "private_path";
  if (!["sendmynotes.com", "www.sendmynotes.com"].includes(window.location.hostname)) return "non_production";
  if (params.studioProfile === "unknown" || !params.batchId ||
      !Number.isSafeInteger(params.totalCents) || params.totalCents <= 0 ||
      !Number.isSafeInteger(params.count) || params.count <= 0 || params.currency !== "usd") return "invalid_payload";
}

function legacyPurchaseSent(batchId: string): boolean {
  // Keep both former batch-wide markers: older tabs may already have queued all tags.
  try { if (window.sessionStorage?.getItem(`smn_wedding_purchase_${batchId}`) === "1") return true; } catch {}
  try { if (window.localStorage?.getItem(`smn_studio_purchase_${batchId}`) === "1") return true; } catch {}
  return false;
}

/** A tag accepting a call proves queueing only, never delivery or platform credit. */
export function fireWeddingBrowserPurchase(params: BatchMeasurement): {
  fired: boolean; reason?: string; events?: Record<PurchaseDestination, WeddingPurchaseQueueState>;
} {
  purchaseParams.set(params.batchId, { ...params });
  const suppression = purchaseSuppression(params);
  if (suppression) {
    for (const destination of purchaseDestinations) {
      const attempt = purchaseAttempts.get(purchaseKey(params.batchId, destination));
      if (attempt?.state === "pending") {
        clearTimeout(attempt.timer);
        attempt.state = "suppressed";
      }
    }
    return { fired: false, reason: suppression };
  }
  if (legacyPurchaseSent(params.batchId)) return { fired: false, reason: "duplicate_suppressed" };
  let fired = false;
  for (const destination of purchaseDestinations) {
    const key = purchaseKey(params.batchId, destination);
    const prior = purchaseAttempts.get(key);
    if (prior && prior.state !== "suppressed") continue;
    try {
      if (destination === "meta" && window.sessionStorage.getItem(`meta_conv_${params.batchId}`)) {
        purchaseAttempts.set(key, { state: "queued" });
        continue;
      }
    } catch {}
    try {
      if (window.localStorage.getItem(key) === "1") {
        purchaseAttempts.set(key, { state: "queued" });
        continue;
      }
    } catch { /* Document memory still prevents duplicates when storage is blocked. */ }
    const attempt: PurchaseAttempt = { state: "pending" };
    purchaseAttempts.set(key, attempt); // Guard reentrant and concurrent settlement observers.
    const send = (index: number): boolean => {
      const current = purchaseParams.get(params.batchId)!;
      if (purchaseSuppression(current) || legacyPurchaseSent(params.batchId)) {
        attempt.state = "suppressed";
        return false;
      }
      // Another tab may have queued this destination while our tag was loading.
      try {
        if (window.localStorage.getItem(key) === "1" ||
            (destination === "meta" && window.sessionStorage.getItem(`meta_conv_${current.batchId}`))) {
          attempt.state = "queued";
          return false;
        }
      } catch {}
      try {
        const profile = STUDIO_PROFILES[current.studioProfile as StudioProfileId];
        const value = current.totalCents / 100;
        const currency = current.currency.toUpperCase();
        const win = window as unknown as { gtag?: (...args: unknown[]) => void; fbq?: (...args: unknown[]) => void };
        if (destination === "meta") {
          if (typeof win.fbq !== "function") throw new Error("tag_unavailable");
          // The general Meta helper marks before calling fbq. Keep studio retry
          // ownership here so a throwing tag cannot permanently consume the event.
          win.fbq("track", "Purchase", {
            content_name: profile.label, content_url: STUDIO_ORIGIN + profile.path,
            content_ids: [current.batchId], content_type: "product",
            contents: [{ id: current.batchId, quantity: current.count, item_price: value / current.count }],
            value, currency, num_items: current.count,
          }, { eventID: current.batchId });
        } else {
          if (typeof win.gtag !== "function") throw new Error("tag_unavailable");
          const shared = { value, currency, transaction_id: current.batchId,
            page_location: STUDIO_ORIGIN + profile.path, page_referrer: "" };
          if (destination === "google_ads") {
            win.gtag("event", "conversion", { ...shared, send_to: `${GOOGLE_ADS_ID}/${GOOGLE_ADS_CONVERSION_LABEL}` });
          } else {
            win.gtag("event", "purchase", { ...shared, send_to: GA4_MEASUREMENT_ID,
              items: [{ item_id: current.batchId, item_name: profile.label,
                price: value / current.count, quantity: current.count, item_category: "Handwritten Card" }] });
          }
        }
        attempt.state = "queued";
        try { window.localStorage.setItem(key, "1"); } catch {}
        if (destination === "meta") {
          try { window.sessionStorage.setItem(`meta_conv_${current.batchId}`, "true"); } catch {}
        }
        return true;
      } catch {
        if (index >= purchaseRetryDelays.length) attempt.state = "exhausted";
        else attempt.timer = setTimeout(() => send(index + 1), purchaseRetryDelays[index]);
        return false;
      }
    };
    fired = send(0) || fired;
  }
  const events = Object.fromEntries(purchaseDestinations.map(destination =>
    [destination, purchaseAttempts.get(purchaseKey(params.batchId, destination))!.state],
  )) as Record<PurchaseDestination, WeddingPurchaseQueueState>;
  const reason = Object.values(events).includes("pending") ? "pending"
    : Object.values(events).includes("exhausted") ? "exhausted"
    : Object.values(events).includes("suppressed") ? "suppressed" : "duplicate_suppressed";
  return { fired, ...(fired ? {} : { reason }), events };
}
