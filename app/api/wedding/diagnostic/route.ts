import { parseObservation } from "@/lib/wedding/diagnostic";
import { observationFailed, observationsEnabled, reportBrowserObservation, restricted } from "@/lib/wedding/diagnostic-server";
import { enforceWeddingNetworkRateLimit } from "@/lib/wedding/rate-limit";
import { studioProfileId } from "@/lib/wedding/profiles";
import { assertWeddingOrigin, readWeddingBody, requestStudio, requireWeddingActor, weddingProjectRef,
  isWeddingStagingRuntime, WeddingError, WEDDING_PRIVATE_HEADERS } from "@/lib/wedding/server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const empty = (status = 204) => new Response(null, {status, headers:WEDDING_PRIVATE_HEADERS});
  try {
    assertWeddingOrigin(req);
    if (!observationsEnabled(req)) return empty();
    if (!req.headers.get("x-smn-project") || req.headers.get("content-type")?.split(";")[0] !== "application/json")
      return empty(400);
    const event = parseObservation(await readWeddingBody(req,1024));
    if (!event) return empty(400);
    const pay = ["checkout_open","checkout_resume","payment_confirm"].includes(event.issue);
    const actor = await requireWeddingActor(req,pay ? "pay" : "edit");
    const project = (await weddingProjectRef(actor.projectId).get()).data();
    if (!project || project.deletedAt || project.expiresAt <= Date.now() ||
        studioProfileId(project.profile) !== requestStudio(req)) return empty(403);
    if (pay && (project.checkoutRevocationRequestedFor === actor.actorId ||
        (project.checkoutActorId && project.checkoutActorId !== actor.actorId))) return empty(403);
    if (project.sampleProject || restricted(project) ||
        (!isWeddingStagingRuntime() && (project.founderTest || actor.pilot || actor.founderCohort))) return empty();
    await enforceWeddingNetworkRateLimit(req,"diagnostic");
    await reportBrowserObservation(req,project.occasion,event);
    return empty();
  } catch (error) {
    if (error instanceof WeddingError && error.status < 500) return empty(error.status);
    observationFailed();
    return empty();
  }
}
