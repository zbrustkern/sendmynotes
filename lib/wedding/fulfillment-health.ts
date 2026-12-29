import { statusReadHealth } from "./status-queue";

type Row = FirebaseFirestore.DocumentData;
const time = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0;

// Internal estimate only. The fee model and observed domestic cost exclude
// remittance, customer support, ads, overhead and any supplier plan.
export function estimatedContribution(count: number, captured: number) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 250 ||
      !Number.isSafeInteger(captured) || captured <= 0) return null;
  return captured - Math.round(captured * 29 / 1000) - 30 - count * 488;
}

export function fulfillmentHealth(b: Row, rows: Row[], now: number) {
  const accepted = rows.filter(d => (d.state ?? d.status) === "accepted");
  const due = rows.filter(d => ["pending","retry"].includes(d.state ?? d.status))
    .map(d => Math.max(time(d.dueAt) || time(d.createdAt) || time(b.settledAt),
      time(b.pricingHold?.until), time(b.dispatchEligibleAt))).filter(t => t > 0 && t <= now);
  const valid = ["queued","dispatching","partial"].includes(b.dispatchStatus) && !b.refundReservedCents;
  const latest = Math.max(0, ...rows.map(d => time(d.mailedAt) ||
    (d.supplierOrderId ? time(d.acceptedAt) || time(d.updatedAt) : 0)));
  const lines = b.quote?.lines;
  const domestic = Array.isArray(lines) && lines.length === b.quote.count &&
    lines.every(line => line.country === "US");
  const estimate = domestic ? estimatedContribution(b.quote.count, b.capturedCents) : null;
  const blocked = !!(b.refundedCents || b.refundReservedCents || b.pricingHold?.review);
  return {
    lastProgressAt: latest || null,
    eligibleSince: valid && due.length ? Math.min(...due) : null,
    stale: accepted.filter(d => statusReadHealth(d, now).stale).length,
    lookupErrors: accepted.filter(d => d.statusReadError).length,
    refundBlock: blocked,
    costUnknown: !domestic && !!b.quote?.count,
    underCost: estimate !== null && estimate < 0,
  };
}
