import { NextRequest, NextResponse } from "next/server";
import { attachSecondCardSession, issueSecondCardSession, readSecondCardSession } from "@/lib/second-card/session";
import type { SecondCardSession } from "@/lib/second-card/policy";
import { isSameOrigin } from "@/lib/upload/http";

export const dynamic = "force-dynamic";

function result(session: SecondCardSession | null) {
  return NextResponse.json(session ? {
    eligible: true, mode: session.mode, expiresAt: session.expiresAt, sourceOrderId: session.sourceOrderId,
  } : { eligible: false }, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req) || !req.headers.get("content-type")?.includes("application/json")) return result(null);
  try {
    const body = await req.json();
    const session = await issueSecondCardSession(req, body.orderId, body.viewToken);
    const response = result(session);
    return session ? attachSecondCardSession(response, session) : response;
  } catch {
    console.warn("[Second card] Session issuance unavailable.");
    return result(null);
  }
}
export async function GET(req: NextRequest) {
  try { return result(await readSecondCardSession(req, true)); }
  catch { return result(null); }
}
