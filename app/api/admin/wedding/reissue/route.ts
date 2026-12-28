import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedAdminActor } from "@/lib/admin-auth";
import { isSameOrigin } from "@/lib/upload/http";
import { readWeddingBody, WEDDING_PRIVATE_HEADERS as headers } from "@/lib/wedding/server";
import { reissueAction, reissueRuntime, ReissueConflict } from "@/lib/wedding/reconciliation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const actor = getAuthenticatedAdminActor(req);
  if (!actor || !isSameOrigin(req)) return NextResponse.json({error:"Admin access required."},{status:403,headers});
  if (!reissueRuntime()) return NextResponse.json({error:"Reissue is disabled."},{status:423,headers});
  try {
    const result = await reissueAction(await readWeddingBody(req,4096),actor);
    return NextResponse.json(result,{headers});
  } catch (error) {
    if (error instanceof ReissueConflict) return NextResponse.json({error:error.message},{status:409,headers});
    return NextResponse.json({error:"Unable to verify the action. Refresh this case before continuing."},{status:503,headers});
  }
}
