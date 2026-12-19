import { randomUUID } from "node:crypto";
import { firestoreDb, isFirestoreMock } from "./firebase-admin";
import { resolvePaymentMode } from "./payment-mode";
import { getStripeClient } from "./stripe";

const DAY = 86400000;
const MAX_ATTEMPTS = 6;
const validIntent = (id: string) => /^pi_[\w-]{1,160}$/.test(id);
const validCharge = (id: string) => /^ch_[\w-]{1,160}$/.test(id);
const fees = () => firestoreDb.collection("stripe_fee_retries");
const facts = () => firestoreDb.collection("financial_facts");
const options = {timeout: 2000, maxNetworkRetries: 0};

function sameMode(live: boolean) {
  if (isFirestoreMock && process.env.NODE_ENV === "test") return live === false;
  const mode = resolvePaymentMode();
  return mode === (live ? "live" : "stripe_test");
}

// Only retrieve evidence. A fee record cannot authorize a charge or any fulfillment.
export async function recordCaptureFee(intentId: string, chargeId: string | null, live: boolean) {
  if (!validIntent(intentId) || !sameMode(live)) return "invalid";
  const ref = facts().doc("fact_cap_" + intentId);
  const capture = (await ref.get()).data();
  if (!capture) return "retry";
  if (capture.livemode !== live || capture.currency !== "usd" || capture.factType !== "capture" ||
      capture.provider !== "stripe" || capture.providerObjectId !== intentId) return "invalid";
  if (capture.stripeFeeCents != null) return "done";
  if (!chargeId) {
    const intent = await getStripeClient().paymentIntents.retrieve(intentId, {}, options);
    if (intent.id !== intentId || intent.livemode !== live || intent.status !== "succeeded" ||
        intent.currency !== "usd" || intent.amount_received !== capture.amountCents) return "invalid";
    chargeId = typeof intent.latest_charge === "string" ? intent.latest_charge : intent.latest_charge?.id ?? null;
    if (!chargeId) return "retry";
  }
  if (!validCharge(chargeId)) return "invalid";
  const charge = await getStripeClient().charges.retrieve(chargeId, {expand:["balance_transaction"]}, options);
  const balance = charge.balance_transaction;
  if (charge.id !== chargeId || charge.payment_intent !== intentId || charge.livemode !== live ||
      charge.currency !== "usd" || !charge.paid || !charge.captured || charge.status !== "succeeded" ||
      charge.amount_captured !== capture.amountCents) return "invalid";
  if (!balance || typeof balance === "string") return "retry";
  if (balance.currency !== "usd" || balance.source !== chargeId ||
      balance.amount !== capture.amountCents || !Number.isSafeInteger(balance.fee) || balance.fee < 0 ||
      balance.net !== balance.amount - balance.fee) return "invalid";
  return firestoreDb.runTransaction(async tx => {
    const current = (await tx.get(ref)).data();
    if (!current || current.factType !== "capture" || current.provider !== "stripe" ||
        current.providerObjectId !== intentId || current.currency !== "usd" ||
        current.livemode !== live || current.amountCents !== balance.amount) return "invalid";
    if (current.stripeFeeCents == null) tx.update(ref, {stripeFeeCents: balance.fee, netRevenueCents: balance.net});
    else if (current.stripeFeeCents !== balance.fee) return "invalid";
    return "done";
  });
}

// Scheduling is outside the financial transaction. Duplicates never reset a lease,
// retry budget or backoff. All checkout paths converge at the capture ledger.
export async function queueCaptureFee(intentId: string, live: boolean, chargeId: string | null = null) {
  if (!validIntent(intentId) || (chargeId && !validCharge(chargeId)) || !sameMode(live)) return;
  const ref = fees().doc(intentId);
  await firestoreDb.runTransaction(async tx => {
    const old = (await tx.get(ref)).data();
    if (old) {
      if (old.live === live && !old.chargeId && chargeId) tx.update(ref, {chargeId});
      return;
    }
    const now = Date.now();
    tx.create(ref, {live, chargeId, createdAt:now, nextRetryAt:now, expiresAt:now+3*DAY, attempts:0});
  });
}

export async function observeChargeFee(intentId: string, chargeId: string, live: boolean) {
  try {
    const result = await recordCaptureFee(intentId, chargeId, live);
    if (result === "done") return;
    if (result === "invalid") {
      console.warn("Fee evidence rejected");
      return;
    }
  } catch { console.warn("Fee lookup deferred"); }
  await queueCaptureFee(intentId, live, chargeId).catch(() => console.warn("Fee enqueue failed"));
}

// No capture or order writes except filling verified fee fields. A lease also
// serves as the next due time, so a worker crash cannot strand an item.
export async function drainCaptureFees(live: boolean, now = Date.now()) {
  if (!sameMode(live)) throw Error("Fee mode unavailable");
  const result = {attempted:0, done:0, deferred:0, exhausted:0, cleaned:0, oldestAgeMs:0};
  const expired = await fees().where("expiresAt","<=",now).limit(25).get();
  for (const doc of expired.docs) {
    await firestoreDb.runTransaction(async tx => {
      const current = (await tx.get(doc.ref)).data();
      if (current?.live === live && current.expiresAt <= now) tx.delete(doc.ref);
    });
    result.cleaned++;
  }
  const due = await fees().where("nextRetryAt","<=",now).orderBy("nextRetryAt").limit(6).get();
  for (const doc of due.docs) {
    const lease = randomUUID();
    const claim = await firestoreDb.runTransaction(async tx => {
      const item = (await tx.get(doc.ref)).data();
      if (!item || item.live !== live || item.expiresAt <= now || item.nextRetryAt > now) return;
      if (item.attempts >= MAX_ATTEMPTS) {
        tx.update(doc.ref,{nextRetryAt:item.expiresAt, exhausted:true});
        return;
      }
      tx.update(doc.ref,{lease, nextRetryAt:now+60000, attempts:item.attempts+1});
      return item;
    });
    if (!claim) continue;
    result.attempted++;
    result.oldestAgeMs = Math.max(result.oldestAgeMs, now-claim.createdAt);
    const outcome = await recordCaptureFee(doc.id,claim.chargeId,live).catch(() => "retry");
    const exhausted = outcome === "invalid" || claim.attempts+1 >= MAX_ATTEMPTS;
    await firestoreDb.runTransaction(async tx => {
      if ((await tx.get(doc.ref)).data()?.lease !== lease) return;
      if (outcome === "done") tx.delete(doc.ref);
      else tx.update(doc.ref,{lease:null, exhausted,
        nextRetryAt:exhausted ? claim.expiresAt : now + 60000 * 4 ** claim.attempts});
    });
    if (outcome === "done") result.done++;
    else if (exhausted) result.exhausted++;
    else result.deferred++;
  }
  if (result.exhausted) console.warn("Fee retries exhausted",result.exhausted);
  return result;
}

// Repair a failed enqueue using a bounded scan, without listing or exposing IDs.
export async function repairRecentFees(live: boolean, now = Date.now()) {
  if (!sameMode(live)) throw Error("Fee mode unavailable");
  const recent = await facts().where("recordedAt",">=",now-DAY).orderBy("recordedAt","desc").limit(50).get();
  let missing = 0;
  for (const d of recent.docs) {
    const f = d.data();
    if (f.factType !== "capture" || f.provider !== "stripe" || f.livemode !== live ||
        f.currency !== "usd" || f.stripeFeeCents != null || d.id !== "fact_cap_"+f.providerObjectId) continue;
    await queueCaptureFee(f.providerObjectId, live);
    missing++;
  }
  return missing;
}
