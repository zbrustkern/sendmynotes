import { personalClaim, finishPersonalClaim, expiredPersonalClaim } from "@/lib/personal-dispatch";
import { ownedBySupplierQueue, queueSupplierOrder } from "./handwrytten-wait";
import { createPricingHold } from "./large-order";
import { servicePricingHold } from "./large-order-worker";
import { recordAcceptedAccountOrder } from "@/lib/account/order-association";
import {
  firestoreDb,
  getOrdersCollection,
  getOrderById,
  updateOrderStatus,
  getImageCachePoolCollection,
  resolveIncidentsForOrder,
} from "./firebase-admin";
import { fulfillHandwryttenOrder } from "./handwrytten";
import { logIncident } from "./incident-logger";
import { Order } from "./types";
import { sendMetaCapiPurchaseEvent } from "./meta-conversions-api";
import { recordServerTelemetry } from "./metrics-rollup";
import { effectiveOrderEmail, savePaidOrderReminder } from "./checkout-contact";
import { repairChangedOrder } from "./second-card/history-migration";
import { recordPaymentCaptureFact, deriveCommercialKind } from "./financial-ledger";
import { enqueueOutboxEntry } from "./transactional-outbox";
import { isOperationalControlPaused } from "./operational-controls";
import { getStripeClient } from "./stripe";
import { normalizeCountryCode, getSupplierCountry, isProductionInternationalEnabled } from "./mailing-destinations";
import { isOrderQuoteValid } from "./order-pricing";
import { isAdminCompQuoteSnapshotValid } from "./admin-comp-pricing";
import { verifyCheckoutQuoteIntegrity } from "./offer-engine";
import { markOfferCaptureReconciliation, settlePaidOrderPromotion } from "./offer-settlement";
import { isMultiSendOrder } from "./multi-send/orders";

export interface ProcessPaidOrderResult {
  success: boolean;
  status: string;
  handwryttenOrderId?: string;
  error?: string;
  alreadyProcessed?: boolean;
  requiresPriceReconfirmation?: boolean;
  offerRedemption?: Awaited<ReturnType<typeof settlePaidOrderPromotion>>;
}

export interface ProcessOrderOptions {
  clientIp?: string;
  userAgent?: string;
  isTest?: boolean;
  paymentMode?: "live" | "stripe_test" | "local_mock";
  amountReceivedCents?: number;
  currency?: string;
  providerEventId?: string;
  providerOccurredAt?: number;
  simulateAnalyticsOutage?: boolean;
  settleOnly?: boolean;
  captureObservedAt?: number;
  /** Provider object supplied only by trusted server routes after signature/retrieval. */
  verifiedPaymentIntent?: { id: string; status?: string; amount?: number; amount_received?: number; currency?: string; livemode?: boolean; metadata?: Record<string, string> | null; created?: number; receipt_email?: string | null };
}

export interface SenderValidationResult {
  valid: boolean;
  error?: string;
  isBrandSender?: boolean;
}

export function verifyPaymentIntentForOrder(input: {
  paymentIntent: { id?: string; status?: string; amount?: number; amount_received?: number; currency?: string; livemode?: boolean; metadata?: Record<string, string> | null };
  orderId: string;
  order: Order;
}): { valid: boolean; reason?: string; expectedAmountCents: number; capturedAmountCents: number } {
  const pi = input.paymentIntent;
  const storedQuote = input.order.quote;
  const expectedAmountCents = storedQuote && Number.isInteger(storedQuote.totalCents)
      ? storedQuote.totalCents
      : typeof input.order.finalAmountInCents === "number" && input.order.finalAmountInCents >= 0
      ? input.order.finalAmountInCents
      : typeof input.order.amountInCents === "number" && input.order.amountInCents >= 0
      ? input.order.amountInCents
      : 900;
  const addressCountry = normalizeCountryCode(input.order.recipientAddress?.country) || (input.order.recipientAddress?.country ? null : "US");
  if (!addressCountry) {
    return { valid: false, reason: "Recipient country is unknown and cannot be defaulted to the United States.", expectedAmountCents, capturedAmountCents: pi.amount_received ?? pi.amount ?? 0 };
  }
  if (storedQuote && (!isOrderQuoteValid(storedQuote) || storedQuote.countryCode !== addressCountry || (storedQuote.totalCents !== input.order.finalAmountInCents || storedQuote.totalCents !== input.order.amountInCents))) {
    return { valid: false, reason: "Stored order quote does not match the immutable recipient country and amount.", expectedAmountCents, capturedAmountCents: pi.amount_received ?? pi.amount ?? 0 };
  }
  if (input.order.origin === "ADMIN_COMP") {
    const quote = input.order.adminCompQuote;
    const required = ["adminCompQuoteId", "adminCompQuoteVersion", "adminCompDestinationCountryCode", "adminCompTotalCents", "adminCompPaymentRequestId"] as const;
    if (!quote || !isAdminCompQuoteSnapshotValid(quote) || input.order.adminCompQuoteId !== quote.quoteId ||
        input.order.amountInCents !== quote.customerPayableCents || input.order.finalAmountInCents !== quote.customerPayableCents ||
        quote.destinationCountryCode !== addressCountry || !required.every((key) => typeof pi.metadata?.[key] === "string" && pi.metadata[key]!.length > 0) ||
        pi.metadata?.origin !== "ADMIN_COMP" || pi.metadata?.adminCompQuoteId !== quote.quoteId ||
        pi.metadata?.adminCompQuoteVersion !== quote.version || pi.metadata?.adminCompDestinationCountryCode !== quote.destinationCountryCode ||
        pi.metadata?.adminCompTotalCents !== String(quote.customerPayableCents) ||
        pi.metadata?.adminCompPaymentRequestId !== input.order.adminCompPaymentRequestId) {
      return { valid: false, reason: "Admin comp PaymentIntent is missing or mismatches immutable order/payment-request metadata.", expectedAmountCents, capturedAmountCents: pi.amount_received ?? pi.amount ?? 0 };
    }
  }
  if (addressCountry !== "US") {
    const verifiedDestination = getSupplierCountry(addressCountry);
    if (!verifiedDestination || input.order.supplierCountryId !== verifiedDestination.supplierCountryId) {
      return { valid: false, reason: "Stored supplier destination mapping does not match the recipient country.", expectedAmountCents, capturedAmountCents: pi.amount_received ?? pi.amount ?? 0 };
    }
  }
  const capturedAmountCents = pi.amount_received ?? pi.amount ?? 0;
  if (pi.id && input.order.stripePaymentId && pi.id !== input.order.stripePaymentId) {
    return { valid: false, reason: "PaymentIntent is not bound to this order.", expectedAmountCents, capturedAmountCents };
  }
  if (typeof pi.livemode === "boolean" && input.order.paymentMode && pi.livemode !== (input.order.paymentMode === "live")) {
    return { valid: false, reason: "PaymentIntent mode does not match the accepted checkout.", expectedAmountCents, capturedAmountCents };
  }
  if (pi.amount !== undefined && pi.amount !== expectedAmountCents) {
    return { valid: false, reason: "PaymentIntent amount does not match the accepted checkout.", expectedAmountCents, capturedAmountCents };
  }
  if (input.order.multiSend?.kind === "parent") {
    if (pi.metadata?.contentRevision !== input.order.multiSend.contentRevision || pi.metadata?.itemCount !== String(input.order.multiSend.recipients.length)) {
      return { valid: false, reason: "PaymentIntent batch content revision or item count does not match the immutable multi-send snapshot.", expectedAmountCents, capturedAmountCents };
    }
    if (input.order.multiSend.quote.totalCents !== expectedAmountCents || input.order.multiSend.quote.currency !== "USD") {
      return { valid: false, reason: "Multi-send parent quote does not match its accepted payable amount.", expectedAmountCents, capturedAmountCents };
    }
    if (input.order.discountCode && (pi.metadata?.discountCode !== input.order.discountCode || Number(pi.metadata?.discountAmountCents) !== (input.order.discountAmountInCents || 0) || pi.metadata?.quoteId !== input.order.quoteId)) {
      return { valid: false, reason: "PaymentIntent offer metadata does not match the parent checkout snapshot.", expectedAmountCents, capturedAmountCents };
    }
  }
  if (storedQuote && pi.metadata?.recipientCountryCode && pi.metadata.recipientCountryCode !== addressCountry) return { valid: false, reason: "Payment intent destination does not match the order quote.", expectedAmountCents, capturedAmountCents };
  if (storedQuote && pi.metadata?.quoteVersion && pi.metadata.quoteVersion !== storedQuote.version) return { valid: false, reason: "Payment intent quote version does not match the order snapshot.", expectedAmountCents, capturedAmountCents };
  if (storedQuote && pi.metadata?.quotedTotalCents && Number(pi.metadata.quotedTotalCents) !== storedQuote.totalCents) return { valid: false, reason: "Payment intent total does not match the order snapshot.", expectedAmountCents, capturedAmountCents };
  if (pi.status !== "succeeded") return { valid: false, reason: `Payment status is ${pi.status || "unknown"}, expected succeeded`, expectedAmountCents, capturedAmountCents };
  if ((pi.currency || "").toLowerCase() !== "usd") return { valid: false, reason: `Currency mismatch: expected usd, got ${pi.currency || "unknown"}`, expectedAmountCents, capturedAmountCents };
  if (capturedAmountCents !== expectedAmountCents) return { valid: false, reason: `Payment amount mismatch: expected ${expectedAmountCents}¢, got ${capturedAmountCents}¢`, expectedAmountCents, capturedAmountCents };
  if (!input.orderId || pi.metadata?.orderId !== input.orderId) return { valid: false, reason: "PaymentIntent metadata orderId does not match the order.", expectedAmountCents, capturedAmountCents };
  return { valid: true, expectedAmountCents, capturedAmountCents };
}

export function validatePersonalSender(
  address?: Partial<Order["returnAddress"]> | null
): SenderValidationResult {
  if (!address) {
    return { valid: false, error: "Return address is required." };
  }
  const senderCountry = normalizeCountryCode(address.country);
  if (address.country !== undefined && (!senderCountry || senderCountry !== "US")) {
    return { valid: false, error: "A personal United States return address is required." };
  }

  const firstName = (address.firstName || "").trim();
  const lastName = (address.lastName || "").trim();
  const street1 = (address.street1 || "").trim();
  const city = (address.city || "").trim();
  const state = (address.state || "").trim();
  const zip = (address.zip || "").trim();

  if (!firstName) {
    return { valid: false, error: "Personal sender first name is required." };
  }

  const isBrandSender =
    firstName.toLowerCase() === "aster & blanche" ||
    (firstName.toLowerCase() === "aster" && lastName.toLowerCase() === "blanche");

  if (isBrandSender) {
    return {
      valid: false,
      isBrandSender: true,
      error: "Return address must use personal sender name, not brand name Aster & Blanche.",
    };
  }

  if (!street1 || !city || !state || !zip) {
    return { valid: false, error: "Complete return address (street, city, state, ZIP) is required." };
  }

  return { valid: true };
}

export class DuplicateDispatchError extends Error {
  public status: string;
  public handwryttenOrderId?: string;
  constructor(status: string, handwryttenOrderId?: string) {
    super(`Order already in state ${status}`);
    this.name = "DuplicateDispatchError";
    this.status = status;
    this.handwryttenOrderId = handwryttenOrderId;
  }
}

/**
 * Atomically and idempotently processes and fulfills a paid order.
 * Uses a Firestore database transaction to acquire an exclusive 'DISPATCHING' lock,
 * completely preventing concurrent double-dispatch races between client confirmation
 * and asynchronous Stripe webhooks.
 */
export async function processPaidOrder(
  orderId: string,
  paymentIntentId: string,
  customerEmail?: string,
  clientContext?: ProcessOrderOptions
): Promise<ProcessPaidOrderResult> {
  let order: Order;

  // Read order and obtain payment authority before acquiring any dispatch lock. Callers
  // cannot assert amount, currency, mode, or metadata through client-supplied fields.
  const authorityOrder = await getOrderById(orderId);
  if (!authorityOrder) return { success: false, status: "NOT_FOUND", error: `Order ${orderId} not found in database.` };
  if (authorityOrder.origin === "ADMIN_COMP" && !authorityOrder.adminCompQuote) {
    return { success: false, status: "PAYMENT_VERIFICATION_FAILED", error: "Admin comp order is missing its accepted quote snapshot." };
  }
  // A review hold is an immutable staging decision. A later environment change
  // must not turn an old held order into a payable or dispatchable order.
  if (authorityOrder.origin === "ADMIN_COMP" &&
      (authorityOrder.fulfillmentStatus === "ADMIN_COMP_REVIEW_HOLD" || authorityOrder.adminCompLifecycle === "review_only_held")) {
    return { success: true, status: authorityOrder.status || "PAYMENT_RECEIVED", alreadyProcessed: true,
      error: "Admin order is permanently held for staging review; payment capture and supplier fulfillment are disabled." };
  }
  if (authorityOrder.stripePaymentId && authorityOrder.stripePaymentId !== paymentIntentId) {
    return { success: false, status: "PAYMENT_VERIFICATION_FAILED", error: "PaymentIntent identifier does not match the PaymentIntent bound to this order." };
  }
  if (ownedBySupplierQueue(authorityOrder)) return { success: true, status: authorityOrder.status, alreadyProcessed: true };
  const authorityCountry = normalizeCountryCode(authorityOrder.recipientAddress?.country) || (authorityOrder.recipientAddress?.country ? null : "US");
  const alreadySubmitted = ["PROCESSING_HANDWRYTTEN", "MAILED", "AWAITING_RECIPIENT_ADDRESS", "DISPATCH_UNCERTAIN"].includes(authorityOrder.status) || authorityOrder.fulfillmentStatus === "INTERNATIONAL_PREVIEW_HOLD";


  const localMockAllowed = clientContext?.paymentMode === "local_mock" && process.env.NODE_ENV !== "production";
  let paymentIntent: NonNullable<ProcessOrderOptions["verifiedPaymentIntent"]> | undefined = clientContext?.verifiedPaymentIntent;
  if (!localMockAllowed && !paymentIntent) {
    try {
      paymentIntent = await getStripeClient().paymentIntents.retrieve(paymentIntentId) as unknown as NonNullable<ProcessOrderOptions["verifiedPaymentIntent"]>;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Payment processor retrieval failed";
      return { success: false, status: "PAYMENT_VERIFICATION_FAILED", error: `Unable to independently verify payment: ${msg}` };
    }
  }
  if (localMockAllowed) {
    const adminQuote = authorityOrder.origin === "ADMIN_COMP" ? authorityOrder.adminCompQuote : undefined;
    paymentIntent = {
      id: paymentIntentId, status: "succeeded",
      amount: authorityOrder.finalAmountInCents ?? authorityOrder.amountInCents ?? 900,
      amount_received: authorityOrder.finalAmountInCents ?? authorityOrder.amountInCents ?? 900,
      currency: "usd", livemode: false, metadata: {
        orderId,
        ...(authorityOrder.multiSend ? { contentRevision: authorityOrder.multiSend.contentRevision, itemCount: String(authorityOrder.multiSend.recipients.length) } : {}),
        ...(authorityOrder.discountCode ? { discountCode: authorityOrder.discountCode, discountAmountCents: String(authorityOrder.discountAmountInCents || 0), quoteId: authorityOrder.quoteId || "", checkoutRevision: (authorityOrder as Order & { checkoutRevision?: string }).checkoutRevision || authorityOrder.multiSend?.contentRevision || "" } : {}),
        ...(adminQuote ? {
          origin: "ADMIN_COMP",
          adminCompQuoteId: adminQuote.quoteId,
          adminCompQuoteVersion: adminQuote.version,
          adminCompDestinationCountryCode: adminQuote.destinationCountryCode,
          adminCompTotalCents: String(adminQuote.customerPayableCents),
          adminCompPaymentRequestId: authorityOrder.adminCompPaymentRequestId || "",
        } : {}),
      },
    };
  }
  if (!paymentIntent || paymentIntent.id !== paymentIntentId) {
    return { success: false, status: "PAYMENT_VERIFICATION_FAILED", error: "PaymentIntent identity could not be verified against the requested payment." };
  }
  const operationId = authorityOrder.operationId || paymentIntent.metadata?.operationId;
  const observedAt = clientContext?.captureObservedAt ?? Date.now();
  const paymentCheck = verifyPaymentIntentForOrder({ paymentIntent, orderId, order: authorityOrder });
  const capturedAmountCents = paymentIntent.amount_received ?? paymentIntent.amount ?? 0;
  const paymentCurrency = (paymentIntent.currency || "unknown").toLowerCase();
  const isLivePayment = Boolean(paymentIntent.livemode);
  if (paymentIntent.status === "succeeded" && capturedAmountCents > 0) {
    await recordPaymentCaptureFact({
      orderId: paymentCheck.valid ? orderId : undefined,
      paymentIntentId,
      operationId,
      buildSha: process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_SHA,
      amountCents: capturedAmountCents,
      currency: paymentCurrency,
      livemode: isLivePayment,
      providerEventId: clientContext?.providerEventId,
      commercialKind: paymentCheck.valid
        ? deriveCommercialKind({
            amountCents: capturedAmountCents,
            livemode: isLivePayment,
            isComp: authorityOrder.isComp,
            isFounderTest: authorityOrder.isFounderTest,
            paymentMethod: authorityOrder.paymentMethod,
            origin: authorityOrder.origin,
            explicitKind: (authorityOrder.discountAmountInCents || 0) > 0 ? "discounted_paid" : undefined,
            paymentMode: localMockAllowed ? "local_mock" : (isLivePayment ? "live" : "stripe_test"),
          })
        : (isLivePayment ? "unresolved_historical" : "founder_test"),
      origin: authorityOrder.origin,
      occurredAt: clientContext?.providerOccurredAt,
    });
  }
  if (!paymentCheck.valid) {
    if (!alreadySubmitted) await updateOrderStatus(orderId, { status: "PAYMENT_VERIFICATION_FAILED", fulfillmentError: paymentCheck.reason } as any);
    return { success: false, status: "PAYMENT_VERIFICATION_FAILED", error: paymentCheck.reason || "Payment verification failed." };
  }

  const offerRedemption = alreadySubmitted
    ? undefined
    : await settlePaidOrderPromotion({ order: authorityOrder, intent: paymentIntent,
        paymentMode: localMockAllowed ? "local_mock" : isLivePayment ? "live" : "stripe_test",
        providerEventAt: clientContext?.providerOccurredAt, observedAt });
  if (offerRedemption?.status === "reconciliation_required") {
    const outcome = await markOfferCaptureReconciliation(orderId, paymentIntentId, offerRedemption.error);
    if (outcome) await logIncident({
      type: "STRIPE", severity: "error", summary: `Paid order offer requires reconciliation (${orderId})`,
      technicalDetails: offerRedemption.error, metadata: { orderId, paymentIntentId },
    });
    return { success: false, status: "PAYMENT_RECEIVED", error: "Payment received. We are reviewing the offer before fulfillment.", offerRedemption };
  }
  // Standard checkout and admin comp retain their own quote contracts.
  if (!alreadySubmitted && authorityOrder.origin !== "ADMIN_COMP" && !authorityOrder.discountCode) {
    const expectedFinalCents = typeof authorityOrder.finalAmountInCents === "number"
      ? authorityOrder.finalAmountInCents
      : authorityOrder.amountInCents ?? 900;
    const quoteIntegrity = await verifyCheckoutQuoteIntegrity({
      quoteId: (authorityOrder as unknown as Record<string, unknown>).quoteId as string | undefined,
      code: authorityOrder.discountCode,
      expectedFinalCents,
      paymentIntentAmountCents: paymentIntent.amount,
      surchargeCents: authorityOrder.quote?.internationalSurchargeCents || 0,
      ...(authorityOrder.multiSend ? { multiSendCount: authorityOrder.multiSend.recipients.length } : {}),
    });
    if (!quoteIntegrity.valid) {
      const reason = quoteIntegrity.reason || "Price quote expired or changed; reconfirm the total before fulfillment.";
      const quoteOutcome = await firestoreDb.runTransaction(async (transaction: any) => {
        const ref = getOrdersCollection().doc(orderId);
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists) return { kind: "missing" as const };
        const current = snapshot.data() as Order;
        const protectedStatuses = ["DISPATCHING", "DISPATCH_UNCERTAIN", "PROCESSING_HANDWRYTTEN", "MAILED", "AWAITING_RECIPIENT_ADDRESS"];
        if (protectedStatuses.includes(current.status) || current.fulfillmentStatus === "ADMIN_COMP_SUPPLIER_ACCEPTED") {
          return { kind: "protected" as const, order: current };
        }
        transaction.update(ref, {
          status: "PAYMENT_RECEIVED",
          fulfillmentStatus: "PRICE_RECONFIRMATION_REQUIRED",
          fulfillmentError: reason,
          updatedAt: Date.now(),
        });
        return { kind: "held" as const };
      });
      if (quoteOutcome.kind === "missing") return { success: false, status: "NOT_FOUND", error: `Order ${orderId} not found in database.` };
      if (quoteOutcome.kind === "held") {
        return { success: false, status: "PAYMENT_RECEIVED", error: reason, requiresPriceReconfirmation: true };
      }
      if (quoteOutcome.order.status === "DISPATCH_UNCERTAIN") {
        return { success: false, status: "DISPATCH_UNCERTAIN", error: "Supplier submission outcome is uncertain; reconcile before retrying." };
      }
      return { success: true, status: quoteOutcome.order.status, alreadyProcessed: true, handwryttenOrderId: quoteOutcome.order.handwryttenOrderId };
    }
  }
  // Both synchronous confirmation and the independently delivered webhook can
  // observe the same staging capture. Hold the ordinary personal-card path here,
  // before either entry point can reach supplier dispatch.
  if (!isLivePayment && authorityOrder.paymentMode === "stripe_test" && process.env.STAGING_REVIEW_ONLY === "true" &&
      authorityCountry === "US" && !authorityOrder.multiSend && !authorityOrder.addressDeferred && !authorityOrder.address_deferred &&
      authorityOrder.origin !== "ADMIN_COMP" && !alreadySubmitted) {
    await firestoreDb.runTransaction(async tx => {
      const ref = getOrdersCollection().doc(orderId);
      const current = (await tx.get(ref)).data() as Order | undefined;
      if (current?.stripePaymentId === paymentIntentId && ["PENDING_PAYMENT", "PAYMENT_RECEIVED"].includes(current.status) &&
          current.fulfillmentStatus !== "STAGING_TEST_PAYMENT_HELD") {
        tx.update(ref, { status: "PAYMENT_RECEIVED", fulfillmentStatus: "STAGING_TEST_PAYMENT_HELD", updatedAt: Date.now() });
      }
    });
    return { success: true, status: "PAYMENT_RECEIVED", offerRedemption };
  }
  if (clientContext?.settleOnly) return { success: true, status: "PAYMENT_RECEIVED", offerRedemption };

  // A failed reminder projection must not change payment or fulfillment authority.
  try { await recordAcceptedAccountOrder({...authorityOrder,paymentMode:localMockAllowed?"local_mock":isLivePayment?"live":"stripe_test"}); }
  catch { console.warn("[Account] Accepted occurrence projection needs reconciliation."); }
  if ((authorityOrder.contactPolicyVersion === 1 || authorityOrder.contactEmailChoice) && (!authorityOrder.contactEmailChoice || authorityOrder.contactEmailSyncStatus !== "synced")) {
    await updateOrderStatus(orderId, {
      status: "PAYMENT_RECEIVED",
      fulfillmentStatus: "CONTACT_RECOVERY_REQUIRED",
      fulfillmentError: "Payment was received while the contact preference update was pending. Reconcile contact state before fulfillment.",
    } as any);
    await logIncident({
      type: "STRIPE", severity: "error", summary: `Paid order contact preference needs reconciliation (${orderId})`,
      technicalDetails: "The PaymentIntent succeeded while its explicit contact-email preference was not synchronized. Fulfillment and application email dispatch were held.",
      metadata: { orderId, paymentIntentId },
    });
    return { success: true, status: "PAYMENT_RECEIVED", error: "Payment received; contact preference reconciliation is required before fulfillment." };
  }
  if (authorityOrder.origin === "ADMIN_COMP") {
    try { const { markAdminCompPaymentPaid } = await import("./admin-comp-service"); await markAdminCompPaymentPaid(orderId, paymentIntentId); }
    catch (error) {
      return { success: false, status: "PAYMENT_VERIFICATION_FAILED", error: `Admin payment binding reconciliation required: ${error instanceof Error ? error.message : "payment request mismatch"}` };
    }
  }
  // The analytics projection is durable and retryable. If it cannot be enqueued, do
  // not lose the capture-to-analytics boundary; a retry deduplicates the capture and
  // attempts this enqueue again before dispatch.
  await enqueueOutboxEntry({
    topic: "analytics_projection", orderId, paymentIntentId,
    idempotencyKey: `outbox_analytics_${orderId}_${paymentIntentId}`,
    payload: { operationId: operationId || null, amountInCents: capturedAmountCents, currency: paymentCurrency, isLive: isLivePayment, status: authorityOrder.status },
  });
  if (authorityOrder.origin === "ADMIN_COMP" && process.env.STAGING_REVIEW_ONLY === "true") {
    await updateOrderStatus(orderId, { status: "PAYMENT_RECEIVED", adminCompLifecycle: "review_only_held", fulfillmentStatus: "ADMIN_COMP_REVIEW_HOLD", fulfillmentError: "Staging review guard prevents supplier fulfillment." } as any);
    return { success: true, status: "PAYMENT_RECEIVED", error: "Admin order is held for staging review; supplier fulfillment is disabled." };
  }
  if (authorityOrder.fulfillmentStatus === "INTERNATIONAL_PREVIEW_HOLD") {
    return { success: true, status: authorityOrder.status, alreadyProcessed: true, error: "International preview order is held for review; supplier fulfillment is disabled." };
  }
  if (authorityCountry && authorityCountry !== "US") {
    const isProductionApproved = isProductionInternationalEnabled() && process.env.STAGING_REVIEW_ONLY !== "true" && !authorityOrder.isInternationalPreview;
    if (!isProductionApproved) {
      await updateOrderStatus(orderId, { status: "QUEUED_FOR_FULFILLMENT", fulfillmentStatus: "INTERNATIONAL_PREVIEW_HOLD", fulfillmentError: "Staging review guard prevents supplier fulfillment." } as any);
      return { success: true, status: "QUEUED_FOR_FULFILLMENT", error: "Staging review order is held; supplier fulfillment is disabled." };
    }
  }
  if (authorityCountry && authorityCountry !== "US") {
    const verifiedDestination = getSupplierCountry(authorityCountry);
    if (!verifiedDestination || authorityOrder.supplierCountryId !== verifiedDestination.supplierCountryId) {
      await updateOrderStatus(orderId, { status: "QUEUED_FOR_FULFILLMENT", fulfillmentError: "Supplier country mapping does not match the accepted order snapshot." } as any);
      return { success: false, status: "QUEUED_FOR_FULFILLMENT", error: "Supplier country mapping does not match the accepted order snapshot." };
    }
  }
  if (alreadySubmitted) {
    if (authorityOrder.status === "DISPATCH_UNCERTAIN") return { success: false, status: "DISPATCH_UNCERTAIN", error: "Supplier submission outcome is uncertain; reconcile before retrying." };
    return { success: true, status: authorityOrder.status, handwryttenOrderId: authorityOrder.handwryttenOrderId, alreadyProcessed: true };
  }
  clientContext = {
    ...clientContext,
    isTest: !isLivePayment,
    paymentMode: localMockAllowed ? "local_mock" : (isLivePayment ? "live" : "stripe_test"),
    amountReceivedCents: capturedAmountCents,
    currency: paymentCurrency,
    verifiedPaymentIntent: paymentIntent,
  };

  // A batch is a parent purchase with independently dispatched children. Never
  // allow this payment convergence path to fall through to singular fulfillment.
  if (authorityOrder.multiSend) {
    if (!isMultiSendOrder(authorityOrder)) {
      await updateOrderStatus(orderId, { status: "PAYMENT_RECEIVED", fulfillmentStatus: "MULTI_SEND_INVALID_HOLD", fulfillmentError: "Paid batch snapshot is invalid; no supplier dispatch was attempted." } as any);
      return { success: false, status: "PAYMENT_RECEIVED", error: "Paid batch snapshot is invalid." };
    }
    const parentRef = getOrdersCollection().doc(orderId);
    const convergence = await firestoreDb.runTransaction(async (tx: any) => {
      const snap = await tx.get(parentRef); if (!snap.exists) throw new Error("Order disappeared during payment convergence.");
      const current = snap.data() as Order;
      const stillBatchProgressed = isMultiSendOrder(current) && ["MULTI_SEND_PRICING_HOLD", "MULTI_SEND_READY", "MULTI_SEND_PARTIAL", "MULTI_SEND_CHECKING", "MULTI_SEND_COMPLETE", "MULTI_SEND_HELD", "MULTI_SEND_PREPARATION_UNCERTAIN", "MULTI_SEND_PREPARATION_REJECTED", "MULTI_SEND_INVALID_HOLD"].includes(current.fulfillmentStatus || "");
      const environmentHold = !isLivePayment || localMockAllowed || Boolean(authorityOrder.isTest || authorityOrder.isFounderTest || authorityOrder.isComp) || process.env.STAGING_REVIEW_ONLY === "true" || process.env.HANDWRYTTEN_TEST_MODE === "true";
      const newHold = !stillBatchProgressed && !environmentHold && !current.pricingHold && isMultiSendOrder(current)
        ? createPricingHold(current.multiSend.recipients.length, Date.now()) : undefined;
      const nextStatus = stillBatchProgressed ? current.status : "QUEUED_FOR_FULFILLMENT";
      let nextFulfillmentStatus = current.fulfillmentStatus;
      if (!stillBatchProgressed) {
        if (environmentHold) nextFulfillmentStatus = "MULTI_SEND_HELD";
        else if (newHold) nextFulfillmentStatus = "MULTI_SEND_PRICING_HOLD";
        else if (!nextFulfillmentStatus || nextFulfillmentStatus === "OFFER_RECONCILIATION_REQUIRED") {
          nextFulfillmentStatus = "MULTI_SEND_QUEUED";
        }
      }
      tx.update(parentRef, {
        ...(newHold ? { pricingHold: newHold } : {}),
        status: nextStatus, stripePaymentId: paymentIntentId,
        paymentMode: localMockAllowed ? "local_mock" : (isLivePayment ? "live" : "stripe_test"),
        isTest: !isLivePayment, fulfillmentStatus: nextFulfillmentStatus,
        ...(!stillBatchProgressed ? { fulfillmentError: environmentHold ? "Paid multi-send is held because this payment is non-live or the environment is review-only." : undefined } : {}), updatedAt: Date.now(),
      });
      return { progressed: stillBatchProgressed, status: nextStatus, fulfillmentStatus: nextFulfillmentStatus };
    });
    if (convergence.fulfillmentStatus === "MULTI_SEND_PRICING_HOLD") {
      await servicePricingHold("multi", orderId).catch(() => console.error("Pricing alert deferred to multi-send worker", orderId));
    }
    if (!convergence.progressed) {
      const verifiedAmountInCents = authorityOrder.finalAmountInCents ?? authorityOrder.amountInCents;
      const isEligibleLiveCustomerPayment =
        Number.isInteger(verifiedAmountInCents) &&
        verifiedAmountInCents > 0 &&
        authorityOrder.origin !== "ADMIN_COMP" &&
        isLivePayment &&
        !localMockAllowed &&
        !authorityOrder.isTest &&
        !authorityOrder.isComp &&
        !authorityOrder.isFounderTest &&
        authorityOrder.paymentMethod === "STRIPE";
      if (isEligibleLiveCustomerPayment) {
        try {
          const rawSessionId =
            (authorityOrder.attribution as any)?.sessionId ||
            authorityOrder.sessionId ||
            `sess_${orderId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
          await recordServerTelemetry({
            eventName: "purchase_verified",
            sessionId: rawSessionId,
            orderId,
            metadata: {
              amountInCents: capturedAmountCents,
              isTest: false,
              paymentMode: "live",
              isMultiSend: true,
              recipientCount: authorityOrder.multiSend.recipients.length,
            },
            experienceVersion: authorityOrder.experienceVersion,
          });
        } catch (telErr) {
          console.warn("[OrderProcessor] Notice recording multi-send purchase_verified telemetry:", telErr);
        }
      }
    }
    return { success: true, status: convergence.status, alreadyProcessed: convergence.progressed };
  }

  // 1. Atomic Locking via Firestore Transaction:
  // Read and check status atomically, and claim the 'DISPATCHING' lock.
  // This guarantees that even under extreme concurrency, only ONE thread acquires the lock.
  try {
    order = await firestoreDb.runTransaction(async (transaction: any) => {
      const docRef = getOrdersCollection().doc(orderId);
      const snapshot = await transaction.get(docRef);

      if (!snapshot.exists) {
        throw new Error(`Order ${orderId} not found in database.`);
      }

      const existingOrder = snapshot.data() as Order;

      // Recheck contact authorization inside the same transaction that takes the
      // dispatch lock. A webhook may have read an older synced snapshot while a
      // capability update was claiming its pending marker.
      if ((existingOrder.contactPolicyVersion === 1 || existingOrder.contactEmailChoice) && (!existingOrder.contactEmailChoice || existingOrder.contactEmailSyncStatus !== "synced")) {
        transaction.update(docRef, {
          status: "PAYMENT_RECEIVED",
          fulfillmentStatus: "CONTACT_RECOVERY_REQUIRED",
          fulfillmentError: "Contact preference synchronization is pending; dispatch is held.",
          updatedAt: Date.now(),
        });
        return { ...existingOrder, status: "PAYMENT_RECEIVED", fulfillmentStatus: "CONTACT_RECOVERY_REQUIRED" };
      }

      // Check if already dispatched, processing, or actively being dispatched
      const isStaleLock =
        existingOrder.status === "DISPATCHING" &&
        existingOrder.dispatchStartedAt &&
        Date.now() - existingOrder.dispatchStartedAt > 5 * 60 * 1000;

      if (isStaleLock) {
        transaction.update(docRef, expiredPersonalClaim());
        return { ...existingOrder, status: "DISPATCH_UNCERTAIN" };
      }

      if (
        ownedBySupplierQueue(existingOrder) ||
        existingOrder.status === "DISPATCHING" ||
        existingOrder.status === "DISPATCH_UNCERTAIN" ||
        existingOrder.status === "PROCESSING_HANDWRYTTEN" ||
        existingOrder.status === "MAILED" ||
        existingOrder.status === "AWAITING_RECIPIENT_ADDRESS"
      ) {
        throw new DuplicateDispatchError(
          existingOrder.status,
          existingOrder.handwryttenOrderId
        );
      }

      const finalEmail = effectiveOrderEmail(existingOrder, customerEmail);
      if (existingOrder.customerEmail !== finalEmail) {
        await repairChangedOrder(transaction, existingOrder, { ...existingOrder, customerEmail: finalEmail });
      }

      if (existingOrder.addressDeferred || (existingOrder as any).address_deferred) {
        transaction.update(docRef, {
          status: "AWAITING_RECIPIENT_ADDRESS",
          fulfillmentStatus: finalEmail ? "AWAITING_RECIPIENT_ADDRESS" : "CONTACT_RECOVERY_REQUIRED",
          stripePaymentId: paymentIntentId,
          customerEmail: finalEmail,
          // Keep a stable receipt date for admin recovery and measurement write failures.
          deferredPaymentVerifiedAt: existingOrder.purchaseMeasurement?.verifiedAt ?? observedAt,
          ...(finalEmail && existingOrder.fulfillmentStatus === "CONTACT_RECOVERY_REQUIRED" ? { fulfillmentError: "" } : {}),
          updatedAt: Date.now(),
          ...(clientContext?.isTest !== undefined || clientContext?.paymentMode
            ? {
                isTest: Boolean(clientContext?.isTest ?? (clientContext?.paymentMode !== "live")),
                paymentMode: clientContext?.paymentMode || "stripe_test",
              }
            : {}),
        });

        return {
          ...existingOrder,
          status: "AWAITING_RECIPIENT_ADDRESS",
          fulfillmentStatus: finalEmail ? "AWAITING_RECIPIENT_ADDRESS" : "CONTACT_RECOVERY_REQUIRED",
          stripePaymentId: paymentIntentId,
          customerEmail: finalEmail,
        };
      }

      const claim = personalClaim();
      transaction.update(docRef, {
        status: "DISPATCHING",
        stripePaymentId: paymentIntentId,
        customerEmail: finalEmail,
        ...claim,
        updatedAt: Date.now(),
        ...(clientContext?.isTest !== undefined || clientContext?.paymentMode
          ? {
              isTest: Boolean(clientContext?.isTest ?? (clientContext?.paymentMode !== "live")),
              paymentMode: clientContext?.paymentMode || "stripe_test",
            }
          : {}),
      });

      return {
        ...existingOrder, ...claim,
        status: "DISPATCHING",
        stripePaymentId: paymentIntentId,
        customerEmail: finalEmail,
      };
    });
  } catch (err: unknown) {
    if (err instanceof DuplicateDispatchError) {
      if (err.status === "DISPATCH_UNCERTAIN") {
        return {
          success: false,
          status: "DISPATCH_UNCERTAIN",
          error: "Supplier submission outcome is uncertain; reconcile before retrying.",
        };
      }
      console.log(
        `[OrderProcessor] Idempotency lock active: Order ${orderId} is currently '${err.status}' (HW ID: ${err.handwryttenOrderId || "pending"}). Safely dropping duplicate dispatch.`
      );
      return {
        success: true,
        status: err.status,
        handwryttenOrderId: err.handwryttenOrderId,
        alreadyProcessed: true,
      };
    }

    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("not found")) {
      return {
        success: false,
        status: "NOT_FOUND",
        error: msg,
      };
    }

    console.error(`[OrderProcessor] Transaction exception for order ${orderId}:`, msg);
    throw err;
  }

  // A stale provider submission is ambiguous. Never blindly submit physical mail again.
  if (order.status === "DISPATCH_UNCERTAIN") {
    return {
      success: false,
      status: "DISPATCH_UNCERTAIN",
      error: "Supplier submission outcome is uncertain; reconcile before retrying.",
    };
  }
  if (order.status === "PAYMENT_RECEIVED" && order.fulfillmentStatus === "CONTACT_RECOVERY_REQUIRED") {
    return { success: true, status: "PAYMENT_RECEIVED", error: "Payment received; contact preference reconciliation is required before fulfillment." };
  }

  try {
    await savePaidOrderReminder(order, effectiveOrderEmail(order, customerEmail));
  } catch (reminderErr) {
    console.warn("[OrderProcessor] Notice saving opted-in occasion reminder:", reminderErr instanceof Error ? reminderErr.message : "unknown error");
  }

  // Capture authority and analytics projection were persisted before lock acquisition above.
  const expectedAmountCents = order.finalAmountInCents ?? order.amountInCents ?? 900;

  // Underpayment check
  if (
    clientContext?.amountReceivedCents !== undefined &&
    clientContext.amountReceivedCents < expectedAmountCents
  ) {
    const errorMsg = `Amount received (${clientContext.amountReceivedCents} cents) is less than required order subtotal (${expectedAmountCents} cents).`;
    console.error(`[OrderProcessor Critical] ${errorMsg} on Order ${orderId}. Halting fulfillment.`);
    await updateOrderStatus(orderId, {
      status: "PAYMENT_VERIFICATION_FAILED",
      fulfillmentError: errorMsg,
    } as any);
    await logIncident({
      type: "STRIPE",
      category: "OPERATOR_ACTION",
      severity: "error",
      summary: `Payment Mismatch on Order ${orderId}`,
      technicalDetails: errorMsg,
      metadata: {
        orderId,
        amountReceived: clientContext.amountReceivedCents,
        expectedAmount: expectedAmountCents,
      },
    });
    return {
      success: false,
      status: "PAYMENT_VERIFICATION_FAILED",
      error: errorMsg,
    };
  }

  // Record revenue authority only for positive, live Stripe customer captures.
  const verifiedAmountInCents = order.finalAmountInCents ?? order.amountInCents;
  const isEligibleLiveCustomerPayment =
    Number.isInteger(verifiedAmountInCents) && verifiedAmountInCents > 0 &&
    authorityOrder.origin !== "ADMIN_COMP" && clientContext?.paymentMode === "live" && !clientContext.isTest &&
    !order.isTest && !order.isComp && !order.isFounderTest && !order.isInternationalPreview &&
    order.fulfillmentStatus !== "INTERNATIONAL_PREVIEW_HOLD" && order.paymentMethod === "STRIPE";
  if (isEligibleLiveCustomerPayment) {
    try {
      if (clientContext?.simulateAnalyticsOutage) {
        throw new Error("Simulated analytics telemetry outage");
      }
      const rawSessionId =
        (order.attribution as any)?.sessionId ||
        order.sessionId ||
        `sess_${orderId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
      await recordServerTelemetry({
        eventName: "purchase_verified",
        sessionId: rawSessionId,
        orderId,
        metadata: {
          amountInCents: capturedAmountCents,
          isTest: Boolean(clientContext?.isTest || order.isTest),
          paymentMode: clientContext?.paymentMode || order.paymentMode || "stripe_test",
        },
        experienceVersion: order.experienceVersion,
      });
    } catch (telErr) {
      console.warn("[OrderProcessor] Notice recording purchase_verified telemetry:", telErr);
    }
  }



  // Payment entry points own receipt delivery after verification. Never send before the shared claim.
  if (order.status === "AWAITING_RECIPIENT_ADDRESS" || order.addressDeferred || order.address_deferred) {
    return {
      success: true,
      status: "AWAITING_RECIPIENT_ADDRESS",
    };
  }

  // S0-06: Reject orders without a personal sender name and return address before fulfillment
  const senderValidation = validatePersonalSender(order.returnAddress);
  if (!senderValidation.valid) {
    const errorMsg = senderValidation.error || "Missing or invalid personal sender return address.";
    console.error(`[OrderProcessor Critical] ${errorMsg} on Order ${orderId}. Halting fulfillment.`);

    await updateOrderStatus(orderId, {
      status: "QUEUED_FOR_FULFILLMENT",
      fulfillmentError: `${errorMsg} Requires operator review.`,
    });

    await logIncident({
      type: "HANDWRYTTEN",
      category: "OPERATOR_ACTION",
      severity: "error",
      summary: `Invalid/Missing Sender Address on Order ${orderId}`,
      technicalDetails: `${errorMsg} Automatic dispatch halted to prevent brand-name or missing sender delivery.`,
      metadata: { orderId, returnAddress: order.returnAddress },
    });

    return {
      success: false,
      status: "QUEUED_FOR_FULFILLMENT",
      error: errorMsg,
    };
  }

  const isTestModePayment = Boolean(
    clientContext?.isTest ||
    clientContext?.paymentMode === "stripe_test" ||
    clientContext?.paymentMode === "local_mock"
  );

  const recipientCountry = normalizeCountryCode(order.recipientAddress?.country) || (order.recipientAddress?.country ? null : "US");
  const isInternationalOrder = recipientCountry && recipientCountry !== "US";

  let fulfillment: Awaited<ReturnType<typeof fulfillHandwryttenOrder>>;

  if (!isTestModePayment && await isOperationalControlPaused("fulfillment")) {
    await updateOrderStatus(orderId, {
      status: "QUEUED_FOR_FULFILLMENT",
      fulfillmentError: "Supplier submission is paused by an administrator; paid order remains queued.",
    });
    return { success: true, status: "QUEUED_FOR_FULFILLMENT" };
  }

  if (isTestModePayment) {
    // Test/Live safety boundary: Test payments must NEVER submit to live Handwrytten supplier
    console.log(
      `[OrderProcessor] Test payment mode active (${clientContext?.paymentMode || "stripe_test"}). Skipping live Handwrytten dispatch.`
    );
    fulfillment = {
      success: true,
      order_id: `test_hw_${orderId}`,
    };
  } else {
    // 5. Submit once with our order reference. A deterministic reference alone
    // does not establish supplier-side idempotency or safe transport retries.
    fulfillment = await fulfillHandwryttenOrder({
      orderId,
      imageUrl: order.frontImageUrl,
      ...(order.uploadMaster ? { uploadMaster: order.uploadMaster } : {}),
      printedGreeting: order.printedMessage,
      handwrittenMessage: order.handwrittenNote,
      fontId: order.fontStyleId || "1",
      recipient: order.recipientAddress,
      returnAddress: order.returnAddress,
      scheduledSendDate: order.scheduledSendDate,
    });
  }

  if (fulfillment.paced) {
    await queueSupplierOrder(orderId, "paid", fulfillment.paced, undefined, order.personalAttemptId);
    return { success: true, status: "QUEUED_FOR_FULFILLMENT" };
  }
  if (!fulfillment.success) {
    const rawError = fulfillment.error || "";
    console.error(`[OrderProcessor] Handwrytten dispatch queued/failed for Order ${orderId}:`, rawError);
    await finishPersonalClaim(orderId, order.personalAttemptId, {
      status: "DISPATCH_UNCERTAIN",
      fulfillmentError: rawError || "Supplier outcome unconfirmed; reconcile before retrying",
    });

    const isBillingError = /payment|billing|balance|credit|funds/i.test(rawError);
    const isAddressError = /address|zip|postal|city|state|street/i.test(rawError);

    const category = fulfillment.details?.providerSystemicFailure ? "OPERATOR_ACTION" : isBillingError
      ? "STUDIO_BILLING"
      : isAddressError
      ? "OPERATOR_ACTION"
      : "TRANSIENT";

    const summaryPrefix = isBillingError
      ? "[Studio Wholesale Billing] Supplier account needs review"
      : isAddressError
      ? "[Recipient Address Error] Recipient address rejected"
      : "Handwrytten robotic pen dispatch failed";

    await logIncident({
      type: "HANDWRYTTEN",
      category,
      severity: "error",
      summary: `${summaryPrefix} for Order ${orderId}: ${rawError || "Fulfillment API error"}`,
      technicalDetails: rawError || "Handwrytten singleStepOrder API error",
      metadata: { orderId, operationId: order.operationId || operationId, details: fulfillment.details },
    });

    try {
      const rawSessionId =
        (order.attribution as any)?.sessionId ||
        order.sessionId ||
        `sess_${orderId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
      await recordServerTelemetry({
        eventName: "fulfillment_failed",
        sessionId: rawSessionId,
        orderId,
        metadata: {
          error: rawError,
          isTest: isTestModePayment,
        },
        experienceVersion: order.experienceVersion,
      });
    } catch (telErr) {
      console.warn("[OrderProcessor] Notice recording fulfillment_failed telemetry:", telErr);
    }

    return {
      success: false,
      status: "DISPATCH_UNCERTAIN",
      error: rawError,
    };
  }

  // 6. Update Firestore Order to PROCESSING_HANDWRYTTEN
  await finishPersonalClaim(orderId, order.personalAttemptId, {
    status: "PROCESSING_HANDWRYTTEN",
    handwryttenOrderId: fulfillment.order_id,
    fulfillmentError: undefined,
    ...(clientContext?.isTest !== undefined || clientContext?.paymentMode
      ? {
          isTest: Boolean(clientContext?.isTest ?? (clientContext?.paymentMode !== "live")),
          paymentMode: clientContext?.paymentMode || "stripe_test",
        }
      : {}),
  } as any);

  await afterPaidDispatch(orderId, order, fulfillment, isTestModePayment, customerEmail, clientContext);
  return {
    success: true,
    status: "PROCESSING_HANDWRYTTEN",
    handwryttenOrderId: fulfillment.order_id,
  };
}

export async function afterPaidDispatch(orderId: string, order: Order, fulfillment: { order_id?: string },
  isTestModePayment: boolean, customerEmail?: string, clientContext?: ProcessOrderOptions) {
  // 7. Auto-resolve any prior incidents for this order
  try {
    await resolveIncidentsForOrder(
      orderId,
      `Self-resolved via successful robotic pen dispatch (HW ID: ${fulfillment.order_id})`
    );
  } catch (resolveErr) {
    console.warn("[OrderProcessor] Notice auto-resolving prior incidents:", resolveErr);
  }

  // 8. Mark image as CLAIMED in image_cache_pool if matched
  try {
    const cacheSnapshot = await getImageCachePoolCollection()
      .where("imageUrl", "==", order.frontImageUrl)
      .limit(1)
      .get();

    if (!cacheSnapshot.empty) {
      const docId = cacheSnapshot.docs[0].id;
      await getImageCachePoolCollection().doc(docId).update({
        status: "CLAIMED",
      });
    }
  } catch (cacheErr) {
    console.warn("[OrderProcessor] Notice updating cache pool status:", cacheErr);
  }

  // 9. Dispatch Meta Conversions API (CAPI) Purchase Event (deduplicated via event_id: orderId)
  if (!order.metaCapiTrackedAt && order.origin !== "ADMIN_COMP" && !order.isComp && order.paymentMethod !== "STUDIO_COMP") {
    try {
      await sendMetaCapiPurchaseEvent({
        order: {
          ...order,
          customerEmail: effectiveOrderEmail(order, customerEmail),
        },
        clientIp: clientContext?.clientIp,
        userAgent: clientContext?.userAgent,
      });
      await updateOrderStatus(orderId, {
        metaCapiTrackedAt: Date.now(),
      });
    } catch (capiErr) {
      console.warn("[OrderProcessor] Notice sending Meta CAPI purchase event:", capiErr);
    }
  }

  // Record server authority telemetry for submitted fulfillment
  try {
    const rawSessionId =
      (order.attribution as any)?.sessionId ||
      order.sessionId ||
      `sess_${orderId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
    await recordServerTelemetry({
      eventName: "fulfillment_submitted",
      sessionId: rawSessionId,
      orderId,
      metadata: {
        handwryttenOrderId: fulfillment.order_id,
        isTest: isTestModePayment,
      },
      experienceVersion: order.experienceVersion,
    });
  } catch (telErr) {
    console.warn("[OrderProcessor] Notice recording fulfillment_submitted telemetry:", telErr);
  }

  console.log(`[OrderProcessor] Order ${orderId} successfully dispatched! HW ID: ${fulfillment.order_id}`);
}

/** Dispatches an explicitly accepted, fully comped admin order without creating a payment. */
export async function processAdminCompOrder(orderId: string, fulfillmentAdapter: typeof fulfillHandwryttenOrder = fulfillHandwryttenOrder): Promise<ProcessPaidOrderResult> {
  const existing = await getOrderById(orderId);
  if (!existing) return { success: false, status: "NOT_FOUND", error: "Order not found." };
  if (ownedBySupplierQueue(existing)) return { success: true, status: existing.status, alreadyProcessed: true };
  if (existing.origin !== "ADMIN_COMP" || !existing.adminCompQuote ||
      !isAdminCompQuoteSnapshotValid(existing.adminCompQuote) || existing.adminCompQuoteId !== existing.adminCompQuote.quoteId ||
      existing.adminCompQuote.customerPayableCents !== 0) {
    return { success: false, status: "QUEUED_FOR_FULFILLMENT", error: "Only a verified zero-balance admin comp can be dispatched." };
  }
  if (existing.fulfillmentStatus === "ADMIN_COMP_REVIEW_HOLD" || existing.adminCompLifecycle === "review_only_held" || existing.isInternationalPreview) {
    return { success: false, status: "QUEUED_FOR_FULFILLMENT", error: "Staging-held or international preview admin orders cannot be dispatched after a configuration change." };
  }
  if (process.env.STAGING_REVIEW_ONLY === "true") {
    await updateOrderStatus(orderId, { adminCompLifecycle: "review_only_held", fulfillmentStatus: "ADMIN_COMP_REVIEW_HOLD", updatedAt: Date.now() } as any);
    return { success: true, status: "PAYMENT_RECEIVED", error: "Staging review only: dispatch is held." };
  }
  let order: Order;
  try {
    order = await firestoreDb.runTransaction(async (tx: any) => {
      const ref = getOrdersCollection().doc(orderId);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("Order not found.");
      const current = snap.data() as Order;
      if (current.origin !== "ADMIN_COMP" || current.amountInCents !== 0 || !current.adminCompQuote ||
          !isAdminCompQuoteSnapshotValid(current.adminCompQuote) || current.adminCompQuote.customerPayableCents !== 0 ||
          current.adminCompQuoteId !== current.adminCompQuote.quoteId) throw new Error("Only a verified zero-balance admin comp can be dispatched.");
      if (current.fulfillmentStatus === "ADMIN_COMP_REVIEW_HOLD" || current.isInternationalPreview) throw new Error("Staging-held or international preview admin orders cannot be dispatched after a configuration change.");
      if (current.addressDeferred || current.address_deferred) throw new Error("Address-deferred admin orders cannot be dispatched.");
      if (ownedBySupplierQueue(current) || ["DISPATCHING", "PROCESSING_HANDWRYTTEN", "MAILED", "AWAITING_RECIPIENT_ADDRESS", "DISPATCH_UNCERTAIN"].includes(current.status)) {
        throw new DuplicateDispatchError(current.status, current.handwryttenOrderId);
      }
      // Never demote a completed or uncertain comp when an account pause is active.
      const controls = await tx.get(firestoreDb.collection("system_config").doc("operational_controls"));
      if (controls.data()?.fulfillment?.paused) {
        const held = { adminCompLifecycle:"paid_ready", status:"QUEUED_FOR_FULFILLMENT",
          fulfillmentError:"Supplier submission is paused by an administrator.", updatedAt:Date.now() } as const;
        tx.update(ref, held);
        return { ...current, ...held };
      }
      const country = normalizeCountryCode(current.recipientAddress?.country) || (current.recipientAddress?.country ? null : "US");
      const supplier = country && getSupplierCountry(country);
      if (!country || !supplier || supplier.suspended || (country !== "US" && current.supplierCountryId !== supplier.supplierCountryId)) throw new Error("Accepted supplier country mapping is missing or invalid.");
      const sender = validatePersonalSender(current.returnAddress);
      if (!sender.valid) throw new Error(sender.error || "Personal US return address required.");
      const { validateMailingAddress } = await import("./mailing-destinations");
      const address = validateMailingAddress(current.recipientAddress);
      if (!address.valid) throw new Error(address.errors[0] || "Recipient address is incomplete.");
      if (current.fulfillmentStatus === "ADMIN_COMP_SUPPLIER_ACCEPTED") throw new DuplicateDispatchError("PROCESSING_HANDWRYTTEN", current.handwryttenOrderId);
      const claim = personalClaim();
      tx.update(ref, { status: "DISPATCHING", adminCompLifecycle: "dispatching", ...claim, updatedAt: Date.now() });
      return { ...current, ...claim, status: "DISPATCHING", adminCompLifecycle: "dispatching" };
    });
  } catch (error) {
    if (error instanceof DuplicateDispatchError) {
      if (error.status === "DISPATCH_UNCERTAIN") return { success: false, status: error.status, handwryttenOrderId: error.handwryttenOrderId, error: "Supplier submission outcome is uncertain; reconcile before retrying." };
      return { success: true, status: error.status, handwryttenOrderId: error.handwryttenOrderId, alreadyProcessed: true };
    }
    return { success: false, status: "QUEUED_FOR_FULFILLMENT", error: error instanceof Error ? error.message : "Admin comp validation failed." };
  }
  if (order.status === "QUEUED_FOR_FULFILLMENT") return { success:true, status:order.status };
  let fulfillment: Awaited<ReturnType<typeof fulfillHandwryttenOrder>>;
  try {
    fulfillment = await fulfillmentAdapter({
      orderId, imageUrl: order.frontImageUrl,
      ...(order.uploadMaster ? { uploadMaster: order.uploadMaster } : {}), printedGreeting: order.printedMessage,
      handwrittenMessage: order.handwrittenNote, fontId: order.fontStyleId || "1",
      recipient: order.recipientAddress, returnAddress: order.returnAddress,
      scheduledSendDate: order.scheduledSendDate,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Supplier submission outcome is unconfirmed.";
    await finishPersonalClaim(orderId, order.personalAttemptId, { status: "DISPATCH_UNCERTAIN", adminCompLifecycle: "failed", fulfillmentError: message } as any);
    return { success: false, status: "DISPATCH_UNCERTAIN", error: message };
  }
  if (fulfillment.paced) {
    await queueSupplierOrder(orderId, "comp", fulfillment.paced, undefined, order.personalAttemptId);
    return { success: true, status: "QUEUED_FOR_FULFILLMENT" };
  }
  if (!fulfillment.success) {
    await finishPersonalClaim(orderId, order.personalAttemptId, { status: "DISPATCH_UNCERTAIN", adminCompLifecycle: "failed", fulfillmentError: fulfillment.error || "Supplier outcome unconfirmed." } as any);
    return { success: false, status: "DISPATCH_UNCERTAIN", error: fulfillment.error || "Supplier outcome unconfirmed." };
  }
  await finishPersonalClaim(orderId, order.personalAttemptId, { status: "PROCESSING_HANDWRYTTEN", adminCompLifecycle: "supplier_accepted", fulfillmentStatus: "ADMIN_COMP_SUPPLIER_ACCEPTED", handwryttenOrderId: fulfillment.order_id, fulfillmentError: undefined } as any);
  return { success: true, status: "PROCESSING_HANDWRYTTEN", handwryttenOrderId: fulfillment.order_id };
}
