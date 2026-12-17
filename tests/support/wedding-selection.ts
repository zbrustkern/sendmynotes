import type * as Checkout from "../../lib/wedding/checkout";
// Existing finance/dispatch scenarios now perform the explicit review step before
// a fresh quote. Reservation retries still use the already saved version.
export async function quoteAfterReview(...args:Parameters<typeof Checkout.quoteWeddingSelection>) {
  const [{firestoreDb},{quoteWeddingSelection},{rememberWeddingSelection}]=await Promise.all([
    import("../../lib/firebase-admin"),import("../../lib/wedding/checkout"),import("../../lib/wedding/project")
  ]);
  const [actor,rows,hash,offer,options]=args;
  const ref=firestoreDb.collection('weddingProjects').doc(actor.projectId);
  const project=(await ref.get()).data()!;
  let member=(await ref.collection('members').doc(actor.actorId).get()).data()!;
  if(hash===undefined && !project.activeBatchId) {
    await rememberWeddingSelection(actor,{projectId:actor.projectId,projectRevision:project.revision,
      expectedSelectionVersion:member.reviewSelectionVersion ?? 0,rows});
    member=(await ref.collection('members').doc(actor.actorId).get()).data()!;
  }
  return quoteWeddingSelection(actor,rows,hash,offer,{...options,selectionVersion:member.reviewSelectionVersion});
}
