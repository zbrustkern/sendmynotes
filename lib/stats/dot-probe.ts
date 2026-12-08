import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";

export const DOT_PROBE_PROJECT = "sendmynotes-staging";
export const DOT_PROBE_DOCUMENT = "system_config/dot_probe";
type Env = Record<string, string | undefined>;
export type ProbeStore = { db: Firestore; projectId?: string; isMock: boolean };
// The installed SDK exposes this getter at runtime but omits it from its public
// declaration. Missing/unresolved identity must fail closed, never trigger ADC discovery.
export function probeStoreProject(db: Firestore): string | undefined {
  return (db as Firestore & { readonly projectId?: string }).projectId;
}
const HEX = /^[a-f0-9]{64}$/;
const DAY = 86_400_000;
const chicago = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
});

export function stagingRuntime(env: Env): boolean {
  if (env.NODE_ENV !== "production" || env.FIREBASE_PROJECT_ID !== DOT_PROBE_PROJECT ||
      !/^sendmynotes-staging(?:-[a-z0-9-]+)?$/.test(env.K_SERVICE || "") ||
      env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST) return false;
  for (const name of ["GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "NEXT_PUBLIC_FIREBASE_PROJECT_ID"]) {
    if (env[name] !== undefined && env[name] !== DOT_PROBE_PROJECT) return false;
  }
  if (env.FIREBASE_CONFIG !== undefined) {
    try {
      if (JSON.parse(env.FIREBASE_CONFIG).projectId !== DOT_PROBE_PROJECT) return false;
    } catch { return false; }
  }
  return true;
}

function equalDigest(a: string, b: string) {
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export function probeRange(params: URLSearchParams, now: number) {
  if ([...params].length !== 2 || params.getAll("since").length !== 1 ||
      params.getAll("until").length !== 1) return null;
  const since = params.get("since")!;
  const until = params.get("until")!;
  for (const date of [since, until]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date) return null;
  }
  const parts = chicago.formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const days = (Date.parse(until) - Date.parse(since)) / DAY + 1;
  return days >= 1 && days <= 31 && until <= today ? { since, until } : null;
}

function reply(status: number, data: unknown) {
  return Response.json(data, { status, headers: {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    ...(status === 405 ? { Allow: "GET" } : {}),
    ...(status === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
    ...(status === 429 ? { "Retry-After": "60" } : {}),
  } });
}
export function rejectProbeMethod() {
  return reply(405, { error: "method_not_allowed" });
}

/** Disposable Phase 0 transport proof only. Never reads business collections. */
export function dotProbeHandler(
  loadStore: () => Promise<ProbeStore>,
  env: Env = process.env,
  clock: () => number = Date.now,
) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "GET") return rejectProbeMethod();
    const unavailable = () => reply(503, { error: "probe_unavailable" });
    const pepper = env.DOT_PROBE_KEY_SHA256 || "";
    if (env.DOT_PROBE_ENABLED !== "true" || !HEX.test(pepper) || !stagingRuntime(env)) return unavailable();
    const bearer = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(req.headers.get("authorization") || "")?.[1];
    if (!bearer) return reply(401, { error: "unauthorized" });
    try {
      const url = new URL(req.url);
      // No redirects, credential-bearing URLs, arbitrary paths or plaintext transport.
      if (url.protocol !== "https:" || url.username || url.password || url.hash ||
          url.pathname !== "/api/stats/business-health") return reply(400, { error: "invalid_request" });
      const store = await loadStore();
      if (store.isMock || store.projectId !== DOT_PROBE_PROJECT ||
          probeStoreProject(store.db) !== DOT_PROBE_PROJECT) return unavailable();
      const bootstrap = createHash("sha256").update(bearer).digest("hex");
      // The literal 64-character env value is the HMAC key, NOT hex-decoded bytes.
      const rotated = createHmac("sha256", pepper).update(bearer).digest("hex");
      const ref = store.db.doc(DOT_PROBE_DOCUMENT);
      const result = await store.db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.data();
        const now = clock(); // Re-evaluate expiry and the window on transaction retries.
        if (!Number.isSafeInteger(now) || now < 0 || !snap.exists || !data ||
            data.disabled !== false || !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= now ||
            typeof data.activeDigest !== "string" || !HEX.test(data.activeDigest)) return { status: 503 };
        // Bootstrap requires knowledge of the original bearer. Config-only replacement
        // uses the pinned server pepper and never accepts a caller-chosen plain hash.
        const candidate = equalDigest(data.activeDigest, pepper) ? bootstrap : rotated;
        if (!equalDigest(data.activeDigest, candidate)) return { status: 401 };
        const range = probeRange(url.searchParams, now);
        if (!range) return { status: 400 };
        if (!Number.isSafeInteger(data.nonce) || data.nonce < 0 || data.nonce >= Number.MAX_SAFE_INTEGER ||
            !Array.isArray(data.acceptedAt) || data.acceptedAt.length > 20 ||
            data.acceptedAt.some((t: unknown) => typeof t !== "number" || !Number.isSafeInteger(t) || t < 0 || t > now)) {
          return { status: 503 };
        }
        const acceptedAt = (data.acceptedAt as number[]).filter((t) => t > now - 60_000);
        if (acceptedAt.length >= 20) return { status: 429 };
        const nonce = data.nonce + 1;
        tx.update(ref, { nonce, acceptedAt: [...acceptedAt, now] });
        return { status: 200, nonce, range };
      }, { maxAttempts: 5 });
      switch (result.status) {
        case 200: return reply(200, {
          schema_version: 0, environment: "staging", synthetic: true,
          timezone: "America/Chicago", since: result.range!.since, until: result.range!.until,
          nonce: result.nonce, paid_orders: 2, cards_purchased: 4, gross_cents: 3600,
        });
        case 401: return reply(401, { error: "unauthorized" });
        case 400: return reply(400, { error: "invalid_date_range" });
        case 429: return reply(429, { error: "rate_limited" });
        default: return unavailable();
      }
    } catch { return unavailable(); }
  };
}
