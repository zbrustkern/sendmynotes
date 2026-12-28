import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildOrderReceipt, sendAddressReceivedEmail } from "../lib/email/transactional";
import { buildWeddingConfirmationEmailContent } from "../lib/wedding/receipt-email";
import { GET as preview } from "../app/preview/receipts/route";
import type { Order } from "../lib/types";

async function main() {
  const origin = "https://example.invalid";
  const order = {
    id: "order_SAMPLE01", status: "PAYMENT_RECEIVED", viewToken: "secret-checkout-only",
    amountInCents: 900, recipientAddress: { firstName: "Avery", street1: "Private lane" },
    handwrittenNote: "Private words", printedMessage: "Private greeting",
  } as Order;
  const receipt = (changes: Partial<Order>) => buildOrderReceipt({ ...order, ...changes }, "payment", origin);
  for (const sample of [
    receipt({}), receipt({ scheduledSendDate: "2027-01-18" }),
    buildOrderReceipt(order, "address-needed", origin),
    buildOrderReceipt(order, "address-received", origin),
  ]) {
    assert.doesNotMatch(sample.subject + sample.html + sample.text, /Avery|Private lane|Private words|Private greeting|typo|make a change|coupon|discount/i);
    for (const body of [sample.html, sample.text]) assert.match(body, /support@sendmynotes\.com/);
    assert.match(sample.html, /mailto:support@sendmynotes\.com\?subject=SendMyNotes%20order%20%23SAMPLE01/);
  }
  assert.match(receipt({ scheduledSendDate: "2027-01-18" }).text, /Requested mailing date · 2027-01-18/);
  assert.doesNotMatch(receipt({ status: "DISPATCH_UNCERTAIN" }).text, /business days/);
  const international = receipt({ recipientAddress: { ...order.recipientAddress, country: "CA" }, finalAmountInCents: 1400 });
  assert.match(international.text, /\$14.00 USD/);
  assert.doesNotMatch(international.text, /2–7|U\.S\. mail/);
  const received = buildOrderReceipt(order, "address-received", origin);
  assert.match(received.subject, /^Address received/);
  assert.match(received.text, /no additional charge/);
  for (const body of [received.text, received.html]) {
    assert.match(body, /1–2 business days/);
    assert.match(body, /2–7 business days/);
  }
  for (const status of ["DISPATCH_UNCERTAIN", "FAILED", "MAILED"] as const) {
    const update = buildOrderReceipt({ ...order, status }, "address-received", origin);
    assert.doesNotMatch(update.text + update.html, /business days/);
  }
  assert.doesNotMatch(received.html + received.text, /payment received|total paid|secret-checkout-only|complete-address/i);
  const params = { order, customerEmail: "buyer@example.invalid" };
  const delivery = await sendAddressReceivedEmail(params, async payload => {
    assert.equal(payload.replyTo, "support@sendmynotes.com");
    return { data: { id: "fixture" } };
  });
  assert.equal(delivery.success, true);
  assert.equal((await sendAddressReceivedEmail(params, async () => ({ error: {} }))).success, false);
  assert.equal((await sendAddressReceivedEmail(params, async () => ({ data: null }))).success, false);

  for (const id of ["mock_123", "sim_123"]) {
    assert.equal((await sendAddressReceivedEmail(params, async () => ({ data: { id } }))).success, false);
  }

  const studio = {
    reference: "ABCD1234", studioLabel: "Wedding thank-yous", studioPath: "/private-project",
    cardCount: 3, capturedCents: 2700, test: false, refundedCents: 0, mailingStatus: null,
  };
  const code = "a".repeat(64);
  const wedding = buildWeddingConfirmationEmailContent(studio, origin, code);
  for (const body of [wedding.text, wedding.html]) {
    assert.match(body, /1–2 business days/);
    assert.match(body, /2–7 business days/);
    assert.doesNotMatch(body, /typo|change your|open your studio|private-project|coupon/i);
    assert.ok(body.indexOf("Need help") < body.lastIndexOf(code));
    assert.match(body, /30 days/);
  }
  const held = buildWeddingConfirmationEmailContent({ ...studio, mailingStatus: "Mailing on hold" }, origin, code);
  assert.match(held.text, /Your order needs attention\./);
  assert.equal(held.text.split(studio.studioLabel).length, 2);
  assert.match(held.html, /mailto:support@sendmynotes\.com/);
  for (const changes of [{ refundedCents: 900 }, { refundedCents: 2700 }, { mailingStatus: "Mailing on hold" }, { international: true }]) {
    const sample = buildWeddingConfirmationEmailContent({ ...studio, ...changes }, origin, code);
    assert.doesNotMatch(sample.text + sample.html, /2–7 business days/);
  }
  for (const file of ["lib/stripe.ts", "lib/wedding/checkout.ts", "components/CheckoutStep.tsx", "components/v3/Step4ReviewAndPayment.tsx"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /\breceipt_email\s*:/, file);
  }
  const legacy = readFileSync("components/CheckoutStep.tsx", "utf8");
  assert.match(legacy, /await fetch\("\/api\/checkout\/contact"[\s\S]*if \(!contact\.ok\) throw[\s\S]*await stripe\.confirmPayment/);

  const url = new Request(origin + "/preview/receipts");
  process.env.FIREBASE_PROJECT_ID = "sendmynotes-staging";
  process.env.STAGING_REVIEW_ONLY = "false";
  assert.equal(preview(url).status, 404);
  process.env.STAGING_REVIEW_ONLY = "true";
  process.env.FIREBASE_PROJECT_ID = "elsewhere";
  assert.equal(preview(url).status, 404);
  process.env.FIREBASE_PROJECT_ID = "sendmynotes-staging";
  const html = await preview(url).text();
  const samples = [...html.matchAll(/href="(\?sample=[^"]+)"/g)];
  assert.ok(samples.length >= 11);
  for (const [, path] of samples) {
    const body = await preview(new Request(url.url + path)).text();
    assert.match(body, /Need help with your order/);
    assert.doesNotMatch(body, /href="(?:http|mailto)|<script|<img|<form|typo|coupon/i);
  }
  console.log("Receipt content, privacy, Stripe requests, delivery errors and staging preview passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
