import { firestoreDb } from "../firebase-admin";
import { createHash } from "node:crypto";

export const REVIEW_COLLECTION = "weddingFulfillmentReviews";

// A single dirty marker wakes the reconciler. Membership is rebuilt from the
// authoritative delivery documents, never incremented on a transaction retry.
export function flagReview(
  tx: FirebaseFirestore.Transaction,
  batchRef: FirebaseFirestore.DocumentReference,
  householdId: string | null,
  attemptVersion: number,
  at: number,
) {
  const db = batchRef.firestore ?? firestoreDb;
  const token = createHash("sha256").update(JSON.stringify([batchRef.id, householdId, attemptVersion])).digest("hex");
  tx.set(db.collection(REVIEW_COLLECTION).doc(batchRef.id),
    { dirty: true, flaggedAt: at, lastSignal: token }, { merge: true });
}
