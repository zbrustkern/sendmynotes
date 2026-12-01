import { resolveWeddingBatchStudio } from "./measurement";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { firestoreDb } from "../firebase-admin";
import { getResendClient } from "../email/resend";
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
    <p>Order reference: #${e(summary.reference)}<br>Cards: ${e(cardLabel)}<br>Total paid: ${e(total)}${refund ? `<br>${e(refund)}` : ""}</p>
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
