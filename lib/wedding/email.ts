import { resolveWeddingBatchStudio } from "./measurement";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { firestoreDb } from "../firebase-admin";
import { getResendClient } from "../email/resend";
import { getSenderKey } from "../post-purchase/preferences";
import { WEDDING_DAY } from "./domain";
import type { StudioProfileId } from "./profiles";
import {
  WEDDING_RECEIPT_PATH,
  weddingReceiptHash,
  weddingReceiptSummaryWithRefunds,
  type WeddingReceiptAccess,
  type WeddingReceiptBatch,
  type WeddingReceiptSummary,
} from "./receipt";
import { weddingReceiptPaymentStatus } from "./receipt-status";
import { WeddingError } from "./server";

interface WeddingEmailPayload {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string;
}

type WeddingEmailSender = (
  payload: WeddingEmailPayload,
  options: { idempotencyKey: string },
) => Promise<{ data?: { id?: string | null } | null; error?: unknown }>;

interface WeddingEmailDeps {
  db?: FirebaseFirestore.Firestore;
  now?: () => number;
  sendEmail?: WeddingEmailSender;
  appUrl?: string;
  tokenSecret?: string;
}

type EmailAttempt = {
  seed: string;
  retryUntil: number;
  profile: StudioProfileId | null;
  summary: WeddingReceiptSummary;
  appUrl: string;
  from: string;
  recipient: string;
};

type EmailBatch = WeddingReceiptBatch & {
  confirmationEmailSentAt?: number | null;
  confirmationEmailAttempt?: EmailAttempt | null;
  confirmationEmailAttemptedAt?: number;
  confirmationEmailLease?: string | null;
  confirmationReceiptHash?: string;
};

const SEND_LEASE_MS = 5 * 60_000;
// Resend retains an idempotency key for 24 hours. Leave an hour of margin.
const RETRY_WINDOW_MS = 23 * 60 * 60_000;

export function escapeWeddingEmailHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatCents(cents: number) {
  return `$${(cents / 100).toFixed(2)} USD`;
}

export function buildWeddingConfirmationEmailContent(
  summary: WeddingReceiptSummary,
  appUrl: string,
  code: string,
): { subject: string; text: string; html: string } {
  const title = `${summary.studioLabel} payment receipt`;
  const cardLabel = `${summary.cardCount} ${summary.cardCount === 1 ? "card" : "cards"}`;
  const payment = weddingReceiptPaymentStatus(summary.test);
  const total = formatCents(summary.capturedCents);
  const refund = summary.refundedCents > 0 ? `Refunded: ${formatCents(summary.refundedCents)}` : null;
  const receiptUrl = `${appUrl}${WEDDING_RECEIPT_PATH}#receipt=${code}`;
  const studioUrl = summary.studioPath ? appUrl + summary.studioPath : null;
  const subject = `SendMyNotes · ${title} (#${summary.reference})`;
  const ownerInstruction = "To reopen your project, use your original device, sign in with your linked account, or open the private recovery link you saved from your project.";
  const text = [
    title,
    payment,
    summary.mailingStatus,
    `Order reference: #${summary.reference}`,
    `Cards: ${cardLabel}`,
    ...(summary.pricingDetails ?? []),
    `Total paid: ${total}`,
    refund,
    "",
    `View batch receipt: ${receiptUrl}`,
    "If the receipt page asks for an access code, copy and paste this code:",
    code,
    "The code expires 30 days after it is issued.",
    "",
    studioUrl && `Open your studio: ${studioUrl}`,
    studioUrl && ownerInstruction,
  ].filter((line) => line !== null).join("\n");

  const e = escapeWeddingEmailHtml;
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="background:#faf8f5;color:#292524;font-family:Arial,sans-serif;padding:16px">
  <div style="background:white;max-width:520px;margin:auto;padding:24px;border:1px solid #e6e0d6;border-radius:12px">
    <p>SendMyNotes</p>
    <h1 style="font-family:Georgia,serif;font-size:24px">${e(title)}</h1>
    <p><strong>${e(payment)}</strong></p>
    ${summary.mailingStatus ? `<p>${e(summary.mailingStatus)}</p>` : ""}
    <p>Order reference: #${e(summary.reference)}<br>Cards: ${e(cardLabel)}${(summary.pricingDetails ?? []).map(detail => "<br>" + e(detail)).join("")}<br>Total paid: ${e(total)}${refund ? `<br>${e(refund)}` : ""}</p>
    <p><a href="${e(receiptUrl)}" style="display:inline-block;background:#1e4d3b;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none">View batch receipt</a></p>
    <p>If the receipt page asks for an access code, copy and paste this code:</p>
    <p style="font-family:monospace;overflow-wrap:anywhere"><code>${e(code)}</code></p>
    <p>The code expires 30 days after it is issued.</p>
    ${studioUrl ? `<p><a href="${e(studioUrl)}">Open your studio</a></p><p>${e(ownerInstruction)}</p>` : ""}
  </div>
</body>
</html>`;

  return { subject, text, html };
}

const defaultSendEmail: WeddingEmailSender = async (payload, options) => {
  const client = await getResendClient();
  if (!client) return { error: "resend_unavailable" };
  return client.emails.send(payload, options);
};

function deriveReceiptCode(secret: string, seed: string) {
  return createHmac("sha256", secret).update(`smn:batch-receipt:v1:${seed}`).digest("hex");
}

export async function sendWeddingBatchConfirmationEmail(
  batchId: string,
  deps: WeddingEmailDeps = {},
): Promise<{ sent: boolean; skipped?: string; id?: string; error?: string }> {
  const db = deps.db || firestoreDb;
  const now = deps.now || Date.now;
  const batchRef = db.collection("weddingBatches").doc(batchId);

  if (!deps.sendEmail) {
    if (process.env.STAGING_REVIEW_ONLY === "true") return { sent: false, skipped: "staging_review_only" };
    const key = process.env.RESEND_API_KEY || process.env["resend-key"] || process.env["resend-api-key"];
    if (process.env.NODE_ENV === "test" || !key || /^(re_mock|mock_)/.test(key)) {
      return { sent: false, skipped: "resend_unavailable" };
    }
  }

  // The environment-specific secret is already pinned in App Hosting. The HMAC
  // purpose prefix isolates receipt derivation from wedding AI network hashing.
  const secret = deps.tokenSecret || process.env.WEDDING_AI_NETWORK_HASH_SECRET;
  if (!secret) return { sent: false, skipped: "receipt_secret_unavailable" };

  const lease = randomUUID();
  const claim = await db.runTransaction(async (tx) => {
    const current = (await tx.get(batchRef)).data() as EmailBatch | undefined;
    if (!current || current.status !== "held") return { skipped: "batch_not_settled" };
    if (current.confirmationEmailSentAt) return { skipped: "already_sent" };
    const buyerEmail = typeof current.buyerEmail === "string" ? current.buyerEmail.trim() : "";
    if (!buyerEmail.includes("@")) return { skipped: "missing_buyer_email" };

    const at = now();
    const previous = current.confirmationEmailAttempt;
    if (current.confirmationEmailLease && (current.confirmationEmailAttemptedAt ?? 0) + SEND_LEASE_MS > at) {
      return { skipped: "send_in_progress" };
    }
    if (previous && previous.retryUntil <= at) {
      return { skipped: "provider_retry_window_elapsed" };
    }

    let attempt: EmailAttempt;
    if (previous) {
      if (previous.recipient !== buyerEmail) return { skipped: "receipt_recipient_changed" };
      attempt = previous;
    } else {
      const legacyProject = current.studioProfile == null && current.projectId
        ? (await tx.get(db.collection("weddingProjects").doc(current.projectId))).data()
        : undefined;
      const studio = resolveWeddingBatchStudio(current, legacyProject);
      const profile = studio === "unknown" ? null : studio;
      const summary = await weddingReceiptSummaryWithRefunds(batchId, current, profile, db, tx);
      if (!summary) return { skipped: "invalid_capture_summary" };
      attempt = {
        seed: randomBytes(32).toString("hex"),
        retryUntil: at + RETRY_WINDOW_MS,
        profile,
        summary,
        appUrl: new URL(deps.appUrl || process.env.NEXT_PUBLIC_APP_URL || "https://sendmynotes.com").origin,
        from: `SendMyNotes <${process.env.RESEND_FROM_EMAIL || "orders@sendmynotes.com"}>`,
        recipient: buyerEmail,
      };
    }

    const code = deriveReceiptCode(secret, attempt.seed);
    const hash = weddingReceiptHash(code);
    const accessRef = db.collection("weddingBatchReceiptAccess").doc(hash);
    if (!previous) {
      const access: WeddingReceiptAccess = {
        batchId,
        profile: attempt.profile,
        expiresAt: at + 30 * WEDDING_DAY,
        revokedAt: null,
      };
      tx.create(accessRef, access);
    } else {
      if (current.confirmationReceiptHash !== hash) return { skipped: "receipt_issuance_key_changed" };
      const access = (await tx.get(accessRef)).data();
      if (access?.batchId !== batchId || access.revokedAt !== null || access.expiresAt <= at) {
        return { skipped: "receipt_access_unavailable" };
      }
    }
    tx.update(batchRef, {
      confirmationReceiptHash: hash,
      confirmationEmailAttempt: attempt,
      confirmationEmailLease: lease,
      confirmationEmailStatus: "sending",
      confirmationEmailAttemptedAt: at,
    });
    return { attempt, code };
  });

  if (!claim.attempt || !claim.code) return { sent: false, skipped: claim.skipped };
  const { attempt, code } = claim;
  const sender = deps.sendEmail || defaultSendEmail;
  let id: string | undefined;
  try {
    const content = buildWeddingConfirmationEmailContent(attempt.summary, attempt.appUrl, code);
    const response = await sender(
      { from: attempt.from, to: [attempt.recipient], ...content },
      { idempotencyKey: `wedding-batch-receipt/${batchId}` },
    );
    if (!response.error && response.data?.id) id = response.data.id;
  } catch {
    // Provider payloads and exceptions can contain receipt credentials.
  }

  await db.runTransaction(async (tx) => {
    const current = (await tx.get(batchRef)).data() as EmailBatch | undefined;
    if (current?.confirmationEmailLease !== lease) return;
    tx.update(batchRef, {
      confirmationEmailLease: null,
      confirmationEmailStatus: id ? "sent" : "failed",
      confirmationEmailError: id ? null : "receipt_send_failed",
      ...(id ? {
        confirmationEmailSentAt: now(),
        confirmationEmailId: id,
        confirmationEmailAttempt: null,
      } : {}),
    });
  });
  return id ? { sent: true, id } : { sent: false, error: "receipt_send_failed" };
}

const SUPPRESSED_EMAIL_STATES = new Set(["unsubscribed", "bounced", "complained"]);

export interface WeddingDeviceRecoveryEmailInput {
  to: string;
  studioLabel: string;
  recoveryUrl: string;
  projectId: string;
  inviteId: string;
}

export interface WeddingDeviceRecoveryEmailDeps {
  db?: FirebaseFirestore.Firestore;
  sendEmail?: WeddingEmailSender;
}

export interface WeddingDeviceRecoveryEmailResult {
  sent: boolean;
  suppressed?: boolean;
  reason?: string;
  id?: string;
  error?: string;
  to?: string;
}

let testDeviceRecoveryEmailSender: WeddingEmailSender | null = null;

/** Test-only override for end-to-end route tests in isolated test storage. */
export function setWeddingDeviceRecoveryEmailSenderForTests(sender: WeddingEmailSender | null): void {
  if (process.env.NODE_ENV !== "test" || !process.env.SMN_TEST_DATA_DIR) {
    testDeviceRecoveryEmailSender = null;
    return;
  }
  testDeviceRecoveryEmailSender = sender;
}

export function normalizeWeddingRecoveryEmail(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new WeddingError("invalid_email", "Enter a valid email address.", 400);
  }
  const email = raw.trim().toLowerCase();
  if (
    !email ||
    email.length > 254 ||
    /[\r\n\u0000-\u001f\u007f]/.test(email) ||
    !/^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/.test(email)
  ) {
    throw new WeddingError("invalid_email", "Enter a valid email address.", 400);
  }
  const [local, domain] = email.split("@");
  if (
    !local ||
    local.length > 64 ||
    !domain ||
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    domain.includes("..")
  ) {
    throw new WeddingError("invalid_email", "Enter a valid email address.", 400);
  }
  return email;
}

export function buildWeddingDeviceRecoveryEmailContent(
  studioLabel: string,
  recoveryUrl: string,
): { subject: string; text: string; html: string } {
  let parsed: URL;
  try {
    parsed = new URL(recoveryUrl);
  } catch {
    throw new WeddingError("invalid_recovery_url", "Could not prepare your private link.", 400);
  }
  if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hash.startsWith("#wedding=")) {
    throw new WeddingError("invalid_recovery_url", "Could not prepare your private link.", 400);
  }
  const cleanLabel = studioLabel.trim() || "SendMyNotes";
  const subject = `SendMyNotes · Your private ${cleanLabel} link`;
  const text = [
    `Your private ${cleanLabel} link`,
    "",
    "Open this private link on your laptop, or in Safari or Chrome, to pick up right where you left off:",
    parsed.href,
    "",
    "This private link works once within 7 days. Keep it private — anyone who opens it can access your project.",
    "",
    "You received this one-time transactional email because you requested your private project link on SendMyNotes.",
  ].join("\n");

  const e = escapeWeddingEmailHtml;
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="background:#faf8f5;color:#292524;font-family:Arial,sans-serif;padding:16px">
  <div style="background:white;max-width:520px;margin:auto;padding:24px;border:1px solid #e6e0d6;border-radius:12px">
    <p style="margin:0 0 8px;color:#4a5b50;font-size:14px">SendMyNotes</p>
    <h1 style="font-family:Georgia,serif;font-size:24px;margin:0 0 12px">Your private ${e(cleanLabel)} link</h1>
    <p style="line-height:1.55">Open this private link on your laptop, or in Safari or Chrome, to pick up right where you left off.</p>
    <p style="margin:20px 0"><a href="${e(parsed.href)}" style="display:inline-block;background:#1e4d3b;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600">Continue your project</a></p>
    <p style="font-size:13px;color:#57534e;line-height:1.5">Or copy and paste this private link into Safari, Chrome, or your laptop browser:</p>
    <p style="font-family:monospace;font-size:12px;overflow-wrap:anywhere;background:#f5f4f0;padding:10px 12px;border-radius:8px"><a href="${e(parsed.href)}" style="color:#1e4d3b;text-decoration:none">${e(parsed.href)}</a></p>
    <p style="font-size:13px;color:#57534e;line-height:1.5">This link works once within 7 days. Keep it private — anyone who opens it can access your project.</p>
    <p style="font-size:12px;color:#78716c;margin-top:20px">You received this one-time transactional email because you requested your private project link on SendMyNotes.</p>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

async function isWeddingRecoveryEmailSuppressed(
  normalizedEmail: string,
  db: FirebaseFirestore.Firestore,
): Promise<boolean> {
  let senderKey: string;
  try {
    senderKey = getSenderKey(normalizedEmail);
  } catch {
    return false;
  }
  const snap = await db.collection("email_preferences").doc(senderKey).get();
  if (!snap.exists) return false;
  const state = (snap.data() as { state?: unknown } | undefined)?.state;
  return typeof state === "string" && SUPPRESSED_EMAIL_STATES.has(state);
}

export async function sendWeddingDeviceRecoveryEmail(
  input: WeddingDeviceRecoveryEmailInput,
  deps: WeddingDeviceRecoveryEmailDeps = {},
): Promise<WeddingDeviceRecoveryEmailResult> {
  const normalizedEmail = normalizeWeddingRecoveryEmail(input.to);
  const content = buildWeddingDeviceRecoveryEmailContent(input.studioLabel, input.recoveryUrl);
  const db = deps.db || firestoreDb;

  if (await isWeddingRecoveryEmailSuppressed(normalizedEmail, db)) {
    return {
      sent: false,
      suppressed: true,
      reason: "This email address has opted out of emails. Copy your private link below instead.",
    };
  }

  const activeTestSender =
    process.env.NODE_ENV === "test" && process.env.SMN_TEST_DATA_DIR
      ? testDeviceRecoveryEmailSender
      : null;
  const injectedSender = deps.sendEmail || activeTestSender;

  if (!injectedSender) {
    if (process.env.STAGING_REVIEW_ONLY === "true") {
      return {
        sent: false,
        error: "staging_review_only",
        reason: "Email delivery is paused in staging preview. Copy your private link below instead.",
      };
    }
    const key = process.env.RESEND_API_KEY || process.env["resend-key"] || process.env["resend-api-key"];
    if (process.env.NODE_ENV === "test" || (key && /^(re_mock|mock_)/.test(key))) {
      return {
        sent: false,
        error: "resend_unavailable",
        reason: "We could not send the email just now. Copy your private link below instead.",
      };
    }
  }

  const fromEmail =
    process.env.POST_PURCHASE_SENDER_EMAIL?.trim() ||
    process.env.RESEND_FROM_EMAIL?.trim() ||
    "orders@sendmynotes.com";
  const from = `SendMyNotes <${fromEmail}>`;
  const sender = injectedSender || defaultSendEmail;
  const idempotencyKey = `wedding-device-recovery:${input.projectId}:${input.inviteId}`;

  try {
    const response = await sender(
      { from, to: [normalizedEmail], ...content },
      { idempotencyKey },
    );
    if (!response?.error && response?.data?.id) {
      return { sent: true, id: response.data.id, to: normalizedEmail };
    }
  } catch {
    // Provider errors must not leak private recovery tokens or block link delivery.
  }

  return {
    sent: false,
    error: "recovery_email_send_failed",
    reason: "We could not send the email just now. Copy your private link below instead.",
  };
}
