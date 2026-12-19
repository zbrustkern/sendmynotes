"use client";

import { classifyTrafficProvenance, getOrCreateJourneyIdentity, resolveConsentState } from "../journey-identity";
import { sanitizeSocialAttribution, socialEntry, type SocialAttribution } from "./social-touch";

const KEY = "smn_social_attribution_v1";
let memory: SocialAttribution | undefined;
const pendingPurge = new Set<"localStorage" | "sessionStorage">();
const tiers = ["localStorage", "sessionStorage"] as const;
let blocked = false;
let denialObserved = false;

export function clearSocialAttribution(denied: boolean) {
  denialObserved ||= denied;
  memory = undefined;
  blocked = false;
  for (const tier of tiers) {
    try {
      window[tier]?.removeItem(KEY);
      pendingPurge.delete(tier);
    } catch { pendingPurge.add(tier); }
  }
}

function mayRead(consent: ReturnType<typeof resolveConsentState>): boolean {
  if (consent === "granted") denialObserved = false;
  if (denialObserved || consent === "denied" || consent === "gpc_restricted") {
    clearSocialAttribution(consent === "denied");
    return false;
  }
  for (const tier of pendingPurge) {
    try {
      window[tier].removeItem(KEY);
      pendingPurge.delete(tier);
    } catch { /* Never read stale data while purge is pending. */ }
  }
  return true;
}

function current(): SocialAttribution {
  // A blocked persistent write may leave an older value behind.
  const choices: SocialAttribution[] = [];
  for (const tier of tiers) {
    if (pendingPurge.has(tier) || (tier === "localStorage" && blocked)) continue;
    try {
      const raw = window[tier]?.getItem(KEY);
      if (raw) choices.push(sanitizeSocialAttribution(JSON.parse(raw)));
    } catch { /* Try the next permitted tier. */ }
  }
  if (blocked || !choices.length) choices.push(sanitizeSocialAttribution(memory));
  return choices.sort((a,b) => (b.last?.observedAt ?? 0) - (a.last?.observedAt ?? 0))[0];
}

export function readSocialAttribution(): SocialAttribution | undefined {
  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_SOCIAL_CAPTURE_ENABLED !== "true") return;
  return mayRead(resolveConsentState()) ? current() : { state: "unknown", restricted: true };
}

export function observeSocialEntry(
  documentEntry: boolean, privateEntry: boolean, consent: ReturnType<typeof resolveConsentState>, founder: boolean,
) {
  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_SOCIAL_CAPTURE_ENABLED !== "true") return;
  try {
    if (!mayRead(consent) || !documentEntry || privateEntry) return;
    const nav = window.performance?.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (nav && nav.type !== "navigate") return;
    if (document.referrer && new URL(document.referrer).origin === window.location.origin) return;
    if (classifyTrafficProvenance({ isFounderFlag: founder, userAgent: navigator.userAgent }).role !== "customer") return;

    const entry = socialEntry(new URL(window.location.href), current(), Date.now());
    if (!entry) return;
    memory = entry.snapshot;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(memory));
      pendingPurge.delete("localStorage");
      blocked = false;
    } catch { blocked = true; }
    try {
      if (blocked) window.sessionStorage.setItem(KEY, JSON.stringify(memory));
      else window.sessionStorage?.removeItem(KEY);
      pendingPurge.delete("sessionStorage");
    } catch { /* Page memory is the final fallback. */ }
    if (!entry.landing) return;
    const { sessionId } = getOrCreateJourneyIdentity();
    void fetch("/api/telemetry/social", {
      method: "POST", keepalive: true, credentials: "same-origin", referrerPolicy: "origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...entry.landing, sessionId, consent }),
    }).catch(() => { /* Landing reports never block checkout. */ });
  } catch { /* Browser privacy restrictions must not interfere with checkout. */ }
}
