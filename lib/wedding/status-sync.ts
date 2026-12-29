import { randomUUID } from "node:crypto";
import { firestoreDb } from "../firebase-admin";
import { fetchHandwryttenOrderStatus, type HandwryttenStatusResult } from "../handwrytten";
import { flagReview } from "./review-queue";
import { discoverStatusWork, isExplicitlyMailed, STATUS_CONTROL, STATUS_LEASE_MS, STATUS_QUEUE,
  statusReadHealth } from "./status-queue";

type Row = Record<string, any>;
type Deps = { db?: FirebaseFirestore.Firestore; now?: () => number; random?: () => number;
  fetchStatus?: typeof fetchHandwryttenOrderStatus; fetchImpl?: typeof fetch };
const state = (d: Row) => String(d.state || d.status).toLowerCase();
const identity = (d: Row) => JSON.stringify([d.stateVersion ?? 0, d.dispatchAttemptId ?? null, d.fence ?? 0,
  d.supplierOrderId, d.householdId, state(d)]);
const householdIdentity = (h: Row) => JSON.stringify([h.paidBatchId, h.handwryttenOrderId, h.paymentStatus,
  h.dispatchStatus, h.refundStatus, h.mailedAt]);
const financialIdentity = (b: Row, c: Row) => JSON.stringify([b.refundedCents || 0,
  b.refundReservedCents || 0, b.financialConflict || null, b.disputeStatus || null, c.refundStatus || null]);
const ownsHousehold = (h: Row, batchId: string, supplierOrderId: string) =>
  h.paidBatchId === batchId && h.handwryttenOrderId === supplierOrderId;
const backoff = (failures: number, random: () => number) =>
  Math.min(60 * 60_000, 60_000 * 2 ** Math.min(failures, 6) * (0.8 + 0.4 * random()));

export async function syncStudioStatus(options: { batchId?: string; limit?: number }, deps: Deps,
  recompute: (db: FirebaseFirestore.Firestore, ref: FirebaseFirestore.DocumentReference, now: () => number) => Promise<void>) {
  const db = deps.db || firestoreDb;
  const now = deps.now || Date.now;
  const random = deps.random || Math.random;
  const deadline = now() + 20_000;
  const limit = Math.max(1, Math.min(30, Math.floor(options.limit || 15)));
  const fetchStatus = deps.fetchStatus || fetchHandwryttenOrderStatus;
  const healthRef = db.collection(STATUS_CONTROL).doc(options.batchId ? "targeted" : "polling");
  let checked = 0, mailed = 0, errors = 0, conflicts = 0;
  const touched = new Set<string>();
  try {
    // Leave time for due lookups even during a long legacy backfill.
    await discoverStatusWork(db, now, deadline - 12_000, options.batchId);
    // Targeted Admin review remains available without the due index/backfill.
    const queue = db.collection(STATUS_QUEUE);
    const rows = options.batchId
      ? await queue.where("batchId", "==", options.batchId).limit(251).get()
      : await queue.where("nextCheckAt", "<=", now()).orderBy("nextCheckAt").limit(limit).get();
    const candidates = rows.docs.sort((a, b) => Number(a.data().nextCheckAt) - Number(b.data().nextCheckAt) || a.id.localeCompare(b.id));
    for (const candidate of candidates) {
      if (checked >= limit || now() >= deadline) break;
      const item = candidate.data();
      const bRef = db.collection("weddingBatches").doc(item.batchId);
      const dRef = bRef.collection("deliveries").doc(item.householdId);
      const cRef = bRef.collection("cards").doc(item.householdId);
      const token = randomUUID();
      const claim = await db.runTransaction(async tx => {
        const [qSnap, bSnap, dSnap, cSnap] = await Promise.all([
          tx.get(candidate.ref), tx.get(bRef), tx.get(dRef), tx.get(cRef),
        ]);
        const q = qSnap.data(), b = bSnap.data(), d = dSnap.data();
        const at = now();
        if (!q || Number(q.leaseUntil || 0) > at || (!options.batchId && Number(q.nextCheckAt) > at)) return null;
        if (q.batchId !== item.batchId || q.householdId !== item.householdId ||
          q.supplierOrderId !== item.supplierOrderId || q.projectId !== item.projectId) return null;
        if (!b || !d || state(d) !== "accepted") { tx.delete(candidate.ref); return null; }
        if (q.supplierOrderId !== d.supplierOrderId || q.projectId !== b.projectId) {
          // A replacement acceptance is repaired by targeted/rotating discovery.
          tx.delete(candidate.ref); return null;
        }
        const hRef = b.projectId ? db.collection("weddingProjects").doc(b.projectId).collection("households").doc(item.householdId) : null;
        const [household, owners, personal] = await Promise.all([
          hRef ? tx.get(hRef) : Promise.resolve(null),
          tx.get(db.collectionGroup("deliveries").where("supplierOrderId", "==", d.supplierOrderId).limit(2)),
          tx.get(db.collection("orders").where("handwryttenOrderId", "==", d.supplierOrderId).limit(1)),
        ]);
        const h = household?.data();
        if (!hRef || !h || d.householdId !== item.householdId || !ownsHousehold(h, bRef.id, d.supplierOrderId) ||
          owners.size !== 1 || owners.docs[0].ref.path !== dRef.path || !personal.empty) {
          tx.update(candidate.ref, { nextCheckAt: at + 60 * 60_000, lastError: "Status ownership requires review." });
          tx.update(dRef, { statusReadError: "Status ownership requires review.", statusReadState: "conflict" });
          flagReview(tx, bRef, item.householdId, Number(d.stateVersion || 0), at);
          return { conflict: true as const };
        }
        if (at >= deadline) return null;
        tx.update(candidate.ref, { claim: token, leaseUntil: at + STATUS_LEASE_MS, nextCheckAt: at + STATUS_LEASE_MS,
          hintPending: false, lastAttemptAt: at });
        tx.update(dRef, { lastStatusAttemptAt: at });
        return { conflict: false as const, d, b, h, c: cSnap.data() || {}, hRef };
      });
      if (!claim) continue;
      if (claim.conflict) { conflicts++; touched.add(item.batchId); continue; }
      const allowance = Math.min(5_000, Math.max(0, deadline - now()));
      if (!allowance) {
        await db.runTransaction(async tx => {
          if ((await tx.get(candidate.ref)).data()?.claim === token) tx.update(candidate.ref,
            { claim: null, leaseUntil: 0, nextCheckAt: now() });
        });
        break;
      }
      checked++;
      let result: HandwryttenStatusResult;
      try { result = await fetchStatus(item.supplierOrderId, deps.fetchImpl, { timeoutMs: allowance }); }
      catch { result = { success: false }; }
      const succeeded = result.success && typeof result.status === "string" && Boolean(result.status.trim());
      if (!succeeded) errors++;
      const outcome = await db.runTransaction(async tx => {
        const [qSnap, bSnap, dSnap, cSnap, hSnap, owners, personal] = await Promise.all([
          tx.get(candidate.ref), tx.get(bRef), tx.get(dRef), tx.get(cRef), tx.get(claim.hRef),
          tx.get(db.collectionGroup("deliveries").where("supplierOrderId", "==", item.supplierOrderId).limit(2)),
          tx.get(db.collection("orders").where("handwryttenOrderId", "==", item.supplierOrderId).limit(1)),
        ]);
        const q = qSnap.data(), b = bSnap.data(), d = dSnap.data(), h = hSnap.data();
        if (!q || q.claim !== token || Number(q.leaseUntil || 0) <= now()) return "stale";
        const at = now();
        if (!b || !d || !h || b.projectId !== claim.b.projectId || identity(d) !== identity(claim.d) ||
          householdIdentity(h) !== householdIdentity(claim.h) || !ownsHousehold(h, bRef.id, item.supplierOrderId) ||
          financialIdentity(b, cSnap.data() || {}) !== financialIdentity(claim.b, claim.c) ||
          owners.size !== 1 || owners.docs[0].ref.path !== dRef.path || !personal.empty) {
          tx.update(candidate.ref, { claim: null, leaseUntil: 0, nextCheckAt: at + 60_000,
            lastError: "Status result superseded; review current ownership and financial state." });
          if (d) {
            // Keep late evidence without overwriting the newer attempt/refund.
            tx.update(dRef, { statusReadState: "conflict", statusReadError: "Status result superseded; review required.",
              ...(succeeded ? { lastStatusObservation: { supplierOrderId: item.supplierOrderId,
                status: result.status, observedAt: at, applied: false } } : {}) });
            flagReview(tx, bRef, item.householdId, Number(d.stateVersion || 0), at);
          }
          return "conflict";
        }
        const failures = succeeded ? 0 : Number(d.statusReadFailures || 0) + 1;
        const nextCheckAt = q.hintPending ? at : at + (succeeded ? 15 * 60_000 : backoff(failures, random));
        const isMailed = succeeded && isExplicitlyMailed(result.status!);
        const patch: Row = {
          statusNextCheckAt: isMailed ? null : nextCheckAt, statusReadFailures: failures,
          statusReadError: d.statusReadState === "conflict" ? d.statusReadError || "Status conflict requires review."
            : succeeded ? null : "Supplier status lookup failed; submission remains accepted.",
          statusReadState: d.statusReadState === "conflict" ? "conflict"
            : succeeded ? "current" : statusReadHealth(d, at).stale ? "stale" : "retrying",
          ...(succeeded ? { lastStatusSuccessAt: at, lastStatusSyncAt: at, supplierStatus: result.status } : {}),
        };
        if (succeeded) {
          if (result.trackingNumber) patch.trackingNumber = result.trackingNumber;
          if (result.trackingUrl) patch.trackingUrl = result.trackingUrl;
          if (result.dateSent && !d.dateSent) patch.dateSent = result.dateSent;
        }
        if (isMailed) {
          Object.assign(patch, { state: "mailed", status: "mailed", mailedAt: d.mailedAt ?? at,
            stateVersion: Number(d.stateVersion || 0) + 1, updatedAt: at });
          tx.update(claim.hRef, { dispatchStatus: "mailed", mailedAt: h.mailedAt ?? d.mailedAt ?? at,
            ...(result.trackingNumber ? { trackingNumber: result.trackingNumber } : {}),
            ...(result.trackingUrl ? { trackingUrl: result.trackingUrl } : {}) });
          tx.delete(candidate.ref);
        } else tx.update(candidate.ref, { claim: null, leaseUntil: 0, nextCheckAt, hintPending: false,
          failures, lastError: patch.statusReadError, ...(succeeded ? { lastSuccessAt: at } : {}) });
        tx.update(dRef, patch);
        return isMailed ? "mailed" : "checked";
      });
      if (outcome === "mailed") { mailed++; touched.add(item.batchId); }
      if (outcome === "conflict" || outcome === "stale") { conflicts++; touched.add(item.batchId); }
    }
    for (const batchId of touched) await recompute(db, db.collection("weddingBatches").doc(batchId), now);
    const discovery = (await db.collection(STATUS_CONTROL).doc("discovery").get()).data();
    const coverage = { degraded: !discovery?.lastCompletedAt || Boolean(discovery?.scanning || discovery?.error),
      lastCompletedAt: discovery?.lastCompletedAt || null, error: discovery?.error || null };
    const summary = { checked, mailed, errors, conflicts, coverage, budgetExhausted: now() >= deadline };
    await healthRef.set({ ...summary, updatedAt: now(), error: null });
    return summary;
  } catch {
    await healthRef.set({ checked, mailed, errors, conflicts, coverage: { degraded: true }, updatedAt: now(),
      error: "Studio status scan failed; coverage is unknown." });
    // Let existing cron/Admin handlers surface failure rather than a clean zero.
    throw new Error("Studio status scan failed; coverage is unknown.");
  }
}
