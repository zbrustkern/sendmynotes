import { createHash } from "node:crypto";
import { firestoreDb } from "../firebase-admin";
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
  capturedCents?: number;
  refundedCents?: number;
  dispatchStatus?: string | null;
  quote?: { count?: number };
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
  cardCount: number;
  capturedCents: number;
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

export function weddingReceiptSummary(
  batchId: string,
  batch: WeddingReceiptBatch,
  profile: StudioProfileId | null,
): WeddingReceiptSummary | null {
  const cardCount = batch.quote?.count;
  const capturedCents = batch.capturedCents;
  if (batch.status !== "held" || typeof cardCount !== "number" || !Number.isSafeInteger(cardCount) ||
      cardCount < 1 || cardCount > 100 || typeof capturedCents !== "number" ||
      !Number.isSafeInteger(capturedCents) || capturedCents <= 0) return null;
  const refundedCents = typeof batch.refundedCents === "number" && Number.isSafeInteger(batch.refundedCents)
    ? Math.min(capturedCents, Math.max(0, batch.refundedCents))
    : 0;
  return {
    reference: batchId.replace(/^wb_/, "").slice(0, 8).toUpperCase(),
    studioLabel: profile ? studioProfile(profile).label : "Card batch",
    studioPath: profile ? studioProfile(profile).path : null,
    cardCount,
    capturedCents,
    refundedCents,
    mailingStatus: refundedCents === capturedCents ? null : weddingReceiptMailingStatus(batch.dispatchStatus),
    test: batch.paymentMode === "stripe_test",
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
  return batch ? weddingReceiptSummary(access.batchId, batch, weddingReceiptProfile(access.profile)) : null;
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
