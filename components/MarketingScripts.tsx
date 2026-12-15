"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { marketingConsentAllowed, marketingPageContext, marketingUrlIsPrivate, observeMarketingEntry } from "@/lib/marketing-policy";
export { marketingUrlIsPrivate } from "@/lib/marketing-policy";
import { usePathname, useSearchParams } from "next/navigation";
import { GOOGLE_TAG_ID, GOOGLE_ADS_ID, GA4_MEASUREMENT_ID } from "@/lib/google-ads";
import { META_PIXEL_ID } from "@/lib/meta-ads";
/** Marketing tags are omitted on private capability URLs containing bearer credentials. */
export function MarketingScripts() {
  observeMarketingEntry();
  if (typeof window !== "undefined") window.__smnMarketingContext = marketingPageContext;
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [safeHref, setSafeHref] = useState<string | null>(null);
  useEffect(() => {
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (timer) clearTimeout(timer);
      const url = new URL(window.location.href);
      const allowed = Boolean(marketingPageContext());
      setSafeHref(allowed ? url.href : null);
      // Native replaceState after Stripe authentication may not update the router's
      // search snapshot. Recheck the actual address bar for a bounded 31 seconds.
      if (marketingConsentAllowed() && process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY !== "true" && url.searchParams.get("return") === "payment" && ++attempts < 125) {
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
      !marketingPageContext() ||
      process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY === "true") return null;
  return <>
    <Script async referrerPolicy="no-referrer" src={`https://www.googletagmanager.com/gtag/js?id=${GOOGLE_TAG_ID || GOOGLE_ADS_ID}`} strategy="afterInteractive" />
    <Script id="smn-google-tag-init" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: `
      (function(){
      var context = window.__smnMarketingContext && window.__smnMarketingContext();
      if (!context) return;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function(){window.dataLayer.push(arguments);};
      gtag('js', new Date());
      ${GOOGLE_TAG_ID ? `gtag('config', '${GOOGLE_TAG_ID}', { send_page_view: false, page_location: context.page_location, page_referrer: context.page_referrer });` : ""}
      gtag('config', '${GOOGLE_ADS_ID}', { send_page_view: false, page_location: context.page_location, page_referrer: context.page_referrer });
      ${GA4_MEASUREMENT_ID ? `gtag('config', '${GA4_MEASUREMENT_ID}', { send_page_view: false, page_location: context.page_location, page_referrer: context.page_referrer });` : ""}
      })();
    ` }} />
    <Script id="smn-meta-pixel" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: `
      (function(){
      var context = window.__smnMarketingContext && window.__smnMarketingContext();
      if (!context) return;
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
