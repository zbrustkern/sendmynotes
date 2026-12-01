import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedAdminActor } from "@/lib/admin-auth";
import { buildStudioMeasurementReport, studioReportRange } from "@/lib/wedding/measurement-report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(req: NextRequest) {
  if (!getAuthenticatedAdminActor(req)) {
    return NextResponse.json({ error: "Authorized admin session required." }, { status: 403, headers });
  }
  const range = studioReportRange(req.nextUrl.searchParams.get("from"), req.nextUrl.searchParams.get("through"));
  if (!range) {
    return NextResponse.json({ error: "Choose a date range of 1 to 93 days." }, { status: 400, headers });
  }
  try {
    return NextResponse.json(await buildStudioMeasurementReport(range), { headers });
  } catch (error) {
    const message = error instanceof Error && error.message.startsWith("This report exceeds")
      ? error.message
      : "The studio measurement report is temporarily unavailable.";
    return NextResponse.json({ error: message }, { status: 503, headers });
  }
}
