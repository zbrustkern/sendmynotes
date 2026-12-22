import { CHRISTMAS_PATH, STUDIO_PROFILES, type StudioProfileId } from "./profiles";

export type MeasuredStudio = StudioProfileId | "unknown";

export const STUDIO_MEASUREMENT_VERSION = "studio-v1";
export const STUDIO_ORIGIN = "https://sendmynotes.com";
export const STUDIO_RECEIPT_PATH = "/thank-you/batch-receipt";

export function measuredStudio(value: unknown): MeasuredStudio {
  return value === "wedding" || value === "corporate" || value === "kids" ? value : "unknown";
}

export function measuredStudioFromPath(path: string): MeasuredStudio {
  if (path === CHRISTMAS_PATH) return "corporate";
  for (const studio of ["wedding", "corporate", "kids"] as const) {
    if (path === STUDIO_PROFILES[studio].path) return studio;
  }
  return "unknown";
}

export function resolveWeddingBatchStudio(
  batch: { studioProfile?: unknown },
  project?: { profile?: unknown } | null,
): MeasuredStudio {
  if (batch.studioProfile != null) return measuredStudio(batch.studioProfile);
  if (!project) return "unknown";
  // Wedding projects created before studio profiles existed have no profile field.
  return project.profile == null ? "wedding" : measuredStudio(project.profile);
}

export function isAsterBlancheReferral(attribution?: Record<string, unknown> | null): boolean {
  return attribution?.utmSource === "asterandblanche" &&
    attribution.utmMedium === "referral" &&
    attribution.utmCampaign === "card_back";
}

export function isStudioFunnelEvent(name: string): boolean {
  return /^wedding_(landing_viewed|project_started|sample_started|cover_saved|list_imported|recipient_saved|note_approved|checkout_started|purchase_completed|payment_confirmed)$/.test(name);
}

export function isPrivateStudioEntry(
  path: string,
  query: Pick<URLSearchParams, "get" | "has">,
  fragment = "",
): boolean {
  if (path === STUDIO_RECEIPT_PATH) return true;
  // Recipient pages stay private after the one-time fragment is stripped.
  if (path.endsWith("/address") && measuredStudioFromPath(path.slice(0, -"/address".length)) !== "unknown") return true;
  return measuredStudioFromPath(path) !== "unknown" &&
    (query.get("return") === "payment" || query.has("payment_intent_client_secret") ||
      new URLSearchParams(fragment.replace(/^#/, "")).has("wedding"));
}
