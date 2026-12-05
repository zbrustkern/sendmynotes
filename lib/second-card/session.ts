import { createHash, createHmac, randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { firestoreDb, getOrdersCollection } from "../firebase-admin";
import { FINANCIAL_FACTS_COLLECTION } from "../financial-ledger";
import { REPORT_PRIVATE_COLLECTION_PATH } from "../admin-measurement-reconciliation";
import { requireAccountActor } from "../account/http";
import { constantTimeStringEqual } from "../order-access-credentials";
import { getSenderKey } from "../post-purchase/preferences";
import { promotionSecret, promotionReservationsEnabled, readPromotionV2Ready, readPromotionById, promotionUsageRef, readPromotionBalance,
  PROMOTION_CAMPAIGNS, PROMOTION_CODES, PROMOTION_POLICIES } from "../promotions-v2-store";
import type { PromotionWorkflow } from "../promotions-v2";
import { eligibleSource, eligibleSourceOrder, otherPaidOrder, secondCardPolicy, sourceBuyerEmail, validOrderId,
  SECOND_CARD_WINDOW_MS, SECOND_CARD_SESSIONS, SECOND_CARD_DISCOUNT_CENTS,
  type SecondCardScope, type SecondCardSession, type SourceOrder } from "./policy";
import { readSecondCardDiscountEnabled } from "./settings";

const CHECKOUT_COOKIE = "smn_card_checkout";
const SESSION_COOKIE = "smn_second_card";
const historyLimit = 100;
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/api" });
const sessionRef = (id: string) => firestoreDb.collection(SECOND_CARD_SESSIONS).doc(id);

function mac(value: string) {
  const key = promotionSecret("second-card-session-v1");
  return key && createHmac("sha256", key).update(value).digest("base64url");
}

function scopeForRuntime(): SecondCardScope | null {
  let configuredProject: string | undefined;
  try { configuredProject = JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId; } catch { /* Environment can hold a config path. */ }
  const project = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT ||
    configuredProject || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (project === "sendmynotes-staging" && process.env.STAGING_REVIEW_ONLY === "true") return "staging_test";
  return project === "sendmynotes-2a417" ? "live" : null;
}

/** Set on initial checkout or a verified original draft binding; shared receipts cannot mint this proof. */
export function attachSecondCardCheckoutProof(response: NextResponse, orderId: string, viewToken: string) {
  const signature = validOrderId(orderId) && mac("checkout:" + orderId + ":" + viewToken);
  if (signature) response.cookies.set(CHECKOUT_COOKIE, signature, cookieOptions());
  return response;
}
export function attachSecondCardSession(response: NextResponse, session: SecondCardSession) {
  const payload = session.sourceOrderId + "." + session.expiresAt;
  const signature = mac("session:" + payload);
  if (signature) response.cookies.set(SESSION_COOKIE, payload + "." + signature, cookieOptions());
  return response;
}

function validSessionCookie(req: NextRequest, now: number): string | null {
  if (req.headers.get("sec-gpc") === "1") return null;
  const parts = req.cookies.get(SESSION_COOKIE)?.value.split(".");
  if (!parts || parts.length !== 3 || !validOrderId(parts[0]) || !/^\d{1,16}$/.test(parts[1])) return null;
  const expiresAt = Number(parts[1]);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + SECOND_CARD_WINDOW_MS) return null;
  const signature = mac("session:" + parts[0] + "." + parts[1]);
  return signature && constantTimeStringEqual(parts[2], signature) ? parts[0] : null;
}

function matchingHistory(order: SourceOrder) {
  const email = sourceBuyerEmail(order);
  const keys: [string, string][] = [];
  if (email) {
    keys.push(["customerEmail", email]);
    if (order.customerEmail !== email) keys.push(["customerEmail", order.customerEmail]);
    try { keys.push(["postPurchaseSenderKey", getSenderKey(email)]); } catch { /* Checkout supports purchase without email marketing infrastructure. */ }
  }
  if (order.userId) keys.push(["userId", order.userId]);
  return keys.map(([field, value]) => getOrdersCollection().where(field, "==", value)
    .select("amountInCents", "status", "isTest", "isComp", "isFounderTest", "origin", "stripePaymentId", "paymentMethod", "paymentMode", "purchaseMeasurement")
    .limit(historyLimit));
}

/** Personal and multi-send legacy rows sometimes predate normalized checkout contacts.
 * Look up only this address prefix, covering every casing and comparing the full normalized contact.
 * Both ranges on the same field use Firestore's single-field index.
 */
async function legacyHistoryContainsBuyer(tx: FirebaseFirestore.Transaction, order: SourceOrder, scope: SecondCardScope) {
  const email = sourceBuyerEmail(order);
  if (!email) return false;
  let prefixes = [""];
  for (const char of email) {
    const variants = [...new Set([char, char.toUpperCase()])];
    if (prefixes.length * variants.length > 8) break;
    prefixes = prefixes.flatMap(prefix => variants.map(value => prefix + value));
  }
  const queries = prefixes.map(prefix => getOrdersCollection()
    .where("customerEmail", ">=", prefix).where("customerEmail", "<=", prefix + "\uf8ff")
    .select("customerEmail", "contactPolicyVersion", "contactEmailChoice", "contactEmailSyncStatus", "isTest", "paymentMode",
      "isFounderTest", "isComp", "origin", "stripePaymentId", "paymentMethod", "purchaseMeasurement", "amountInCents", "status").limit(historyLimit));
  const pages = await Promise.all(queries.map(query => tx.get(query)));
  return pages.some(page => page.size >= historyLimit || page.docs.some(doc => {
    const prior = doc.data() as SourceOrder;
    return doc.id !== order.id && otherPaidOrder(prior, scope) && sourceBuyerEmail(prior) === email;
  }));
}

async function canShowInvitation(tx: FirebaseFirestore.Transaction, session: SecondCardSession) {
  const repeats = await tx.get(getOrdersCollection().where("secondCardSourceOrderId", "==", session.sourceOrderId)
    .select("purchaseMeasurement").limit(historyLimit));
  if (repeats.size >= historyLimit || repeats.docs.some(d => d.data().purchaseMeasurement?.verifiedAt)) return false;
  if (!session.codeId) return true;
  const balance = readPromotionBalance(await tx.get(promotionUsageRef("code", session.codeId)));
  return balance.heldUses === 0 && balance.spentUses === 0;
}

async function inspectSource(tx: FirebaseFirestore.Transaction, order: SourceOrder, scope: SecondCardScope) {
  const environment = scope === "live" ? "production" : "staging";
  const key = createHash("sha256").update(environment + ":" + order.id).digest("hex");
  const reviewRef = firestoreDb.collection(REPORT_PRIVATE_COLLECTION_PATH).doc("report_" + environment).collection("current").doc(key);
  const facts = firestoreDb.collection(FINANCIAL_FACTS_COLLECTION);
  const [review, capture, adjustments, deletion] = await Promise.all([
    tx.get(reviewRef),
    tx.get(facts.doc("fact_cap_" + order.stripePaymentId)),
    tx.get(facts.where("paymentIntentId", "==", order.stripePaymentId).select("factType", "providerRefundStatus").limit(20)),
    order.userId ? tx.get(firestoreDb.collection("account_privacy_requests").where("ownerUid", "==", order.userId).select("kind").limit(20)) : null,
  ]);
  const r = review.data();
  const c = capture.data();
  if ((r && (r.classification !== "independent_customer" || r.disputeStatus === "disputed" || ["partial","full"].includes(r.refundStatus))) ||
    deletion && (deletion.size >= 20 || deletion.docs.some(doc => doc.data().kind === "deletion")) ||
    adjustments.size >= 20 || adjustments.docs.some(doc => doc.data().factType === "dispute" ||
      (doc.data().factType === "refund" && !["failed", "canceled"].includes(doc.data().providerRefundStatus)))) return null;
  if (!c) return "settling" as const;
  if (c.provider !== "stripe" || c.orderId !== order.id || c.providerObjectId !== order.stripePaymentId ||
    c.factType !== "capture" || c.currency !== "usd" || c.amountCents !== 900 || c.livemode !== (scope === "live") ||
    (scope === "live" && c.commercialKind !== "paid_customer") || !Number.isSafeInteger(c.occurredAt)) return null;
  // A delayed browser return can observe an hours-old capture for the first time.
  // Without a provider timestamp, the immutable order creation time is the earliest safe bound.
  const anchor = c.occurredAtBasis === "provider_reported" ? c.occurredAt
    : c.providerCaptureEventAt ?? c.providerChargeCreatedAt ?? order.createdAt;
  return Number.isSafeInteger(anchor) && anchor > 0 ? Math.min(anchor, c.occurredAt, order.purchaseMeasurement?.verifiedAt ?? c.occurredAt) : null;
}

async function currentActorMatches(req: NextRequest, order: SourceOrder) {
  if (!req.headers.has("authorization")) return true; // Private checkout browser is sufficient for a guest.
  try {
    const actor = await requireAccountActor(req);
    return order.userId ? order.userId === actor.uid : actor.emailVerified && actor.email === sourceBuyerEmail(order);
  } catch { return false; }
}

function matchesCheckoutCookie(req: NextRequest, orderId: string, viewToken: string): boolean {
  const proof = mac("checkout:" + orderId + ":" + viewToken);
  return !!proof && constantTimeStringEqual(req.cookies.get(CHECKOUT_COOKIE)?.value, proof);
}

/** A shareable receipt or tracker token alone cannot authorize private restart details. */
export async function originalSecondCardCheckout(req: NextRequest, order: SourceOrder, viewToken: string): Promise<boolean> {
  if (!validOrderId(order.id) || !viewToken || !constantTimeStringEqual(order.viewToken, viewToken)) return false;
  return matchesCheckoutCookie(req, order.id, viewToken) && await currentActorMatches(req, order);
}

export async function issueSecondCardSession(req: NextRequest, orderId: unknown, viewToken: unknown): Promise<SecondCardSession | "settling" | null> {
  if (!validOrderId(orderId) || typeof viewToken !== "string" || !/^tok_[a-f0-9]{32}$/.test(viewToken) ||
    req.headers.get("sec-gpc") === "1") return null;
  const scope = scopeForRuntime();
  if (!scope || !matchesCheckoutCookie(req, orderId, viewToken)) return null;
  const discountEnabled = await readSecondCardDiscountEnabled();
  return firestoreDb.runTransaction(async tx => {
    const now = Date.now();
    const [source, existing] = await Promise.all([tx.get(getOrdersCollection().doc(orderId)), tx.get(sessionRef(orderId))]);
    const order = source.data() as SourceOrder | undefined;
    if (!order || !constantTimeStringEqual(order.viewToken, viewToken) || !eligibleSourceOrder(order, scope) ||
        !await currentActorMatches(req, order)) return null;
    if (order.purchaseMeasurement && !eligibleSource(order, scope, now)) return null;
    const paidAt = await inspectSource(tx, order, scope);
    if (paidAt === null) return null;
    if (paidAt === "settling") {
      // A successful measurement or an already-paid order can precede the capture fact.
      const recent = order.purchaseMeasurement?.verifiedAt ?? order.createdAt;
      const paymentObserved = !!order.purchaseMeasurement || ["PAYMENT_RECEIVED", "QUEUED_FOR_FULFILLMENT", "PROCESSING_HANDWRYTTEN", "MAILED"].includes(order.status);
      return paymentObserved && recent > now - SECOND_CARD_WINDOW_MS && recent <= now ? "settling" : null;
    }
    if (paidAt > now || paidAt + SECOND_CARD_WINDOW_MS <= now) return null;
    if (!order.purchaseMeasurement) return "settling";
    if (existing.exists) {
      const stored = existing.data() as SecondCardSession;
      return stored.scope === scope && stored.expiresAt > now && await canShowInvitation(tx, stored) ? stored : null;
    }

    const email = sourceBuyerEmail(order);
    const identities = [email && "email:" + email, order.userId && "account:" + order.userId].filter((i): i is string => !!i);
    const keys = identities.map(i => mac("buyer:" + scope + ":" + i)!);
    const claims = keys.map(key => firestoreDb.collection("second_card_buyers").doc(key));
    const [locks, histories, legacyRepeat, ready] = await Promise.all([
      Promise.all(claims.map(ref => tx.get(ref))),
      Promise.all(matchingHistory(order).map(query => tx.get(query))),
      legacyHistoryContainsBuyer(tx, order, scope),
      discountEnabled && promotionReservationsEnabled("single", ["US"]) && promotionReservationsEnabled("multisend", ["US"]) ? readPromotionV2Ready(tx) : false,
    ]);
    if (!claims.length || legacyRepeat || locks.some(s => s.exists) || histories.some(h => h.size >= historyLimit ||
      h.docs.some(doc => doc.id !== order.id && otherPaidOrder(doc.data() as SourceOrder, scope)))) return null;

    const session: SecondCardSession = { sourceOrderId: order.id, buyerKey: keys[0], mode: ready ? "offer" : "baseline", scope, issuedAt: now, expiresAt: paidAt + SECOND_CARD_WINDOW_MS };
    if (ready) {
      const campaignId = "second_card_" + randomBytes(16).toString("hex");
      // No printable/exchangeable redeem code exists for this server-only grant.
      const codeId = "private_" + randomBytes(32).toString("hex");
      const policy = secondCardPolicy(campaignId, now, session.expiresAt);
      tx.create(firestoreDb.collection(PROMOTION_CAMPAIGNS).doc(campaignId), {
        id: campaignId, name: "Second card thank-you", status: "active", revision: 1,
        policyVersionId: policy.id, primaryCodeId: codeId, maxUses: 1, budgetCents: SECOND_CARD_DISCOUNT_CENTS,
        createdAt: now, updatedAt: now,
      });
      tx.create(firestoreDb.collection(PROMOTION_POLICIES).doc(policy.id), policy);
      tx.create(firestoreDb.collection(PROMOTION_CODES).doc(codeId), { id: codeId, campaignId, distribution: "private", maxUses: 1, budgetCents: SECOND_CARD_DISCOUNT_CENTS });
      session.campaignId = campaignId;
      session.codeId = codeId;
    }
    for (const ref of claims) tx.create(ref, { sourceOrderId: order.id, issuedAt: now });
    tx.create(sessionRef(order.id), session);
    return session;
  });
}

export async function readSecondCardSession(req: NextRequest, forInvitation = false): Promise<SecondCardSession | null> {
  const now = Date.now();
  const id = validSessionCookie(req, now);
  const scope = scopeForRuntime();
  if (!id || !scope) return null;
  return firestoreDb.runTransaction(async tx => {
    const [snap, source] = await Promise.all([tx.get(sessionRef(id)), tx.get(getOrdersCollection().doc(id))]);
    const stored = snap.data() as SecondCardSession | undefined;
    const order = source.data() as SourceOrder | undefined;
    if (stored?.sourceOrderId !== id || stored.expiresAt <= now || stored.scope !== scope || !order ||
      !eligibleSource(order, scope, now) || !await currentActorMatches(req, order)) return null;
    if (typeof await inspectSource(tx, order, scope) !== "number") return null;
    return !forInvitation || await canShowInvitation(tx, stored) ? stored : null;
  }, { readOnly: true });
}

export async function resolveSecondCardPromotion(session: SecondCardSession, workflow: PromotionWorkflow) {
  if (session.mode !== "offer" || !session.codeId || session.expiresAt <= Date.now() || workflow === "wedding") return null;
  const resolved = await readPromotionById(session.codeId);
  return resolved && resolved.policy.compatibility === "second_card_session_v1" && resolved.campaign.id === session.campaignId ? resolved : null;
}
