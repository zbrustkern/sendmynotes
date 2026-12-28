import { constantTimeStringEqual, createOrderReadToken } from "@/lib/order-access-credentials";
import { NextRequest, NextResponse } from "next/server";
import { getOrderById, updateOrderStatus } from "@/lib/firebase-admin";
import { processPaidOrder } from "@/lib/order-processor";
import { US_STATES } from "@/components/v3/Step3EnvelopeAddressing";
import { sendAddressReceivedEmail } from "@/lib/email/transactional";
import { normalizeCountryCode } from "@/lib/mailing-destinations";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: "Missing order ID" }, { status: 400 });
    }

    const body = await req.json();
    const token = body.token || req.nextUrl.searchParams.get("token") || req.headers.get("x-view-token");

    const order = await getOrderById(id);
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    // Verify view token
    if (!order.viewToken || !token || !constantTimeStringEqual(token, order.viewToken)) {
      return NextResponse.json({ error: "Invalid or expired access token" }, { status: 401 });
    }
    if (order.multiSend?.kind === "parent") {
      return NextResponse.json({ error: "Recipient address recovery is managed per batch delivery.", code: "MULTI_SEND_CHILD_REQUIRED" }, { status: 409 });
    }

    // This public token endpoint may complete only an unpaid-address workflow's already-paid
    // domestic order. Do not let it reroute a processed order or change a quoted destination.
    if (!(order.addressDeferred || order.address_deferred || order.status === "AWAITING_RECIPIENT_ADDRESS")) {
      return NextResponse.json({ error: "This order is not awaiting a recipient address." }, { status: 409 });
    }
    const orderCountry = normalizeCountryCode(order.quote?.countryCode || order.recipientAddress?.country) || (order.recipientAddress?.country ? null : "US");
    if (orderCountry !== "US" || (order.quote && order.quote.countryCode !== "US")) {
      return NextResponse.json({ error: "Address deferral is unavailable for international destinations." }, { status: 409 });
    }
    if (body.country !== undefined && normalizeCountryCode(body.country) !== "US") {
      return NextResponse.json({ error: "A deferred address must remain in the quoted United States destination." }, { status: 409 });
    }

    const street1 = (body.street1 || "").trim();
    const street2 = (body.street2 || "").trim();
    const city = (body.city || "").trim();
    const state = (body.state || "").trim().toUpperCase();
    const zip = (body.zip || "").trim();

    if (!street1) {
      return NextResponse.json({ error: "Street address is required" }, { status: 400 });
    }
    if (!city) {
      return NextResponse.json({ error: "City is required" }, { status: 400 });
    }
    if (!state || !US_STATES.some((s) => s.code === state)) {
      return NextResponse.json({ error: "A valid 2-letter US state is required" }, { status: 400 });
    }
    if (!zip || zip.length < 5) {
      return NextResponse.json({ error: "A valid 5-digit US ZIP code is required" }, { status: 400 });
    }

    // Update order with completed recipient address and clear deferred flag
    const updatedRecipient = {
      ...order.recipientAddress,
      street1,
      street2,
      city,
      state,
      zip,
      country: "US",
    };

    await updateOrderStatus(id, {
      recipientAddress: updatedRecipient,
      addressDeferred: false,
      address_deferred: false,
      status: "QUEUED_FOR_FULFILLMENT",
      fulfillmentStatus: "QUEUED_FOR_FULFILLMENT",
      updatedAt: Date.now(),
    } as any);

    // Immediately trigger Handwrytten fulfillment dispatch
    const dispatchResult = await processPaidOrder(
      id,
      order.stripePaymentId || `pi_deferred_${id}`,
      order.customerEmail,
      {
        isTest: Boolean(order.isTest),
        paymentMode: order.paymentMode || (order.isTest ? "stripe_test" : "live"),
      }
    );

    // Address completion is an update to the original paid order, never a new receipt.
    if (order.customerEmail && order.contactEmailChoice !== "omitted" && process.env.STAGING_REVIEW_ONLY !== "true") {
      try {
        const current = await getOrderById(id);
        const delivery = await sendAddressReceivedEmail({
          order: current ?? order, customerEmail: order.customerEmail,
        });
        await updateOrderStatus(id, delivery.success
          ? { addressCompletedEmailSentAt: Date.now(), addressCompletedEmailStatus: "sent" }
          : { addressCompletedEmailStatus: "failed" });
        if (!delivery.success) console.warn("[Complete Address] Address email delivery failed.");
      } catch {
        console.warn("[Complete Address] Could not complete address email delivery.");
      }
    }

    return NextResponse.json({
      success: true,
      orderId: id,
      readToken: createOrderReadToken(id, order.viewToken),
      fulfillmentStatus: dispatchResult.status,
      handwryttenOrderId: dispatchResult.handwryttenOrderId,
    }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Error completing recipient address";
    console.error("[Complete Address Error]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
