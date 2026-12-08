"use client";

import { getStoredAttribution } from "@/components/AttributionTracker";
import { GOOGLE_ADS_CONVERSION_LABEL, GOOGLE_ADS_ID } from "@/lib/google-ads";
import { classifyTrafficProvenance, resolveConsentState } from "@/lib/journey-identity";
import { trackMetaInitiateCheckout, trackMetaPurchase, trackMetaViewContent } from "@/lib/meta-ads";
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
  if (!current) return true;
  const query = new URLSearchParams(current.search);
  return !isPrivateStudioEntry(current.pathname, query, current.hash) &&
    !["token", "viewToken", "discount", "code", "promo", "followupRef"].some(key => query.has(key));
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
    const { utmSource, utmMedium, utmCampaign, utmContent, landingPath, fbp, fbc, fbclid } = stored;
    return { utmSource, utmMedium, utmCampaign, utmContent, landingPath, fbp, fbc, fbclid };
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

export function fireWeddingBrowserPurchase(params: BatchMeasurement): { fired: boolean; reason?: string } {
  const suppression = measurementSuppression(params.stagingReviewOnly);
  if (suppression) return { fired: false, reason: suppression };
  if (params.founderTest || params.sampleBatch) return { fired: false, reason: "non_customer" };
  if (params.measurementRestricted) return { fired: false, reason: "consent_suppressed" };
  if (
    params.studioProfile === "unknown" ||
    !params.batchId ||
    !Number.isFinite(params.totalCents) ||
    params.totalCents <= 0 ||
    !Number.isFinite(params.count) ||
    params.count <= 0
  ) return { fired: false, reason: "invalid_payload" };

  // Keep the original session key for receipts already viewed before the cutover.
  try {
    if (window.sessionStorage?.getItem(`smn_wedding_purchase_${params.batchId}`) === "1") {
      return { fired: false, reason: "duplicate_suppressed" };
    }
  } catch {}
  if (!once(`purchase_${params.batchId}`, true)) {
    return { fired: false, reason: "duplicate_suppressed" };
  }

  const profile = STUDIO_PROFILES[params.studioProfile];
  const value = params.totalCents / 100;
  const currency = params.currency.toUpperCase();
  if (studioMetaAllowed()) trackMetaPurchase({
    orderId: params.batchId,
    contentUrl: STUDIO_ORIGIN + profile.path,
    value,
    itemCount: params.count,
    currency,
    itemName: profile.label,
    eventID: params.batchId,
  });

  const win = window as unknown as { gtag?: (...args: unknown[]) => void };
  if (typeof win.gtag === "function") {
    const shared = {
      value,
      currency,
      transaction_id: params.batchId,
      page_location: STUDIO_ORIGIN + profile.path,
    };
    win.gtag("event", "conversion", {
      send_to: `${GOOGLE_ADS_ID}/${GOOGLE_ADS_CONVERSION_LABEL}`,
      ...shared,
    });
    win.gtag("event", "purchase", {
      ...shared,
      items: [{
        item_id: params.batchId,
        item_name: profile.label,
        price: value / params.count,
        quantity: params.count,
        item_category: "Handwritten Card",
      }],
    });
  }

  return { fired: true };
}
