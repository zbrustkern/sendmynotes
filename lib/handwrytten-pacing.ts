import { createHash, randomUUID } from "node:crypto";
import { firestoreDb, isFirestoreMock } from "./firebase-admin";

const GAP_MS = 180_000;
const LEASE_MS = 300_000;
const slot = () => firestoreDb.collection("system_config").doc("handwrytten_submission");

// Firestore read time is shared across instances. The local test double has no readTime.
function time(snap: FirebaseFirestore.DocumentSnapshot) {
  return snap.readTime?.toMillis() ?? Date.now();
}

function blocked(snap: FirebaseFirestore.DocumentSnapshot) {
  if (!snap.exists) return false;
  const until = snap.data()?.nextAt;
  if (!Number.isSafeInteger(until) || until <= 0) throw new Error("Invalid supplier clock");
  return until > time(snap);
}

const controls = () => firestoreDb.collection("system_config").doc("operational_controls");

// Fail closed across personal, studio and multi-send paths until operator review.
// Preserve a concurrent manual hold, its reason and the other control settings.
export async function pauseSupplierSubmissions() {
  const audit = firestoreDb.collection("operational_control_audit").doc(randomUUID());
  await firestoreDb.runTransaction(async tx => {
    const ref = controls();
    const current = (await tx.get(ref)).data()?.fulfillment;
    if (current?.paused) return;
    const next = { paused:true, actor:"supplier-transport", version:Number(current?.version || 0) + 1,
      updatedAt:Date.now(), reason:"Supplier billing, access or rate limit requires review before sending." };
    tx.set(ref, { fulfillment:next }, {merge:true});
    tx.create(audit, { id:audit.id, control:"fulfillment", ...next, from:false, to:true, createdAt:next.updatedAt });
  });
}

// Optimization only. A simultaneous checkout can still win the transactional claim below.
export async function supplierBusy() {
  const [clock, control] = await Promise.all([slot().get(), controls().get()]);
  return control.data()?.fulfillment?.paused === true || blocked(clock);
}

export function orderFingerprint(payload: Record<string, unknown>) {
  return createHash("sha256").update(JSON.stringify({ ...payload, card_id: String(payload.card_id) })).digest("hex");
}

/** A null result means this process never called fetch. Exceptions after that boundary
 * are ambiguous and must never grant permission for automatic resubmission. */
export async function postSupplierOrder(payload: Record<string, unknown>, apiKey: string, send: typeof fetch) {
  if (isFirestoreMock && process.env.NODE_ENV !== "test") return null;
  const owner = randomUUID();
  const ref = slot();
  const started = performance.now();
  try {
    const acquired = await firestoreDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (blocked(snap) || (await tx.get(controls())).data()?.fulfillment?.paused) return false;
      tx.set(ref, { owner, nextAt: Math.ceil(time(snap)) + LEASE_MS });
      return true;
    });
    // A slow claim cannot spend a nearly expired lease. Leave the conservative
    // crash window intact if this process stalled or the commit outcome is unknown.
    if (!acquired || performance.now() - started > 30_000) return null;
  } catch {
    console.error("[Handwrytten] Submission clock unavailable. No request sent.");
    return null;
  }
  let retryAt = 0;
  try {
    const response = await send("https://api.handwrytten.com/v2/orders/singleStepOrder", {
      method: "POST", redirect: "error",
      headers: { Authorization: apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000),
    });
    const retry = response.headers?.get("retry-after")?.trim();
    if (response.status === 429 && retry) {
      const until = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry);
      if (Number.isSafeInteger(until)) retryAt = until;
    }
    return response;
  } finally {
    // Include declines, timeouts, and unreadable responses. Never replace a newer
    // holder or mask a supplier acceptance if recording the cooldown fails.
    try {
      await firestoreDb.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (snap.data()?.owner === owner) tx.set(ref, { owner: null, nextAt: Math.max(retryAt, Math.ceil(time(snap)) + GAP_MS) });
      });
    } catch {
      console.error("[Handwrytten] Using conservative submission lease after clock write failure.");
    }
  }
}
