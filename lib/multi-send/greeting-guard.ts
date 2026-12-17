import { normalizeGreetingText, normalizeBodyText, resolveGreeting, validGreetingAcknowledgement, type GreetingAcknowledgement, type MultiSendRecipientInput } from "./contracts";

const COLLECTIVE_GREETING_TARGETS = new Set([
  "friends",
  "my friends",
  "dear friends",
  "our friends",
  "family",
  "our family",
  "my family",
  "everyone",
  "everybody",
  "all",
  "you all",
  "y'all",
  "yall",
  "folks",
  "neighbors",
  "team",
  "gang",
  "crew",
  "both of you",
  "you two",
  "you both",
]);

export interface InheritedGreetingMismatch {
  recipientId: string;
  recipientIndex: number;
  recipientDisplayName: string;
  matchedRecipientDisplayName: string;
  defaultGreeting: string;
  extractedName: string;
}

/**
 * Pure name extraction matching Step 2/3 greeting prefill rules without importing client components.
 */
export function extractGreetingTargetName(salutation?: string | null): string {
  const trimmed = normalizeGreetingText(salutation);
  if (!trimmed) return "";
  if (/^(d|de|dea|dear|dearest|to|hello|hi|hey|happy|merry|season'?s|warm|warmest)$/i.test(trimmed)) {
    return "";
  }
  if (!/^(dear|dearest|to|hello|hi|hey)\b/i.test(trimmed)) {
    return "";
  }
  let cleaned = trimmed.replace(/^(dear|dearest|to|hello|hi|hey)[:,\s]+\s*/i, "");
  cleaned = cleaned.replace(/[,!.:;]+$/, "").trim();
  cleaned = cleaned.replace(/^\[.*\]$/, "").trim();
  if (cleaned.length < 2 || /^(dear|dearest|to|hello|hi|hey)$/i.test(cleaned)) {
    return "";
  }
  return cleaned;
}

function normalizePersonToken(value?: string | null): string {
  return (value || "")
    .trim()
    .replace(/[,!.:;]+$/, "")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

function recipientMatchesExtractedName(
  recipient: MultiSendRecipientInput,
  extractedNorm: string,
): boolean {
  const first = normalizePersonToken(recipient.address.firstName);
  const full = normalizePersonToken(`${recipient.address.firstName || ""} ${recipient.address.lastName || ""}`);
  if (!first && !full) return false;
  if (extractedNorm === first || extractedNorm === full) return true;
  // Also match when firstName has multiple words (e.g. "Sarah & Tom" or "Aunt Sarah") and one side matches
  const firstTokens = first.split(/\s+/).filter(Boolean);
  if (firstTokens.length > 0 && extractedNorm === firstTokens[0]) return true;
  return false;
}

function formatRecipientDisplayName(recipient: MultiSendRecipientInput, index: number): string {
  const full = `${recipient.address.firstName || ""} ${recipient.address.lastName || ""}`.trim().replace(/\s+/g, " ");
  return full || `Recipient ${index + 1}`;
}

/** A blank opening can leave a clearly addressed first body line as the greeting. */
export function effectiveGreeting(defaultGreeting: string | undefined | null, recipient: MultiSendRecipientInput, body = ""): string {
  const greeting = resolveGreeting(defaultGreeting || "", recipient.greeting);
  if (greeting) return greeting;
  const firstLine = normalizeBodyText(body).split("\n")[0] || "";
  return /^(?:dear|dearest|to|hello|hi|hey)\s+[^,!:;]+[,!:;]$/i.test(firstLine)
    ? normalizeGreetingText(firstLine) : "";
}

export function acknowledgeGreeting(defaultGreeting: string | undefined | null, recipient: MultiSendRecipientInput, body = ""): GreetingAcknowledgement {
  return {
    recipientId: recipient.id,
    greeting: effectiveGreeting(defaultGreeting, recipient, body),
    recipientName: normalizeGreetingText(`${recipient.address.firstName || ""} ${recipient.address.lastName || ""}`).toLowerCase(),
  };
}

/** Multi-send only (2+): check inherited, custom and body-only openings alike. */
export function findInheritedGreetingNameMismatches(
  defaultGreeting: string | undefined | null,
  recipients: MultiSendRecipientInput[],
  body = "",
): InheritedGreetingMismatch[] {
  if (!Array.isArray(recipients) || recipients.length < 2) return [];
  return recipients.flatMap((recipient, i) => {
    const greeting = effectiveGreeting(defaultGreeting, recipient, body);
    const extractedName = extractGreetingTargetName(greeting);
    const extractedNorm = normalizePersonToken(extractedName);
    if (!extractedNorm || COLLECTIVE_GREETING_TARGETS.has(extractedNorm)) return [];
    if (!normalizeGreetingText(`${recipient.address.firstName || ""} ${recipient.address.lastName || ""}`)) return [];
    if (recipientMatchesExtractedName(recipient, extractedNorm)) return [];
    const expected = acknowledgeGreeting(defaultGreeting, recipient, body);
    const ack = recipient.greetingAcknowledgement;
    if (validGreetingAcknowledgement(ack) && ack.recipientId === expected.recipientId &&
        ack.greeting === expected.greeting && ack.recipientName === expected.recipientName) return [];
    const match = recipients.findIndex(r => recipientMatchesExtractedName(r, extractedNorm));
    return [{
      recipientId: recipient.id, recipientIndex: i,
      recipientDisplayName: formatRecipientDisplayName(recipient, i),
      matchedRecipientDisplayName: match < 0 ? "" : formatRecipientDisplayName(recipients[match], match),
      defaultGreeting: greeting, extractedName,
    }];
  });
}
