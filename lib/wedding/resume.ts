import type { WeddingActor, WeddingProject } from './domain';
import { firestoreDb } from '../firebase-admin';
import { assertWeddingActorInTransaction } from './server';

export function eligibleReservation(project: WeddingProject, batch: FirebaseFirestore.DocumentData, actorId: string) {
  const p = project as WeddingProject & {checkoutActorId?: string; checkoutRevocationRequestedFor?: string};
  const now = Date.now();
  return Boolean(p.activeBatchId && !p.deletedAt && p.expiresAt > now && !p.paymentReconciliationRequired &&
    !p.checkoutRevocationRequestedFor && p.checkoutActorId === actorId && batch.projectId === p.id &&
    batch.actorId === actorId && batch.expiresAt > now &&
    ['preparing','ready','issuing','awaiting_payment'].includes(batch.status));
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
