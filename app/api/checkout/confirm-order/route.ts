import { trySyncPostPurchaseOrder } from "@/lib/post-purchase/integration";
import { NextRequest, NextResponse } from "next/server";
import { getStripeClient, CARD_FLAT_RATE_CENTS } from "@/lib/stripe";
import { resolvePaymentMode, PaymentMode } from "@/lib/payment-mode";
import { processPaidOrder, verifyPaymentIntentForOrder } from "@/lib/order-processor";
import { recordPaymentCaptureFact, deriveCommercialKind } from "@/lib/financial-ledger";
import { getOrderById, updateOrderStatus } from "@/lib/firebase-admin";
import { logIncident } from "@/lib/incident-logger";
import { buildPurchaseMeasurement, persistPurchaseMeasurement, projectPurchaseMeasurementForOrder, validateVerifiedCapture } from "@/lib/purchase-measurement";
import { effectiveOrderEmail } from "@/lib/checkout-contact";
import { claimReceiptEmailDelivery, finishReceiptEmailDelivery } from "@/lib/receipt-email-delivery";
import { sendDeferredAddressReceiptEmail, sendOrderPenningReceiptEmail } from "@/lib/email/transactional";
import { runMultiSendWorkerPass } from "@/lib/multi-send/orders";
import { constantTimeStringEqual } from "@/lib/order-access-credentials";

function privateJson(body: unknown, init?: { status: number }) {
  return NextResponse.json(body, { ...init, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

function checkoutProofRequired() {
  return privateJson({ success: false, error: "Checkout proof is required." }, { status: 403 });
}

export async function POST(req: NextRequest) {
  try {
    const { orderId, paymentIntentId, customerEmail, verifyOnly, viewToken } = await req.json();
    const checkoutToken = req.headers.get("x-view-token") ?? viewToken;
    if (typeof checkoutToken !== "string" || !checkoutToken || checkoutToken.length > 1024) return checkoutProofRequired();

    if (typeof orderId !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(orderId)) {
      return privateJson({ error: "Missing required orderId parameter" }, { status: 400 });
    }

    const order = await getOrderById(orderId);
    if (!order || order.id !== orderId || !order.viewToken || !constantTimeStringEqual(checkoutToken, order.viewToken)) {
      return checkoutProofRequired();
    }
    if ((order.contactPolicyVersion === 1 || order.contactEmailChoice) && (!order.contactEmailChoice || order.contactEmailSyncStatus !== "synced")) {
      return privateJson({ success: false, status: "CONTACT_COMMIT_PENDING", error: "Your email preference is still being saved. Please retry before confirming payment." }, { status: 409 });
    }
    let purchaseMeasurement = order.purchaseMeasurement || null;

    const verifiedPaymentIntentId = paymentIntentId || order.stripePaymentId;

    if (!order.stripePaymentId || (paymentIntentId && paymentIntentId !== order.stripePaymentId)) {
      return privateJson({ success: false, status: "PAYMENT_VERIFICATION_FAILED", error: "PaymentIntent is not bound to this order." }, { status: 400 });
    }

    if (!verifiedPaymentIntentId) {
      await updateOrderStatus(orderId, {
        status: "PAYMENT_VERIFICATION_FAILED",
        fulfillmentError: "Missing PaymentIntent identifier for verification.",
      });
      return privateJson(
        { success: false, error: "Missing paymentIntentId. Payment verification failed." },
        { status: 400 }
      );
    }

    let mode: PaymentMode;
    try {
      mode = resolvePaymentMode();
    } catch (modeErr: unknown) {
      const msg = modeErr instanceof Error ? modeErr.message : "Payment mode configuration error";
      console.error("[Confirm Order Critical] Payment mode error:", msg);
      await logIncident({
        type: "STRIPE",
        severity: "error",
        summary: "Payment Verification Misconfiguration",
        technicalDetails: msg,
      });
      return privateJson(
        { success: false, error: "Payment verification system is not configured." },
        { status: 503 }
      );
    }

    const isMockDevMode = mode === "local_mock";
    let isTest = isMockDevMode;
    let paymentMode: PaymentMode = mode;
    let customerEmailFromStripe: string | undefined;
    let serverVerifiedPaymentIntent: any;
    let captureObservedAt: number | undefined;

    if (!isMockDevMode) {
      // Synchronously verify PaymentIntent directly via Stripe API (Fail Closed)
      let pi;
      try {
        const stripe = getStripeClient();
        pi = await stripe.paymentIntents.retrieve(verifiedPaymentIntentId, { expand: ["latest_charge"] });
        captureObservedAt = Date.now();
        serverVerifiedPaymentIntent = pi;
      } catch (stripeErr: unknown) {
        const msg = stripeErr instanceof Error ? stripeErr.message : "Stripe API retrieval error";
        console.error(`[Confirm Order] Failed to retrieve PaymentIntent ${verifiedPaymentIntentId}:`, msg);

        await updateOrderStatus(orderId, {
          status: "PAYMENT_VERIFICATION_FAILED",
          fulfillmentError: `Stripe PaymentIntent verification error: ${msg}`,
        });

        await logIncident({
          type: "STRIPE",
          severity: "error",
          summary: `PaymentIntent Retrieval Failed for Order ${orderId}`,
          technicalDetails: msg,
          metadata: { orderId, paymentIntentId: verifiedPaymentIntentId },
        });

        return privateJson(
          {
            success: false,
            status: "PAYMENT_VERIFICATION_FAILED",
            error: `Unable to verify payment with processor: ${msg}`,
          },
          { status: 400 }
        );
      }

      const paymentCheck = verifyPaymentIntentForOrder({ paymentIntent: pi, orderId, order });
      const charge = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
      const chargeCreatedAt = charge?.payment_intent === pi.id && charge.paid && charge.captured &&
        charge.amount_captured === pi.amount_received && charge.currency === pi.currency && charge.livemode === pi.livemode
        ? charge.created * 1000 : undefined;
      if (pi.status === "succeeded") await recordPaymentCaptureFact({
        paymentIntentId: pi.id,
        amountCents: pi.amount_received ?? pi.amount ?? 0,
        currency: pi.currency || "usd",
        livemode: Boolean(pi.livemode),
        orderId: paymentCheck.valid ? orderId : undefined,
        commercialKind: paymentCheck.valid
          ? deriveCommercialKind({ amountCents: pi.amount_received ?? pi.amount ?? 0, livemode: Boolean(pi.livemode), isFounderTest: order.isFounderTest, isComp: order.isComp, paymentMethod: order.paymentMethod, origin: order.origin, explicitKind: (order.discountAmountInCents || 0) > 0 ? "discounted_paid" : undefined })
          : (pi.livemode ? "unresolved_historical" : "founder_test"),
        origin: order.origin,
        operationId: order.operationId || pi.metadata?.operationId,
        // A successfully captured charge provides a lower bound; intent creation and observation do not identify the capture moment.
        ...(Number.isSafeInteger(chargeCreatedAt) && chargeCreatedAt! > 0 ? { providerChargeCreatedAt: chargeCreatedAt } : {}),
      });
      if (!paymentCheck.valid) {
        await updateOrderStatus(orderId, {
          status: "PAYMENT_VERIFICATION_FAILED",
          fulfillmentError: paymentCheck.reason,
        });
        await logIncident({
          type: "STRIPE",
          severity: "error",
          summary: `Captured payment requires reconciliation for order ${orderId}`,
          technicalDetails: paymentCheck.reason || "Payment verification failed.",
          metadata: { orderId, paymentIntentId: pi.id },
        });
        return privateJson(
          { success: false, error: "Captured payment could not be matched to this order; fulfillment was not dispatched." },
          { status: 409 }
        );
      }

      // Assert status === 'succeeded'
      if (pi.status !== "succeeded") {
        await updateOrderStatus(orderId, {
          status: "PAYMENT_VERIFICATION_FAILED",
          fulfillmentError: `Payment status is ${pi.status}, expected succeeded`,
        });
        return privateJson(
          {
            success: false,
            status: "PAYMENT_NOT_SUCCEEDED",
            error: `Payment has not succeeded (current status: ${pi.status}).`,
          },
          { status: 400 }
        );
      }

      // Assert currency === 'usd'
      if (pi.currency?.toLowerCase() !== "usd") {
        await updateOrderStatus(orderId, {
          status: "PAYMENT_VERIFICATION_FAILED",
          fulfillmentError: `Currency mismatch: expected usd, got ${pi.currency}`,
        });
        return privateJson(
          { success: false, error: `Invalid currency: expected usd, got ${pi.currency}` },
          { status: 400 }
        );
      }

      // Assert amount matches expected order total
      const expectedAmountCents =
        typeof order.finalAmountInCents === "number" && order.finalAmountInCents >= 0
          ? order.finalAmountInCents
          : typeof order.amountInCents === "number" && order.amountInCents >= 0
          ? order.amountInCents
          : CARD_FLAT_RATE_CENTS;

      if (pi.amount !== expectedAmountCents) {
        const errorMsg = `Payment amount mismatch: expected ${expectedAmountCents}¢ ($${(
          expectedAmountCents / 100
        ).toFixed(2)}), got ${pi.amount}¢ ($${(pi.amount / 100).toFixed(2)})`;
        console.error(`[Confirm Order Alert] ${errorMsg} for order ${orderId}`);

        await updateOrderStatus(orderId, {
          status: "PAYMENT_VERIFICATION_FAILED",
          fulfillmentError: errorMsg,
        });

        await logIncident({
          type: "STRIPE",
          severity: "error",
          summary: `Payment Amount Mismatch for Order ${orderId}`,
          technicalDetails: errorMsg,
          metadata: { orderId, expected: expectedAmountCents, received: pi.amount },
        });

        return privateJson(
          { success: false, error: "Payment amount does not match expected order total." },
          { status: 400 }
        );
      }

      const captureError = validateVerifiedCapture(order, {
        paymentIntentId: pi.id,
        amount: pi.amount,
        amountReceived: pi.amount_received,
        currency: pi.currency,
      });
      if (captureError) {
        return privateJson({ success: false, status: "PAYMENT_VERIFICATION_FAILED", error: captureError }, { status: 400 });
      }

      // PaymentIntent must be explicitly bound to this order.
      if (pi.metadata?.orderId !== orderId) {
        const mismatchError = `PaymentIntent orderId mismatch: intent metadata has '${pi.metadata.orderId}', expected '${orderId}'`;
        await updateOrderStatus(orderId, {
          status: "PAYMENT_VERIFICATION_FAILED",
          fulfillmentError: mismatchError,
        });
        return privateJson(
          { success: false, error: "PaymentIntent metadata orderId mismatch." },
          { status: 400 }
        );
      }

      // In production environment without test mode allowed, assert livemode === true
      if (mode !== "stripe_test" && process.env.NODE_ENV === "production" && !pi.livemode) {
        const testModeError = "Test-mode payment intent used in production environment.";
        await updateOrderStatus(orderId, {
          status: "PAYMENT_VERIFICATION_FAILED",
          fulfillmentError: testModeError,
        });
        return privateJson(
          { success: false, error: testModeError },
          { status: 400 }
        );
      }

      customerEmailFromStripe = pi.receipt_email || undefined;
      isTest = !pi.livemode;
      paymentMode = pi.livemode ? "live" : "stripe_test";

    }

    const clientIp =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      undefined;
    const userAgent = req.headers.get("user-agent") || undefined;
    const resolvedEmail = effectiveOrderEmail(order, customerEmail || customerEmailFromStripe);

    // Process and fulfill the verified paid order (atomic locking handled in order-processor)
    const result = await processPaidOrder(
      orderId,
      verifiedPaymentIntentId,
      resolvedEmail,
      { clientIp, userAgent, isTest, paymentMode, verifiedPaymentIntent: serverVerifiedPaymentIntent, captureObservedAt, settleOnly: verifyOnly === true }
    );

    if (!result.success && result.offerRedemption?.status === "reconciliation_required") {
      return privateJson({ success: false, status: result.status, orderId, error: result.error, offerRedemption: result.offerRedemption }, { status: 409 });
    }

    if (result.requiresPriceReconfirmation || (verifyOnly === true && !result.success)) {
      return privateJson({ success: false, status: result.status, orderId, error: result.error, requiresPriceReconfirmation: result.requiresPriceReconfirmation, purchaseMeasurement }, { status: 409 });
    }

    if (result.success && serverVerifiedPaymentIntent) {
      const pi = serverVerifiedPaymentIntent;
      try {
        purchaseMeasurement = await persistPurchaseMeasurement(orderId, buildPurchaseMeasurement(order, {
          paymentIntentId: pi.id, amount: pi.amount, amountReceived: pi.amount_received,
          currency: pi.currency, livemode: pi.livemode,
        }));
      } catch {
        console.warn("[Confirm Order] Purchase measurement snapshot write unavailable.");
      }
    }
    purchaseMeasurement = await projectPurchaseMeasurementForOrder(order, purchaseMeasurement);
    if (verifyOnly === true) {
      return privateJson({ success: true, status: "PAYMENT_RECEIVED", orderId, purchaseMeasurement });
    }

    if (result.success && resolvedEmail) {
      try {
        const claim = await claimReceiptEmailDelivery(orderId);
        if (claim) {
          const isAddressDeferred = Boolean(
            claim.addressDeferred ||
            (claim as any).address_deferred ||
            claim.status === "AWAITING_RECIPIENT_ADDRESS"
          );
          try {
            const customerEmail = effectiveOrderEmail(claim, resolvedEmail);
            const sent = isAddressDeferred
              ? await sendDeferredAddressReceiptEmail({ order: claim, customerEmail })
              : await sendOrderPenningReceiptEmail({ order: claim, customerEmail });
            if (!sent.success) throw new Error(sent.error || "Receipt delivery failed.");
            await finishReceiptEmailDelivery(orderId, isAddressDeferred);
          } catch (sendErr: unknown) {
            const sendMsg = sendErr instanceof Error ? sendErr.message : String(sendErr);
            await finishReceiptEmailDelivery(orderId, isAddressDeferred, sendMsg);
          }
        }
      } catch (emailErr) {
        console.warn("[Confirm Order] Receipt email dispatch check failed:", emailErr);
      }
    }

    const offerRedemption = result.offerRedemption ?? { status: result.success && order.discountCode && order.origin !== "ADMIN_COMP" ? "redeemed" : "not_applicable" };

    await trySyncPostPurchaseOrder(orderId);

    if (
      result.success &&
      order.multiSend?.kind === "parent" &&
      paymentMode === "live" &&
      !isTest &&
      process.env.STAGING_REVIEW_ONLY !== "true" &&
      process.env.HANDWRYTTEN_TEST_MODE !== "true" &&
      process.env.NODE_ENV !== "test"
    ) {
      try {
        await runMultiSendWorkerPass({ targetOrderId: orderId, maxChildren: 25 });
      } catch (dispatchErr) {
        console.warn("[Confirm Order] Multi-send immediate dispatch pass deferred to worker:", dispatchErr);
      }
    }

    return privateJson({
      success: result.success,
      status: result.status,
      orderId,
      handwryttenOrderId: result.handwryttenOrderId,
      error: result.error,
      alreadyProcessed: result.alreadyProcessed,
      offerRedemption,
      purchaseMeasurement,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Error confirming order";
    console.error("[Confirm Order Exception]:", msg);
    return privateJson({ error: msg }, { status: 500 });
  }
}
