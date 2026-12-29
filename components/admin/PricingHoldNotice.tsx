import React from "react";
import type { PricingHold } from "@/lib/large-order";

export function PricingHoldNotice({ hold }: { hold?: PricingHold | null }) {
  if (!hold) return null;
  const deadline = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium", timeStyle: "long", timeZone: "America/Chicago",
  }).format(hold.until);
  return (
    <p className="text-xs text-amber-900">
      Handwrytten pricing hold until {deadline}.{" "}
      {hold.notifiedAt ? "Email accepted by provider." : hold.nextCheckAt == null
        ? "Alert failed. Check email settings." : "Alert pending. Check pricing now."}
    </p>
  );
}
