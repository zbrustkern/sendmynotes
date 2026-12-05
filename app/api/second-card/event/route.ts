import { NextRequest, NextResponse } from "next/server";
import { firestoreDb } from "@/lib/firebase-admin";
import { readSecondCardSession } from "@/lib/second-card/session";

export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  const empty = (status: number) => new NextResponse(null,{ status, headers: {"Cache-Control":"private, no-store"} });
  if (req.headers.get("sec-fetch-site") === "cross-site") return empty(403);
  const body = await req.json().catch(() => null);
  if (body?.event !== "view" && body?.event !== "click") return empty(400);
  const session = await readSecondCardSession(req);
  if (!session) return empty(204);
  const now = Date.now();
  const ref = firestoreDb.collection("second_card_sessions").doc(session.sourceOrderId);
  await firestoreDb.runTransaction(async tx => {
    const row = (await tx.get(ref)).data();
    if (!row || row.expiresAt <= now) return;
    const patch: Record<string,number> = {};
    if (!row.viewedAt) patch.viewedAt = now;
    if (body.event === "click" && !row.clickedAt) patch.clickedAt = now;
    if (Object.keys(patch).length) tx.update(ref, patch);
  });
  return empty(204);
}
