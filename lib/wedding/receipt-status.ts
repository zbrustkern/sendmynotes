
export function weddingReceiptPaymentStatus(test: boolean) {
  return test ? "Test payment received" : "Payment received";
}

export function weddingReceiptMailingStatus(status: unknown, progress?: "accepted" | "mailed"): string | null {
  switch (status) {
    case "pricing_hold": return "Queued for preparation";
    case "staging_review": return "Awaiting staging review";
    case "awaiting_release": return "Awaiting review";
    case "paused": return "Mailing paused";
    case "queued": return "Queued for preparation";
    case "dispatching": return "Submitting to our mailing partner";
    case "checking": return "Checking mailing status";
    case "partial": return "Mailing in progress or incomplete";
    case "held": return "Mailing on hold";
    case "complete":
      if (progress === "mailed") return "All cards marked mailed";
      if (progress === "accepted") return "Accepted by our mailing partner";
      return "Checking mailing status";
    default: return null;
  }
}
