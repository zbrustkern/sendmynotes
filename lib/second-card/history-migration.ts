import { firestoreDb, getOrdersCollection } from "../firebase-admin";
import { getSenderKey } from "../post-purchase/preferences";
import { historyCandidates, historyControl, historyKeys, historyRows, keyStamp, paidForHistory, paidRepeats, scopeForRuntime } from "./history";
import { legacyHistoryDecision } from "./history-legacy";
import { otherPaidOrder, restrictedSource, sourceBuyerEmail, validOrderId, type SecondCardScope, type SourceOrder } from "./policy";
import type { FinancialFactRecord } from "../contracts/admin-overhaul";

// 64 production and 44 staging parents at inventory. This rebuild is one serializable unit,
// so an interruption can restart from the beginning without partial rows or a stale cutover.
const MAX_ORDERS = 150;
const orderFields = ["id", "stripePaymentId", "amountInCents", "finalAmountInCents", "quote.totalCents", "paymentMode",
  "paymentMethod", "status", "origin", "isTest", "isFounderTest", "isComp", "isRedacted", "purchaseMeasurement.verifiedAt",
  "customerEmail", "userId", "postPurchaseSenderKey", "contactPolicyVersion", "contactEmailChoice", "contactEmailSyncStatus",
  "attribution.gpc", "attribution.optOut", "attribution.attributionV2.firstObservedMissingReason",
  "attribution.attributionV2.currentSessionMissingReason", "secondCardSourceOrderId"];
type Tx = FirebaseFirestore.Transaction;
type Mode = "dry-run" | "apply" | "verify" | "enable" | "rollback";
type Repair = { order?: SourceOrder; deletedOwner?: string };

function matchesLegacy(source: SourceOrder, prior: SourceOrder) {
  if (source.userId && source.userId === prior.userId) return true;
  const email = sourceBuyerEmail(source);
  if (!email) return false;
  if (sourceBuyerEmail(prior) === email || prior.customerEmail === email || prior.customerEmail === source.customerEmail) return true;
  try { return prior.postPurchaseSenderKey === getSenderKey(email); } catch { return false; }
}

export async function reconcileHistory(tx: Tx, scope: SecondCardScope, mode: Mode, repair?: Repair) {
  const control = historyControl(scope);
  const config = (await tx.get(control)).data();
  if (mode === "rollback") {
    tx.set(control, { reader: "legacy", rolledBackAt: Date.now() }, { merge: true });
    return { reader: "legacy" };
  }
  const stamp = keyStamp(scope);
  const [parents, existing, privacy, repeats] = await Promise.all([
    tx.get(getOrdersCollection().orderBy("__name__").limit(MAX_ORDERS + 1).select(...orderFields)),
    tx.get(historyRows(scope).limit(420)),
    tx.get(firestoreDb.collection("account_privacy_requests").where("kind", "==", "deletion").select("ownerUid").limit(MAX_ORDERS + 1)),
    tx.get(paidRepeats(scope).limit(MAX_ORDERS + 1)),
  ]);
  if (parents.size > MAX_ORDERS || privacy.size > MAX_ORDERS || repeats.size > MAX_ORDERS || existing.size >= 420) {
    throw new Error("Paid-history inventory exceeds the bounded migration size.");
  }
  const orders = parents.docs.map(doc => repair?.order?.id === doc.id ? repair.order : { ...doc.data(), id: doc.id } as SourceOrder);
  if (repair?.order && !orders.some(order => order.id === repair.order!.id)) orders.push(repair.order);
  const deleted = new Set(privacy.docs.map(doc => doc.data().ownerUid));
  if (repair?.deletedOwner) deleted.add(repair.deletedOwner);
  const pis = [...new Set(orders.map(o => o.stripePaymentId).filter((id): id is string => !!id && !id.includes("/")))];
  const caps = await Promise.all(pis.map(id => tx.get(firestoreDb.collection("financial_facts").doc("fact_cap_" + id))));
  const facts = new Map(pis.map((id, i) => [id, caps[i].data() as FinancialFactRecord | undefined]));
  const expected = new Map<string, string[]>();
  const completed = new Set<string>();
  const excluded: SourceOrder[] = [];
  const candidates: { order: SourceOrder; keys: string[]; early: boolean }[] = [];
  const counts = { orders: orders.length, paid: 0, candidates: 0, skipped: 0, omittedOrPrivate: 0, ambiguous: 0, identities: 0,
    staleOrMissing: 0, sampled: 0, saturationCorrections: 0, privacyCorrections: 0, captureTimingCorrections: 0, unexplained: 0 };
  for (const order of orders) {
    if (validOrderId(order.secondCardSourceOrderId) && order.purchaseMeasurement?.verifiedAt) completed.add(order.secondCardSourceOrderId);
    if (!paidForHistory(order, scope, facts.get(order.stripePaymentId || ""))) { counts.skipped++; continue; }
    counts.paid++;
    if (!order.status && !order.purchaseMeasurement?.verifiedAt && !facts.get(order.stripePaymentId || "")) counts.ambiguous++;
    const keys = deleted.has(order.userId) ? [] : historyKeys(order, scope);
    if (!keys.length) { counts.omittedOrPrivate++; excluded.push(order); continue; }
    // A legacy address and persisted key can disagree. Do not guess which contact is authoritative.
    if (!order.contactPolicyVersion && order.postPurchaseSenderKey && sourceBuyerEmail(order) &&
        getSenderKey(sourceBuyerEmail(order)) !== order.postPurchaseSenderKey) counts.ambiguous++;
    candidates.push({order, keys, early: !otherPaidOrder(order, scope)});
    if (order.contactEmailChoice === "omitted" || !sourceBuyerEmail(order) || restrictedSource(order)) excluded.push(order);
    for (const key of keys) expected.set(key, historyCandidates([...(expected.get(key) ?? []), order.id]));
  }
  counts.candidates = candidates.length;
  counts.identities = expected.size;
  if (!repair) {
    for (const {order, keys} of candidates) {
      if (!sourceBuyerEmail(order) && !order.userId) continue; // A legacy key alone cannot request an invitation.
      const legacy = await legacyHistoryDecision(tx, order, scope);
      const indexed = keys.some(key => expected.get(key)!.some(id => id !== order.id));
      counts.sampled++;
      if ((legacy.repeat || legacy.saturated) === indexed) continue;
      if (legacy.saturated && !legacy.repeat && !indexed) counts.saturationCorrections++;
      else if (!indexed && excluded.some(prior => prior.id !== order.id && matchesLegacy(order, prior))) counts.privacyCorrections++;
      else if (indexed && candidates.some(prior => prior.early && prior.order.id !== order.id && prior.keys.some(key => keys.includes(key)))) counts.captureTimingCorrections++;
      else counts.unexplained++;
    }
  }
  const writes: (() => void)[] = [];
  const seen = new Set<string>();
  for (const doc of existing.docs) {
    seen.add(doc.id);
    const orderIds = expected.get(doc.id);
    if (!orderIds) writes.push(() => tx.delete(doc.ref));
    else if (JSON.stringify(orderIds) !== JSON.stringify(doc.data().orderIds)) writes.push(() => tx.set(doc.ref, {orderIds}));
  }
  for (const [key, orderIds] of expected) {
    if (!seen.has(key)) writes.push(() => tx.set(historyRows(scope).doc(key), {orderIds}));
  }
  const oldRepeats = new Set(repeats.docs.map(doc => doc.id));
  for (const doc of repeats.docs) if (!completed.has(doc.id)) writes.push(() => tx.delete(doc.ref));
  for (const id of completed) if (!oldRepeats.has(id)) writes.push(() => tx.set(paidRepeats(scope).doc(id), {completed:true}));
  counts.staleOrMissing = writes.length;
  if (writes.length >= 490) throw new Error("Paid-history repair exceeds the transaction write bound.");
  if (mode === "apply") {
    for (const write of writes) write();
    tx.set(control, { complete: (!repair || config?.complete === true && config.keyStamp === stamp) && !counts.ambiguous && !counts.unexplained, keyStamp: stamp, reconciledAt: Date.now(), counts }, {merge: true});
  }
  if (mode === "enable") {
    if (counts.unexplained || counts.ambiguous || writes.length || !config?.complete || config.keyStamp !== stamp) {
      throw new Error("Paid-history verification incomplete. Reconcile before cutover.");
    }
    tx.set(control, { reader: "indexed", enabledAt: Date.now(), counts }, { merge: true });
  }
  return {reader: mode === "enable" ? "indexed" : config?.reader ?? "legacy", ...counts};
}

export async function runHistoryMigration(mode: Mode) {
  const scope = scopeForRuntime();
  if (!scope) throw new Error("Unsupported history environment.");
  return firestoreDb.runTransaction(tx => reconcileHistory(tx, scope, mode));
}

// Rebuild only on an actual paid-identity reversal. The third purchase may have been
// truncated from both representatives, so simply removing one ID from a row is unsafe.
export async function repairChangedOrder(tx: Tx, before: SourceOrder, after: SourceOrder) {
  const scope = scopeForRuntime();
  if (!scope) return;
  if (otherPaidOrder(before, scope) && otherPaidOrder(after, scope)) {
    try { if (JSON.stringify(historyKeys(before, scope)) === JSON.stringify(historyKeys(after, scope))) return; }
    catch { /* The repair below can invalidate affected rows without deriving an identity. */ }
  }
  const pi = before.stripePaymentId || after.stripePaymentId;
  const capture = pi && !pi.includes("/") ? (await tx.get(firestoreDb.collection("financial_facts").doc("fact_cap_" + pi))).data() as FinancialFactRecord : undefined;
  const priorPaid = paidForHistory(before, scope, capture);
  const nextPaid = paidForHistory(after, scope, capture);
  if (!priorPaid && !nextPaid) return;
  try {
    const priorKeys = priorPaid ? historyKeys(before, scope) : [];
    const nextKeys = nextPaid ? historyKeys(after, scope) : [];
    if (JSON.stringify(priorKeys) === JSON.stringify(nextKeys)) return;
  } catch { /* Repair can invalidate affected documents using their order ID even when keys are unavailable. */ }
  await repairOrInvalidate(tx, scope, {order: after}, [before.id]);
}

export async function repairDeletedOwner(tx: Tx, uid: string) {
  const scope = scopeForRuntime();
  if (!scope) return;
  const parents = await tx.get(getOrdersCollection().where("userId", "==", uid).select("userId"));
  if (!parents.empty) await repairOrInvalidate(tx, scope, {deletedOwner: uid}, parents.docs.map(doc => doc.id));
}

async function repairOrInvalidate(tx: Tx, scope: SecondCardScope, repair: Repair, priorIds: string[]) {
  try {
    await reconcileHistory(tx, scope, "apply", repair);
  } catch (error) {
    // Ordinary service and privacy changes still proceed if a larger census or a key rotation needs review.
    if (!(error instanceof Error) || !/migration size|transaction write bound|key unavailable|sender HMAC key|sender-key version/i.test(error.message)) throw error;
    const rows = await Promise.all(priorIds.map(id => tx.get(historyRows(scope).where("orderIds", "array-contains", id))));
    const remove = new Set(rows.flatMap(page => page.docs.map(doc => doc.id)));
    for (const key of remove) tx.delete(historyRows(scope).doc(key));
    tx.set(historyControl(scope), { complete: false }, { merge: true });
  }
}
