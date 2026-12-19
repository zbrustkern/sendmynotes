import type { WeddingActor, WeddingProject } from './domain';
import { firestoreDb } from '../firebase-admin';
import { assertWeddingActorInTransaction } from './server';

function ownsPendingCheckout(project: WeddingProject, batch: FirebaseFirestore.DocumentData, actorId: string) {
  const p = project as WeddingProject & {checkoutActorId?: string; checkoutRevocationRequestedFor?: string};
  const now = Date.now();
  return Boolean(p.activeBatchId && !p.deletedAt && p.expiresAt > now && !p.paymentReconciliationRequired &&
    !p.checkoutRevocationRequestedFor && p.checkoutActorId === actorId && batch.projectId === p.id &&
    batch.actorId === actorId);
}

export function eligibleReservation(project: WeddingProject, batch: FirebaseFirestore.DocumentData, actorId: string) {
  return ownsPendingCheckout(project, batch, actorId) && batch.expiresAt > Date.now() &&
    ['preparing','ready','issuing','awaiting_payment'].includes(batch.status);
}

// A redirect may outlive its reservation. Only an already-issued intent can be
// checked here. The resume, preparation and payment issuance gates stay closed.
export function paymentCheckOnly(project: WeddingProject, batch: FirebaseFirestore.DocumentData, actorId: string) {
  return ownsPendingCheckout(project, batch, actorId) && project.activeBatchId === batch.id &&
    !!batch.issueAt && !!batch.paymentIntentId && (batch.status === 'canceling' ||
      (batch.expiresAt <= Date.now() && ['issuing','awaiting_payment'].includes(batch.status)));
}

export async function canResumeWeddingCheckout(tx: FirebaseFirestore.Transaction, actor: WeddingActor, project: WeddingProject, canPay: boolean) {
  if ((actor.role !== 'owner' && (!actor.verified || !actor.uid)) || !canPay || !project.activeBatchId) return false;
  const batch = (await tx.get(firestoreDb.collection('weddingBatches').doc(project.activeBatchId))).data();
  return !!batch && eligibleReservation(project, batch, actor.actorId);
}

export async function weddingCheckoutHint(actor: WeddingActor) {
  return firestoreDb.runTransaction(async tx=>{
    const {project,member}=await assertWeddingActorInTransaction(tx,actor);
    return {project,active:await canResumeWeddingCheckout(tx,actor,project,member.role==='owner'||member.canPay)};
  });
}
