import { SMN_CONSENT_KEY } from "./journey-identity";
import { isPrivateStudioEntry } from "./wedding/measurement";
import { sanitizeUrlOrPath } from "./telemetry-schema";

/** Marketing alone fails closed; identity and first-party capture keep their fallback. */
export function marketingConsentAllowed(): boolean {
  if (typeof window === "undefined" ||
      (typeof navigator !== "undefined" && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true)) return false;
  let readable = false;
  let denied = false;
  for (const key of ["localStorage", "sessionStorage"] as const) {
    try {
      const preference = window[key].getItem(SMN_CONSENT_KEY);
      readable = true;
      if (preference === "denied" || preference === "opt_out") denied = true;
    } catch { /* Accessors and reads can fail independently. */ }
  }
  return readable && !denied;
}

export function marketingUrlIsPrivate(url: URL): boolean {
  return isPrivateStudioEntry(url.pathname, url.searchParams, url.hash) ||
    /^\/(orders?(?:\/|$)|comp-payment(?:\/|$)|email\/unsubscribe|thank-you\/batch-receipt)/.test(url.pathname) ||
    new URLSearchParams(url.hash.slice(1)).has("wedding") || url.searchParams.getAll("return").includes("payment") ||
    ["token", "viewToken", "discount", "code", "promo", "followupRef", "payment_intent", "payment_intent_client_secret", "redirect_status", "transfer", "transferToken", "secret"].some(key => url.searchParams.has(key));
}

// Once a document leaves its public landing, even navigating back cannot replay it.
// A private entry is ineligible from the start, including after Stripe URL cleanup.
let publicEntry: string | null | undefined;
export function observeMarketingEntry(): void {
  if (typeof window === "undefined" || publicEntry === null) return;
  const url = new URL(window.location.href);
  if (publicEntry === undefined) {
    publicEntry = marketingUrlIsPrivate(url) || url.username || url.password ? null : url.href;
  } else if (publicEntry !== url.href) {
    publicEntry = null;
  }
}

export function marketingPageContext(): { page_location: string; page_referrer: string; page_path: string } | null {
  observeMarketingEntry();
  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY === "true" || !marketingConsentAllowed()) return null;
  const url = new URL(window.location.href);
  if (marketingUrlIsPrivate(url) || !/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  const path = sanitizeUrlOrPath(url.pathname) || "/";
  const safe = new URL(url.origin);
  safe.pathname = path;
  let referrer = "";
  if (publicEntry === url.href) {
    for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "wbraid", "gbraid"]) {
      const values = url.searchParams.getAll(key);
      const value = values[0]?.trim();
      const click = !key.startsWith("utm_");
      // Same 100-character UTM / 255-character Google ID contract as capture,
      // with stricter rejection for values forwarded to third-party tags.
      if (values.length !== 1 || /[\u0000-\u001f\u007f]/.test(values[0] || "") || !value || value.length > (click ? 255 : 100) ||
          /[\u0000-\u001f\u007f@:/\\?#%<>]/.test(value) ||
          (click && !/^[A-Za-z0-9._~-]+$/.test(value))) continue;
      safe.searchParams.set(key, value);
    }
    try {
      const source = new URL(document.referrer);
      const host = (value: string) => value.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
      if (/^https?:$/.test(source.protocol) && !source.username && !source.password &&
          host(source.hostname) !== host(url.hostname) && !/(^|\.)sendmynotes\.com$/.test(host(source.hostname)) &&
          !marketingUrlIsPrivate(source) &&
          !/(^|\.)stripe\.com$/.test(host(source.hostname))) referrer = source.origin;
    } catch { /* Malformed or absent referral. */ }
  }
  return { page_location: safe.href, page_referrer: referrer, page_path: path };
}

declare global {
  interface Window { __smnMarketingContext?: typeof marketingPageContext; }
}
