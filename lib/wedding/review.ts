import { reissuesAvailable, recordExpiredClaim, clearedClaim } from "./reconciliation";
import { createHash, randomUUID } from "node:crypto";
import { firestoreDb as db } from "../firebase-admin";
import { supplierDiagnostic } from "../handwrytten";
import { deliverReviewAlert, logIncident } from "../incident-logger";
import { WEDDING_CHECKOUT_LIMIT } from "../wedding-pricing";
import { REVIEW_COLLECTION } from "./review-queue";

const reviews = () => db.collection(REVIEW_COLLECTION);
const checkpoint = () => db.collection("operational_controls").doc("studio_review_scan");
const PAGE = 8;
const MINUTE = 60_000;
const time = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= fallback ? value : fallback;

async function inspectBatch(id: string, now: number) {
  const batch = db.collection("weddingBatches").doc(id);
  const task = reviews().doc(id);
  return db.runTransaction(async tx => {
    const [parent, prior, children] = await Promise.all([
      tx.get(batch), tx.get(task), tx.get(batch.collection("deliveries").limit(WEDDING_CHECKOUT_LIMIT + 1)),
    ]);
    const b = parent.data(), previous = prior.data();
    if (!b || children.docs.length > WEDDING_CHECKOUT_LIMIT) throw Error("Incomplete manifest");
    const preparation = b.preparationState === "uncertain";
    let affected = 0, expired = 0, oldest = now;
    let conflicted = false;
    // Track failure identities, not counts. A replacement failure can leave
    // the affected count unchanged. Resolving a sibling must not send an alert.
    const failures: string[] = [];
    let newFailure = false;
    for (const doc of children.docs) {
      const d = doc.data();
      const state = d.state ?? d.status;
      const until = d.leaseExpiresAt || Number(d.dispatchStartedAt || 0) + 5 * MINUTE;
      const stale = state === "dispatching" && !(Number.isFinite(until) && until > now);
      if (stale) {
        // The lease and version were read in this transaction. A concurrent
        // acceptance forces a reread before this transition can commit.
        recordExpiredClaim(db,tx,d,now);
        tx.update(doc.ref, {
          ...clearedClaim,
          state: "quarantined", status: "quarantined", outcome: "unknown",
          dueAt: null, leaseExpiresAt: null, updatedAt: now, stateVersion: Number(d.stateVersion || 0) + 1,
          error: "Submission lease expired. Confirm supplier outcome before taking action.",
          diagnostic: supplierDiagnostic("delivery", "lease_expired", time(d.dispatchStartedAt,now), null, Number(d.attempts || 0), now),
        });
        expired++;
      }
      const conflict = d.refundConflict === true || !!d.lateAcceptedOrderId || d.statusReadState === "conflict";
      conflicted ||= conflict;
      if (stale || conflict || state === "quarantined") {
        const signal = createHash("sha256").update(JSON.stringify([
          doc.id, d.fence, d.attempts, d.refundConflict === true, d.lateAcceptedOrderId ?? null, ...(d.statusReadState === "conflict" ? ["ownership"] : []),
        ])).digest("hex");
        failures.push(signal);
        // Initialize old open tasks without re-alerting for the original incident.
        if (Array.isArray(previous?.failures) ? !previous.failures.includes(signal) :
            stale || conflict || Number(d.attempts) > 1) newFailure = true;
      }
      if (stale || (state === "dispatching" && d.reissueAttempt === true) || conflict || state === "quarantined" || (preparation && ["pending", "held", "retry"].includes(state))) {
        affected++;
        oldest = Math.min(oldest, time(stale ? d.dispatchStartedAt : d.updatedAt, time(b.settledAt, now)));
      }
    }
    if (conflicted && ["complete", "partial", "queued", "dispatching"].includes(b.dispatchStatus)) {
      tx.update(batch,{dispatchStatus:"checking",dispatchEligibleAt:null,updatedAt:now});
    } else if (expired && ["dispatching", "queued", "complete"].includes(b.dispatchStatus)) {
      // Never release a hold. Preserve pending siblings' existing eligibility.
      const pending = children.docs.some(d => ["pending","retry"].includes(d.data().state ?? d.data().status));
      tx.update(batch, {dispatchStatus: pending ? "partial" : "checking", updatedAt: now});
    }
    if (!affected && !preparation) {
      if (previous?.open || previous?.dirty) {
        if (!children.docs.length || (b.quote?.count && children.docs.length !== b.quote.count))
          throw Error("Cannot clear incomplete manifest");
        tx.update(task, {open:false, dirty:false, affected:0, closedAt:now});
        if (previous.incidentId) tx.update(db.collection("system_incidents").doc(previous.incidentId),
          {resolved:true, resolvedAt:now, lifecycleStatus:"resolved"});
      }
      return null;
    }
    const ongoing = previous?.open === true;
    const episode = ongoing ? previous.episode : randomUUID();
    const incidentId = ongoing ? previous.incidentId ?? null : null;
    const alert = ongoing ? previous.alert : "pending";
    const generation = ongoing ? Number(previous.alertGeneration || 0) + (newFailure ? 1 : 0) : 0;
    const send = newFailure || (!["verified","suppressed"].includes(alert) && (!ongoing || previous.nextAlertAt <= now));
    const claim = send ? randomUUID() : null;
    const since = ongoing ? Math.min(previous.since, oldest) : oldest;
    tx.set(task, {
      open:true, dirty:false, episode, since, affected, preparation, incidentId, failures, alertGeneration:generation,
      founder:b.founderTest === true || b.isFounderTest === true, checkedAt:now,
      ...(send ? {claim, alert:"sending", nextAlertAt: now + 5 * MINUTE} : {}),
    }, {merge:true});
    if (incidentId && (newFailure || previous?.affected !== affected))
      tx.update(db.collection("system_incidents").doc(incidentId), {"metadata.affected":affected, lastSeenAt:now});
    return claim ? {claim, incidentId, episode, affected, preparation, generation} : null;
  });
}

async function reconcileOne(id: string, now: number) {
  const job = await inspectBatch(id, now);
  if (!job) return;
  const task = reviews().doc(id);
  const groupingKey = "studio-review/" + createHash("sha256").update(id + "/" + job.episode).digest("hex");
  const incidentId = job.incidentId ?? await logIncident({
    type:"HANDWRYTTEN", category:"OPERATOR_ACTION", severity:"error", deferAlert:true,
    summary: job.preparation ? "Studio card preparation needs review." : "Studio submission needs confirmation. Do not resend.",
    technicalDetails: "Affected envelopes at detection: " + job.affected + ". Open the studio review queue in Admin.",
    metadata:{ groupingKey, operationId:groupingKey, affected:job.affected },
  });
  const claimed = await db.runTransaction(async tx => {
    const current = (await tx.get(task)).data();
    if (!current?.open || current.claim !== job.claim) return false;
    tx.update(task, {incidentId});
    return true;
  });
  if (!claimed) return;
  const alert = await deliverReviewAlert(incidentId,job.generation).catch(() => "failed");
  await db.runTransaction(async tx => {
    const current = (await tx.get(task)).data();
    if (current?.open && current.claim === job.claim) {
      tx.update(task, {alert, claim:null, nextAlertAt:now + 15 * MINUTE});
      tx.update(db.collection("system_incidents").doc(incidentId), {
        alertDelivery:alert, alertGeneration:job.generation,
        ...(alert === "verified" ? {alertDeliveredAt:now} : {}),
      });
    }
  });
}

// Scan the full parent namespace over successive passes, including legacy
// status-only children. Dirty signals and open items have independent budgets.
export async function sweepWeddingReviews(now = Date.now()) {
  const ref = checkpoint();
  try {
    const before = (await ref.get()).data() ?? {};
    const page = async (source: FirebaseFirestore.Query, after?: string) => {
      const q = source.orderBy("__name__").select().limit(PAGE + 1);
      const result = await (after ? q.startAfter(after) : q).get();
      const ids = result.docs.slice(0,PAGE).map(doc => doc.id);
      return {ids, cursor:result.docs.length > PAGE ? ids[PAGE-1] : null};
    };
    const [history, active, dirty] = await Promise.all([
      page(db.collection("weddingBatches"), before.cursor),
      page(reviews().where("open","==",true), before.activeCursor),
      page(reviews().where("dirty","==",true), before.dirtyCursor),
    ]);
    const ids = new Set([...dirty.ids,...active.ids,...history.ids]);
    let failed = 0;
    for (const id of ids) {
      try { await reconcileOne(id,now); } catch { failed++; }
    }
    const incomplete = Boolean(failed || before.cycleFailed);
    await ref.set({cursor:history.cursor, activeCursor:active.cursor, dirtyCursor:dirty.cursor,
      checkedAt:now, failed:incomplete, cycleFailed:!!history.cursor && incomplete,
      ...(!history.cursor && !incomplete ? {completedAt:now} : {})}, {merge:true});
    return {scanned:ids.size, failed, complete:!history.cursor && !incomplete};
  } catch {
    await ref.set({checkedAt:now, failed:true, cycleFailed:true},{merge:true}).catch(() => {});
    throw Error("Studio review scan unavailable");
  }
}

export async function listWeddingReviews(after?: string) {
  const q = reviews().where("open","==",true).orderBy("__name__").limit(41);
  const [state, items] = await Promise.all([checkpoint().get(), (after ? q.startAfter(after) : q).get()]);
  const scan = state.data();
  return {
    checkedAt:scan?.checkedAt ?? null, completedAt:scan?.completedAt ?? null,
    incomplete:!scan?.completedAt || !!scan.failed || Date.now() - scan.checkedAt > 30 * MINUTE,
    next:items.docs.length > 40 ? items.docs[39].id : null,
    rows:items.docs.slice(0,40).map(doc => {
      const r = doc.data();
      return {batchId:doc.id, affected:r.affected, since:r.since, alert:r.alert, founder:r.founder,
        preparation:r.preparation, incidentId:r.incidentId, pending:r.dirty === true};
    }),
  };
}

// Do not echo older free-text errors, supplier bodies, or contact details.
const allowedReasons = new Set(["environment_blocked","credentials_missing","validation_failed","authentication_denied",
  "billing_ambiguous","systemic_ambiguous","unreadable_response","missing_id","unknown_response","network_error",
  "preparation_failed","lease_expired","snapshot_mismatch","late_acceptance"]);
function diagnosis(value: FirebaseFirestore.DocumentData | undefined) {
  if (!value || value.version !== 1 || !allowedReasons.has(value.reason) ||
    !["delivery","logo_upload","card_creation","preparation_other"].includes(value.stage)) return null;
  const code = value.statusCode;
  return [value.stage.replaceAll("_"," "),value.reason.replaceAll("_"," "),
    Number.isInteger(code) && code >= 100 && code <= 599 ? "HTTP " + code : "no HTTP code"].join(" · ");
}

export async function weddingReviewDetail(id: string) {
  const ref = db.collection("weddingBatches").doc(id);
  const [parent, children, enabled] = await Promise.all([
    ref.get(), ref.collection("deliveries").select("ordinal","state","status","diagnostic","attempts","refundConflict",
      "fence","stateVersion","supplierOrderId","statusReadState","lateAcceptedOrderId","reissuePending","reissueExpiresAt").limit(WEDDING_CHECKOUT_LIMIT+1).get(),
    reissuesAvailable(),
  ]);
  if (!parent.exists || children.docs.length > WEDDING_CHECKOUT_LIMIT) throw Error("Review unavailable");
  const b = parent.data()!;
  return {
    preparation:b.preparationState === "uncertain" ? diagnosis(b.preparationDiagnostic) ?? "Details unavailable" : null,
    cards:children.docs.map(doc => {
      const d = doc.data(), status = d.state ?? d.status;
      return {
        ...(enabled && status === "quarantined" && !d.refundConflict && !d.supplierOrderId && !d.lateAcceptedOrderId
          ? {reissue:{batchId:id,householdId:doc.id,stateVersion:d.stateVersion,fence:d.fence,
              ordinal:d.ordinal,attempts:d.attempts},pending:d.reissuePending ?? null,expiresAt:d.reissueExpiresAt ?? null} : {}),
        ordinal:Number(d.ordinal) || 0, attempts:Number(d.attempts) || 0,
        status:["held","pending","retry","accepted","mailed","refunded","dispatching","quarantined","rejected"].includes(status) ? String(status) : "unknown",
        diagnostic:d.statusReadState === "conflict" ? "Verify supplier ownership and payment before proceeding" : d.refundConflict === true ? "Refund conflict · review both records" : d.lateAcceptedOrderId ? "Supplier acceptance conflict · verify before proceeding" : diagnosis(d.diagnostic),
      };
    }).sort((a,b) => a.ordinal - b.ordinal),
  };
}
