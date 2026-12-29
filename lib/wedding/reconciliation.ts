import { isAuthorizedAdminEmail } from "../admin-auth";
import { firestoreDb as db, isFirestoreMock } from "../firebase-admin";
import { FINANCIAL_FACTS_COLLECTION } from "../financial-ledger";
import { getSupplierCountry } from "../mailing-destinations";
import { pricingHoldActive } from "../large-order";
import { analyzeHandwryttenFit } from "../handwrytten-text-policy";
import { resolveWeddingPaymentRuntime } from "./checkout";
import { digest, type WeddingQuoteLine } from "./finance";
import { isWeddingStagingRuntime } from "./server";

type Tx = FirebaseFirestore.Transaction;
type Store = FirebaseFirestore.Firestore;
type Row = FirebaseFirestore.DocumentData;
export type ReissueTarget = {
  batchId: string; householdId: string; stateVersion: number; fence: number; ordinal: number; attempts: number;
};
type Approval = ReissueTarget & {
  actor: string; referenceHash: string; reviewedAt: number; proof: string; key: string;
};
const history = (store: Store, key: string) => store.collection("studioReissueHistory").doc(key);
const queue = (store: Store, key: string) => store.collection("studioReissueQueue").doc(key);
const activation = (store: Store) => store.collection("operational_controls").doc("studio_reissue");
const evidenceRef = (store: Store, target: ReissueTarget, hash: string) =>
  store.collection("studioReissueEvidence").doc(digest([target.batchId,target.householdId,hash]));
const ttl = 30 * 60_000;
const previewTTL = 5 * 60_000;

export class ReissueConflict extends Error {}
function check(ok: unknown, message = "Card changed or is ineligible. Refresh the case and check the supplier record."): asserts ok {
  if (!ok) throw new ReissueConflict(message);
}
const validId = (v: unknown): v is string => typeof v === "string" &&
  /^[a-zA-Z0-9_-]{1,128}$/.test(v) && !["__proto__", "constructor", "prototype"].includes(v);
const validKey = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9-]{32,36}$/.test(v);
const positive = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;

// Both a deployed revision and a private kill switch must be enabled. Any switch
// write changes its Firestore update time, invalidating previously issued proofs.
export function reissueRuntime() {
  return process.env.STUDIO_REISSUE_ENABLED === "true" && !!process.env.K_REVISION &&
    !isWeddingStagingRuntime() && process.env.HANDWRYTTEN_TEST_MODE !== "true" &&
    !!(process.env.HANDWRYTTEN_API_KEY || process.env["handwrytten-api-key"]) &&
    resolveWeddingPaymentRuntime()?.paymentMode === "live";
}

function epoch(snap: FirebaseFirestore.DocumentSnapshot) {
  const value = snap.data();
  if (!reissueRuntime() || value?.enabled !== true || value.revision !== process.env.K_REVISION) return null;
  const stamp = snap.updateTime;
  if (!stamp && !isFirestoreMock) return null;
  return digest([value.revision, stamp?.seconds, stamp?.nanoseconds, value.version]);
}

export async function reissuesAvailable() {
  return reissueRuntime() && !!epoch(await activation(db).get());
}

export async function hasFinancialConflict(store: Store, tx: Tx, pi: string) {
  const adjustments = await tx.get(store.collection(FINANCIAL_FACTS_COLLECTION).where("paymentIntentId","==",pi));
  return adjustments.docs.some(doc => {
    const f = doc.data();
    return f.factType === "dispute" || (f.factType === "refund" && !["failed","canceled"].includes(f.providerRefundStatus));
  });
}

// Re-read the same authority at preview, approval and worker claim. Nothing
// supplied by the operator can replace the paid card or change its destination.
async function inspect(store: Store, tx: Tx, target: ReissueTarget, now: number, pending?: string) {
  const {batchId, householdId, ordinal, stateVersion, fence, attempts} = target;
  const batch = store.collection("weddingBatches").doc(batchId);
  const delivery = batch.collection("deliveries").doc(householdId);
  const [parent, child, frozen, gate, studio, controls] = await Promise.all([
    tx.get(batch), tx.get(delivery), tx.get(batch.collection("cards").doc(householdId)),
    tx.get(activation(store)), tx.get(store.collection("operational_controls").doc("wedding_dispatch")),
    tx.get(store.collection("system_config").doc("operational_controls")),
  ]);
  const enabled = epoch(gate);
  check(enabled, "Reissue is disabled.");
  const b = parent.data(), d = child.data(), c = frozen.data();
  check(b && d && c && b.id === batchId && b.status === "held" && validId(b.projectId) &&
    validId(b.paymentIntentId) && b.paymentMode === "live" && b.storageEnv === "production" && !b.sampleBatch);
  check(!studio.data()?.paused && !controls.data()?.fulfillment?.paused &&
    ["checking","partial"].includes(b.dispatchStatus) && !pricingHoldActive(b.pricingHold, now) &&
    !b.pricingHold?.review && !b.pricingHold?.nextCheckAt && !b.paymentReconciliationRequired &&
    (b.dispatchMode === "auto" || b.dispatchMode === "manual_release") &&
    ((b.dispatchMode !== "manual_release" && process.env.WEDDING_DISPATCH_MODE !== "manual_release") ||
      (positive(b.dispatchReleasedAt) && !!b.dispatchReleasedBy)), "Resolve the dispatch pause or hold first.");
  check(b.preparationState === "ready" && b.preparedCardEnv === "live" && validId(b.preparedCardId) &&
    b.coverOrientation && b.coverOrientation === b.preparedOrientation);
  check(d.state === "quarantined" && d.status === "quarantined" && d.outcome === "unknown" &&
    d.householdId === householdId && d.stateVersion === stateVersion && d.fence === fence &&
    d.ordinal === ordinal && d.attempts === attempts && positive(d.dispatchStartedAt) &&
    !d.leaseExpiresAt && !d.holdReason && !d.supplierOrderId && !d.lateAcceptedOrderId && !d.handwryttenOrderId &&
    !d.supplierStatus && !d.mailedAt && !d.dateSent && !d.trackingNumber && !d.refundConflict && !d.reissueBlocked &&
    !d.refundStatus && !d.refundRequestId && (d.reissuePending ?? undefined) === pending);
  const quote = b.quote;
  check(quote && Array.isArray(quote.lines) && quote.count === quote.lines.length &&
    b.completedCount === quote.count && b.preparedCount === quote.count && quote.currency === "USD");
  const {id, ...priced} = quote;
  const lines = quote.lines.filter((line: WeddingQuoteLine) => line.householdId === householdId);
  const line = lines[0], card = c.card;
  check(id === digest([b.projectId,priced]) && lines.length === 1 && line.ordinal === ordinal && c.line &&
    digest(line) === digest(c.line) && positive(line.totalCents) && card?.householdId === householdId &&
    line.expectedRevision === card.revision && line.contentHash === d.contentHash && digest(card) === d.contentHash &&
    card.recipient?.address?.country === line.country && card.returnAddress?.country === "US" &&
    (card.cover?.orientation || "portrait") === b.preparedOrientation, "The frozen card or quote needs review.");
  const destination = getSupplierCountry(line.country);
  check(destination && !destination.suspended && card.note && card.handwriting);
  const fit = analyzeHandwryttenFit(card.note, card.handwriting, card.cover?.orientation);
  check(!fit.unsupportedChars.length && fit.normalizedText.trim() && fit.fits, "The frozen note needs review.");
  const project = store.collection("weddingProjects").doc(b.projectId);
  const [projectSnap, hh, capture, conflict] = await Promise.all([
    tx.get(project), tx.get(project.collection("households").doc(householdId)),
    tx.get(store.collection(FINANCIAL_FACTS_COLLECTION).doc("fact_cap_"+b.paymentIntentId)),
    hasFinancialConflict(store, tx, b.paymentIntentId),
  ]);
  const p = projectSnap.data(), h = hh.data(), fact = capture.data();
  check(p?.paidHouseholds?.[householdId] === batchId && !p?.paymentReconciliationRequired &&
    h?.paidBatchId === batchId && h.paymentStatus === "held" && !h.handwryttenOrderId &&
    !h.supplierOrderId && !h.refundStatus && !["accepted","mailed"].includes(h.dispatchStatus) &&
    h.holdReason !== "destination_review");
  check(!conflict && !c.refundRequestId && !c.refundStatus && b.refundReservedCents === 0 && b.refundedCents === 0 &&
    positive(b.capturedCents) && b.capturedCents === quote.totalCents && fact?.factType === "capture" &&
    fact.provider === "stripe" && fact.livemode === true && fact.currency === "usd" &&
    fact.operationId === batchId && fact.providerObjectId === b.paymentIntentId && fact.amountCents === b.capturedCents,
    "Reconcile the payment or refund before reissue.");
  const binding = digest([enabled, b.projectId, b.paymentIntentId, b.preparedCardId, id, line.contentHash,
    d.reissueRevision, d.dispatchStartedAt, d.dispatchAttemptId, d.diagnostic, b.dispatchMode, b.dispatchReleasedAt,
    studio.data()?.version, controls.data()?.fulfillment?.version]);
  return {binding, delivery, card, d, b};
}

function token(target: ReissueTarget, actor: string, referenceHash: string, reviewedAt: number, key: string, binding: string) {
  const {batchId, householdId, ordinal, attempts, stateVersion, fence} = target;
  return digest([batchId, householdId, ordinal, attempts, stateVersion, fence, actor, referenceHash, reviewedAt, key, binding]);
}

export async function reissueAction(body: Row, actor: string) {
  check(reissueRuntime() && isAuthorizedAdminEmail(actor), "Reissue is disabled.");
  const {action,batchId,householdId,ordinal,attempts,stateVersion,fence,key} = body;
  const target = {batchId,householdId,ordinal,attempts,stateVersion,fence};
  check(validId(batchId) && validId(householdId) && validKey(key) &&
    [ordinal,attempts,stateVersion,fence].every(positive) && ["preview","approve","cancel"].includes(action));
  const fields = ["action", ...Object.keys(target), "key", ...(action === "cancel" ? [] :
    ["reference","evidence", ...(action === "approve" ? ["reviewedAt","proof","confirmBillable"] : [])])];
  check(Object.keys(body).every(field => fields.includes(field)));
  const requestHash = digest([actor,body]);
  return db.runTransaction(async tx => {
    const now = Date.now();
    const audit = history(db,key);
    const prior = (await tx.get(audit)).data();
    if (action === "cancel") {
      check(prior && digest(prior.target) === digest(target));
      if (prior.cancelHash === requestHash) return {status:"canceled"};
      check(prior.status === "approved" && epoch(await tx.get(activation(db))));
      const ref = db.collection("weddingBatches").doc(batchId).collection("deliveries").doc(householdId);
      const current = (await tx.get(ref)).data();
      check(current?.reissuePending === key && current.stateVersion === stateVersion && current.fence === fence);
      tx.update(ref,{reissuePending:null, reissueExpiresAt:null,reissueRevision:Number(current.reissueRevision || 0)+1});
      tx.delete(queue(db,key));
      tx.update(audit,{status:"canceled",canceledAt:now,canceledBy:actor,cancelHash:requestHash});
      return {status:"canceled"};
    }
    if (prior) {
      check(action === "approve" && prior.status === "approved" && prior.expiresAt > now && prior.requestHash === requestHash, "Approval key already used. Refresh the case.");
      const pending = (await tx.get(queue(db,key))).data();
      check(pending && pending.expiresAt === prior.expiresAt);
      const {binding} = await inspect(db,tx,target,now,key);
      check(token(target,actor,prior.referenceHash,prior.reviewedAt,key,binding) === pending.proof);
      return {status:"approved",expiresAt:prior.expiresAt};
    }
    check(body.evidence === "supplier_confirmed_no_order_or_charge" && typeof body.reference === "string" &&
      /^[a-zA-Z0-9_-]{6,48}$/.test(body.reference), "Confirm supplier evidence and enter a private case reference.");
    const referenceHash = digest(body.reference);
    check(!(await tx.get(evidenceRef(db,target,referenceHash))).exists,
      "This reference was used on an earlier attempt. Confirm the new outcome separately.");
    const {binding, delivery, d} = await inspect(db, tx, target, now);
    const reviewedAt = action === "preview" ? now : body.reviewedAt;
    check(positive(reviewedAt) && reviewedAt >= d.updatedAt && reviewedAt <= now && now - reviewedAt < previewTTL,
      "Preview expired. Review the current attempt again.");
    const proof = token(target, actor, referenceHash, reviewedAt, key, binding);
    if (action === "preview") return {status:"preview",proof,reviewedAt};
    check(body.proof === proof && body.confirmBillable === true);
    const expiresAt = now + ttl;
    tx.create(audit,{target,actor,requestHash,referenceHash,evidence:body.evidence,reviewedAt,
      approvedAt:now,expiresAt,status:"approved",priorState:d.state,priorStartedAt:d.dispatchStartedAt,priorOutcome:d.outcome,priorDiagnosticHash:digest(d.diagnostic ?? null)});
    tx.create(queue(db,key),{...target, actor, referenceHash, reviewedAt, proof, createdAt:now, expiresAt});
    tx.update(delivery,{reissuePending:key,reissueExpiresAt:expiresAt});
    return {status:"approved",expiresAt};
  });
}

// A local pacing refusal is the sole outcome that can release a consumed
// evidence reference. Check both the delivery fence (caller) and its owner.
export async function undoPacedClaim(store: Store, tx: Tx, item: Approval, attemptId: string, now: number) {
  const evidence = evidenceRef(store,item,item.referenceHash);
  const owner = (await tx.get(evidence)).data();
  check(owner?.key === item.key && owner.attemptId === attemptId);
  tx.delete(evidence);
  tx.update(history(store,item.key),{status:"paced_without_submission",closedAt:now});
}

export const clearedClaim = { reissueAttempt:false, reissueKey:null, dispatchAttemptId:null };

export function recordExpiredClaim(store: Store, tx: Tx, row: Row, now: number) {
  if (row.reissueAttempt && validKey(row.reissueKey)) {
    tx.update(history(store,row.reissueKey),{status:"lease_expired",leaseExpiredAt:now,closedAt:now});
  }
}

export async function hasQueuedReissues() {
  return reissueRuntime() && !(await db.collection("studioReissueQueue").limit(1).get()).empty;
}

export async function queuedReissues(store: Store, now: () => number = Date.now) {
  if (!reissueRuntime()) return [];
  const pending = await store.collection("studioReissueQueue").orderBy("createdAt").limit(5).get();
  const ready: Approval[] = [];
  // Sweep a bounded page even when the supplier slot is busy. A check cannot
  // reserve evidence or start a send. The actual claim revalidates everything.
  for (const doc of pending.docs) {
    const item = {...doc.data(),key:doc.id} as Approval;
    const check = await store.runTransaction(tx => claimReissue(store,tx,item,null,now(),0));
    if ("ready" in check) ready.push(item);
  }
  return ready;
}

export async function claimReissue(store: Store, tx: Tx, item: Approval, attemptId: string | null, now: number, leaseMs: number) {
  const {batchId,householdId,key} = item;
  const audit = history(store,key), job = queue(store,key);
  const [queued, recorded] = await Promise.all([tx.get(job),tx.get(audit)]);
  const row = queued.data(), prior = recorded.data();
  if (!row || !prior || prior.status !== "approved" || digest(prior.target) !== digest({
    batchId,householdId,ordinal:item.ordinal,attempts:item.attempts,stateVersion:item.stateVersion,fence:item.fence,
  })) return {ok:false as const};
  let selected;
  try {
    check(positive(row.expiresAt) && row.expiresAt > now && row.expiresAt === prior.expiresAt &&
      row.actor === prior.actor && isAuthorizedAdminEmail(row.actor) && row.referenceHash === prior.referenceHash &&
      row.reviewedAt === prior.reviewedAt && digest({...row,key}) === digest(item));
    selected = await inspect(store,tx,item,now,key);
    check(!(await tx.get(evidenceRef(store,item,row.referenceHash))).exists);
    check(token(item,row.actor,row.referenceHash,row.reviewedAt,key,selected.binding) === row.proof);
  } catch (error) {
    if (!(error instanceof ReissueConflict)) throw error;
    const delivery = store.collection("weddingBatches").doc(batchId).collection("deliveries").doc(householdId);
    const current = (await tx.get(delivery)).data();
    if (current?.reissuePending === key) tx.update(delivery,{reissuePending:null,reissueExpiresAt:null,reissueRevision:Number(current.reissueRevision || 0)+1});
    tx.delete(job);
    tx.update(audit,{status:row.expiresAt <= now ? "expired" : "invalidated",closedAt:now});
    return {ok:false as const};
  }
  if (attemptId === null) return {ok:false as const,ready:true as const};
  const {delivery, d, card, b} = selected;
  const claimedVersion = d.stateVersion + 1;
  tx.delete(job);
  tx.create(evidenceRef(store,item,row.referenceHash), {key,attemptId,consumedAt:now});
  tx.update(audit,{status:"consumed",consumedAt:now,attemptId,claimedVersion});
  tx.update(delivery,{state:"dispatching",status:"dispatching",reissueAttempt:true,reissueKey:key,reissuePending:null,reissueExpiresAt:null,
    stateVersion:claimedVersion,attempts:d.attempts+1,fence:d.fence+1,dispatchAttemptId:attemptId,
    dispatchStartedAt:now,updatedAt:now,leaseExpiresAt:now+leaseMs,dueAt:null});
  return {ok:true as const, card, claimedVersion, attempts:d.attempts+1, priorState:"quarantined" as const,
    priorDueAt:null, parent:b, priorStartedAt:d.dispatchStartedAt};
}
