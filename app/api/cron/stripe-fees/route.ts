import { NextResponse } from "next/server";
import { weddingSchedulerAuthorized } from "@/lib/wedding/scheduler-auth";
import { drainCaptureFees, repairRecentFees } from "@/lib/stripe-capture-fee";
import { resolvePaymentMode } from "@/lib/payment-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const audience = process.env.FEE_SCHEDULER_AUDIENCE;
  if (!audience || !audience.endsWith("/api/cron/stripe-fees") ||
      !await weddingSchedulerAuthorized(request, {...process.env, WEDDING_SCHEDULER_AUDIENCE: audience})) {
    return NextResponse.json({error:"unauthorized"},{status:401,headers});
  }
  try {
    const mode = resolvePaymentMode();
    if (mode === "local_mock" || (mode === "stripe_test") !== (process.env.STAGING_REVIEW_ONLY === "true")) {
      throw Error("Invalid deployment mode");
    }
    const live = mode === "live";
    const repair = await repairRecentFees(live).catch(() => {
      console.warn("Fee repair scan unavailable");
      return null;
    });
    const result = await drainCaptureFees(live);
    console.info("Fee reconciliation", {repair, ...result});
    return NextResponse.json({repair, ...result},{headers});
  } catch {
    return NextResponse.json({error:"fee_reconciliation_unavailable"},{status:503,headers});
  }
}
