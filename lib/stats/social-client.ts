"use client";

import { classifyTrafficProvenance, getOrCreateJourneyIdentity, resolveConsentState } from "../journey-identity";
import { sanitizeSocialAttribution, socialEntry, type SocialAttribution } from "./social-touch";

const KEY = "smn_social_attribution_v1";
let memory: SocialAttribution | undefined;
let purgePending = false;
let blocked = false;
let denialObserved = false;

export function clearSocialAttribution(denied: boolean) {
  denialObserved ||= denied;
  memory = undefined;
  try {
    window.localStorage.removeItem(KEY);
    purgePending = false;
    blocked = false;
  } catch { purgePending = true; }
}

function mayRead(consent: ReturnType<typeof resolveConsentState>): boolean {
  if (consent === "granted") denialObserved = false;
  if (denialObserved || consent === "denied" || consent === "gpc_restricted") {
    clearSocialAttribution(consent === "denied");
    return false;
  }
  if (purgePending) clearSocialAttribution(false);
  return !purgePending;
}

function current(): SocialAttribution {
  try {
    // When writes are blocked a stale persistent value must not beat a new memory-only arrival.
    if (!blocked) {
      const raw = window.localStorage.getItem(KEY);
      memory = raw ? sanitizeSocialAttribution(JSON.parse(raw)) : undefined;
    }
  } catch { /* Restricted browsers use the page-local fallback. */ }
  return sanitizeSocialAttribution(memory);
}

export function readSocialAttribution(): SocialAttribution | undefined {
  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_SOCIAL_CAPTURE_ENABLED !== "true") return;
  return mayRead(resolveConsentState()) ? current() : { state: "unknown" };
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
      blocked = false;
    } catch { blocked = true; }
    if (!entry.landing) return;
    const { sessionId } = getOrCreateJourneyIdentity();
    void fetch("/api/telemetry/social", {
      method: "POST", keepalive: true, credentials: "same-origin", referrerPolicy: "origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...entry.landing, sessionId, consent }),
    }).catch(() => { /* Landing reports never block checkout. */ });
  } catch { /* Browser privacy restrictions must not interfere with checkout. */ }
}
