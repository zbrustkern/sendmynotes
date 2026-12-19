import { firestoreDb } from "../firebase-admin";
import { socialCheckoutSnapshot } from "../stats/social-checkout";
import { WEDDING_DAY, type WeddingActor, type WeddingProject } from "./domain";
import { assertWeddingActorInTransaction, WeddingError } from "./server";
import { entryProfile } from "./profiles";

type StartReceipt = { projectId: string; actor: WeddingActor; data: Record<string, unknown> };
const receipts = new WeakMap<FirebaseFirestore.Transaction, StartReceipt>();
// The receipt belongs to the winning attempt only. A post-commit crash can lose
// measurement, never the saved work. Log reason codes only, without identifiers.
export async function projectStartTransaction<T>(work: (tx: FirebaseFirestore.Transaction) => Promise<T>): Promise<T> {
  const committed = await firestoreDb.runTransaction(async tx => {
    receipts.delete(tx);
    const result = await work(tx);
    return { result, receipt: receipts.get(tx) };
  });
  if (committed.receipt) {
    const receipt = committed.receipt;
    let timer:ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([firestoreDb.runTransaction(async tx => {
        const {project} = await assertWeddingActorInTransaction(tx, receipt.actor);
        if (project.deletedAt || project.attribution?.optOut || project.attribution?.gpc || project.founderTest ||
            (project.socialAttribution as {restricted?:boolean} | undefined)?.restricted) return;
        const ref = firestoreDb.collection("social_project_starts").doc(receipt.projectId);
        const existing = (await tx.get(ref)).data();
        if (existing) {
          if (JSON.stringify(existing) !== JSON.stringify(receipt.data)) console.warn("social_project_start:conflict");
          return;
        }
        tx.create(ref, receipt.data);
      }, {maxAttempts: 1}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("deadline")),2000);})]);
    } catch { console.warn("social_project_start:write_failed"); } finally {if(timer)clearTimeout(timer);}
  }
  return committed.result;
}

export function projectStartPrivacy(project:WeddingProject,input:Record<string,unknown>,actor?:WeddingActor) {
  const denied = input.startRestricted === true || (input.socialAttribution as {restricted?:boolean} | undefined)?.restricted === true;
  return denied && actor?.actorId === project.ownerId
    ? {attribution:{...project.attribution,optOut:true},socialAttribution:{state:'unknown' as const}} : {};
}

// A transfer has two clocks. Only its first day takes capacity. The source
// checkout keeps the durable right to finish after an uncertain provider call.
export function activeTransferSlots(reservations: Record<string,{createdAt:number}>, now:number) {
  return Object.values(reservations).filter(slot => slot.createdAt + WEDDING_DAY > now).length;
}

// Call after all reads, before any writes in the transaction saving real work.
// Only newly created drafts have a pending key. Never re-charge legacy projects.
export async function recordProjectStart(
  tx: FirebaseFirestore.Transaction,
  project: WeddingProject,
  input: Record<string, unknown>,
  actor?: WeddingActor,
  transfer?: {checkoutId:string; externalPending:boolean},
) {
  const privacyPatch = projectStartPrivacy(project,input,actor);
  const key = project.pendingStartKey;
  if (!key) return privacyPatch;
  const ref = firestoreDb.collection("weddingStartLimits").doc("active_" + key);
  const rate = (await tx.get(ref)).data();
  const now = Date.now();
  const fresh = !rate || rate.expiresAt <= now;
  const count = fresh ? 0 : rate.count;
  const reservations = {...rate?.reservations};
  const slot = transfer && reservations[transfer.checkoutId];
  // Only the final, lease-checked transfer transaction can supply this flag.
  const agedRecovery = transfer?.externalPending && (!slot || slot.createdAt + WEDDING_DAY <= now);
  if (!agedRecovery && !slot && count + activeTransferSlots(reservations, now) >= 5) {
    throw new WeddingError("project_rate_limit",
      "You’ve started five projects in 24 hours. Resume a saved project or try again later.", 429);
  }
  if (transfer) delete reservations[transfer.checkoutId];
  if (!agedRecovery || slot) tx.set(ref, { count: agedRecovery ? count : count + 1, reservations, expiresAt: fresh ? now + WEDDING_DAY : rate.expiresAt });
  const restricted = Boolean(project.attribution?.optOut || project.attribution?.gpc ||
    input.startRestricted || input.startTest || project.founderTest || actor?.pilot || actor?.founderCohort || !actor || actor.actorId !== project.ownerId);
  const social = socialCheckoutSnapshot(
    input.socialAttribution,
    restricted, now);
  if (process.env.SOCIAL_CAPTURE_ENABLED === "true" && social.state === "tagged" && social.last) {
    // Immutable, minimized receipt. One per project even after deletion or replay.
    receipts.set(tx, {projectId: project.id, actor: actor!, data: {
      startedAt: now, profile: project.profile ?? "wedding", occasion: project.occasion ?? null,
      socialAttribution: {state: "tagged", last: social.last},
    }});
  }
  return { ...privacyPatch, pendingStartKey: null };
}

export function hasPersonalNote(project: WeddingProject) {
  const studio = entryProfile(project.profile, project.occasion);
  const body = project.sharedBody.trim();
  return Boolean((body && body !== studio.defaultBody.trim() && body !== studio.sampleBody.trim()) ||
    project.templates.some(t => t.body.trim()));
}
