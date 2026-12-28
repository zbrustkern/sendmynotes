import { buildOrderReceipt } from "@/lib/email/transactional";
import { escapeReceiptHtml as e, RECEIPT_REPLY_TO } from "@/lib/email/receipt";
import { buildWeddingConfirmationEmailContent } from "@/lib/wedding/receipt-email";
import type { WeddingReceiptSummary } from "@/lib/wedding/receipt";
import type { Order } from "@/lib/types";

export const dynamic = "force-dynamic";

// Only fixed fictional inputs. No customer lookup, email delivery or usable credentials.
const origin = "https://example.invalid";
const settledAt = Date.UTC(2026, 11, 28, 18);
const personal = {
  id: "order_DEMO1025", viewToken: "example-only", amountInCents: 900, status: "PAYMENT_RECEIVED",
  purchaseMeasurement: { amountInCents: 900, verifiedAt: settledAt },
} as unknown as Order;
const waiting = { ...personal, id: "order_DEMO1026" };
function studio(changes: Partial<WeddingReceiptSummary> = {}) {
  return buildWeddingConfirmationEmailContent({
    reference: "DEMO1024", studioLabel: "Wedding thank-yous", studioPath: null,
    cardCount: 3, pricingDetails: ["3 × $9.00 = $27.00"], capturedCents: 2700,
    refundedCents: 0, mailingStatus: null, test: false, international: false, settledAt,
    ...changes,
  }, origin, "example0".repeat(8));
}
const examples = [
  ["Wedding", () => studio()],
  ["Single card", () => buildOrderReceipt(personal, "payment", origin)],
  ["Address needed", () => buildOrderReceipt(waiting, "address-needed", origin)],
  ["Address received", () => buildOrderReceipt(waiting, "address-received", origin)],
  ["Kids", () => studio({ studioLabel: "Kids’ birthday thank-yous" })],
  ["Group", () => studio({ studioLabel: "Group cards" })],
  ["Scheduled", () => buildOrderReceipt({ ...personal, scheduledSendDate: "2027-01-14" }, "payment", origin)],
  ["International", () => studio({ international: true, capturedCents: 3200, pricingDetails: ["3 × $9.00 = $27.00", "International mailing +$5.00"] })],
  ["On hold", () => studio({ mailingStatus: "Mailing on hold" })],
  ["Partial refund", () => studio({ refundedCents: 900 })],
  ["Full refund", () => studio({ refundedCents: 2700 })],
] as const;

export function GET(req: Request) {
  if (process.env.STAGING_REVIEW_ONLY !== "true" || process.env.FIREBASE_PROJECT_ID !== "sendmynotes-staging") {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const selected = new URL(req.url).searchParams.get("sample");
  const [title, render] = examples.find(([name]) => name === selected) ?? examples[0];
  const message = render();
  const links = examples.map(([name]) =>
    `<a href="?sample=${encodeURIComponent(name)}"${name === title ? ' aria-current="page"' : ""}>${e(name)}</a>`).join("");
  const body = message.html.split(/<body[^>]*>/)[1].split("</body>")[0].replace(/href="[^"]*"/g, 'aria-disabled="true"');
  return new Response(`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(title)} · SendMyNotes receipt review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f4ed;color:#24382f;font:15px/1.5 system-ui,sans-serif}
main{max-width:1000px;margin:36px auto;display:grid;grid-template-columns:245px minmax(0,1fr);gap:5%;padding:0 20px}
h1{font:normal 29px Georgia,serif;margin:0 0 10px}p{margin:0 0 14px}
nav{display:flex;flex-direction:column;gap:4px}nav a{padding:9px 12px;border-radius:7px;color:#174c3b;text-decoration:none}
nav a:hover{background:#e3e9df}nav a[aria-current]{background:#174c3b;color:white}
header,details{max-width:560px;margin:auto;padding:0 4px}header strong{font-size:17px;display:block}
small{font-size:13px;color:#546457}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.5 monospace}
summary{cursor:pointer;color:#174c3b}section{min-width:0}aside p{font-size:14px;color:#546457}
@media(max-width:760px){main{display:block;margin:18px auto;padding:0}aside{padding:0 14px}nav{flex-direction:row;flex-wrap:wrap;margin-bottom:18px}nav a{padding:6px 9px;font-size:13px;background:#ebece3}header,details{padding:0 16px}}
</style></head><body><main><aside><h1>Receipt review</h1>
<p>Staging only · Fictional orders. Email links are inactive. Nothing is sent.</p><nav>${links}</nav></aside>
<section><header><strong>${e(message.subject)}</strong><small>SendMyNotes · Reply to ${RECEIPT_REPLY_TO}</small></header>
${body}
<details><summary>Plain text version</summary><pre>${e(message.text)}</pre></details></section>
</main></body></html>`, { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  } });
}
