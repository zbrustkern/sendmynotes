import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { logIncident } from "../incident-logger";
import { browserFamily, studioIssues, type StudioObservation } from "./diagnostic";
import { studioProfileId } from "./profiles";
import { isWeddingFounderCohortRequest, isWeddingStagingRuntime, requestStudio } from "./server";

export function observationsEnabled(req: Request) {
  if (process.env.STUDIO_DIAGNOSTICS_DISABLED === "true" || req.headers.get("sec-gpc") === "1") return false;
  return isWeddingStagingRuntime() || !(isWeddingFounderCohortRequest(req) ||
    req.headers.get("cookie")?.split(";").some(part => part.trim() === "smn_founder_device=1"));
}

export function restricted(source: Record<string, unknown>) {
  const attribution = source.attribution as Record<string,unknown> | undefined;
  return !!(attribution?.optOut || attribution?.gpc ||
    (attribution?.attributionV2 as {consentState?:string})?.consentState === "denied" ||
    (source.socialAttribution as {restricted?:boolean})?.restricted);
}

function context(req: Request, occasion: unknown) {
  const profile = studioProfileId(requestStudio(req));
  const studio = profile === "corporate" ? (occasion === "christmas-thank-you" ? "Christmas thank-yous" : "Group")
    : profile === "kids" ? "Kids’ birthday" : "Wedding";
  const family = browserFamily(req.headers.get("user-agent") || "");
  const hint = req.headers.get("x-smn-browser");
  const browser = family === "Unknown" && (hint === "Instagram" || hint === "Facebook" || hint === "Safari")
    ? hint : family;
  const build = process.env.K_REVISION?.match(/-(build-\d{4}-\d{2}-\d{2}-\d+)$/)?.[1] ?? "unknown";
  const environment = isWeddingStagingRuntime() ? "staging" : "production";
  return {studio, browser, build, environment};
}

export function observationFailed() {
  console.warn(JSON.stringify({event:"studio_diagnostic_failed"}));
}

export async function recordObservation(details: ReturnType<typeof context>, event: StudioObservation) {
  try {
    const {studio, browser, build, environment} = details;
    const {issue, operationId} = event;
    if (event.outcome === "recovered") {
      console.info(JSON.stringify({event:"studio_recovered", ...details, issue, operationId}));
      return;
    }
    const [title, action] = studioIssues[issue];
    await logIncident({
      type:"SYSTEM", severity:"warning", summary:studio + " · " + title,
      metadata:{...details, action, issue, operationId,
        groupingKey:["studio-v1",environment,build,studio,issue,browser].join("/")},
    });
  } catch { observationFailed(); }
}

// The diagnostic route runs on a separate request. A create failure has no
// session yet, so schedule its write after the original response has finished.
export function reportCreationFailure(req:Request, body:Record<string,unknown>) {
  try {
    if (body.sample === true || restricted(body) || !observationsEnabled(req)) return;
    const details = context(req, body.occasion);
    after(() => recordObservation(details,{issue:"create",operationId:randomUUID(),outcome:"blocked"}));
  } catch { observationFailed(); }
}

export function reportBrowserObservation(req:Request, occasion:unknown, event:StudioObservation) {
  return recordObservation(context(req, occasion),event);
}
