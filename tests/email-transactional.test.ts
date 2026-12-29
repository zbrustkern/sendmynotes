import assert from "assert";
import { mock } from "node:test";
import { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import { getResendApiKey, getResendClient, resend } from "@/lib/email/resend";
import {
  sendDeferredAddressReceiptEmail,
  sendOrderPenningReceiptEmail,
} from "@/lib/email/transactional";
import { LARGE_ORDER_DELAY_MS } from "../lib/large-order";
import { calculateDeliveryEstimate } from "../lib/delivery-estimate";
import { Order } from "@/lib/types";

console.log("=================================================");
console.log("🧪 RUNNING RESEND & TRANSACTIONAL EMAIL TEST SUITE");
console.log("=================================================");

async function runTests() {
  // Test 1: Helper utility retrieves key from GSM or env fallback and caches in memory
  console.log("\n--- 1. Testing Resend API Key Retrieval & In-Memory Caching ---");
  const lookup = mock.method(SecretManagerServiceClient.prototype, "accessSecretVersion", async () => [
    { payload: { data: Buffer.from("re_offline_ci_fixture") } },
  ]);
  const key1 = await getResendApiKey();
  assert.equal(key1, "re_offline_ci_fixture");

  // Call a second time - should hit the cache immediately
  const key2 = await getResendApiKey();
  assert.equal(lookup.mock.callCount(), 1);
  assert.strictEqual(key1, key2, "Second retrieval must return identical cached key");
  console.log("✅ PASS: In-memory key caching verified");

  // Test 2: Resend Singleton Client Export & Safe Proxy
  console.log("\n--- 2. Testing Resend Singleton Client Initialization ---");
  const client = await getResendClient();
  console.log("getResendClient() returned:", client ? "Resend instance" : "null (safe fallback)");
  assert(resend !== undefined, "Exported resend client must be defined");
  assert(typeof resend.emails?.send === "function", "resend.emails.send must be a function");
  console.log("✅ PASS: Singleton Resend client and proxy successfully initialized without boot crash");

  assert(client);
  const deliveries: { text: string; replyTo?: string; key?: string }[] = [];
  let onSend: (() => Promise<void>) | undefined;
  mock.method(client.emails, "send", async (payload: {text: string; replyTo?: string}, options?: {idempotencyKey?: string}) => {
    deliveries.push({ text: payload.text, replyTo: payload.replyTo, key: options?.idempotencyKey });
    await onSend?.();
    return { data: { id: "fixture-" + deliveries.length }, error: null };
  });

  // Mock Order for testing
  const mockDeferredOrder: Order = {
    id: "order_test_abc12345",
    stripePaymentId: "pi_test_12345",
    customerEmail: "sender@example.com",
    recipientAddress: {
      firstName: "Eleanor",
      lastName: "Vance",
      street1: "",
      city: "",
      state: "",
      zip: "",
    },
    returnAddress: {
      firstName: "Arthur",
      lastName: "Dent",
      street1: "42 Galaxy Way",
      city: "Austin",
      state: "TX",
      zip: "78701",
    },
    handwrittenNote: "Dear Eleanor,\nWishing you peace and quiet this weekend!\n\nWarmly, Arthur",
    printedMessage: "",
    fontStyleId: "1",
    frontImageUrl: "https://sendmynotes.com/presets/thinking-of-you.jpg",
    status: "AWAITING_RECIPIENT_ADDRESS",
    addressDeferred: true,
    address_deferred: true,
    viewToken: "tok_secure_view_9988",
    amountInCents: 900,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  // Test 3: Scenario A Email Generation
  console.log("\n--- 3. Testing Scenario A (address_deferred === true) Email ---");
  const testEmail = "delivered@resend.dev";
  const resScenarioA = await sendDeferredAddressReceiptEmail({
    order: mockDeferredOrder,
    customerEmail: "delivered@resend.dev",
  });

  assert.strictEqual(resScenarioA.success, true, "Scenario A email dispatch must succeed");
  console.log("Scenario A Dispatch result:", resScenarioA);
  console.log("✅ PASS: Scenario A receipt email generated and dispatched successfully");

  // Test 4: Scenario B Email Generation
  console.log("\n--- 4. Testing Scenario B (address completed) Email ---");
  const mockCompletedOrder: Order = {
    ...mockDeferredOrder,
    recipientAddress: {
      firstName: "Eleanor",
      lastName: "Vance",
      street1: "742 Evergreen Terrace",
      city: "Springfield",
      state: "OR",
      zip: "97477",
    },
    addressDeferred: false,
    address_deferred: false,
    status: "PROCESSING_HANDWRYTTEN",
  };

  const resScenarioB = await sendOrderPenningReceiptEmail({
    order: mockCompletedOrder,
    customerEmail: "delivered@resend.dev",
  });

  assert.strictEqual(resScenarioB.success, true, "Scenario B email dispatch must succeed");
  console.log("Scenario B Dispatch result:", resScenarioB);
  console.log("✅ PASS: Scenario B penning confirmation email generated and dispatched successfully");

  const monday = new Date(2026, 11, 14, 12).getTime();
  const clock = mock.method(Date, "now", () => monday);
  try {
    const regular = calculateDeliveryEstimate().formattedRange;
    for (const count of [10, 11]) {
      const batch = {
        ...mockCompletedOrder,
        multiSend: {kind: "parent", recipients: Array(count).fill({})},
        ...(count === 11 ? {pricingHold: {until: monday + LARGE_ORDER_DELAY_MS}} : {}),
      } as Order;
      let rendered = false;
      const receipt = await sendOrderPenningReceiptEmail({order: batch, customerEmail: testEmail}, async payload => {
        for (const body of [payload.text, payload.html]) {
          assert(body.includes(regular));
          assert.doesNotMatch(body, /extra 24 hours|pricing.hold|supplier pricing/i);
          if (count === 11) assert.doesNotMatch(body, /penning|preparing to ink|we are preparing|robotic equipment is queuing/i);
        }
        rendered = true;
        return {data: {id: "test-receipt"}};
      });
      assert(receipt.success && rendered);
    }
  } finally {
    clock.mock.restore();
  }

  // Test 5: Re-export compatibility check
  console.log("\n--- 5. Testing src/lib/email/resend.ts Re-export Parity ---");
  const srcResend = await import("@/src/lib/email/resend");
  assert(srcResend.getResendApiKey !== undefined, "src/lib/email/resend must export getResendApiKey");
  assert(srcResend.resend !== undefined, "src/lib/email/resend must export resend");
  console.log("✅ PASS: src/lib/email/resend parity verified");

  // Test 6: Stripe Webhook Integration for Scenario A and Scenario B
  console.log("\n--- 6. Testing Stripe Webhook Handler Wiring ---");
  const { POST: stripeWebhookPost } = await import("@/app/api/webhooks/stripe/route");
  const { saveOrder, getOrderById } = await import("@/lib/firebase-admin");
  const { NextRequest } = await import("next/server");

  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.TEST_BYPASS_WEBHOOK_SIGNATURE = "true";

  // 6A. Deferred address order in webhook
  const webhookOrderA: Order = {
    ...mockDeferredOrder,
    id: `order_webhook_a_${Date.now()}`,
    stripePaymentId: `pi_webhook_a_${Date.now()}`,
    status: "PENDING_PAYMENT",
    addressDeferred: true,
    address_deferred: true,
  };
  await saveOrder(webhookOrderA);

  const reqA = new NextRequest("http://localhost:3000/api/webhooks/stripe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      id: `evt_webhook_a_${Date.now()}`,
      type: "payment_intent.succeeded",
      livemode: false,
      data: {
        object: {
          id: webhookOrderA.stripePaymentId!,
          amount: 900,
          amount_received: 900,
          currency: "usd",
          status: "succeeded",
          livemode: false,
          receipt_email: "delivered@resend.dev",
          metadata: {
            orderId: webhookOrderA.id,
            address_deferred: "true",
          },
        },
      },
    }),
  });

  const { deliverPaidReceipt } = await import("@/lib/receipt-email-delivery");
  const { receiptDate } = await import("@/lib/email/receipt");
  // A second entry point arrives after the provider request starts, before it returns.
  let pending: Order | null = null;
  onSend = async () => {
    onSend = undefined;
    pending = await getOrderById(webhookOrderA.id);
    await deliverPaidReceipt(webhookOrderA.id, webhookOrderA.customerEmail);
  };
  const resA = await stripeWebhookPost(reqA);
  const dataA = await resA.json();
  assert.strictEqual(dataA.received, true, "Webhook A response must have received: true");
  assert.strictEqual(dataA.orderId, webhookOrderA.id, "Webhook A must process correct orderId");

  const updatedOrderA = await getOrderById(webhookOrderA.id);
  assert(updatedOrderA !== null, "Order A must exist in database");
  assert.strictEqual(updatedOrderA?.status, "AWAITING_RECIPIENT_ADDRESS", "Order A status must be AWAITING_RECIPIENT_ADDRESS");
  assert((updatedOrderA as any)?.addressDeferredEmailSentAt !== undefined, "Order A must record addressDeferredEmailSentAt");
  assert.equal((pending as Order | null)?.receiptEmailDeliveryStatus, "pending");
  assert((pending as Order | null)?.purchaseMeasurement?.verifiedAt);
  assert.equal(updatedOrderA.receiptEmailDeliveryStatus, "sent");
  await deliverPaidReceipt(webhookOrderA.id, webhookOrderA.customerEmail);
  const matching = deliveries.filter(item => item.key === "order-receipt/" + webhookOrderA.id);
  assert.equal(matching.length, 1);
  assert.equal(matching[0].replyTo, "support@sendmynotes.com");
  assert(updatedOrderA.deferredPaymentVerifiedAt);
  assert(matching[0].text.includes(receiptDate(updatedOrderA.deferredPaymentVerifiedAt)));
  assert.match(matching[0].text, /Add mailing address/);
  const omitted = { ...webhookOrderA, id: webhookOrderA.id + "_omitted", contactEmailChoice: "omitted" as const, contactEmailSyncStatus: "synced" as const };
  await saveOrder(omitted);
  await deliverPaidReceipt(omitted.id, webhookOrderA.customerEmail);
  assert.equal((await getOrderById(omitted.id))?.receiptEmailDeliveryStatus, undefined);
  assert.equal(deliveries.length, 3);
  console.log("✅ PASS: Webhook correctly dispatched Scenario A receipt and recorded timestamp");

  // Contact recovery can re-enter the paid path without a measurement snapshot.
  const { processPaidOrder } = await import("@/lib/order-processor");
  const recovered: Order = {
    ...webhookOrderA, id: webhookOrderA.id + "_recover", stripePaymentId: "pi_test_recover",
    status: "PAYMENT_RECEIVED", fulfillmentStatus: "CONTACT_RECOVERY_REQUIRED",
    fulfillmentError: "Previously missing contact", contactEmailChoice: "provided", contactEmailSyncStatus: "synced",
  };
  await saveOrder(recovered);
  const result = await processPaidOrder(recovered.id, "pi_test_recover", recovered.customerEmail, {
    paymentMode: "stripe_test", captureObservedAt: monday,
    verifiedPaymentIntent: { id: "pi_test_recover", status: "succeeded", amount: 900, amount_received: 900,
      currency: "usd", livemode: false, metadata: { orderId: recovered.id } },
  });
  assert.equal(result.status, "AWAITING_RECIPIENT_ADDRESS");
  assert.equal(deliveries.length, 3, "processor must not send before the receipt claim");
  onSend = async () => { throw new Error("Simulated timeout"); };
  await assert.rejects(deliverPaidReceipt(recovered.id), /did not acknowledge/);
  assert.equal((await getOrderById(recovered.id))?.receiptEmailDeliveryStatus, "failed");
  onSend = undefined;
  await deliverPaidReceipt(recovered.id);
  assert.deepEqual(deliveries[3], deliveries[4]);
  assert.match(deliveries[4].text, /Add mailing address/);
  assert(deliveries[4].text.includes(receiptDate(monday)));
  assert.equal((await getOrderById(recovered.id))?.receiptEmailDeliveryStatus, "sent");

  // 6B. Completed address order in webhook
  const webhookOrderB: Order = {
    ...mockCompletedOrder,
    id: `order_webhook_b_${Date.now()}`,
    stripePaymentId: `pi_webhook_b_${Date.now()}`,
    status: "PENDING_PAYMENT",
    addressDeferred: false,
    address_deferred: false,
  };
  await saveOrder(webhookOrderB);

  const reqB = new NextRequest("http://localhost:3000/api/webhooks/stripe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      id: `evt_webhook_b_${Date.now()}`,
      type: "payment_intent.succeeded",
      livemode: false,
      data: {
        object: {
          id: webhookOrderB.stripePaymentId!,
          amount: 900,
          amount_received: 900,
          currency: "usd",
          status: "succeeded",
          livemode: false,
          receipt_email: "delivered@resend.dev",
          metadata: {
            orderId: webhookOrderB.id,
            address_deferred: "false",
          },
        },
      },
    }),
  });

  const resB = await stripeWebhookPost(reqB);
  const dataB = await resB.json();
  assert.strictEqual(dataB.received, true, "Webhook B response must have received: true");
  assert.strictEqual(dataB.orderId, webhookOrderB.id, "Webhook B must process correct orderId");

  const updatedOrderB = await getOrderById(webhookOrderB.id);
  assert(updatedOrderB !== null, "Order B must exist in database");
  assert((updatedOrderB as any)?.receiptEmailSentAt !== undefined, "Order B must record receiptEmailSentAt");
  console.log("✅ PASS: Webhook correctly dispatched Scenario B receipt and recorded timestamp");

  console.log("\n=================================================");
  console.log("🎉 ALL RESEND & TRANSACTIONAL EMAIL TESTS PASSED!");
  console.log("=================================================\n");
}

runTests().catch((err) => {
  console.error("❌ Test suite failed:", err);
  process.exit(1);
});
