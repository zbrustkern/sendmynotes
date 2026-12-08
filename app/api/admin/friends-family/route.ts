import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedAdminActor } from "@/lib/admin-auth";
import { isSameOrigin } from "@/lib/upload/http";
import { readWeddingBody, WeddingError } from "@/lib/wedding/server";
import { FamilyError, familyState } from "@/lib/stats/family-decisions";
import { type FamilyParent, validFamilyParent } from "@/lib/stats/family-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  // getAuthenticatedAdminActor calls verifyAdminAuth and derives the actor from the signed session.
  const actor = getAuthenticatedAdminActor(req);
  if (!actor || !isSameOrigin(req) || req.headers.has("authorization")) {
    return reply({ error: "An administrator session is required." }, 403);
  }
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return reply({ error: "Expected JSON." }, 415);
  }
  try {
    const body = await readWeddingBody(req, 1024);
    const { kind, id, action, version } = body;
    if (!validFamilyParent(kind, id) || Object.keys(body).some(k => !["id", "kind", "action", "version"].includes(k))) {
      return reply({ error: "Invalid order or batch." }, 400);
    }
    const parent = { kind, id } as FamilyParent;
    if (action === "inspect") return reply(await familyState(parent));
    if ((action !== "mark" && action !== "undo") || typeof version !== "string") {
      return reply({ error: "Invalid classification request." }, 400);
    }
    return reply(await familyState(parent, { marked: action === "mark", version, actor }));
  } catch (error) {
    if (error instanceof FamilyError || error instanceof WeddingError) return reply({ error: error.message }, error.status);
    return reply({ error: "Classification is unavailable. Reload to check its current state." }, 503);
  }
}
