import React from "react";
import type { fulfillmentHealth } from "@/lib/wedding/fulfillment-health";

type Health = ReturnType<typeof fulfillmentHealth>;
const clock = (ms: number) => new Date(ms).toLocaleString("en-US", {
  timeZone:"America/Chicago", month:"short", day:"numeric", hour:"numeric", minute:"2-digit", timeZoneName:"short",
});

export function FulfillmentProgress({ health }: { health?: Health }) {
  if (!health) return null;
  return <div className="space-y-1 text-xs leading-relaxed text-stone-600">
    {health.lastProgressAt && <p>Latest acceptance or mailing update · {clock(health.lastProgressAt)}</p>}
    {health.eligibleSince && <p>Oldest pending card due · {clock(health.eligibleSince)}</p>}
    {!!(health.stale || health.lookupErrors) && <p className="text-amber-900">
      {health.stale} accepted without a recent mailing check · {health.lookupErrors} lookup issues. Verify status before taking action.
    </p>}
    {health.refundBlock && <p className="text-rose-800">Payment or refund review blocks reissue for every card in this batch.</p>}
    {health.underCost && <p className="text-rose-800">Payment falls below estimated domestic supplier and processing costs. Review pricing.</p>}
    {health.costUnknown && <p>Verify costs separately for international or incomplete quotes.</p>}
  </div>;
}
