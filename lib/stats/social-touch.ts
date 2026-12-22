// This contract is independent of the 90-day ads attribution cache.
export const SOCIAL_WINDOW_MS = 30 * 86_400_000;

// Keep only the inputs needed to reclassify a later external entry. Never store
// click IDs, arbitrary labels or paid campaign/content strings in this snapshot.
const sources = ["google","googleads","google_ads","facebook","fb","meta","instagram","email","newsletter","mail","bing","yahoo","duckduckgo","baidu","yandex"] as const;
const mediums = ["cpc","ppc","paid_social","paidsocial","paid_search","paidsearch","paid","display","banner","cpv","cpm","email","e-mail","newsletter","organic","seo","social","social_media","social-media","social-network"] as const;
const clicks = ["none","google","meta","email","conflict"] as const;
interface ExternalEntry {
  source: typeof sources[number] | "other";
  medium: typeof mediums[number] | "other";
  click: typeof clicks[number];
}

function label<T extends string>(allowed: readonly T[], value: unknown): T | "other" {
  const input = typeof value === "string" ? value.trim().toLowerCase() : "";
  return allowed.find(v => v === input) ?? "other";
}

function cleanExternal(raw: unknown): ExternalEntry {
  const value = raw as Partial<ExternalEntry> | null;
  return {
    source: label(sources, value?.source),
    medium: label(mediums, value?.medium),
    click: clicks.find(c => c === value?.click) ?? "conflict",
  };
}

const googleKeys = ["gclid","gbraid","wbraid"];
const emailKeys = ["email_click_id","emailClickId"];
const entryKeys = ["utm_source","utm_medium","utm_campaign","utm_content","utm_term","fbclid",...googleKeys,...emailKeys];

function externalEntry(query: URLSearchParams): ExternalEntry {
  const google = googleKeys.some(k => /^[a-zA-Z0-9._~-]{1,255}$/.test(query.get(k)?.trim() ?? ""));
  const meta = Boolean(query.get("fbclid")?.trim());
  const email = emailKeys.some(k => query.get(k)?.trim());
  const conflict = entryKeys.some(k => query.getAll(k).length > 1) || [google,meta,email].filter(Boolean).length > 1;
  return cleanExternal({
    source: query.get("utm_source"), medium: query.get("utm_medium"),
    click: conflict ? "conflict" : google ? "google" : meta ? "meta" : email ? "email" : "none",
  });
}

export interface SocialTouch {
  external?: ExternalEntry;
  utmSource: "instagram" | "facebook" | "other";
  utmMedium: "organic_social" | "other";
  utmCampaign: string;
  utmContent: string;
  landingPath: string;
  observedAt: number;
}

export interface SocialAttribution {
  restricted?: boolean;
  state: "tagged" | "no_utm" | "unknown" | "other";
  first?: SocialTouch;
  last?: SocialTouch;
  landingPath?: string | null;
}

const publicPaths = new Set([
  "/", "/new", "/send", "/thank-you", "/thank-you/wedding", "/thank-you/kids-birthday", "/send/group", "/send/group/christmas-thank-you",
  "/send/thank-you", "/send/sympathy", "/send/congratulations", "/send/birthday",
  "/send/anniversary", "/send/get-well", "/send/thinking-of-you",
]);

export function safeSocialPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.split(/[?#]/, 1)[0];
  return publicPaths.has(path) ? path : null;
}

// Only impersonal publishing codes belong in UTM labels. Never reflect rejected strings.
export function safeSocialSlug(raw: unknown): string {
  return typeof raw === "string" && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(raw)
    && !/\d(?:[_-]*\d){6}|^(?:https?|www)[_-]|^(?:pi|ch|wb|sess|ord|order|cs|re|cus|evt|tok)_|[a-f0-9]{24}/.test(raw)
    ? raw : "other";
}

function cleanTouch(raw: unknown, now: number): SocialTouch | undefined {
  if (!raw || typeof raw !== "object") return;
  const { utmSource, utmMedium, utmCampaign, utmContent, landingPath, observedAt } = raw as Record<string, unknown>;
  const path = safeSocialPath(landingPath);
  if (!path || typeof observedAt !== "number" || !Number.isSafeInteger(observedAt)
    || observedAt > now + 300_000 || observedAt <= now - SOCIAL_WINDOW_MS) return;
  if (utmSource === "other" && utmMedium === "other") return otherTouch(path, observedAt, (raw as Record<string, unknown>).external);
  if ((utmSource !== "instagram" && utmSource !== "facebook") || utmMedium !== "organic_social") return;
  return {
    utmSource, utmMedium, utmCampaign: safeSocialSlug(utmCampaign), utmContent: safeSocialSlug(utmContent),
    landingPath: path, observedAt,
  };
}

function otherTouch(landingPath: string, observedAt: number, external?: unknown): SocialTouch {
  return { ...(external === undefined ? {} : {external: cleanExternal(external)}), utmSource: "other", utmMedium: "other", utmCampaign: "other", utmContent: "other", landingPath, observedAt };
}

export function sanitizeSocialAttribution(raw: unknown, now = Date.now()): SocialAttribution {
  if (!raw || typeof raw !== "object" || !Number.isFinite(now)) return { state: "unknown" };
  const candidate = raw as Record<string, unknown>;
  if (candidate.state === "no_utm" && !candidate.first && !candidate.last) {
    return { state: "no_utm", landingPath: safeSocialPath(candidate.landingPath) };
  }
  const last = cleanTouch(candidate.last, now);
  if (!last || candidate.state !== (last.utmSource === "other" ? "other" : "tagged")) return { state: "unknown" };
  const first = cleanTouch(candidate.first, now);
  return {
    state: last.utmSource === "other" ? "other" : "tagged", first: first && first.observedAt <= last.observedAt ? first : last,
    last, landingPath: last.landingPath,
  };
}

export function socialEntry(
  url: URL, prior: SocialAttribution, now: number,
): { snapshot: SocialAttribution; landing?: SocialTouch } | null {
  const landingPath = safeSocialPath(url.pathname);
  const query = url.searchParams;
  if (!landingPath || query.getAll("return").includes("payment") ||
    ["redirect_status", "payment_intent", "payment_intent_client_secret", "token", "viewToken", "followupRef",
      "transfer", "transferToken", "secret", "code", "discount", "promo"].some(key => query.has(key)) ||
    new URLSearchParams(url.hash.slice(1)).has("wedding")) return null;

  const valid = sanitizeSocialAttribution(prior, now);
  const one = (key: string) => query.getAll(key).length === 1 ? query.get(key) : null;
  const utmSource = one("utm_source");
  let last: SocialTouch;
  const organic = (utmSource === "instagram" || utmSource === "facebook") && one("utm_medium") === "organic_social";
  if (organic && ![...googleKeys,...emailKeys].some(key => query.get(key)?.trim())) {
    last = {
      utmSource, utmMedium: "organic_social", utmCampaign: safeSocialSlug(one("utm_campaign")),
      utmContent: safeSocialSlug(one("utm_content")), landingPath, observedAt: now,
    };
  } else if (entryKeys.some(key => query.has(key))) {
    // Preserve the role and age of a superseding campaign without copying unrelated fields.
    last = otherTouch(landingPath, now, organic ? null : externalEntry(query));
  } else {
    return { snapshot: valid.last ? valid : { state: "no_utm", landingPath } };
  }
  const tagged = last.utmSource !== "other";
  return {
    snapshot: { state: tagged ? "tagged" : "other", first: valid.first ?? last, last, landingPath },
    ...(tagged ? { landing: last } : {}),
  };
}
