import { firestoreDb } from "../firebase-admin";
import { readBoundedQuery } from "../bounded-admin-read";
import { FINANCIAL_FACTS_COLLECTION } from "../financial-ledger";
import { REPORT_PRIVATE_COLLECTION_PATH } from "../admin-measurement-reconciliation";
import { summarizePilot, type PilotReview, type PilotFact, type PilotParent, type PilotScope, type PilotSession } from "./report";

export async function readPilotReport(scope: PilotScope) {
  const [s, o, reviewSnapshot] = await Promise.all([
    readBoundedQuery(firestoreDb.collection("second_card_sessions").where("scope", "==", scope).select("mode","scope","viewedAt","clickedAt")),
    readBoundedQuery(firestoreDb.collection("orders").orderBy("secondCardSourceOrderId").select("secondCardSourceOrderId","secondCardMode","stripePaymentId","amountInCents","isRedacted","isFounderTest","isComp","refundedAmountInCents","refundStatus","disputeStatus")),
    scope === "live" ? readBoundedQuery(firestoreDb.collection(REPORT_PRIVATE_COLLECTION_PATH + "/report_production/current")
      .select("orderId","classification","paymentIntentId","amountInCents","currency","liveMode","refundStatus","refundedAmountInCents","disputeStatus")) : null,
  ]);
  const sessions: PilotSession[] = s.docs.map(d => ({...d.data(), id:d.id}));
  const parents: PilotParent[] = o.docs.map(d => ({...d.data(), id:d.id}));
  const ids = new Set(sessions.map(s => s.id));
  const linked = parents.filter(o => ids.has(o.secondCardSourceOrderId));
  const facts: PilotFact[] = [];
  for (let index = 0; index < linked.length; index += 30) {
    const chunk = linked.slice(index, index+30).map(o => o.id);
    const group = await readBoundedQuery(firestoreDb.collection(FINANCIAL_FACTS_COLLECTION).where("orderId", "in", chunk)
      .select("orderId","provider","providerObjectId","factType","livemode","commercialKind","currency","amountCents","providerRefundStatus","paymentIntentId"), 300);
    facts.push(...group.docs.map(d => d.data()));
  }
  const reviews: PilotReview[] = reviewSnapshot?.docs.map(d => d.data()) || [];
  return summarizePilot(sessions, linked, facts, scope, reviews);
}
