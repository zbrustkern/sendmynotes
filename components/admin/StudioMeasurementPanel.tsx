"use client";

import { useState } from "react";
import type { StudioMeasurementReport } from "@/lib/wedding/measurement-report";
import { STUDIO_PROFILES } from "@/lib/wedding/profiles";

const DAY = 86_400_000;
const dateOnly = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => currency.format(cents / 100);

export function StudioMeasurementPanel() {
  const [from, setFrom] = useState(() => dateOnly(Date.now() - 13 * DAY));
  const [through, setThrough] = useState(() => dateOnly(Date.now()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<StudioMeasurementReport | null>(null);

  return (
    <details className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
      <summary className="cursor-pointer font-serif text-xl font-bold text-stone-900">Studio funnel and payments</summary>
      <form className="my-4 flex flex-wrap items-end gap-4" onSubmit={async event => {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
          const query = new URLSearchParams({ from, through });
          const response = await fetch("/api/admin/wedding/report?" + query, { cache: "no-store" });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Could not load the report.");
          setReport(result);
        } catch (err) {
          setReport(null);
          setError(err instanceof Error ? err.message : "Could not load the report.");
        } finally {
          setBusy(false);
        }
      }}>
        <label className="grid gap-1 text-sm">
          From (UTC)
          <input type="date" value={from} max={through || undefined} required className="rounded border p-2" onChange={event => setFrom(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">
          Through (UTC)
          <input type="date" value={through} min={from || undefined} required className="rounded border p-2" onChange={event => setThrough(event.target.value)} />
        </label>
        <button type="submit" disabled={busy} className="rounded bg-stone-900 px-4 py-2 text-sm text-white">
          {busy ? "Loading…" : "Run report"}
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
      {report && (
        <div className="space-y-4">
          <p className="text-sm text-stone-700">
            {report.period.from} through {report.period.through} UTC. Studio funnel coverage starts with the {report.coverage.version} release.
            {" "}{report.coverage.firstVersionedEventAt
              ? `First versioned event in this range ${new Date(report.coverage.firstVersionedEventAt).toISOString()}.`
              : "No versioned studio events were received in this range."}
          </p>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200">
                  <th scope="col" className="p-2">Studio</th>
                  <th scope="col" className="p-2">Eligible sessions</th>
                  <th scope="col" className="p-2">Project starts</th>
                  <th scope="col" className="p-2">First fronts saved</th>
                  <th scope="col" className="p-2">First valid recipients by method</th>
                  <th scope="col" className="p-2">First notes approved</th>
                  <th scope="col" className="p-2">Checkout starts</th>
                  <th scope="col" className="p-2">Test sessions / demo starts / bots</th>
                  <th scope="col" className="p-2">Aster &amp; Blanche sessions</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map(row => (
                  <tr key={row.studio} className="border-b border-stone-100">
                    <th scope="row" className="p-2">{row.studio === "unknown" ? "Unknown" : STUDIO_PROFILES[row.studio].label}</th>
                    <td className="p-2">{row.eligibleSessions}</td>
                    <td className="p-2">{row.projectStarts}</td>
                    <td className="p-2">{row.covers}</td>
                    <td className="p-2">{row.recipients} ({row.recipientMethods.manual} manual, {row.recipientMethods.import} import, {row.recipientMethods.recipientLink} recipient link)</td>
                    <td className="p-2">{row.notes}</td>
                    <td className="p-2">{row.checkoutStarts} ({row.checkoutSessions} sessions)</td>
                    <td className="p-2">{row.testSessions} / {row.demoProjects} / {row.botSessions}</td>
                    <td className="p-2">{row.asterBlancheSessions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200">
                  <th scope="col" className="p-2">Studio</th>
                  <th scope="col" className="p-2">All verified captures</th>
                  <th scope="col" className="p-2">Recorded fees and supplier costs</th>
                  <th scope="col" className="p-2">Independent paid</th>
                  <th scope="col" className="p-2">Legacy paid</th>
                  <th scope="col" className="p-2">Test / demo / other</th>
                  <th scope="col" className="p-2">Aster &amp; Blanche paid</th>
                  <th scope="col" className="p-2">Refunds</th>
                  <th scope="col" className="p-2">Fulfillment</th>
                  <th scope="col" className="p-2">Browser purchases with verified capture</th>
                  <th scope="col" className="p-2">Capture reconciliation</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map(row => (
                  <tr key={row.studio} className="border-b border-stone-100">
                    <th scope="row" className="p-2">{row.studio === "unknown" ? "Unknown" : STUDIO_PROFILES[row.studio].label}</th>
                    <td className="p-2">{row.capturedBatches} · {money(row.capturedCents)} · {row.capturedEnvelopes} envelopes</td>
                    <td className="p-2">
                      <div>Stripe {row.stripeFeeFacts ? money(row.stripeFeeCents) : "—"} ({row.stripeFeeFacts}/{row.capturedBatches})</div>
                      <div>Supplier {row.supplierCostFacts ? money(row.supplierCostCents) : "—"} ({row.supplierCostFacts}/{row.capturedBatches})</div>
                    </td>
                    <td className="p-2">{row.independentBatches} · {money(row.independentCents)}</td>
                    <td className="p-2">{row.legacyPaidBatches} · {money(row.legacyPaidCents)}</td>
                    <td className="p-2">{row.testBatches} / {row.demoBatches} / {row.otherBatches}</td>
                    <td className="p-2">{row.asterBlanchePaidBatches} · {money(row.asterBlanchePaidCents)}</td>
                    <td className="p-2">{row.refundedBatches} · {money(row.refundedCents)}</td>
                    <td className="p-2">{row.fulfillmentFailureBatches} batches with {row.fulfillmentFailureEnvelopes} rejected envelopes, {row.deliveryReviewBatches} batches under review</td>
                    <td className="p-2">{row.matchedBrowserPurchases} of {row.browserPurchases}</td>
                    <td className="p-2">{row.missingCaptureFacts} missing facts ({money(row.missingCaptureCents)}), {row.unmatchedCaptureFacts} unmatched facts ({money(row.unmatchedCaptureCents)}), {row.canceledBatches} canceled reservations</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-stone-700">
            Legacy paid batches have no recorded founder-test classification. Independent paid excludes recorded tests, demos, and comps. Refunded amounts follow successful refund dates. Fulfillment shows the current state of batches captured in this range.
          </p>
          <p className="text-sm text-stone-700">
            Aster &amp; Blanche columns use the card-back referral UTM tags by destination studio. Counts represent browser sessions and batches. Settled totals come from Stripe capture facts. {report.rows.find(row => row.studio === "unknown")?.legacyBrowserEvents || 0} legacy browser events lack the current funnel version.
          </p>
        </div>
      )}
    </details>
  );
}
