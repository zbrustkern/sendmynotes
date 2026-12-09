import { createHash, timingSafeEqual } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { dotRuntime, matchesIssuer } from "./dot-runtime";
import { probeStoreProject } from "./dot-probe";
import { loadDotProbeStore } from "./dot-probe-store";
import { admitBusinessRead } from "./business-health-limiter";
import { parseBusinessRange } from "./business-health-range";

function reply(status: number, data: object) {
  return Response.json(data, { status, headers: {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    ...(status === 405 ? { Allow: "GET" } : {}),
    ...(status === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
    ...(status === 429 ? { "Retry-After": "60" } : {}),
  } });
}
export const rejectBusinessMethod = () => reply(405, { error: "method_not_allowed" });
const unavailable = () => reply(503, { error: "report_unavailable" });

type Dependencies = {
  loadStore?: typeof loadDotProbeStore;
  build?: (db: Firestore, since: string, until: string, asOf: Date, deadline: number) => Promise<object>;
  env?: Record<string, string | undefined>;
  clock?: () => number;
  timeoutMs?: number;
};

export function businessHealthHandler({
  loadStore = loadDotProbeStore, build, env = process.env, clock = Date.now, timeoutMs = 15_000,
}: Dependencies = {}) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "GET") return rejectBusinessMethod();
    const binding = dotRuntime(env);
    const expected = env.DOT_REPORT_KEY_SHA256 || "";
    if (env.DOT_REPORT_ENABLED !== "true" || !binding ||
        !/^[0-9a-f]{64}$/.test(expected) || expected === env.MUSE_SOCIAL_KEY_SHA256) return unavailable();
    const token = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(req.headers.get("authorization") || "")?.[1];
    if (!token || !timingSafeEqual(createHash("sha256").update(token).digest(), Buffer.from(expected, "hex"))) {
      return reply(401, { error: "unauthorized" });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const url = new URL(req.url);
      const start = clock();
      const deadline = start + timeoutMs;
      const asOf = new Date(start);
      const range = parseBusinessRange(url.searchParams, asOf);
      if (!matchesIssuer(req, binding.issuer) || url.pathname !== "/api/stats/business-health" || !range) {
        return reply(400, { error: "invalid_request" });
      }
      const read = async () => {
        const store = await loadStore();
        if (store.isMock || store.projectId !== binding.project ||
            probeStoreProject(store.db) !== binding.project || clock() >= deadline) return unavailable();
        if (!await admitBusinessRead(store.db, deadline, clock, binding.environment)) return reply(429, { error: "rate_limited" });
        const report = build ?? (await import("./business-health")).buildBusinessHealth;
        if (clock() >= deadline) return unavailable();
        // buildBusinessHealth validates the recursive schema before returning a fresh plain object.
        const result = await report(store.db, range.since, range.until, asOf, deadline);
        return clock() >= deadline ? unavailable() : reply(200, result);
      };
      return await Promise.race([
        read(),
        new Promise<Response>(resolve => { timer = setTimeout(() => resolve(unavailable()), timeoutMs); }),
      ]);
    } catch {
      return unavailable();
    } finally {
      clearTimeout(timer);
    }
  };
}

export const handleBusinessHealth = businessHealthHandler();
