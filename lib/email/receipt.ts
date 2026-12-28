/** All fields are plain text. Only order-scoped first-party URLs belong in actions. */
export const RECEIPT_REPLY_TO = "support@sendmynotes.com";
export const RECEIPT_FROM = "SendMyNotes <orders@sendmynotes.com>";

export function escapeReceiptHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

export function usd(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export function receiptDate(at?: number) {
  if (!at || !Number.isFinite(new Date(at).getTime())) return "";
  return new Date(at).toLocaleDateString("en-US", {
    timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric",
  });
}

export const preparation = "Preparation usually takes 1–2 business days.";
export const domesticTransit = "U.S. mail typically takes another 2–7 business days.";
export const internationalTransit = "International delivery times vary by destination.";

interface Receipt {
  subject: string;
  preview: string;
  status: string;
  heading: string;
  intro: string;
  reference: string;
  date?: string;
  details?: string[];
  total?: number;
  refund?: number;
  timing?: string;
  action?: { label: string; url: string };
  addressUrl?: string;
  backupCode?: string;
}

/** Inline styles and table layout keep the same hierarchy in inboxes without a stylesheet. */
export function renderReceipt(r: Receipt) {
  const e = escapeReceiptHtml;
  const reference = [`Order #${r.reference}`, r.date].filter(Boolean).join(" · ");
  const help = "Need help with your order?";
  const supportUrl = `mailto:${RECEIPT_REPLY_TO}?subject=${encodeURIComponent("SendMyNotes order #" + r.reference)}`;
  const privacy = r.backupCode
    ? "Keep this email private. Your receipt link works for 30 days. If the page asks for a code, paste this backup code."
    : r.addressUrl ? "Keep this email private. Your address link lets you add the mailing address."
    : r.action ? "Keep your order link private." : "";
  const total = r.total === undefined ? "" : `${r.refund ? "Original payment" : "Total paid"}  ${usd(r.total)} USD`;
  const refund = r.refund ? `Refunded: ${usd(r.refund)} USD` : "";
  const text = [
    "SendMyNotes", r.status, r.heading, r.intro,
    r.addressUrl && `Add mailing address\n${r.addressUrl}`,
    [...(r.details || []), total, refund, reference].filter(Boolean).join("\n"),
    r.timing, r.action && `${r.action.label}\n${r.action.url}`,
    `${help} Email ${RECEIPT_REPLY_TO} and include #${r.reference}.`,
    privacy, r.backupCode,
  ].filter(Boolean).join("\n\n");
  const button = (label: string, url: string) =>
    `<p style="margin:20px 0"><a href="${e(url)}" style="display:inline-block;background:#174c3b;color:#fff;padding:13px 22px;border-radius:7px;text-decoration:none;font:bold 15px/22px Arial,sans-serif">${e(label)}</a></p>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(r.subject)}</title></head>
<body style="margin:0;background:#f6f4ed;color:#24382f">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${e(r.preview)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fffefa;border:1px solid #deded4;border-radius:12px">
<tr><td align="left" style="padding:26px 6%;font:16px/1.5 Arial,sans-serif;color:#24382f">
<div style="font:bold 23px Georgia,serif;color:#174c3b;letter-spacing:-1px">SendMyNotes</div>
<p style="margin:26px 0 8px;color:#17543f;font:bold 12px/18px Arial,sans-serif;text-transform:uppercase;letter-spacing:1.3px">${e(r.status)}</p>
<h1 style="margin:0;font:normal 30px/1.14 Georgia,serif;letter-spacing:-.5px">${e(r.heading)}</h1>
${r.intro ? `<p style="margin:14px 0">${e(r.intro)}</p>` : ""}
${r.addressUrl ? button("Add mailing address", r.addressUrl) : ""}
<div style="margin:20px 0;padding:14px 0;border-top:1px solid #d9ded5;border-bottom:1px solid #d9ded5;font-size:15px">
${(r.details || []).map(line => `<div>${e(line)}</div>`).join("")}
${total && `<div style="font-size:18px;font-weight:bold;margin:4px 0">${e(total)}</div>`}
${refund && `<div style="font-weight:bold">${e(refund)}</div>`}
<div style="color:#52635a;font-size:14px">${e(reference)}</div>
</div>
${r.timing ? `<p>${e(r.timing)}</p>` : ""}
${r.action ? r.addressUrl ? `<p><a style="color:#174c3b" href="${e(r.action.url)}">${e(r.action.label)}</a></p>` : button(r.action.label, r.action.url) : ""}
<div style="margin-top:22px;background:#edf3eb;border-radius:7px;padding:14px 16px;font-size:15px"><strong>${help}</strong><br>
Email <a style="color:#174c3b;overflow-wrap:anywhere" href="${e(supportUrl)}">${RECEIPT_REPLY_TO}</a> and include #${e(r.reference)}.</div>
${privacy && `<p style="margin:20px 0 0;font:13px/1.5 Arial,sans-serif;color:#52635a">${e(privacy)}</p>`}
${r.backupCode ? `<code style="display:block;word-break:break-all;overflow-wrap:anywhere;margin-top:6px;font-size:13px;color:#52635a">${e(r.backupCode)}</code>` : ""}
</td></tr></table></td></tr></table></body></html>`;
  return { subject: r.subject, html, text };
}
