import { firestoreDb } from "../firebase-admin";
import { socialCheckoutSnapshot } from "../stats/social-checkout";
import { WEDDING_DAY, type WeddingProject } from "./domain";
import { WeddingError } from "./server";
import { entryProfile } from "./profiles";

// Call after all reads, before any writes in the transaction saving real work.
// Only newly created drafts have a pending key. Never re-charge legacy projects.
export async function recordProjectStart(
  tx: FirebaseFirestore.Transaction,
  project: WeddingProject,
  input: Record<string, unknown>,
) {
  const key = project.pendingStartKey;
  if (!key) return {};
  const ref = firestoreDb.collection("weddingStartLimits").doc("active_" + key);
  const rate = (await tx.get(ref)).data();
  const now = Date.now();
  const fresh = !rate || rate.expiresAt <= now;
  const count = fresh ? 0 : rate.count;
  if (count >= 5) {
    throw new WeddingError("project_rate_limit",
      "You’ve started five projects in 24 hours. Resume a saved project or try again later.", 429);
  }
  tx.set(ref, { count: count + 1, expiresAt: fresh ? now + WEDDING_DAY : rate.expiresAt });
  const restricted = Boolean(project.attribution?.optOut || project.attribution?.gpc ||
    input.startRestricted || input.startTest || project.founderTest);
  const social = socialCheckoutSnapshot(
    input.socialAttribution === undefined ? project.socialAttribution : input.socialAttribution,
    restricted, now);
  if (process.env.SOCIAL_CAPTURE_ENABLED === "true" && social.state === "tagged" && social.last) {
    // Immutable, minimized receipt. One per project even after deletion or replay.
    tx.create(firestoreDb.collection("social_project_starts").doc(project.id), {
      startedAt: now, profile: project.profile ?? "wedding", occasion: project.occasion ?? null,
      socialAttribution: {state: "tagged", last: social.last},
    });
  }
  return { pendingStartKey: null };
}

export function hasPersonalNote(project: WeddingProject) {
  const studio = entryProfile(project.profile, project.occasion);
  const body = project.sharedBody.trim();
  return Boolean((body && body !== studio.defaultBody.trim() && body !== studio.sampleBody.trim()) ||
    project.templates.some(t => t.body.trim()));
}
