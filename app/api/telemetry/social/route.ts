import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { firestoreDb, getSystemConfig } from "@/lib/firebase-admin";
import { classifyTrafficProvenance } from "@/lib/journey-identity";
import { sanitizeSocialAttribution } from "@/lib/stats/social-touch";
import { isSameOrigin } from "@/lib/upload/http";

const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "private, no-store" } });
const recent = new Map<string, number[]>();

// Per-process protection only. Discard stale keys, and bound even adversarial key churn.
function accept(req: NextRequest, now: number) {
  const ip = (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "unknown").split(",")[0].trim();
  const key = createHash("sha256").update(ip).digest("hex");
  if (recent.size >= 2000 && !recent.has(key)) {
    for (const [id, times] of recent) if (times[times.length - 1] <= now - 60_000) recent.delete(id);
    if (recent.size >= 2000) return false;
  }
  const times = (recent.get(key) || []).filter(time => time > now - 60_000);
  if (times.length >= 60) return false;
  recent.set(key, [...times, now]);
  return true;
}

async function readBody(req: NextRequest) {
  if (!req.body || Number(req.headers.get("content-length")) > 2048 ||
      req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return null;
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let raw = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2048) { await reader.cancel(); return null; }
    raw += decoder.decode(value, { stream: true });
  }
  return JSON.parse(raw + decoder.decode());
}

export async function POST(req: NextRequest) {
  if (process.env.SOCIAL_CAPTURE_ENABLED !== "true") return empty(204);
  if (!isSameOrigin(req) || req.headers.get("sec-fetch-site") === "cross-site") return empty(403);
  if (req.headers.get("sec-gpc") === "1" || req.headers.get("purpose") === "prefetch" ||
      req.headers.get("sec-purpose")?.includes("prefetch")) return empty(204);
  const userAgent = req.headers.get("user-agent") || "";
  if (!userAgent || classifyTrafficProvenance({
    userAgent, isFounderFlag: req.cookies.get("smn_founder_device")?.value === "1",
    isBot: /meta-external|facebookcatalog|facebot|linkpreview|previewbot/i.test(userAgent),
  }).role !== "customer") return empty(204);
  const receivedAt = Date.now();
  if (!accept(req, receivedAt)) return empty(429);
  const body = await readBody(req).catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return empty(400);
  if (!["granted", "not_required"].includes(body.consent) || body.optOut || body.gpc || body.isTest || body.isFounder) return empty(204);
  const { sessionId } = body;
  const { last } = sanitizeSocialAttribution({ state: "tagged", last: body }, receivedAt);
  if (!last || receivedAt - last.observedAt > 300_000 ||
      typeof sessionId !== "string" || !/^sess_[a-zA-Z0-9_-]{8,120}$/.test(sessionId)) return empty(400);
  const key = createHash("sha256").update(JSON.stringify([
    sessionId, last.utmSource, last.utmMedium, last.utmCampaign, last.utmContent, last.landingPath,
  ])).digest("hex");
  try {
    const registry = await getSystemConfig<{ sessionIds?: string[] }>("founder_device_registry");
    if (registry?.sessionIds?.includes(sessionId)) return empty(204);
    await firestoreDb.collection("social_landing_sessions").doc(key).create({ ...last, receivedAt });
  } catch (error) {
    // ALREADY_EXISTS means another tab or retry won. Preserve the original receipt day.
    if ((error as { code?: number })?.code !== 6) return empty(503);
  }
  return empty(204);
}
