import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { isSameOrigin } from "@/lib/upload/http";
import { escapeWeddingEmailHtml as escapeHtml } from "@/lib/wedding/email";
import {
  readWeddingReceipt,
  WEDDING_RECEIPT_PATH,
  type WeddingReceiptSummary,
} from "@/lib/wedding/receipt";
import { weddingReceiptPaymentStatus } from "@/lib/wedding/receipt-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const openReceiptFromFragment = `(() => {
  if (!location.hash) return;
  const code = new URLSearchParams(location.hash.slice(1)).get("receipt");
  history.replaceState(null, "", location.pathname);
  if (!/^[a-f0-9]{64}$/.test(code || "")) return;
  const input = document.getElementById("code");
  input.value = code;
  input.form.requestSubmit();
})();`;
const scriptHash = createHash("sha256").update(openReceiptFromFragment).digest("base64");

const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store, max-age=0",
  "Content-Security-Policy": `default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

function receiptPage(body: string, status = 200) {
  // A route handler serves this document without the site's root layout, auth,
  // marketing scripts or attribution trackers.
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Batch receipt · SendMyNotes</title>
  <style>
    *{box-sizing:border-box}body{margin:0;background:#faf8f5;color:#292524;font:1rem/1.5 system-ui,sans-serif}
    main{width:min(100% - 2rem,34rem);margin:clamp(1rem,10vh,5rem) auto;padding:clamp(1rem,5vw,2rem);background:white;border:1px solid #e6e0d6;border-radius:1rem}
    h1{font:2rem/1.2 Georgia,serif;margin:.3em 0 .6em}.brand{font-weight:600;color:#1e4d3b}
    dl{display:grid;grid-template-columns:1fr auto;gap:.5rem;padding:1rem;background:#faf8f5;border-radius:.5rem}dd{margin:0;text-align:right}
    label{display:block;margin-bottom:.35rem;font-weight:600}input{width:100%;padding:.6rem;font:inherit;border:1px solid #78716c;border-radius:.4rem}
    button{background:#1e4d3b;color:white;border:0;border-radius:.45rem;padding:.65rem 1rem;font:inherit;margin-top:1rem;cursor:pointer}
    a{color:#1e4d3b}.error{color:#9f1239}
  </style>
</head>
<body><main><div class="brand">SendMyNotes</div>${body}</main></body>
</html>`, { status, headers });
}

function accessForm(message?: string, status = 200) {
  return receiptPage(`<h1>View your batch receipt</h1>
<p>Paste the access code from your payment receipt email.</p>
${message ? `<p class="error" role="alert">${escapeHtml(message)}</p>` : ""}
<form method="post" action="${WEDDING_RECEIPT_PATH}" autocomplete="off">
  <label for="code">Receipt access code</label>
  <input id="code" name="code" type="password" minlength="64" maxlength="64" autocapitalize="off" spellcheck="false" required>
  <button type="submit">View receipt</button>
</form>
<script>${openReceiptFromFragment}</script>`, status);
}

function renderReceipt(summary: WeddingReceiptSummary) {
  return receiptPage(`<h1>${escapeHtml(summary.studioLabel)} payment receipt</h1>
<p><strong>${weddingReceiptPaymentStatus(summary.test)}</strong></p>
${summary.mailingStatus ? `<p>${escapeHtml(summary.mailingStatus)}</p>` : ""}
<dl>
  <dt>Order reference</dt><dd>#${escapeHtml(summary.reference)}</dd>
  <dt>Cards</dt><dd>${summary.cardCount}</dd>
  ${summary.pricingDetails?.length ? `<dt>Pricing</dt><dd>${summary.pricingDetails.map(escapeHtml).join("<br>")}</dd>` : ""}
  <dt>Total paid</dt><dd>$${(summary.capturedCents / 100).toFixed(2)} USD</dd>
  ${summary.refundedCents > 0 ? `<dt>Refunded</dt><dd>$${(summary.refundedCents / 100).toFixed(2)} USD</dd>` : ""}
</dl>
<p>Need help with your order? Email <a href="mailto:support@sendmynotes.com">support@sendmynotes.com</a> with the order reference above.</p>`);
}

export function GET() {
  return accessForm();
}

export async function POST(req: NextRequest) {
  // Referrer-Policy can redact Origin on a native form navigation.
  if (req.headers.get("sec-fetch-site") !== "same-origin" && !isSameOrigin(req)) {
    return accessForm("Open this page directly to view your receipt.", 403);
  }
  if (req.headers.get("content-type")?.split(";", 1)[0] !== "application/x-www-form-urlencoded") {
    return accessForm("Enter the access code from your email.", 400);
  }

  const reader = req.body?.getReader();
  if (!reader) return accessForm("Enter the access code from your email.", 400);
  let length = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 256) {
        await reader.cancel();
        return accessForm("Enter the access code from your email.", 413);
      }
      body += new TextDecoder().decode(value);
    }
    const fields = new URLSearchParams(body);
    const codes = fields.getAll("code");
    const receipt = codes.length === 1 ? await readWeddingReceipt(codes[0].trim()) : null;
    return receipt
      ? renderReceipt(receipt)
      : accessForm("This receipt code is invalid or has expired.", 404);
  } catch {
    return accessForm("The receipt is temporarily unavailable. Please try again.", 503);
  } finally {
    reader.releaseLock();
  }
}
