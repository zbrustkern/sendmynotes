import { WEDDING_CHECKOUT_LIMIT } from "../wedding-pricing";
import { createHash } from "node:crypto";
import { firestoreDb } from "../firebase-admin";
import { FINANCIAL_FACTS_COLLECTION } from "../financial-ledger";
import type { FinancialFactRecord } from "../contracts/admin-overhaul";
import { studioProfile, type StudioProfileId } from "./profiles";
import { STUDIO_RECEIPT_PATH, type MeasuredStudio } from "./measurement";
import { weddingReceiptMailingStatus } from "./receipt-status";

export const WEDDING_RECEIPT_PATH = STUDIO_RECEIPT_PATH;

export interface WeddingReceiptBatch {
  status?: string;
  buyerEmail?: string | null;
  projectId?: string;
  studioProfile?: MeasuredStudio | null;
  paymentMode?: string;
  paymentIntentId?: string | null;
  settledAt?: number;
  internationalCount?: number;
  capturedCents?: number;
  refundedCents?: number;
  pricingHold?: import("../large-order").PricingHold;
  dispatchStatus?: string | null;
  quote?: {
    count?: number;
    bands?: Array<{quantity: number; unitCents: number}>;
    mailingCents?: number;
    promotion?: {savingsCents: number};
  };
}

export interface WeddingReceiptAccess {
  batchId: string;
  profile: StudioProfileId | null;
  expiresAt: number;
  revokedAt: number | null;
}

export interface WeddingReceiptSummary {
  reference: string;
  studioLabel: string;
  studioPath: string | null;
  settledAt?: number;
  international?: boolean;
  cardCount: number;
  capturedCents: number;
  pricingDetails?: string[];
  refundedCents: number;
  mailingStatus: string | null;
  test: boolean;
}

export function weddingReceiptProfile(value: unknown): StudioProfileId | null {
  return value === "wedding" || value === "corporate" || value === "kids" ? value : null;
}

export function weddingReceiptHash(code: string) {
  return createHash("sha256").update(`smn:batch-receipt:${code}`).digest("hex");
}

// Receipts use only frozen amounts. Skip itemization for incomplete legacy quotes.
// Keep private line data, campaign references and delivery addresses out of summaries.
export function weddingPricingDetails(quote: WeddingReceiptBatch["quote"], capturedCents: number): string[] {
  const bands = quote?.bands;
  const mailing = quote?.mailingCents ?? 0;
  const savings = quote?.promotion?.savingsCents ?? 0;
  if (!Array.isArray(bands) || !bands.length ||
      ![mailing, savings].every(v => Number.isSafeInteger(v) && v >= 0) ||
      bands.some(b => !b || ![b.quantity, b.unitCents].every(v => Number.isSafeInteger(v) && v > 0)) ||
      bands.reduce((sum, b) => sum + b.quantity, 0) !== quote?.count ||
      bands.reduce((sum, b) => sum + b.quantity * b.unitCents, 0) + mailing - savings !== capturedCents) return [];
  const usd = (cents: number) => "$" + (cents / 100).toFixed(2);
  const details = bands.map(b => b.quantity + " × " + usd(b.unitCents) + " = " + usd(b.quantity * b.unitCents));
  if (mailing) details.push("International mailing +" + usd(mailing));
  if (savings) details.push("Offer savings −" + usd(savings));
  return details;
}

export function weddingReceiptSummary(
  batchId: string,
  batch: WeddingReceiptBatch,
  profile: StudioProfileId | null,
): WeddingReceiptSummary | null {
  const cardCount = batch.quote?.count;
  const capturedCents = batch.capturedCents;
  if (batch.status !== "held" || typeof cardCount !== "number" || !Number.isSafeInteger(cardCount) ||
      cardCount < 1 || cardCount > WEDDING_CHECKOUT_LIMIT || typeof capturedCents !== "number" ||
      !Number.isSafeInteger(capturedCents) || capturedCents <= 0) return null;
  const refundedCents = typeof batch.refundedCents === "number" && Number.isSafeInteger(batch.refundedCents)
    ? Math.min(capturedCents, Math.max(0, batch.refundedCents))
    : 0;
  return {
    reference: batchId.replace(/^wb_/, "").slice(0, 8).toUpperCase(),
    studioLabel: profile ? studioProfile(profile).label : "Card batch",
    studioPath: profile ? studioProfile(profile).path : null,
    cardCount,
    ...(batch.settledAt ? { settledAt: batch.settledAt } : {}),
    international: (batch.internationalCount ?? 0) > 0 || (batch.quote?.mailingCents ?? 0) > 0,
    capturedCents,
    pricingDetails: weddingPricingDetails(batch.quote, capturedCents),
    refundedCents,
    mailingStatus: refundedCents === capturedCents ? null : weddingReceiptMailingStatus(batch.dispatchStatus ?? (batch.pricingHold ? "pricing_hold" : null)),
    test: batch.paymentMode === "stripe_test",
  };
}

// Read processor refunds from the ledger so dashboard refunds require no local
// card allocation. A webhook can record a refund before the capture webhook.
export async function weddingReceiptSummaryWithRefunds(
  batchId: string,
  batch: WeddingReceiptBatch,
  profile: StudioProfileId | null,
  db: FirebaseFirestore.Firestore,
  tx?: FirebaseFirestore.Transaction,
): Promise<WeddingReceiptSummary | null> {
  const summary = weddingReceiptSummary(batchId, batch, profile);
  if (summary && summary.mailingStatus && batch.dispatchStatus === "complete") {
    const rows = db.collection("weddingBatches").doc(batchId).collection("deliveries")
      .select("state", "status", "refundConflict", "lateAcceptedOrderId", "statusReadState").limit(summary.cardCount + 1);
    const snapshot = await (tx ? tx.get(rows) : rows.get());
    const states = snapshot.docs.map(doc => doc.data().state ?? doc.data().status);
    const conflict = snapshot.docs.some(doc => doc.data().refundConflict === true || !!doc.data().lateAcceptedOrderId || doc.data().statusReadState === "conflict");
    if (!conflict && states.length === summary.cardCount && states.every(s => s === "accepted" || s === "mailed")) {
      summary.mailingStatus = weddingReceiptMailingStatus("complete", states.every(s => s === "mailed") ? "mailed" : "accepted");
    }
  }
  const intentId = batch.paymentIntentId;
  if (!summary || typeof intentId !== "string" || !/^pi_[A-Za-z0-9_-]{1,156}$/.test(intentId)) return summary;

  const ledger = db.collection(FINANCIAL_FACTS_COLLECTION);
  const captureRef = ledger.doc("fact_cap_" + intentId);
  const capture = (await (tx ? tx.get(captureRef) : captureRef.get())).data() as FinancialFactRecord | undefined;
  if (!capture || capture.provider !== "stripe" || capture.factType !== "capture" ||
      capture.operationId !== batchId || capture.providerObjectId !== intentId ||
      capture.amountCents !== summary.capturedCents || capture.currency !== "usd" ||
      typeof capture.livemode !== "boolean" ||
      (batch.paymentMode && batch.paymentMode !== (capture.livemode ? "live" : "stripe_test"))) return summary;

  const refunds = ledger.where("paymentIntentId", "==", intentId);
  const facts = await (tx ? tx.get(refunds) : refunds.get());
  const confirmedById = new Map<string, number | null>();
  const addConfirmed = (id: unknown, cents: unknown) => {
    if (typeof id !== "string" || !/^re_[A-Za-z0-9_-]{1,156}$/.test(id) ||
        typeof cents !== "number" || !Number.isSafeInteger(cents) || cents <= 0 || cents > capture.amountCents) return;
    const existing = confirmedById.get(id);
    confirmedById.set(id, existing === undefined || existing === cents ? cents : null);
  };
  for (const doc of facts.docs) {
    const fact = doc.data() as FinancialFactRecord & { providerRefundStatus?: string };
    if (fact.factType !== "refund" || fact.provider !== "stripe" ||
        fact.providerRelationshipStatus !== "linked" || fact.providerRefundStatus !== "succeeded" ||
        fact.paymentIntentId !== intentId || fact.livemode !== capture.livemode || fact.currency !== capture.currency) continue;
    addConfirmed(fact.providerObjectId, fact.amountCents);
  }
  if (summary.refundedCents && confirmedById.size) {
    // A local success can be committed while its ledger insert is still due.
    // Merge those provider identities with dashboard refunds during that gap.
    const jobs = db.collection("weddingRefunds").where("batchId", "==", batchId);
    const allocations = await (tx ? tx.get(jobs) : jobs.get());
    for (const doc of allocations.docs) {
      const job = doc.data();
      if (job.status === "succeeded" && job.paymentIntentId === intentId) addConfirmed(job.providerId, job.cents);
    }
  }
  let confirmedCents = 0;
  for (const cents of confirmedById.values()) confirmedCents += cents || 0;
  // The materialized total remains valid for historical local refunds, but
  // it can overlap the provider identities and must never be added to them.
  const refundedCents = Math.min(capture.amountCents, Math.max(summary.refundedCents, confirmedCents));
  return {
    ...summary,
    refundedCents,
    mailingStatus: refundedCents === capture.amountCents ? null : summary.mailingStatus,
  };
}

export async function readWeddingReceipt(
  code: unknown,
  { db = firestoreDb, now = Date.now } = {},
): Promise<WeddingReceiptSummary | null> {
  if (typeof code !== "string" || !/^[a-f0-9]{64}$/.test(code)) return null;
  const access = (await db.collection("weddingBatchReceiptAccess").doc(weddingReceiptHash(code)).get())
    .data() as WeddingReceiptAccess | undefined;
  if (!access || access.revokedAt !== null || !(access.expiresAt > now())) return null;
  const batch = (await db.collection("weddingBatches").doc(access.batchId).get())
    .data() as WeddingReceiptBatch | undefined;
  return batch
    ? weddingReceiptSummaryWithRefunds(access.batchId, batch, weddingReceiptProfile(access.profile), db)
    : null;
}

export async function revokeWeddingReceipt(
  batchId: string,
  actor: string,
  { db = firestoreDb, now = Date.now } = {},
) {
  return db.runTransaction(async (tx) => {
    const batchRef = db.collection("weddingBatches").doc(batchId);
    const batch = (await tx.get(batchRef)).data();
    const hash = batch?.confirmationReceiptHash;
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return false;
    const accessRef = db.collection("weddingBatchReceiptAccess").doc(hash);
    const access = (await tx.get(accessRef)).data();
    if (access?.batchId !== batchId || access.revokedAt !== null) return false;
    tx.update(accessRef, { revokedAt: now(), revokedBy: actor });
    return true;
  });
}
