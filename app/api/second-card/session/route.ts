import { NextRequest, NextResponse } from "next/server";
import { attachSecondCardSession, issueSecondCardSession, readSecondCardSession } from "@/lib/second-card/session";
import type { SecondCardSession } from "@/lib/second-card/policy";
import { isSameOrigin } from "@/lib/upload/http";

export const dynamic = "force-dynamic";

function result(session: SecondCardSession | null, retryable?: boolean) {
  return NextResponse.json(session ? {
    eligible: true, mode: session.mode, expiresAt: session.expiresAt, sourceOrderId: session.sourceOrderId,
  } : { eligible: false, retryable }, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" } });
}
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req) || !req.headers.get("content-type")?.includes("application/json")) return result(null, false);
  try {
    const body = await req.json();
    const session = await issueSecondCardSession(req, body.orderId, body.viewToken);
    if (session === "settling") return result(null, true);
    const response = result(session, false);
    return session ? attachSecondCardSession(response, session) : response;
  } catch {
    console.warn("[Second card] Session issuance unavailable.");
    return result(null, false);
  }
}
export async function GET(req: NextRequest) {
  try { return result(await readSecondCardSession(req, true)); }
  catch { return result(null); }
}
