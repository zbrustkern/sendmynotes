// Hosting proxies may replace the original user agent. Pass only a coarse,
// untrusted hint, never the UA itself or a persistent device identifier.
export function browserFamily(ua: string) {
  if (/Instagram/i.test(ua)) return "Instagram";
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "Facebook";
  if (/Version\/.*Safari\//.test(ua) && !/Chrome|CriOS|Android/.test(ua)) return "Safari";
  return "Unknown";
}

export function studioBrowserHeaders(): Record<string,string> {
  if (typeof navigator === "undefined") return {};
  const family = browserFamily(navigator.userAgent);
  return family === "Unknown" ? {} : {"x-smn-browser": family};
}

// One closed code describes both the step and the failure. No browser-supplied copy.
export const studioIssues = {
  create: ["Project could not start", "Check project creation and storage availability."],
  note: ["Note could not save", "Reproduce saving and reopening a note. Check project writes."],
  recipient: ["Recipient could not save", "Reproduce a recipient edit and reload. Check project writes."],
  proof_timeout: ["Proof recovery exhausted", "Compare artwork responses with hosting errors."],
  proof_render: ["Proof rendering failed", "Check the artwork service and render failures."],
  proof_image: ["Proof image failed to load", "Check image delivery in the reported browser."],
  checkout_open: ["Checkout could not open", "Check reservation and payment form availability."],
  checkout_resume: ["Checkout could not resume", "Check checkout status and payment form availability."],
  payment_status: ["Payment status could not be verified", "Check payment reconciliation before advising the sender."],
  payment_confirm: ["Payment confirmation unavailable", "Check payment reconciliation before advising the sender."],
} as const;

export type StudioIssue = keyof typeof studioIssues;
export type BrowserIssue = Exclude<StudioIssue, "create">;
export type StudioObservation = {
  issue: StudioIssue;
  operationId: string;
  outcome: "blocked" | "recovered";
};

export function parseObservation(value: Record<string, unknown>): StudioObservation | null {
  const { issue, operationId, outcome } = value;
  if (Object.keys(value).length !== 3 || typeof issue !== "string" || issue === "create" ||
      !Object.hasOwn(studioIssues, issue) || typeof operationId !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(operationId) ||
      (outcome !== "blocked" && outcome !== "recovered")) return null;
  return { issue: issue as BrowserIssue, operationId, outcome };
}
