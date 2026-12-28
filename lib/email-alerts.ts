import { SystemIncident } from "./types";
import { resend } from "./email/resend";
import { getOrderById } from "./firebase-admin";
import { sendDeferredAddressReceiptEmail } from "./email/transactional";

export interface SendAlertEmailParams {
  incident: SystemIncident;
  idempotencyKey?: string;
  toEmail: string;
}

/**
 * Dispatches an automated incident alert email to the studio operator.
 * Supports Resend API (default modern standard) with zero extra npm dependencies,
 * and falls back cleanly to development console auditing if RESEND_API_KEY is not yet set.
 */
export async function sendIncidentAlertEmail({
  incident,
  idempotencyKey,
  toEmail,
}: SendAlertEmailParams): Promise<{ success: boolean; error?: string }> {
  if (!toEmail || !toEmail.includes("@")) {
    return { success: false, error: "Invalid recipient email address" };
  }

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL || "https://sendmynotes.com";
  const adminUrl = `${appUrl}/admin`;

  const subject = `🚨 [Aster & Blanche Alert] ${incident.type}: ${incident.summary}`;

  const textBody = `
Aster & Blanche System Incident Alert
=====================================
Type: ${incident.type}
Severity: ${incident.severity.toUpperCase()}
Incident ID: ${incident.id}
Time: ${new Date(incident.createdAt).toLocaleString()}

Summary:
${incident.summary}

Technical Details:
${incident.technicalDetails || "No additional technical details recorded."}

Resolve Incident:
${adminUrl}
`.trim();

  const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #FAF8F5; margin: 0; padding: 24px; color: #2D2823; }
    .card { background: #FFFFFF; border: 1px solid #E6E0D6; border-radius: 12px; max-width: 600px; margin: 0 auto; padding: 32px; box-shadow: 0 4px 12px rgba(0,0,0,0.04); }
    .header { border-bottom: 1px solid #EFEAE2; padding-bottom: 16px; margin-bottom: 24px; }
    .badge { display: inline-block; background-color: #FEE2E2; color: #991B1B; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.05em; }
    .title { font-size: 20px; font-weight: 700; color: #1C1917; margin: 12px 0 6px 0; }
    .meta { font-size: 13px; color: #78716C; }
    .section-title { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #57534E; margin-top: 24px; margin-bottom: 8px; }
    .summary-box { background-color: #FEF2F2; border-left: 4px solid #EF4444; padding: 12px 16px; font-size: 15px; font-weight: 500; color: #991B1B; border-radius: 4px; }
    pre { background-color: #1C1917; color: #E7E5E4; padding: 14px; border-radius: 8px; font-size: 12px; overflow-x: auto; white-space: pre-wrap; word-break: break-all; font-family: ui-monospace, Menlo, monospace; }
    .btn { display: inline-block; background-color: #D97706; color: #FFFFFF; font-weight: 600; font-size: 14px; padding: 10px 20px; border-radius: 8px; text-decoration: none; margin-top: 24px; }
    .footer { font-size: 12px; color: #A8A29E; text-align: center; margin-top: 24px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <span class="badge">${incident.severity} • ${incident.type}</span>
      <h1 class="title">Studio Incident Alert</h1>
      <div class="meta">ID: <code>${incident.id}</code> &bull; ${new Date(incident.createdAt).toLocaleString()}</div>
    </div>

    <div class="section-title">Incident Summary</div>
    <div class="summary-box">${escapeHtml(incident.summary)}</div>

    ${
      incident.technicalDetails
        ? `
      <div class="section-title">Technical Diagnostics</div>
      <pre>${escapeHtml(String(incident.technicalDetails))}</pre>
    `
        : ""
    }

    <a href="${adminUrl}" class="btn" style="color: #ffffff;">Open Admin Incident Feed &rarr;</a>
  </div>
  <div class="footer">
    Aster & Blanche Atelier Alerts &bull; Sent automatically from sendmynotes system monitor
  </div>
</body>
</html>
`.trim();

  // 1. Resend API Dispatch via GSM/Singleton Client
  try {
    const fromEmail = process.env.RESEND_FROM_EMAIL || "alerts@sendmynotes.com";
    const res = await resend.emails.send({
      from: `Aster & Blanche Alerts <${fromEmail}>`,
      to: [toEmail],
      subject,
      text: textBody,
      html: htmlBody,
    }, idempotencyKey ? {idempotencyKey} : undefined);

    if (res.error) {
      console.error("[Email Alert] Resend API error.");
      return { success: false, error: res.error.message };
    }

    if (res.data?.id?.startsWith("sim_")) {
      console.warn(`[Email Alert] Notice: Dispatched in safe simulation mode (mock ID ${res.data.id}). Live RESEND_API_KEY is not active in this runtime.`);
      return {
        success: false,
        error: "RESEND_API_KEY is not active in this runtime environment. Email was simulated in server logs only.",
      };
    }

    console.log("[Email Alert] Sent successfully via Resend.");
    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[Email Alert] Exception sending email.");
    return { success: false, error: msg };
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export interface SendReminderEmailParams {
  toEmail: string;
  recipientName: string;
  occasionTitle: string;
  occasionDateFormatted: string;
  daysRemaining: number;
  sendCardUrl: string;
}

/**
 * Dispatches an automated, tasteful occasion milestone reminder email.
 */
export async function sendOccasionReminderEmail({
  toEmail,
  recipientName,
  occasionTitle,
  occasionDateFormatted,
  daysRemaining,
  sendCardUrl,
}: SendReminderEmailParams): Promise<{ success: boolean; error?: string }> {
  if (!toEmail || !toEmail.includes("@")) {
    return { success: false, error: "Invalid recipient email address" };
  }

  const subject = `💌 Reminder: ${occasionTitle} is in ${daysRemaining} days (${occasionDateFormatted})`;

  const textBody = `
SendMyNotes Occasion Reminder
=============================
Just a friendly heads-up: ${occasionTitle} is coming up on ${occasionDateFormatted} (in ${daysRemaining} days).

Physical cards written with real ballpoint pen ink typically take 1–2 business days to prepare and 2–7 business days to deliver via USPS First-Class. Arrival dates are estimates.

Send a card now:
${sendCardUrl}

Warm regards,
SendMyNotes | sendmynotes.com
`.trim();

  const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #FAF8F5; margin: 0; padding: 24px; color: #2D2823; }
    .card { background: #FFFFFF; border: 1px solid #E6E0D6; border-radius: 16px; max-width: 560px; margin: 0 auto; padding: 36px; box-shadow: 0 4px 16px rgba(0,0,0,0.04); }
    .badge { display: inline-block; background-color: #FEF3C7; color: #92400E; font-size: 11px; font-weight: 700; padding: 4px 12px; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.05em; }
    .title { font-family: Georgia, serif; font-size: 22px; font-weight: 700; color: #1C1917; margin: 14px 0 8px 0; }
    .content { font-size: 14px; line-height: 1.6; color: #57534E; margin: 16px 0; }
    .highlight-box { background-color: #FAF8F5; border-left: 3px solid #D97706; padding: 14px 18px; border-radius: 8px; margin: 20px 0; font-size: 14px; color: #44403C; }
    .btn { display: inline-block; background-color: #1C1917; color: #FFFFFF; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 12px; text-decoration: none; margin-top: 16px; box-shadow: 0 2px 6px rgba(0,0,0,0.1); }
    .footer { font-size: 11px; color: #A8A29E; margin-top: 32px; border-top: 1px solid #F5F0E6; padding-top: 16px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">Milestone Reminder</span>
    <h1 class="title">${escapeHtml(occasionTitle)} is in ${daysRemaining} days</h1>
    
    <div class="content">
      <p>Hello,</p>
      <p>This is your friendly reminder that <strong>${escapeHtml(recipientName)}</strong> has a milestone coming up on <strong>${escapeHtml(occasionDateFormatted)}</strong>.</p>
      
      <div class="highlight-box">
        <strong>📮 Delivery Timing:</strong> Real ballpoint pen inking typically takes 1–2 business days, followed by 2–7 business days USPS First-Class transit. Arrival dates are estimates.
      </div>
      
      <a href="${escapeHtml(sendCardUrl)}" class="btn">Pick a Card for ${escapeHtml(recipientName)} &rarr;</a>
    </div>

    <div class="footer">
      You are receiving this because you opted in to milestone reminders on <a href="https://sendmynotes.com" style="color: #78716C;">sendmynotes.com</a>.
      <br/>SendMyNotes &bull; Real pen handwritten cards, stamped & mailed for you.
    </div>
  </div>
</body>
</html>
`.trim();

  try {
    const fromEmail = process.env.RESEND_FROM_EMAIL || "reminders@sendmynotes.com";
    const res = await resend.emails.send({
      from: `SendMyNotes Reminders <${fromEmail}>`,
      to: [toEmail],
      subject,
      text: textBody,
      html: htmlBody,
    });

    if (res.error) {
      return { success: false, error: res.error.message };
    }
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface SendAddressDeferredEmailParams {
  manualResend?: boolean;
  to: string;
  orderId: string;
  viewToken: string;
  recipientName: string;
}

/**
 * Dispatches an automated transactional email with a magic link to complete a deferred recipient address.
 */
export async function sendAddressDeferredEmail({
  manualResend,
  to,
  orderId,
  viewToken,
  recipientName,
}: SendAddressDeferredEmailParams): Promise<{ success: boolean; error?: string }> {
  if (!to || !to.includes("@")) {
    return { success: false, error: "Invalid recipient email address" };
  }

  const existingOrder = await getOrderById(orderId);
  const order = existingOrder || ({
    id: orderId,
    customerEmail: to,
    viewToken,
    recipientAddress: {
      firstName: recipientName,
      lastName: "",
      street1: "",
      city: "",
      state: "",
      zip: "",
    },
    handwrittenNote: "",
    status: "AWAITING_RECIPIENT_ADDRESS",
    amountInCents: 900,
  } as any);

  return sendDeferredAddressReceiptEmail({
    manualResend,
    order,
    customerEmail: to,
  });
}
