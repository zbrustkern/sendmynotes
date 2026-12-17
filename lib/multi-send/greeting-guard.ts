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
  /** A separate greeting would be printed above this opening in the shared text. */
  bodyOpening?: string;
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

function firstBodyGreeting(body: string): string {
  const firstLine = normalizeBodyText(body).split("\n")[0] || "";
  // A pasted salutation can share the first line with the rest of the message.
  const match = firstLine.match(/^(?:dear|dearest|to|hello|hi|hey)\s+[^,!:;]+[,!:;](?=\s|$)/i);
  return match ? normalizeGreetingText(match[0]) : "";
}

export function effectiveGreeting(defaultGreeting: string | undefined | null, recipient: MultiSendRecipientInput, body = ""): string {
  return resolveGreeting(defaultGreeting || "", recipient.greeting) || firstBodyGreeting(body);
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
  const opening = firstBodyGreeting(body);
  // A greeting override is prepended, never substituted into the shared text.
  // Check both lines before matching names or honoring Keep on either one.
  // Avoid treating ordinary introductory clauses as a second salutation.
  const secondOpening = opening && !/^to (?:be|say|think|put|start|begin|sum|make|tell)\s/i.test(opening);
  return recipients.flatMap((recipient, i) => {
    const separate = resolveGreeting(defaultGreeting || "", recipient.greeting);
    if (separate && secondOpening) {
      return [{
        recipientId: recipient.id, recipientIndex: i,
        recipientDisplayName: formatRecipientDisplayName(recipient, i),
        matchedRecipientDisplayName: "", defaultGreeting: separate,
        extractedName: extractGreetingTargetName(opening), bodyOpening: opening,
      }];
    }
    const greeting = separate || opening;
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
