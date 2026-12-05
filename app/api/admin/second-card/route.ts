import { NextRequest, NextResponse } from "next/server";
import { verifyAdminAuth } from "@/lib/admin-auth";
import { configuredAdminEnvironment } from "@/lib/admin-environment";
import { readSecondCardDiscountEnabled, setSecondCardDiscountEnabled } from "@/lib/second-card/settings";
import { readPilotReport } from "@/lib/second-card/report-store";

export const dynamic = "force-dynamic";
const response = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(req: NextRequest) {
  if (!verifyAdminAuth(req)) return response({error:"Unauthorized"}, 401);
  try {
    const scope = configuredAdminEnvironment() === "staging" ? "staging_test" : "live";
    const [enabled, rows] = await Promise.all([readSecondCardDiscountEnabled(), readPilotReport(scope)]);
    return response({enabled, scope, rows, asOf: Date.now()});
  } catch {
    return response({error:"Second-card measurements are unavailable."}, 503);
  }
}
export async function POST(req: NextRequest) {
  if (!verifyAdminAuth(req)) return response({error:"Unauthorized"}, 401);
  if (req.headers.get("sec-fetch-site") === "cross-site" || req.headers.get("x-smn-admin-action") !== "second-card-mode") return response({error:"Invalid origin"}, 403);
  const body = await req.json().catch(() => null);
  if (typeof body?.enabled !== "boolean") return response({error:"Choose a mode."}, 400);
  try {
    await setSecondCardDiscountEnabled(body.enabled);
    return response({enabled:body.enabled});
  } catch {
    return response({error:"The mode could not be saved."}, 503);
  }
}
