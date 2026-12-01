import { firestoreDb } from "../firebase-admin";
import { WEDDING_DAY } from "./domain";

/** 563371c's receipt writer used exactly 30 days. Explicit owner links have
 * always used seven days and carry an invite_device audit in the same write. */
export async function isLegacyWeddingReceiptInvite(
  tx: FirebaseFirestore.Transaction,
  projectRef: FirebaseFirestore.DocumentReference,
  project: { ownerId?: unknown; recoveryInviteId?: unknown },
  inviteId: string,
  invite: Record<string, unknown>,
) {
  if (invite.id !== inviteId || invite.projectId !== projectRef.id || invite.kind !== "device"
      || invite.householdId !== null || !project.ownerId || invite.actorId !== project.ownerId
      || project.recoveryInviteId === inviteId || typeof invite.createdAt !== "number"
      || !Number.isSafeInteger(invite.createdAt) || invite.expiresAt !== invite.createdAt + 30 * WEDDING_DAY) {
    return false;
  }
  const audit = await tx.get(projectRef.collection("audit").where("targetId", "==", inviteId).limit(20));
  return !audit.docs.some((entry) => entry.data().action === "invite_device");
}

export async function revokeLegacyWeddingReceiptInvite(
  inviteId: string,
  actor: string,
  { db = firestoreDb, now = Date.now } = {},
) {
  return db.runTransaction(async (tx) => {
    const inviteRef = db.collection("weddingInvites").doc(inviteId);
    const invite = (await tx.get(inviteRef)).data();
    if (!invite || typeof invite.projectId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(invite.projectId)) {
      return { revoked: false, revokedSession: false };
    }
    const projectRef = db.collection("weddingProjects").doc(invite.projectId);
    const project = (await tx.get(projectRef)).data();
    if (!project || !await isLegacyWeddingReceiptInvite(tx, projectRef, project, inviteId, invite)) {
      return { revoked: false, revokedSession: false };
    }
    const sessionId = invite.consumedSessionId;
    const sessionRef = typeof invite.consumedAt === "number" && invite.consumedActorId === project.ownerId
      && typeof sessionId === "string" && /^[a-f0-9]{64}$/.test(sessionId)
      ? db.collection("weddingSessions").doc(sessionId)
      : null;
    const session = sessionRef ? (await tx.get(sessionRef)).data() : null;
    const revokeSession = Boolean(sessionRef && session && !session.revoked
      && session.projectId === projectRef.id && session.actorId === project.ownerId
      && session.createdAt >= invite.consumedAt);
    const at = now();
    if (!invite.revoked) tx.update(inviteRef, { revoked: true, receiptRevokedAt: at, receiptRevokedBy: actor });
    if (revokeSession && sessionRef) tx.update(sessionRef, { revoked: true, receiptRevokedAt: at, receiptRevokedBy: actor });
    return { revoked: !invite.revoked, revokedSession: revokeSession };
  });
}
