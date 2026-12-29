import { sweepPersonalClaims } from "@/lib/personal-dispatch";
import { hasQueuedReissues } from "@/lib/wedding/reconciliation";
import { serviceSupplierQueue } from "@/lib/handwrytten-wait";
import { sweepWeddingReviews } from "@/lib/wedding/review";
import { NextRequest, NextResponse } from "next/server";
import { weddingSchedulerAuthorized } from "@/lib/wedding/scheduler-auth";
import {
  resolveWeddingPaymentRuntime,
  runWeddingReconciliation,
} from "@/lib/wedding/checkout";
import { reconcilePendingWeddingRefunds } from "@/lib/wedding/refunds";
import {
  runWeddingDispatchPass,
  syncWeddingDeliveryStatuses,
} from "@/lib/wedding/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: NextRequest) {
  if (!(await weddingSchedulerAuthorized(req)))
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers },
    );
  const reviews = await sweepWeddingReviews().catch(() => null);
  if (req.nextUrl.searchParams.has("reviewOnly"))
    return NextResponse.json({ reviews }, { status: !reviews || reviews.failed ? 503 : 200, headers });
  // Personal sends share the scheduled wake-up only. A review-only sweep never sends.
  // Preserve ordinary queue order unless a time-limited reissue is waiting.
  const personalReviewFailed = await sweepPersonalClaims().then(() => false, () => true);
  const priority = await hasQueuedReissues().catch(() => false);
  const personal = () => serviceSupplierQueue().then(() => false, () => true);
  let queueFailed = !priority && await personal();
  if (!resolveWeddingPaymentRuntime())
    return NextResponse.json(
      { error: "Wedding payment runtime is unavailable." },
      { status: 503, headers },
    );
  try {
    const [batches, refunds] = await Promise.all([
      runWeddingReconciliation(),
      reconcilePendingWeddingRefunds(),
    ]);
    const dispatch = await runWeddingDispatchPass({ scheduledReissues: true });
    if (priority) queueFailed = await personal();
    const statusSync = await syncWeddingDeliveryStatuses();
    return NextResponse.json(
      { batches, refunds, dispatch, statusSync, reviews, queueFailed, personalReviewFailed },
      { status: queueFailed || personalReviewFailed ? 503 : 200, headers },
    );
  } catch {
    return NextResponse.json(
      { error: "Wedding reconciliation requires attention." },
      { status: 503, headers },
    );
  }
}
