import { createHmac } from "node:crypto";
import { firestoreDb, getOrdersCollection } from "../firebase-admin";
import { getSenderKey } from "../post-purchase/preferences";
import { promotionSecret } from "../promotions-v2-store";
import { otherPaidOrder, restrictedSource, sourceBuyerEmail, type SecondCardScope, type SourceOrder } from "./policy";

export function scopeForRuntime(): SecondCardScope | null {
  let configuredProject: string | undefined;
  try { configuredProject = JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId; } catch { /* Config may be a path. */ }
  const project = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT ||
    configuredProject || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (project === "sendmynotes-staging" && process.env.STAGING_REVIEW_ONLY === "true") return "staging_test";
  return project === "sendmynotes-2a417" ? "live" : null;
}

export const historyControl = (scope: SecondCardScope) => firestoreDb.collection("second_card_paid_history").doc(scope);
export const historyRows = (scope: SecondCardScope) => historyControl(scope).collection("identities");
export const paidRepeats = (scope: SecondCardScope) => historyControl(scope).collection("completed_repeats");
type Tx = FirebaseFirestore.Transaction;
type Capture = { factType: string; provider: string; providerObjectId: string; orderId?: string; currency: string; amountCents: number; livemode: boolean };

function digest(scope: SecondCardScope, identity: string) {
  const secret = promotionSecret("second-card-paid-history-v1");
  if (!secret) throw new Error("Paid-history key unavailable.");
  return createHmac("sha256", secret).update(scope + ":" + identity).digest("hex");
}

function senderKey(email: string) {
  if (!process.env.POST_PURCHASE_SENDER_HMAC_KEY && process.env.NODE_ENV === "test") return "test-only:" + email;
  return getSenderKey(email);
}

// Both secrets participate in the namespace. A rotated or incorrectly configured reader fails closed.
export const keyStamp = (scope: SecondCardScope) => digest(scope, "version:" + senderKey("history-version@example.invalid"));

export function historyKeys(order: SourceOrder, scope: SecondCardScope) {
  if (restrictedSource(order)) return [];
  const keys = new Set<string>();
  const email = sourceBuyerEmail(order);
  const usableEmail = email && !/^(anonymous|guest|redacted|deleted|no-?reply|no-?email|placeholder)@/i.test(email);
  if (usableEmail) keys.add(digest(scope, "sender:" + senderKey(email)));
  // Only legacy contacts predate explicit omission and synchronization. Never resurrect a suppressed address.
  if (!order.contactPolicyVersion && !order.contactEmailChoice && /^v[1-9]\d*_[a-f0-9]{64}$/.test(order.postPurchaseSenderKey || "")) {
    keys.add(digest(scope, "sender:" + order.postPurchaseSenderKey));
  }
  if (order.userId) keys.add(digest(scope, "account:" + order.userId));
  return [...keys].sort();
}

export function historyCandidates(ids: string[]) {
  return [...new Set(ids)].sort().slice(0, 2);
}

export function paidForHistory(order: SourceOrder, scope: SecondCardScope, fact?: Capture) {
  if (otherPaidOrder(order, scope)) return true;
  // Capture may commit before status/measurement. Only an exact bound Stripe capture bridges that interval.
  if (!fact || fact.factType !== "capture" || fact.provider !== "stripe" || fact.orderId !== order.id ||
      fact.providerObjectId !== order.stripePaymentId || fact.livemode !== (scope === "live") ||
      fact.currency !== "usd" || fact.amountCents <= 0 || fact.amountCents !== (order.quote?.totalCents ?? order.finalAmountInCents ?? order.amountInCents)) return false;
  return otherPaidOrder({ ...order, status: "PAYMENT_RECEIVED", paymentMode: order.paymentMode ?? (fact.livemode ? "live" : "stripe_test") }, scope);
}

export async function ownerDeleted(tx: Tx, uid?: string) {
  if (!uid) return false;
  const snapshot = await tx.get(firestoreDb.collection("account_privacy_requests")
    .where("ownerUid", "==", uid).where("kind", "==", "deletion").select("kind").limit(1));
  return !snapshot.empty;
}

// Used in the same transaction as the immutable fact, including webhook/confirmation replay.
export async function indexCapture(tx: Tx, fact: Capture) {
  const scope = scopeForRuntime();
  if (!scope || !fact.orderId || fact.orderId.includes("/") || fact.livemode !== (scope === "live")) return;
  const order = (await tx.get(getOrdersCollection().doc(fact.orderId))).data() as SourceOrder | undefined;
  if (!order || !paidForHistory(order, scope, fact) || await ownerDeleted(tx, order.userId)) return;
  const control = historyControl(scope);
  const reconciled = (await tx.get(control)).data();
  let keys: string[];
  try {
    if (reconciled?.complete && reconciled.keyStamp !== keyStamp(scope)) {
      // A rolling revision with a different secret must also fence readers still using the old secret.
      tx.set(control, { complete: false }, { merge: true });
      return;
    }
    keys = historyKeys(order, scope);
  }
  catch {
    tx.set(historyControl(scope), { complete: false }, { merge: true });
    return;
  }
  const rows = await Promise.all(keys.map(key => tx.get(historyRows(scope).doc(key))));
  if (rows.some(row => row.exists && !validCandidates(row.data()?.orderIds))) {
    tx.set(historyControl(scope), { complete: false }, { merge: true });
    return;
  }
  for (const row of rows) {
    const old = row.data()?.orderIds as string[] | undefined;
    const orderIds = historyCandidates([...(old ?? []), order.id]);
    if (JSON.stringify(orderIds) !== JSON.stringify(old)) tx.set(row.ref, { orderIds });
  }
}

function validCandidates(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 2 && value.every(id => typeof id === "string" && id.length > 0);
}

// null selects the reversible legacy path. Partial coverage or configuration drift cannot issue a grant.
export async function indexedHistoryDenies(tx: Tx, order: SourceOrder, scope: SecondCardScope): Promise<boolean | null> {
  const config = (await tx.get(historyControl(scope))).data();
  if (config?.reader !== "indexed") return null;
  if (!config.complete) return true;
  try { if (config.keyStamp !== keyStamp(scope)) return true; }
  catch { return true; }
  const keys = historyKeys(order, scope);
  const rows = await Promise.all(keys.map(key => tx.get(historyRows(scope).doc(key))));
  return !keys.length || rows.some(row => row.exists && (!validCandidates(row.data()?.orderIds) ||
    row.data()!.orderIds.some((id: string) => id !== order.id)));
}
