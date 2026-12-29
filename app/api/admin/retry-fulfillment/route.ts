import { personalClaim, finishPersonalClaim } from "@/lib/personal-dispatch";
import { supplierBusy } from "@/lib/handwrytten-pacing";
import { ownedBySupplierQueue } from "@/lib/handwrytten-wait";
import { NextRequest, NextResponse } from "next/server";
import {
  getOrderById, firestoreDb, getOrdersCollection,
  updateOrderStatus,
  getSystemIncidentsCollection,
  resolveIncidentsForOrder,
} from "@/lib/firebase-admin";
import { fulfillHandwryttenOrder } from "@/lib/handwrytten";
import { isOperationalControlPaused } from "@/lib/operational-controls";
import { verifyAdminAuth } from "@/lib/admin-auth";
import { MailingAddress } from "@/lib/types";
import { normalizeCountryCode } from "@/lib/mailing-destinations";
import { evaluateFulfillmentRetryGate } from "@/lib/investigation-service";

export async function POST(req: NextRequest) {
  try {
    if (process.env.STAGING_REVIEW_ONLY === "true") {
      return NextResponse.json({ error: "Supplier fulfillment is disabled during staging review.", code: "STAGING_REVIEW_ONLY" }, { status: 423 });
    }
    // 1. Authorization Gate (SPRINT-0007-T05, AC03)
    if (!verifyAdminAuth(req)) {
      return NextResponse.json(
        { error: "Unauthorized access to fulfillment retry" },
        { status: 401 }
      );
    }

    if (await isOperationalControlPaused("fulfillment")) {
      return NextResponse.json({ error: "Supplier submission is paused. The order remains queued for later inspection.", code: "FULFILLMENT_PAUSED" }, { status: 423 });
    }

    const body = await req.json();
    const {
      orderId,
      updatedRecipientAddress,
      incidentId,
      confirmBillableDispatch,
      idempotencyKey,
    } = body;

    if (!orderId) {
      return NextResponse.json({ error: "Missing orderId parameter" }, { status: 400 });
    }

    const order = await getOrderById(orderId);
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (order.multiSend?.kind === "parent") {
      return NextResponse.json({ error: "Batch deliveries cannot use singular retry or parent address correction. Resolve one recipient delivery by its child ID.", code: "MULTI_SEND_CHILD_REQUIRED" }, { status: 409 });
    }

    if (order.isInternationalPreview) {
      return NextResponse.json({ error: "International preview orders are held from supplier fulfillment." }, { status: 423 });
    }

    if (ownedBySupplierQueue(order)) {
      return NextResponse.json({ error: "This order is already waiting for fulfillment or review." }, { status: 409 });
    }
    if (await supplierBusy()) {
      return NextResponse.json({ error: "Supplier cooldown in progress. No order submitted. Retry after three minutes." },
        { status: 429, headers: { "Retry-After": "180" } });
    }
    // 2. If operator provided an updated or corrected address, apply it before gating
    let recipientToUse = order.recipientAddress;
    if (updatedRecipientAddress && typeof updatedRecipientAddress === "object") {
      const existingCountry = normalizeCountryCode(order.quote?.countryCode || order.recipientAddress?.country) || (order.recipientAddress?.country ? null : "US");
      const submittedCountry = typeof updatedRecipientAddress.country === "string" ? normalizeCountryCode(updatedRecipientAddress.country) : existingCountry;
      if (!existingCountry || submittedCountry !== existingCountry) {
        return NextResponse.json({ error: "Changing a paid order's destination requires a supported repricing flow." }, { status: 409 });
      }
      const addressUpdate: MailingAddress = {
        firstName: String(updatedRecipientAddress.firstName || "").trim(),
        lastName: String(updatedRecipientAddress.lastName || "").trim(),
        street1: String(updatedRecipientAddress.street1 || "").trim(),
        street2: String(updatedRecipientAddress.street2 || "").trim(),
        city: String(updatedRecipientAddress.city || "").trim(),
        state: existingCountry === "US" || existingCountry === "CA" ? String(updatedRecipientAddress.state || "").trim().toUpperCase() : String(updatedRecipientAddress.state || "").trim(),
        zip: String(updatedRecipientAddress.zip || "").trim(),
        country: existingCountry,
      };
      await updateOrderStatus(orderId, {
        recipientAddress: addressUpdate,
        addressDeferred: false,
        address_deferred: false,
      });
      recipientToUse = addressUpdate;
    }

    // 3. Pre-Retry Safety Gate Evaluation (SPRINT-0007-T03, AC03)
    const gate = await evaluateFulfillmentRetryGate(orderId);
    if (!gate.allowed) {
      console.warn(
        `[Admin Retry Blocked] Gate rejected retry for order ${orderId}: ${gate.reason} - ${gate.message}`
      );
      return NextResponse.json(
        {
          success: false,
          error: gate.message,
          reason: gate.reason,
          requiresReadSyncFirst: gate.requiresReadSyncFirst,
          safeToRetry: false,
          orderStatus: gate.orderStatus,
          suggestedAction: gate.suggestedAction,
        },
        { status: 409 }
      );
    }

    // 4. Require explicit billable confirmation (AC03)
    if (confirmBillableDispatch !== true) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Billable dispatch confirmation required before submitting to supplier. Operator must explicitly confirm billable physical card creation.",
          reason: "missing_confirmation",
          requiresReadSyncFirst: false,
          safeToRetry: true,
          suggestedAction: "retry_fulfillment",
        },
        { status: 409 }
      );
    }

    // Lock order into DISPATCHING to prevent concurrent submission races
    const claim = personalClaim();
    const claimed = await firestoreDb.runTransaction(async tx => {
      const ref = getOrdersCollection().doc(orderId);
      const current = (await tx.get(ref)).data() as typeof order | undefined;
      if (!current || current.status !== order.status || current.handwryttenOrderId ||
          ownedBySupplierQueue(current) || ["DISPATCHING", "DISPATCH_UNCERTAIN", "MAILED", "PROCESSING_HANDWRYTTEN"].includes(current.status)) return false;
      tx.update(ref, { status: "DISPATCHING", ...claim, updatedAt: Date.now() });
      return true;
    });
    if (!claimed) return NextResponse.json({ error: "Order changed. Refresh before retrying." }, { status: 409 });

    console.log(
      `[Admin] Pre-check passed. Retrying Handwrytten fulfillment for order: ${orderId} (idempotency: ${
        idempotencyKey || "none"
      })...`
    );

    const fulfillment = await fulfillHandwryttenOrder({
      orderId,
      imageUrl: order.frontImageUrl,
      ...(order.uploadMaster ? {uploadMaster: order.uploadMaster} : {}),
      printedGreeting: order.printedMessage,
      handwrittenMessage: order.handwrittenNote,
      fontId: order.fontStyleId || "1",
      recipient: recipientToUse,
      returnAddress: order.returnAddress,
      scheduledSendDate: order.scheduledSendDate,
    });

    if (fulfillment.paced) {
      await finishPersonalClaim(orderId, claim.personalAttemptId, { status: order.status, fulfillmentError: "Supplier cooldown. No order submitted." });
      return NextResponse.json({ error: "Supplier cooldown in progress. Retry after three minutes." },
        { status: 429, headers: { "Retry-After": "180" } });
    }
    if (!fulfillment.success) {
      console.error(`[Admin] Retry fulfillment failed for ${orderId}:`, fulfillment.error);
      await finishPersonalClaim(orderId, claim.personalAttemptId, {
        status: "DISPATCH_UNCERTAIN",
        fulfillmentError: fulfillment.error || "Retry fulfillment failed",
      });
      return NextResponse.json(
        {
          success: false,
          error: fulfillment.error,
        },
        { status: 400 }
      );
    }

    await finishPersonalClaim(orderId, claim.personalAttemptId, {
      status: "PROCESSING_HANDWRYTTEN",
      handwryttenOrderId: fulfillment.order_id,
      fulfillmentError: "",
    });

    // Auto-resolve any associated incidents
    try {
      if (incidentId) {
        await getSystemIncidentsCollection().doc(incidentId).update({
          resolved: true,
          resolvedAt: Date.now(),
          resolutionNote: `Resolved via admin retry (HW ID: ${fulfillment.order_id})`,
        });
      }
      await resolveIncidentsForOrder(
        orderId,
        `Resolved via admin fulfillment retry (HW ID: ${fulfillment.order_id})`
      );
    } catch (incErr) {
      console.warn("[Admin] Notice resolving incident during retry:", incErr);
    }

    console.log(`[Admin] Order ${orderId} successfully fulfilled! HW ID: ${fulfillment.order_id}`);
    return NextResponse.json({
      success: true,
      handwryttenOrderId: fulfillment.order_id,
      status: "PROCESSING_HANDWRYTTEN",
      fulfillmentStateLabel: "Submitted to Supplier",
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Error executing retry";
    console.error("[Admin Retry Error]:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
