import { createHash } from "node:crypto";
import { sanitizeSocialAttribution, type SocialAttribution } from "./social-touch";

export interface SocialCheckoutFields {
  checkoutLineageId?: string;
  checkoutStartedAt?: number;
  socialAttribution?: SocialAttribution;
}

export function socialCheckoutSnapshot(raw: unknown, restricted: boolean, now: number): SocialAttribution {
  if (restricted) return { state: "unknown" };
  try {
    return sanitizeSocialAttribution(raw, now);
  } catch {
    return { state: "unknown" };
  }
}

// This is a measurement key, never a payment idempotency key or an access credential.
// Guest draft keys are random 192-bit nonces. Do not use session IDs or emails.
export function checkoutLineageKey(kind: "single" | "multi" | "studio", owner: string, nonce: string) {
  return createHash("sha256").update(JSON.stringify(["checkout-v1", kind, owner, nonce])).digest("hex");
}

export function checkoutMeasurement(input: {
  key: string;
  now: number;
  raw: unknown;
  restricted: boolean;
  // Only the server can supply an authorized predecessor.
  prior?: SocialCheckoutFields | null;
}): SocialCheckoutFields {
  if (process.env.SOCIAL_CAPTURE_ENABLED !== "true") return {};
  const current = socialCheckoutSnapshot(input.raw, input.restricted, input.now);
  const prior = input.prior;
  if (prior?.checkoutLineageId && prior.checkoutStartedAt && prior.checkoutStartedAt <= input.now) {
    return {
      checkoutLineageId: prior.checkoutLineageId,
      checkoutStartedAt: prior.checkoutStartedAt,
      // Never restore a cached campaign on withdrawal, unavailable storage or a private entry.
      socialAttribution: current.state === "unknown" ? current : prior.socialAttribution ?? current,
    };
  }
  return { checkoutLineageId: input.key, checkoutStartedAt: input.now, socialAttribution: current };
}
