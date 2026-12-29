import { createHash, randomUUID } from "node:crypto";

// Top-level collection: nextCheckAt uses Firestore's automatic single-field
// ascending index (with document name as its stable tie-breaker). No composite
// or new collection-group index is needed. Mailed rows are deleted from it.
export const STATUS_QUEUE = "studioStatusQueue";
export const STATUS_CONTROL = "studioStatusControl";
export const STATUS_LEASE_MS = 30_000;
export const STATUS_STALE_MS = 60 * 60_000;
export const statusQueueRef = (db: FirebaseFirestore.Firestore, batchId: string, householdId: string) =>
  db.collection(STATUS_QUEUE).doc(createHash("sha256").update(JSON.stringify([batchId, householdId])).digest("hex"));

export function markAcceptedStatusDue(tx: FirebaseFirestore.Transaction, db: FirebaseFirestore.Firestore,
  batchId: string, projectId: string, householdId: string, supplierOrderId: string, at: number) {
  tx.set(statusQueueRef(db, batchId, householdId), {
    batchId, projectId, householdId, supplierOrderId, nextCheckAt: at, leaseUntil: 0, claim: null,
  });
}

export function statusReadHealth(row: Record<string, any>, at: number) {
  const lastSuccessAt = Number(row.lastStatusSuccessAt || row.lastStatusSyncAt || 0);
  return { lastAttemptAt: Number(row.lastStatusAttemptAt || 0) || null,
    lastSuccessAt: lastSuccessAt || null,
    stale: !lastSuccessAt || at - lastSuccessAt >= STATUS_STALE_MS,
    ageMs: lastSuccessAt ? Math.max(0, at - lastSuccessAt) : null,
    failures: Number(row.statusReadFailures || 0), nextCheckAt: row.statusNextCheckAt ?? null,
    error: row.statusReadError || null };
}

export const isExplicitlyMailed = (status: string) => /^(mailed|sent|shipped)$/i.test(status.trim());

// Reconcile legacy and recovered acceptances without repeatedly reading the
// first historical parents. Both cursors persist, so a large parent cannot
// monopolize discovery. Checkpoint only after idempotent queue writes succeed.
export async function discoverStatusWork(db: FirebaseFirestore.Firestore, now: () => number,
  deadline: number, targetBatchId?: string) {
  if (targetBatchId) {
    const parent = db.collection("weddingBatches").doc(targetBatchId);
    const rows = await parent.collection("deliveries").limit(251).get();
    for (const row of rows.docs) {
      if (now() >= deadline) break;
      if (String(row.data().state || row.data().status).toLowerCase() === "accepted")
        await ensureStatusWork(db, parent, row.ref, now());
    }
    return;
  }
  const ref = db.collection(STATUS_CONTROL).doc("discovery");
  const token = randomUUID();
  const start = await db.runTransaction(async tx => {
    const state = (await tx.get(ref)).data() || {};
    if (Number(state.leaseUntil || 0) > now() || Number(state.nextScanAt || 0) > now()) return null;
    tx.set(ref, { ...state, leaseUntil: now() + STATUS_LEASE_MS, token, scanning: true });
    return state;
  });
  if (!start) return;
  let batchCursor = String(start.batchCursor || "");
  let childCursor = String(start.childCursor || "");
  let resumeBatch = Boolean(start.resumeBatch);
  let visited = 0;
  let scannedParents = 0;
  let complete = false;
  try {
    while (visited < 64 && scannedParents < 24 && now() < deadline) {
      const parents = db.collection("weddingBatches");
      const parent = resumeBatch ? await parents.doc(batchCursor).get() :
        (await (batchCursor ? parents.orderBy("__name__").startAfter(batchCursor) : parents.orderBy("__name__"))
          .limit(1).get()).docs[0];
      if (!parent) { complete = true; break; }
      if (!parent.exists) { resumeBatch = false; childCursor = ""; continue; }
      batchCursor = parent.id;
      const children = parent.ref.collection("deliveries").orderBy("__name__");
      const allowance = 64 - visited;
      const rows = await (resumeBatch && childCursor ? children.startAfter(childCursor) : children).limit(allowance).get();
      resumeBatch = true;
      let processed = 0;
      for (const row of rows.docs) {
        if (now() >= deadline) break;
        if (String(row.data().state || row.data().status).toLowerCase() === "accepted")
          await ensureStatusWork(db, parent.ref, row.ref, now());
        childCursor = row.id;
        processed++; visited++;
      }
      if (processed === rows.size && rows.size < allowance) {
        resumeBatch = false; childCursor = ""; scannedParents++;
      } else break;
    }
    await db.runTransaction(async tx => {
      if ((await tx.get(ref)).data()?.token !== token) return;
      tx.update(ref, { batchCursor: complete ? "" : batchCursor, childCursor: complete ? "" : childCursor,
        resumeBatch: complete ? false : resumeBatch, leaseUntil: 0, scanning: !complete,
        nextScanAt: complete ? now() + STATUS_STALE_MS : 0,
        ...(complete ? { lastCompletedAt: now() } : {}), error: null, updatedAt: now() });
    });
  } catch {
    await db.runTransaction(async tx => {
      if ((await tx.get(ref)).data()?.token === token) tx.update(ref, {
        leaseUntil: 0, error: "Status discovery failed; coverage is incomplete.", scanning: true, updatedAt: now(),
      });
    });
    throw new Error("Status discovery failed; coverage is incomplete.");
  }
}

async function ensureStatusWork(db: FirebaseFirestore.Firestore, parent: FirebaseFirestore.DocumentReference,
  delivery: FirebaseFirestore.DocumentReference, at: number) {
  const ref = statusQueueRef(db, parent.id, delivery.id);
  await db.runTransaction(async tx => {
    const [p, d, q] = await Promise.all([tx.get(parent), tx.get(delivery), tx.get(ref)]);
    const row = d.data();
    if (!p.exists || !row || String(row.state || row.status).toLowerCase() !== "accepted" || !row.supplierOrderId) {
      if (q.exists && Number(q.data()?.leaseUntil || 0) <= at) tx.delete(ref);
      return;
    }
    if (q.exists && q.data()?.supplierOrderId === row.supplierOrderId && q.data()?.projectId === p.data()?.projectId) return;
    markAcceptedStatusDue(tx, db, parent.id, String(p.data()?.projectId || ""), delivery.id, String(row.supplierOrderId), at);
  });
}

// Authenticated webhook payloads are wake-up hints, never mailing evidence.
// One digest per delivery deduplicates repeated hints; the cooldown also bounds
// reordered or unique event floods. A hint arriving during a claim is retained.
export async function hintWeddingStatus(db: FirebaseFirestore.Firestore,
  delivery: FirebaseFirestore.DocumentReference, supplierOrderId: string, hint: string, at = Date.now()) {
  const parent = delivery.parent.parent;
  if (!parent || !/^weddingBatches\/[^/]+\/deliveries\/[^/]+$/.test(delivery.path)) return false;
  const ref = statusQueueRef(db, parent.id, delivery.id);
  return db.runTransaction(async tx => {
    const [p, d, q] = await Promise.all([tx.get(parent), tx.get(delivery), tx.get(ref)]);
    const row = d.data(); const queue = q.data() || {};
    if (!p.exists || !p.data()?.projectId || !row || row.householdId !== delivery.id ||
      row.supplierOrderId !== supplierOrderId || !["accepted", "mailed"].includes(String(row.state || row.status).toLowerCase())) return false;
    if (String(row.state || row.status).toLowerCase() === "mailed") return true;
    const digest = createHash("sha256").update(hint).digest("hex");
    if (queue.lastHint === digest || Number(queue.hintAfter || 0) > at) return true;
    const active = Number(queue.leaseUntil || 0) > at;
    tx.set(ref, { ...queue, batchId: parent.id, projectId: p.data()!.projectId, householdId: delivery.id,
      supplierOrderId, nextCheckAt: active ? queue.nextCheckAt : Math.min(Number(queue.nextCheckAt ?? at), at),
      lastHint: digest, hintAfter: at + 60_000, hintedAt: at, hintPending: active,
    });
    return true;
  });
}
