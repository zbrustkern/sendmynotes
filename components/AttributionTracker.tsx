"use client";

import { marketingPageContext, observeMarketingEntry } from "@/lib/marketing-policy";
import { isPrivateStudioEntry } from "@/lib/wedding/measurement";
import { useEffect, useRef, Suspense } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { OrderAttribution } from "@/lib/types";
import { getGoogleClientId, isFounderDevice } from "@/lib/telemetry";
import { clearSocialAttribution, observeSocialEntry } from "@/lib/stats/social-client";
import { GA4_MEASUREMENT_ID } from "@/lib/google-ads";
import { mayStoreGoogleClientId } from "@/lib/order-attribution";
import { trackMetaPageView, getMetaBrowserCookie, buildMetaFbcString } from "@/lib/meta-ads";
import { sanitizeUrlOrPath, sanitizeAttribution } from "@/lib/telemetry-schema";
import { observeFollowupLink } from "@/lib/post-purchase/link-client";
import { getOrCreateJourneyIdentity, resolveConsentState } from "@/lib/journey-identity";
import { captureAttributionSnapshotV2, getAttributionStorageForBrowser, readAttributionSnapshotV2 } from "@/lib/attribution-capture";
import { FIRST_OBSERVED_TOUCH_STORAGE_KEY, SESSION_TOUCH_STORAGE_KEY } from "@/lib/attribution-contract";

export const SMN_ATTRIBUTION_KEY = "smn_attribution";
export const ATTRIBUTION_V2_ENABLED = process.env.NEXT_PUBLIC_ATTRIBUTION_V2_ENABLED === "true";
let consentRestrictionVersion = 0;
let v2PurgePending = false;
let observedOptOut = false;
let observedGrant = false;

function currentAttributionConsent(): ReturnType<typeof resolveConsentState> {
  const consent = resolveConsentState();
  if (consent === "denied") { observedOptOut = true; observedGrant = false; }
  if (consent === "granted") { observedOptOut = false; observedGrant = true; }
  // Storage becoming unavailable is not an explicit regrant of a known opt-out.
  return consent === "not_required" && observedOptOut ? "denied" : consent;
}

function clearCapturedV2(consentState: "denied" | "gpc_restricted"): void {
  clearSocialAttribution(consentState === "denied");
  // The restricted capture path clears both dedicated storage and its private
  // memory fallback without reading identity or collecting new evidence.
  void captureAttributionSnapshotV2({ url: "/", pathname: "/", documentEntry: false, consentState })
    .catch(() => { /* The returned payload is still gated if storage is blocked. */ });
  if (inMemoryAttribution) delete inMemoryAttribution.attributionV2;
  v2PurgePending = false;
  for (const key of ["sessionStorage", "localStorage"] as const) {
    try {
      const storage = window[key];
      storage.removeItem(FIRST_OBSERVED_TOUCH_STORAGE_KEY);
      storage.removeItem(SESSION_TOUCH_STORAGE_KEY);
      const raw = storage.getItem(SMN_ATTRIBUTION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as OrderAttribution;
        if (parsed?.attributionV2) {
          delete parsed.attributionV2;
          storage.setItem(SMN_ATTRIBUTION_KEY, JSON.stringify(parsed));
        }
      }
    } catch { v2PurgePending = true; }
  }
}

let documentReferrerWasRead = false;
let documentReferrerAtEntry: string | undefined;

function readDocumentReferrerOnce(): string | undefined {
  if (documentReferrerWasRead) return documentReferrerAtEntry;
  documentReferrerWasRead = true;
  try { documentReferrerAtEntry = typeof document !== "undefined" ? document.referrer || undefined : undefined; } catch { /* privacy mode */ }
  return documentReferrerAtEntry;
}
function persistAttribution(attribution: OrderAttribution): void {
  inMemoryAttribution = attribution;
  try { sessionStorage.setItem(SMN_ATTRIBUTION_KEY, JSON.stringify(attribution)); } catch { /* in-memory fallback */ }
  try { localStorage.setItem(SMN_ATTRIBUTION_KEY, JSON.stringify(attribution)); } catch { /* in-memory fallback */ }
}

function boundedParam(value: string | undefined, max = 255): string | undefined {
  if (!value) return undefined;
  const clean = value.trim();
  if (!clean || clean.length > max || /@|[\r\n\0]/.test(clean)) return undefined;
  return clean;
}

function boundedGoogleClickId(value: string | undefined): string | undefined {
  const clean = boundedParam(value, 255);
  return clean && /^[A-Za-z0-9._~-]+$/.test(clean) ? clean : undefined;
}

function normalizedClientIdFromCookie(): string | undefined {
  const raw = getGoogleClientId();
  const match = raw?.match(/^GA\d+\.\d+\.(\d+\.\d+)$/);
  return match?.[1];
}

// In-memory fallback if sessionStorage/localStorage is blocked or throws (e.g. Safari private quota)
let inMemoryAttribution: OrderAttribution | null = null;

/**
 * Retrieve first-party cookie by name safely.
 */
function getDocumentCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  try {
    const match = document.cookie.match(new RegExp("(^|;\\s*)" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[2]) : undefined;
  } catch {
    return undefined;
  }
}

function safeGetStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const fromSession = window.sessionStorage?.getItem(key);
    if (fromSession) return fromSession;
  } catch {
    // sessionStorage blocked/denied
  }
  try {
    const fromLocal = window.localStorage?.getItem(key);
    if (fromLocal) return fromLocal;
  } catch {
    // localStorage blocked/denied
  }
  return null;
}

function safeSetStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage?.setItem(key, value);
  } catch {
    // sessionStorage blocked/denied
  }
  try {
    window.localStorage?.setItem(key, value);
  } catch {
    // localStorage blocked/denied
  }
}

/**
 * Retrieves the stored attribution data from session/local storage,
 * lazily backfilling Meta cookies (_fbp, _fbc) if they were set asynchronously
 * by the Meta Pixel script after initial page load.
 */
export function getStoredAttribution(): OrderAttribution | null {
  if (typeof window === "undefined") return null;
  // Retry a blocked purge before regrant can read previously inaccessible caches.
  if (v2PurgePending) clearCapturedV2("denied");
  let consentState = currentAttributionConsent();
  let restricted = consentState === "denied" || consentState === "gpc_restricted";
  const honorCachedConsent = (value: OrderAttribution | null): void => {
    if (value?.optOut && consentState !== "granted" && !observedGrant) {
      observedOptOut = true;
      if (consentState === "not_required") consentState = "denied";
      restricted = true;
    }
  };
  const attachV2 = (value: OrderAttribution | null): OrderAttribution | null => {
    honorCachedConsent(value);
    // The consent flags travel with legacy fields too: the server must not infer
    // permission from a snapshot or flags captured before the preference changed.
    const current = value || restricted ? {
      ...(value ?? {}),
      optOut: consentState === "denied" || observedOptOut,
      gpc: consentState === "gpc_restricted",
    } : null;
    if (restricted) {
      consentRestrictionVersion++;
      clearCapturedV2(consentState === "gpc_restricted" ? "gpc_restricted" : "denied");
      if (current) {
        delete current.attributionV2;
        // Purge the legacy cache as well, so regrant cannot revive its V2 copy.
        // Write each store independently; either may be the next read fallback.
        if (value) persistAttribution(current);
      }
      return current;
    }
    if ((consentState === "granted" || observedGrant) && current) {
      // Regrant must update the caches too, otherwise a later unavailable
      // preference read would adopt their superseded opt-out again. Remembered
      // grant also retries clearing old flags after a previously blocked write.
      if (value?.optOut || value?.gpc || inMemoryAttribution?.optOut || inMemoryAttribution?.gpc) {
        persistAttribution(current);
      } else {
        inMemoryAttribution = current;
      }
    }
    if (v2PurgePending) {
      if (current) delete current.attributionV2;
      return current;
    }
    if (!ATTRIBUTION_V2_ENABLED) return current;
    try {
      const { storage } = getAttributionStorageForBrowser();
      const sessionId = getOrCreateJourneyIdentity().sessionId;
      const snapshot = readAttributionSnapshotV2(storage, sessionId);
      if (snapshot) return { ...(current ?? {}), attributionV2: snapshot };
    } catch { /* V2 is additive and may remain unavailable when identity/storage is blocked. */ }
    return current;
  };
  try {
    const raw = safeGetStorage(SMN_ATTRIBUTION_KEY);
    if (!raw) return attachV2(inMemoryAttribution);

    const parsed = JSON.parse(raw) as OrderAttribution;
    // Campaign expiry is not consent expiry. Preserve a known opt-out before
    // dropping expired evidence, including when the preference store is blocked.
    honorCachedConsent(parsed);
    const expiresAt = parsed.expiresAt || (parsed.capturedAt ? parsed.capturedAt + 90 * 24 * 60 * 60 * 1000 : 0);
    if (!expiresAt || expiresAt <= Date.now()) {
      try { sessionStorage.removeItem(SMN_ATTRIBUTION_KEY); } catch { /* storage unavailable */ }
      try { localStorage.removeItem(SMN_ATTRIBUTION_KEY); } catch { /* storage unavailable */ }
      inMemoryAttribution = null;
      return attachV2(null);
    }

    if (restricted || (parsed.optOut && consentState !== "granted")) return attachV2(parsed);

    // Check if _fbp or _fbc became available after the initial attribution was saved
    let changed = false;
    if (!parsed.fbp) {
      const fbp = getMetaBrowserCookie("_fbp") || getDocumentCookie("_fbp");
      if (fbp) {
        parsed.fbp = fbp;
        changed = true;
      }
    }

    if (!parsed.fbc) {
      const fbc =
        getMetaBrowserCookie("_fbc") ||
        getDocumentCookie("_fbc") ||
        (parsed.fbclid ? buildMetaFbcString(parsed.fbclid) : null);
      if (fbc) {
        parsed.fbc = fbc;
        changed = true;
      }
    }

    if (changed) {
      persistAttribution(parsed);
    }

    return attachV2(parsed);
  } catch {
    return attachV2(inMemoryAttribution);
  }
}

function AttributionTrackerInner() {
  observeMarketingEntry();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const followupReference = searchParams.get("followupRef");
  const hasPrivateQuery = ["discount", "code", "promo"].some((parameter) => searchParams.has(parameter)) || searchParams.has("token") || Boolean(followupReference);
  const isPrivatePaymentPath = Boolean(pathname?.startsWith("/comp-payment/") || pathname?.startsWith("/order/") || pathname?.startsWith("/orders/"));
  const studioPrivate = isPrivateStudioEntry(pathname || "", searchParams, typeof window === "undefined" ? "" : location.hash);
  const isPrivateTrackingPath = studioPrivate || isPrivatePaymentPath || pathname === "/email/unsubscribe" || hasPrivateQuery;
  // Campaign attribution is first-party and allowlisted. Coupon/link URLs still
  // retain safe UTM/click evidence, while bearer tokens and private routes do not.
  const acquisitionCaptureBlocked = studioPrivate || isPrivatePaymentPath || pathname === "/email/unsubscribe" || searchParams.has("token");
  const metaPath = useRef(typeof window === "undefined" ? "" : window.location.pathname);
  const lastPageView = useRef<string | null>(null);
  const legacyDocumentEntry = useRef(true);
  const v2DocumentEntry = useRef(true);
  const socialDocumentEntry = useRef(true);

  useEffect(() => {
    if (!followupReference || typeof window === "undefined") return;
    let active = true;
    void observeFollowupLink(followupReference).finally(() => {
      if (!active) return;
      // Keep the opaque reference in sessionStorage only after consented observation.
      // Remove it from the address bar even when analytics is denied or GPC is active.
      const url = new URL(window.location.href);
      url.searchParams.delete("followupRef");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    });
    return () => { active = false; };
  }, [followupReference]);

  // Recheck the actual URL and both consent stores at dispatch, including late tags.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const previous = metaPath.current;
    metaPath.current = window.location.pathname;
    if (previous !== window.location.pathname && marketingPageContext()) trackMetaPageView();
  }, [pathname, searchParams]);

  useEffect(() => {
    if (typeof window === "undefined" || !GA4_MEASUREMENT_ID) return;
    const href = window.location.href;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sendSafePageView = () => {
      if (!active || window.location.href !== href || lastPageView.current === href) return;
      const context = marketingPageContext();
      if (!context) return;
      const win = window as unknown as { gtag?: (...args: unknown[]) => void };
      if (typeof win.gtag !== "function") {
        if (++attempts < 12) timer = setTimeout(sendSafePageView, 250);
        return;
      }
      win.gtag("event", "page_view", context);
      lastPageView.current = href;
    };
    sendSafePageView();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [pathname, searchParams]);

  useEffect(() => {
    const isDocumentEntry = legacyDocumentEntry.current;
    legacyDocumentEntry.current = false;
    if (typeof window === "undefined") return;
    if (acquisitionCaptureBlocked) return;

    try {
      const isGpcActive =
        typeof navigator !== "undefined" &&
        (navigator as unknown as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;

      if (isGpcActive) {
        const win = window as unknown as { fbq?: (...args: unknown[]) => void };
        if (typeof win.fbq === "function") {
          // Enforce Meta Limited Data Use for GPC compliance
          win.fbq("dataProcessingOptions", ["LDU"], 0, 0);
        }
      }

      const utmSource = boundedParam(searchParams.get("utm_source") || undefined, 100);
      const utmMedium = boundedParam(searchParams.get("utm_medium") || undefined, 100);
      const utmCampaign = boundedParam(searchParams.get("utm_campaign") || undefined, 100);
      const utmContent = boundedParam(searchParams.get("utm_content") || undefined, 100);
      const utmTerm = boundedParam(searchParams.get("utm_term") || undefined, 100);
      const gclid = boundedGoogleClickId(searchParams.get("gclid") || undefined);
      const wbraid = boundedGoogleClickId(searchParams.get("wbraid") || undefined);
      const gbraid = boundedGoogleClickId(searchParams.get("gbraid") || undefined);
      const fbclid = boundedParam(searchParams.get("fbclid") || undefined);

      const hasCampaignParams = Boolean(
        utmSource || utmMedium || utmCampaign || gclid || wbraid || gbraid || fbclid || utmContent || utmTerm
      );

      // Extract Meta cookies
      const fbp = getMetaBrowserCookie("_fbp") || getDocumentCookie("_fbp");
      let fbc = getMetaBrowserCookie("_fbc") || getDocumentCookie("_fbc");
      if (!fbc && fbclid) {
        fbc = buildMetaFbcString(fbclid) || undefined;
      }

      const cleanReferrer = isDocumentEntry ? sanitizeUrlOrPath(readDocumentReferrerOnce()) || undefined : undefined;
      const cleanLandingPath = sanitizeUrlOrPath(pathname || window.location.pathname) || "/";
      const existingAttribution = getStoredAttribution();

      // If user landed with campaign parameters, overwrite or set attribution
      if (hasCampaignParams) {
        const googleClick = gclid || wbraid || gbraid;
        const defaultSource = googleClick ? "google" : fbclid ? "meta" : undefined;
        const defaultMedium = googleClick || fbclid ? "cpc" : undefined;
        const defaultCampaign = googleClick ? "Google Ads" : fbclid ? "Meta Ads" : undefined;

        const attribution: OrderAttribution = {
          utmSource: utmSource || defaultSource,
          utmMedium: utmMedium || defaultMedium,
          utmCampaign: utmCampaign || defaultCampaign,
          utmContent,
          utmTerm,
          gclid: isGpcActive ? undefined : gclid,
          wbraid: isGpcActive ? undefined : wbraid,
          gbraid: isGpcActive ? undefined : gbraid,
          fbclid,
          fbp: fbp || undefined,
          fbc: fbc || undefined,
          referrer: cleanReferrer || existingAttribution?.referrer,
          landingPath: isDocumentEntry ? cleanLandingPath : existingAttribution?.landingPath || cleanLandingPath,
          googleClientId: isGpcActive ? undefined : getGoogleClientId(),
          googleClientIdNormalized: isGpcActive ? undefined : normalizedClientIdFromCookie(),
          gpc: isGpcActive || undefined,
          capturedAt: Date.now(),
          expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
        };

        persistAttribution(attribution);
        return;
      }

      // If no campaign params, check if we already have an attribution stored in this session
      const existing = safeGetStorage(SMN_ATTRIBUTION_KEY);
      if (existing) {
        try {
          const parsed = JSON.parse(existing) as OrderAttribution;
          const expiresAt = parsed.expiresAt || (parsed.capturedAt ? parsed.capturedAt + 90 * 24 * 60 * 60 * 1000 : 0);
          if (!expiresAt || expiresAt <= Date.now()) {
            try { sessionStorage.removeItem(SMN_ATTRIBUTION_KEY); } catch { /* storage unavailable */ }
            try { localStorage.removeItem(SMN_ATTRIBUTION_KEY); } catch { /* storage unavailable */ }
            inMemoryAttribution = null;
          } else {
          let updated = false;
          if (!parsed.fbp && fbp) {
            parsed.fbp = fbp;
            updated = true;
          }
          if (!parsed.fbc && fbc) {
            parsed.fbc = fbc;
            updated = true;
          }
          if (updated) {
            persistAttribution(parsed);
          }
          return;
          }
        } catch {
          // ignore
        }
      }

      // The document referrer belongs to the page load that created this
      // component. An SPA route transition is not a fresh arrival.
      if (!isDocumentEntry) return;

      // First time visitor without UTMs: classify referrer
      const ref = cleanReferrer || "";
      let detectedSource = "direct";
      let detectedMedium = "none";

      if (ref) {
        try {
          const refHost = new URL(ref).hostname.toLowerCase();
          if (!refHost.includes(window.location.hostname.toLowerCase())) {
            if (refHost.includes("google.")) {
              detectedSource = "google";
              detectedMedium = "organic";
            } else if (refHost.includes("bing.")) {
              detectedSource = "bing";
              detectedMedium = "organic";
            } else if (refHost.includes("yahoo.")) {
              detectedSource = "yahoo";
              detectedMedium = "organic";
            } else if (
              refHost.includes("facebook.") ||
              refHost.includes("fb.com") ||
              refHost.includes("instagram.")
            ) {
              detectedSource = "meta";
              detectedMedium = "social";
            } else if (
              refHost.includes("t.co") ||
              refHost.includes("twitter.") ||
              refHost.includes("x.com")
            ) {
              detectedSource = "x";
              detectedMedium = "social";
            } else if (refHost.includes("linkedin.")) {
              detectedSource = "linkedin";
              detectedMedium = "social";
            } else if (refHost.includes("reddit.")) {
              detectedSource = "reddit";
              detectedMedium = "social";
            } else {
              detectedSource = refHost;
              detectedMedium = "referral";
            }
          }
        } catch {
          // invalid referrer URL
        }
      }

      const defaultAttribution: OrderAttribution = {
        utmSource: detectedSource,
        utmMedium: detectedMedium,
        utmCampaign: "(direct/organic)",
        referrer: cleanReferrer,
        landingPath: cleanLandingPath,
        fbp: fbp || undefined,
        fbc: fbc || undefined,
        gpc: isGpcActive || undefined,
        capturedAt: Date.now(),
        expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
      };

      persistAttribution(defaultAttribution);
    } catch (e) {
      console.warn("[Attribution Tracker] Non-fatal capture notice:", e);
    }
  }, [acquisitionCaptureBlocked, searchParams, pathname]);

  useEffect(() => {
    const isDocumentEntry = socialDocumentEntry.current;
    socialDocumentEntry.current = false;
    if (process.env.NEXT_PUBLIC_SOCIAL_CAPTURE_ENABLED !== "true") return;
    const consent = currentAttributionConsent();
    const restricted = consent === "denied" || consent === "gpc_restricted";
    observeSocialEntry(isDocumentEntry, isPrivateTrackingPath, consent,
      !restricted && isDocumentEntry && !isPrivateTrackingPath && isFounderDevice());
  }, [isPrivateTrackingPath, pathname, searchParams]);

  useEffect(() => {
    const isDocumentEntry = v2DocumentEntry.current;
    v2DocumentEntry.current = false;
    if (!ATTRIBUTION_V2_ENABLED || typeof window === "undefined" || acquisitionCaptureBlocked) return;
    let active = true;
    const consentState = currentAttributionConsent();
    const captureRestrictionVersion = consentRestrictionVersion;
    void captureAttributionSnapshotV2({
      url: window.location.pathname + window.location.search,
      pathname: pathname || window.location.pathname,
      documentReferrer: isDocumentEntry ? readDocumentReferrerOnce() : undefined,
      documentEntry: isDocumentEntry,
      consentState,
      origin: window.location.origin,
    }).then((snapshot) => {
      // Capture can finish after a preference change (for example while waiting
      // on a browser lock). Never attach a result from a superseded consent state.
      const currentConsent = currentAttributionConsent();
      if (currentConsent === "denied" || currentConsent === "gpc_restricted") {
        // An older capture may have written storage before its promise settled.
        getStoredAttribution();
        return;
      }
      if (captureRestrictionVersion !== consentRestrictionVersion || currentConsent !== consentState) {
        clearCapturedV2("denied");
        return;
      }
      if (!active) return;
      inMemoryAttribution = { ...(inMemoryAttribution ?? {}), attributionV2: snapshot };
    }).catch(() => { /* V2 capture must not interrupt checkout or telemetry. */ });
    return () => { active = false; };
  }, [acquisitionCaptureBlocked, searchParams, pathname]);

  // Keep the historical raw _ga value intact; store Google's normalized client ID separately.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isPrivatePaymentPath) return;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attemptBackfill = () => {
      const gpcActive = typeof navigator !== "undefined" && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
      if (!active || !mayStoreGoogleClientId(gpcActive, getStoredAttribution())) return;
      attempts++;
      const win = window as unknown as { gtag?: (...args: unknown[]) => void };
      if (typeof win.gtag !== "function") {
        if (attempts < 6) timer = setTimeout(attemptBackfill, 500);
        return;
      }
      try {
        win.gtag("get", GA4_MEASUREMENT_ID, "client_id", (clientId: unknown) => {
          if (!active) return;
          const callbackGpcActive = typeof navigator !== "undefined" && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
          const attr = getStoredAttribution();
          if (!mayStoreGoogleClientId(callbackGpcActive, attr)) return;
          if (typeof clientId !== "string" || clientId.length > 100) return;
          if (!attr || attr.googleClientIdNormalized) return;
          persistAttribution({ ...attr, googleClientIdNormalized: clientId });
        });
      } catch { /* tag client ID is optional */ }
    };
    attemptBackfill();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [isPrivatePaymentPath, pathname]);

  // Keep the historical raw _ga value intact; store Google's normalized client ID separately.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attemptBackfill = () => {
      const gpcActive = typeof navigator !== "undefined" && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
      if (!active || !mayStoreGoogleClientId(gpcActive, getStoredAttribution())) return;
      attempts++;
      const win = window as unknown as { gtag?: (...args: unknown[]) => void };
      if (typeof win.gtag !== "function") {
        if (attempts < 6) timer = setTimeout(attemptBackfill, 500);
        return;
      }
      try {
        win.gtag("get", GA4_MEASUREMENT_ID, "client_id", (clientId: unknown) => {
          if (!active) return;
          const callbackGpcActive = typeof navigator !== "undefined" && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
          const attr = getStoredAttribution();
          if (!mayStoreGoogleClientId(callbackGpcActive, attr)) return;
          if (typeof clientId !== "string" || clientId.length > 100) return;
          if (!attr || attr.googleClientIdNormalized) return;
          persistAttribution({ ...attr, googleClientIdNormalized: clientId });
        });
      } catch { /* tag client ID is optional */ }
    };
    attemptBackfill();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [pathname]);

  return null;
}

export function AttributionTracker() {
  return (
    <Suspense fallback={null}>
      <AttributionTrackerInner />
    </Suspense>
  );
}
