import type Stripe from "stripe";
import { firestoreDb } from "./firebase-admin";
import { FINANCIAL_FACTS_COLLECTION } from "./financial-ledger";
import { getStripeClient } from "./stripe";

// Only called for signed events. A balance transaction can arrive after settlement.
// Fill missing evidence once without changing classification or initiating any payment.
export async function recordCaptureFee(intentId: string, chargeId: string, live: boolean) {
  if (!/^pi_[\w-]+$/.test(intentId) || !/^ch_[\w-]+$/.test(chargeId)) return;
  const ref = firestoreDb.collection(FINANCIAL_FACTS_COLLECTION).doc("fact_cap_" + intentId);
  const capture = (await ref.get()).data();
  if (!capture || capture.stripeFeeCents != null || capture.livemode !== live ||
      capture.currency !== "usd" || capture.factType !== "capture" ||
      capture.provider !== "stripe" || capture.providerObjectId !== intentId) return;
  const charge = await getStripeClient().charges.retrieve(chargeId,
    {expand:["balance_transaction"]}, {timeout: 2000, maxNetworkRetries: 0});
  const balance = charge.balance_transaction;
  if (charge.id !== chargeId || charge.payment_intent !== intentId || charge.livemode !== live ||
      charge.currency !== "usd" || !charge.paid || !charge.captured || charge.status !== "succeeded" ||
      !balance || typeof balance === "string" || balance.currency !== "usd" ||
      balance.source !== chargeId || charge.amount_captured !== capture.amountCents ||
      balance.amount !== capture.amountCents || !Number.isSafeInteger(balance.fee) || balance.fee < 0 ||
      balance.net !== balance.amount - balance.fee) return;
  await firestoreDb.runTransaction(async tx => {
    const current = (await tx.get(ref)).data();
    if (!current || current.stripeFeeCents != null || current.factType !== "capture" ||
        current.provider !== "stripe" || current.providerObjectId !== intentId ||
        current.currency !== "usd" || current.livemode !== live || current.amountCents !== balance.amount) return;
    tx.update(ref, {stripeFeeCents: balance.fee, netRevenueCents: balance.net});
  });
}
