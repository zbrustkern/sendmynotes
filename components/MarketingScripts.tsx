"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { resolveConsentState, SMN_CONSENT_KEY } from "@/lib/journey-identity";
import { usePathname, useSearchParams } from "next/navigation";
import { GOOGLE_TAG_ID, GOOGLE_ADS_ID, GA4_MEASUREMENT_ID } from "@/lib/google-ads";
import { META_PIXEL_ID } from "@/lib/meta-ads";
import { isPrivateStudioEntry } from "@/lib/wedding/measurement";

// Guard again when Next executes a deferred initializer: navigation may have
// happened after render. No capability query or fragment is safe for a tag.
const privateInitGuard = `navigator.globalPrivacyControl === true ||
  /^(\\/orders?\\/|\\/comp-payment\\/|\\/email\\/unsubscribe|\\/thank-you\\/batch-receipt)/.test(location.pathname) ||
  new URLSearchParams(location.hash.slice(1)).has('wedding') ||
  new URLSearchParams(location.search).getAll('return').includes('payment') ||
  ['token','viewToken','discount','code','promo','followupRef','payment_intent','payment_intent_client_secret','redirect_status','transfer','transferToken','secret'].some(function(k){return new URLSearchParams(location.search).has(k)})`;
const consentInitGuard = `(function(){try {
  return ['localStorage','sessionStorage'].some(function(s){return ['denied','opt_out'].includes(window[s].getItem('${SMN_CONSENT_KEY}'))});
} catch (_) { return true; }})()`;

export function marketingUrlIsPrivate(url: URL): boolean {
  return isPrivateStudioEntry(url.pathname, url.searchParams, url.hash) ||
    /^\/(orders?\/|comp-payment\/|email\/unsubscribe|thank-you\/batch-receipt)/.test(url.pathname) ||
    new URLSearchParams(url.hash.slice(1)).has("wedding") || url.searchParams.getAll("return").includes("payment") ||
    ["token", "viewToken", "discount", "code", "promo", "followupRef", "payment_intent", "payment_intent_client_secret", "redirect_status", "transfer", "transferToken", "secret"].some(key => url.searchParams.has(key));
}

/** Marketing tags are omitted on private capability URLs containing bearer credentials. */
export function MarketingScripts() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [safeHref, setSafeHref] = useState<string | null>(null);
  useEffect(() => {
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (timer) clearTimeout(timer);
      const url = new URL(window.location.href);
      const consent = resolveConsentState();
      const allowed = !marketingUrlIsPrivate(url) && consent !== "denied" && consent !== "gpc_restricted";
      setSafeHref(allowed ? url.href : null);
      // Native replaceState after Stripe authentication may not update the router's
      // search snapshot. Recheck the actual address bar for a bounded 31 seconds.
      if (url.searchParams.get("return") === "payment" && ++attempts < 125) {
        timer = setTimeout(check, 250);
      }
    };
    check();
    window.addEventListener("popstate", check);
    window.addEventListener("hashchange", check);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("popstate", check);
      window.removeEventListener("hashchange", check);
    };
  }, [pathname, searchParams]);
  if (typeof window === "undefined" || safeHref !== window.location.href ||
      marketingUrlIsPrivate(new URL(window.location.href)) ||
      ["denied", "gpc_restricted"].includes(resolveConsentState()) ||
      process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY === "true") return null;
  return <>
    <Script async referrerPolicy="no-referrer" src={`https://www.googletagmanager.com/gtag/js?id=${GOOGLE_TAG_ID || GOOGLE_ADS_ID}`} strategy="afterInteractive" />
    <Script id="smn-google-tag-init" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: `
      (function(){
      if (${privateInitGuard} || ${consentInitGuard}) return;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function(){window.dataLayer.push(arguments);};
      gtag('js', new Date());
      ${GOOGLE_TAG_ID ? `gtag('config', '${GOOGLE_TAG_ID}', { send_page_view: false, page_location: location.origin + location.pathname, page_referrer: "" });` : ""}
      gtag('config', '${GOOGLE_ADS_ID}', { send_page_view: false, page_location: location.origin + location.pathname, page_referrer: "" });
      ${GA4_MEASUREMENT_ID ? `gtag('config', '${GA4_MEASUREMENT_ID}', { send_page_view: false, page_location: location.origin + location.pathname, page_referrer: "" });` : ""}
      })();
    ` }} />
    <Script id="smn-meta-pixel" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: `
      (function(){
      if (${privateInitGuard} || ${consentInitGuard}) return;
      !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
      n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
      n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
      t.src=v;t.referrerPolicy='no-referrer';s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
      (window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
      fbq('init','${META_PIXEL_ID}');fbq('track','PageView');
      })();
    ` }} />
  </>;
}
